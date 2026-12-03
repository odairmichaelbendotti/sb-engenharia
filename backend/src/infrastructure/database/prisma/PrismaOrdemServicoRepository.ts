import type {
  OrdemServicoStatusValue,
  PersistedOrdemServico,
} from "../../../domain/entities/OrdemServico.js";
import { itemComQtd } from "./quantidade-db.js";
import { DomainError } from "../../../domain/errors/DomainError.js";
import type {
  IOrdemServicoRepository,
  ListOrdensServicoResponse,
  OrdemServicoActiveCountByTenant,
  OrdemServicoContratoDados,
  OrdemServicoDocumentData,
  OrdemServicoDocumentFields,
  OrdemServicoEmissao,
  OrdemServicoListItem,
  OrdemServicoOption,
  OrdemServicoOrcamento,
  OrdemServicoPersistData,
  OrdemServicoVinculo,
  OrdemServicoVinculoFinanceiro,
} from "../../../domain/repositories/IOrdemServicoRepository.js";
import { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../prisma/prisma.js";
import { anexosFromDb } from "../../../domain/documents/anexos-os.js";
import { colunasEmissao, fotografarFiscais, registrarEmissao } from "./tramitacao-tx.js";
import { registrarTrocaFiscalNaOs } from "./PrismaFiscalizacaoRepository.js";
import { parseFiscaisEmissao } from "../../../domain/documents/fiscais-emissao.js";
import { aplicarDesconto, formatCentavos, valorOrcadoItem } from "../../../domain/medicao/medicao-calc.js";
import { orcadoPorOs, planejamento, type PlanejamentoRow } from "./os-planejamento.js";
import { osDaEmpresa, osEmitida } from "./os-escopo.js";

// Primeira sequência da numeração das OS (as anteriores ao padrão ficam fora da contagem)
const FIRST_SEQUENCIA = 10;

const EMPENHO_INFO_SELECT = {
  id: true,
  numero: true,
  description: true,
  contrato: {
    select: {
      id: true,
      identificador: true,
      descricaoCurta: true,
      cor: true,
      company: { select: { id: true, name: true, cnpj: true } },
    },
  },
} as const;

// Vínculos OS × empenho, na ordem em que foram feitos (o primeiro é o principal)
const VINCULOS_INCLUDE = {
  orderBy: { createdAt: "asc" },
  select: {
    valor: true,
    empenho: { select: { id: true, numero: true, description: true, value: true } },
  },
} as const;

type VinculoRow = {
  valor: number;
  empenho: { id: string; numero: string; description: string; value: number };
};

function mapVinculos(rows: VinculoRow[]): OrdemServicoVinculo[] {
  return rows.map((row) => ({
    empenho_id: row.empenho.id,
    numero: row.empenho.numero,
    description: row.empenho.description,
    valor: row.valor / 100,
    empenhoValue: row.empenho.value / 100,
  }));
}

const OBRA_INFO_SELECT = {
  id: true,
  nome: true,
  identificacaoPatrimonial: true,
  tipo: true,
  status: true,
  dataConclusao: true,
  latitude: true,
  longitude: true,
  responsavelTecnico: true,
} as const;

const LOTE_INFO_SELECT = { id: true, numero: true, nome: true, desconto: true } as const;
const FISCAL_INFO_SELECT = { id: true, tipo: true, nome: true, ramal: true, email: true } as const;

const LIST_ITEM_INCLUDE = {
  empenho: { select: EMPENHO_INFO_SELECT },
  empenhos: VINCULOS_INCLUDE,
  obra: { select: OBRA_INFO_SELECT },
  lote: { select: LOTE_INFO_SELECT },
  fiscalTecnico: { select: FISCAL_INFO_SELECT },
  fiscalAdministrativo: { select: FISCAL_INFO_SELECT },
  // Apontamentos da empresa ainda sem decisão (destaque na lista da fiscalização) e itens do orçamento
  _count: { select: { contestacoes: { where: { status: "ABERTA" } }, itens: true } },
} as const;

// Tira as contagens do Prisma da resposta e as expõe com nome próprio
function withContagens<T extends { _count: { contestacoes: number; itens: number } }>({ _count, ...row }: T) {
  return { ...row, contestacoesAbertas: _count.contestacoes, temOrcamento: _count.itens > 0 };
}

// Linha da OS como a API devolve: valores (gravados em centavos) em reais e anexos lidos do JSON
function fromDb<
  T extends { valor: number; totalComBdi: number | null; estimativaComBdi: number | null; anexos: unknown },
>(row: T) {
  return {
    ...row,
    valor: row.valor / 100,
    totalComBdi: row.totalComBdi === null ? null : row.totalComBdi / 100,
    estimativaComBdi: row.estimativaComBdi === null ? null : row.estimativaComBdi / 100,
    anexos: anexosFromDb(row.anexos),
  };
}

// Uma OS só (create/update), com a mesma regra da listagem
async function planejamentoDe(os: PlanejamentoRow) {
  return planejamento(os, os.aguardandoEmissao ? await orcadoPorOs([os.id]) : new Map());
}

// Colunas da estimativa: só quando o use case manda (OS planejada)
function estimativaColumns(data: Pick<OrdemServicoPersistData, "estimativa">) {
  return data.estimativa
    ? { estimativaComBdi: data.estimativa.comBdi, estimativaReferencia: data.estimativa.referencia }
    : {};
}

// Colunas do documento da OS, iguais na criação e na edição
function documentColumns(data: OrdemServicoDocumentFields) {
  return {
    lote_id: data.lote_id,
    setorRequisitante: data.setorRequisitante,
    urgencia: data.urgencia,
    dataVistoria: data.dataVistoria,
    descricaoProblema: data.descricaoProblema,
    dataEmissao: data.dataEmissao,
    prazoMobilizacaoDias: data.prazoMobilizacaoDias,
    prazoDias: data.prazoDias,
    totalComBdi: data.totalComBdi,
    fiscalSetorial: data.fiscalSetorial,
    fiscalTecnico_id: data.fiscalTecnico_id,
    fiscalAdministrativo_id: data.fiscalAdministrativo_id,
    condicoesEspeciais: data.condicoesEspeciais,
    // null volta a ser "os seis padrão" (Prisma.DbNull grava NULL na coluna JSON)
    anexos: data.anexos === null ? Prisma.DbNull : data.anexos,
    comentariosTecnicos: data.comentariosTecnicos,
  };
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * A OS planejada não reserva saldo: na emissão, cada vínculo precisa caber no saldo livre do
 * empenho (valor − OS emitidas e não canceladas). Os empenhos ficam travados até o fim da
 * transação, para duas emissões ao mesmo tempo não passarem juntas do saldo.
 */
async function conferirSaldoNaEmissao(tx: Tx, id: string) {
  const vinculos = await tx.ordemServicoEmpenho.findMany({
    where: { ordemServico_id: id },
    orderBy: { createdAt: "asc" },
    select: { empenho_id: true, valor: true, empenho: { select: { numero: true, value: true } } },
  });
  if (vinculos.length === 0) return;
  await tx.$queryRaw`SELECT id FROM "Empenho" WHERE id IN (${Prisma.join(vinculos.map((v) => v.empenho_id))}) FOR UPDATE`;
  for (const vinculo of vinculos) {
    const outras = await tx.ordemServicoEmpenho.aggregate({
      where: {
        empenho_id: vinculo.empenho_id,
        ordemServico_id: { not: id },
        ordemServico: { status: { not: "CANCELADO" }, ...osEmitida },
      },
      _sum: { valor: true },
    });
    const livre = vinculo.empenho.value - (outras._sum.valor ?? 0);
    if (vinculo.valor > livre) {
      throw new DomainError(
        `O empenho ${vinculo.empenho.numero} tem ${formatCentavos(Math.max(0, livre))} livres; a OS precisa de ${formatCentavos(vinculo.valor)}.`,
      );
    }
  }
}

const ORCAMENTO_ITEM_SELECT = {
  id: true,
  quantidade: true,
  quantidadeSuprimida: true,
  quantidadeAcrescida: true,
  precoUnitario: true,
  valorTotal: true,
  precoReferencia: true,
} as const;

/**
 * OS que recebeu ou trocou o lote: refaz os preços do orçamento lançado só com BDI com o desconto novo,
 * com a OS travada (o orçamento e as medições escrevem com a mesma trava). Confere de novo o que o
 * use case validou: sem medição fechada e empenhos somando o novo valor (no orçamento do contrato,
 * sem passar dele).
 */
async function aplicarDescontoTx(tx: Tx, id: string, desconto: number, valorEmpenhos: number) {
  await tx.$queryRaw`SELECT "id" FROM "OrdemServico" WHERE "id" = ${id} FOR UPDATE`;
  const os = await tx.ordemServico.findUniqueOrThrow({
    where: { id },
    select: { precoBase: true, regraDesconto: true, escopoOrcamento: true },
  });
  const itens = await tx.ordemServicoItem.findMany({ where: { ordemServico_id: id }, select: ORCAMENTO_ITEM_SELECT });
  if (os.precoBase !== "COM_BDI" || itens.length === 0) return;
  if ((await tx.medicao.count({ where: { ordemServico_id: id, status: "FECHADA" } })) > 0) {
    throw new DomainError("Exclua as medições fechadas antes de definir o lote: os preços já medidos não mudam.");
  }
  const { precos, valorOs } = aplicarDesconto(itens.map(itemComQtd), desconto, os.regraDesconto);
  // No orçamento do contrato os empenhos (empenhado) só não podem passar dele
  if (os.escopoOrcamento === "CONTRATO" ? valorEmpenhos > valorOs : valorOs !== valorEmpenhos) {
    throw new DomainError("O orçamento da OS mudou durante a edição. Abra a OS de novo e salve.");
  }
  for (const preco of precos) {
    await tx.ordemServicoItem.update({
      where: { id: preco.id },
      data: { precoUnitario: preco.precoUnitario, valorTotal: preco.valorTotal, updatedAt: new Date() },
    });
  }
}

// Número da OS: sequência por lote e ano (começa em 10), ex.: "OS 010/BAFL/2026-L1".
// A sequência considera todos os contratos com o mesmo nº de lote, para o número nunca repetir
async function gerarNumero(
  tx: Tx,
  tenant_id: string,
  { loteNumero, ano }: { loteNumero: number | null; ano: number },
) {
  const [maximo, tenant] = await Promise.all([
    tx.ordemServico.aggregate({
      where: {
        tenant_id,
        anoNumeracao: ano,
        sequencia: { not: null },
        ...(loteNumero === null ? { lote_id: null } : { lote: { numero: loteNumero } }),
      },
      _max: { sequencia: true },
    }),
    tx.tenant.findUniqueOrThrow({ where: { id: tenant_id }, select: { apelido: true } }),
  ]);
  const sequencia = Math.max((maximo._max.sequencia ?? FIRST_SEQUENCIA - 1) + 1, FIRST_SEQUENCIA);
  const sufixoLote = loteNumero === null ? "" : `-L${loteNumero}`;
  return {
    sequencia,
    numero: `OS ${String(sequencia).padStart(3, "0")}/${tenant.apelido}/${ano}${sufixoLote}`,
  };
}

// Executado por OS, em centavos: soma das notas não canceladas lançadas em cada uma
async function sumExecutadoPorOS(ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const grouped = await prisma.invoice.groupBy({
    by: ["ordemServico_id"],
    where: { ordemServico_id: { in: ids }, status: { not: "CANCELADO" } },
    _sum: { value: true },
  });
  return new Map(grouped.map((g) => [g.ordemServico_id ?? "", g._sum.value ?? 0] as const));
}

type VinculoTotals = {
  // Chave "osId|empenhoId": notas não canceladas da OS lançadas naquele empenho (centavos)
  liquidado: Map<string, number>;
  // Por empenho: soma do destinado a OS emitidas e não canceladas (centavos); a planejada não reserva
  comprometido: Map<string, number>;
};

async function loadVinculoTotals(osIds: string[], empenhoIds: string[]): Promise<VinculoTotals> {
  if (osIds.length === 0) return { liquidado: new Map(), comprometido: new Map() };
  const [liquidado, comprometido] = await Promise.all([
    prisma.invoice.groupBy({
      by: ["ordemServico_id", "empenho_id"],
      where: { ordemServico_id: { in: osIds }, status: { not: "CANCELADO" } },
      _sum: { value: true },
    }),
    prisma.ordemServicoEmpenho.groupBy({
      by: ["empenho_id"],
      where: { empenho_id: { in: empenhoIds }, ordemServico: { status: { not: "CANCELADO" }, ...osEmitida } },
      _sum: { valor: true },
    }),
  ]);
  return {
    liquidado: new Map(liquidado.map((g) => [`${g.ordemServico_id}|${g.empenho_id}`, g._sum.value ?? 0] as const)),
    comprometido: new Map(comprometido.map((g) => [g.empenho_id, g._sum.valor ?? 0] as const)),
  };
}

function withFinanceiro(
  osId: string,
  vinculos: OrdemServicoVinculo[],
  totals: VinculoTotals,
): OrdemServicoVinculoFinanceiro[] {
  return vinculos.map((v) => ({
    ...v,
    liquidado: (totals.liquidado.get(`${osId}|${v.empenho_id}`) ?? 0) / 100,
    empenhoComprometido: (totals.comprometido.get(v.empenho_id) ?? 0) / 100,
  }));
}

// Totais de uma OS só (create/update), com a mesma regra da listagem
async function vinculosFinanceiros(osId: string, rows: VinculoRow[]): Promise<OrdemServicoVinculoFinanceiro[]> {
  const vinculos = mapVinculos(rows);
  const totals = await loadVinculoTotals([osId], vinculos.map((v) => v.empenho_id));
  return withFinanceiro(osId, vinculos, totals);
}

export class PrismaOrdemServicoRepository implements IOrdemServicoRepository {
  async create(data: OrdemServicoPersistData): Promise<OrdemServicoListItem> {
    try {
      const newOrdemServico = await prisma.$transaction(async (tx) => {
        // Serializa a reserva da sequência entre processos/instâncias serverless.
        // O próximo número exibido no formulário continua sendo apenas uma consulta.
        if (data.numeracao) {
          await tx.$queryRaw`SELECT "id" FROM "Tenant" WHERE "id" = ${data.tenant_id} FOR UPDATE`;
        }
        const numeracao = data.numeracao ? await gerarNumero(tx, data.tenant_id, data.numeracao) : null;
        const created = await tx.ordemServico.create({
          data: {
            numero: numeracao?.numero ?? data.numero,
            sequencia: numeracao?.sequencia ?? null,
            anoNumeracao: data.numeracao?.ano ?? null,
            // Valor da OS = soma dos vínculos; o primeiro empenho é o principal
            valor: data.empenhos.reduce((sum, e) => sum + e.valor, 0),
            empenho_id: data.empenhos[0]!.empenho_id,
            dataInicio: data.dataInicio,
            dataPrevisaoTermino: data.dataPrevisaoTermino,
            obra_id: data.obra_id,
            tenant_id: data.tenant_id,
            ...documentColumns(data),
            ...estimativaColumns(data),
            desconto: data.desconto ?? 0,
            ...(data.emissao
              ? { emitidaEm: data.emissao.emitidaEm, cienciaPrazoAte: data.emissao.cienciaPrazoAte }
              : data.aguardandoEmissao
                ? { aguardandoEmissao: true }
                : { cienciaDispensada: true }),
            empenhos: {
              create: data.empenhos.map((e) => ({ empenho_id: e.empenho_id, valor: e.valor })),
            },
          },
          include: LIST_ITEM_INCLUDE,
        });
        if (data.emissao) await registrarEmissao(tx, created.id, data.emissao);
        return created;
      });

      return {
        ...withContagens(fromDb(newOrdemServico)),
        empenhos: await vinculosFinanceiros(newOrdemServico.id, newOrdemServico.empenhos),
        valorExecutado: 0,
        ...(await planejamentoDe(newOrdemServico)),
      };
    } catch (error: any) {
      if (error?.code === "P2002") {
        throw new DomainError("Numero already exists");
      }
      throw new DomainError("Error creating ordem de serviço: " + error);
    }
  }

  async getProximoNumero({
    tenant_id,
    lote_id,
    ano,
  }: {
    tenant_id: string;
    lote_id: string | null;
    ano: number;
  }): Promise<string> {
    try {
      let loteNumero: number | null = null;
      if (lote_id) {
        const lote = await prisma.lote.findFirst({
          where: { id: lote_id, contrato: { tenant_id } },
          select: { numero: true },
        });
        if (!lote) throw new DomainError("Lote not found");
        loteNumero = lote.numero;
      }
      return (await gerarNumero(prisma, tenant_id, { loteNumero, ano })).numero;
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw new DomainError("Error getting next ordem de serviço number: " + error);
    }
  }

  async verifyNumero(numero: string, tenant_id: string): Promise<boolean> {
    try {
      const ordemServico = await prisma.ordemServico.findFirst({
        where: { numero: { equals: numero, mode: "insensitive" }, tenant_id },
      });
      return ordemServico !== null;
    } catch (error) {
      throw new DomainError("Error verifying numero: " + error);
    }
  }

  async list(tenant_id?: string, company_id?: string): Promise<ListOrdensServicoResponse> {
    // Escopo da organização e, para EMPRESA, só as OS de contratos da própria empresa
    const tenantFilter = {
      ...(tenant_id ? { tenant_id } : {}),
      ...(company_id ? osDaEmpresa(company_id) : {}),
    };
    try {
      const [ordensServico, total, ativas, finalizadas, canceladas, valorAgg, executadoPorOS] = await Promise.all([
        prisma.ordemServico.findMany({
          where: tenantFilter,
          orderBy: { createdAt: "desc" },
          include: LIST_ITEM_INCLUDE,
        }),
        prisma.ordemServico.count({ where: tenantFilter }),
        prisma.ordemServico.count({ where: { ...tenantFilter, status: "ATIVO" } }),
        prisma.ordemServico.count({ where: { ...tenantFilter, status: "FINALIZADO" } }),
        prisma.ordemServico.count({ where: { ...tenantFilter, status: "CANCELADO" } }),
        // Emitido: a OS planejada fica de fora
        prisma.ordemServico.aggregate({
          where: { ...tenantFilter, status: { not: "CANCELADO" }, ...osEmitida },
          _sum: { valor: true },
        }),
        // Executado vem direto das notas de cada OS (fonte da verdade)
        prisma.invoice.groupBy({
          by: ["ordemServico_id"],
          where: {
            ordemServico_id: { not: null },
            status: { not: "CANCELADO" },
            ...(tenant_id || company_id ? { ordemServico: tenantFilter } : {}),
          },
          _sum: { value: true },
        }),
      ]);

      const executadoCentavos = new Map(
        executadoPorOS.map((g) => [g.ordemServico_id, g._sum.value ?? 0] as const),
      );
      const totals = await loadVinculoTotals(
        ordensServico.map((os) => os.id),
        [...new Set(ordensServico.flatMap((os) => os.empenhos.map((v) => v.empenho.id)))],
      );
      const orcado = await orcadoPorOs(
        ordensServico.filter((os) => os.aguardandoEmissao && os._count.itens > 0).map((os) => os.id),
      );

      return {
        ordensServico: ordensServico.map((os) => ({
          ...withContagens(fromDb(os)),
          empenhos: withFinanceiro(os.id, mapVinculos(os.empenhos), totals),
          valorExecutado: (executadoCentavos.get(os.id) ?? 0) / 100,
          ...planejamento(os, orcado),
        })),
        stats: {
          total,
          ativas,
          finalizadas,
          canceladas,
          valorTotal: (valorAgg._sum.valor ?? 0) / 100,
        },
      };
    } catch (error) {
      throw new DomainError("Error listing ordens de serviço: " + error);
    }
  }

  async countActiveByTenant(): Promise<OrdemServicoActiveCountByTenant[]> {
    try {
      const grouped = await prisma.ordemServico.groupBy({
        by: ["tenant_id"],
        where: { status: "ATIVO" },
        _count: true,
      });

      return grouped.map((g) => ({ tenant_id: g.tenant_id, count: g._count }));
    } catch (error) {
      throw new DomainError("Error counting active ordens de serviço by tenant: " + error);
    }
  }

  async listOptionsForObra(tenant_id: string): Promise<OrdemServicoOption[]> {
    try {
      const ordensServico = await prisma.ordemServico.findMany({
        where: { tenant_id, status: "ATIVO", obra_id: null },
        orderBy: { numero: "asc" },
        select: {
          id: true,
          numero: true,
          valor: true,
          dataInicio: true,
          dataPrevisaoTermino: true,
          empenho: { select: EMPENHO_INFO_SELECT },
          empenhos: VINCULOS_INCLUDE,
        },
      });

      return ordensServico.map((os) => ({
        ...os,
        valor: os.valor / 100,
        empenhos: mapVinculos(os.empenhos),
      }));
    } catch (error) {
      throw new DomainError("Error listing ordem de serviço options: " + error);
    }
  }

  async findById(id: string): Promise<PersistedOrdemServico | null> {
    try {
      const ordemServico = await prisma.ordemServico.findUnique({ where: { id } });
      if (!ordemServico) return null;
      return fromDb(ordemServico);
    } catch (error) {
      throw new DomainError("Error finding ordem de serviço: " + error);
    }
  }

  async update(id: string, data: Omit<OrdemServicoPersistData, "tenant_id">): Promise<OrdemServicoListItem> {
    try {
      const updated = await prisma.$transaction(async (tx) => {
        if (data.aplicarDescontoNoOrcamento && data.desconto !== undefined) {
          await aplicarDescontoTx(tx, id, data.desconto, data.empenhos.reduce((sum, e) => sum + e.valor, 0));
        }
        const anterior = await tx.ordemServico.findUniqueOrThrow({ where: { id }, select: { obra_id: true } });
        const atuais = await tx.ordemServicoEmpenho.findMany({
          where: { ordemServico_id: id },
          orderBy: { createdAt: "asc" },
          select: { empenho_id: true },
        });
        const novosIds = new Set(data.empenhos.map((e) => e.empenho_id));

        // Sai quem não está mais na lista; os demais são criados ou têm o valor atualizado
        await tx.ordemServicoEmpenho.deleteMany({
          where: { ordemServico_id: id, empenho_id: { notIn: [...novosIds] } },
        });
        for (const vinculo of data.empenhos) {
          await tx.ordemServicoEmpenho.upsert({
            where: { ordemServico_id_empenho_id: { ordemServico_id: id, empenho_id: vinculo.empenho_id } },
            create: { ordemServico_id: id, empenho_id: vinculo.empenho_id, valor: vinculo.valor },
            update: { valor: vinculo.valor },
          });
        }

        // Principal: mantém o vínculo mais antigo que continua na OS
        const principal =
          atuais.find((a) => novosIds.has(a.empenho_id))?.empenho_id ?? data.empenhos[0]!.empenho_id;

        // OS mudou de obra: as notas dela vão junto e a execução das duas obras é recalculada
        if (anterior.obra_id !== data.obra_id) {
          await tx.invoice.updateMany({ where: { ordemServico_id: id }, data: { obra_id: data.obra_id } });
          for (const obra_id of [anterior.obra_id, data.obra_id]) {
            if (!obra_id) continue;
            const agg = await tx.invoice.aggregate({
              where: { obra_id, status: { not: "CANCELADO" } },
              _sum: { value: true },
            });
            await tx.obra.update({ where: { id: obra_id }, data: { valorExecutado: agg._sum.value ?? 0 } });
          }
        }

        const saved = await tx.ordemServico.update({
          where: { id },
          data: {
            numero: data.numero,
            valor: data.empenhos.reduce((sum, e) => sum + e.valor, 0),
            empenho_id: principal,
            dataInicio: data.dataInicio,
            dataPrevisaoTermino: data.dataPrevisaoTermino,
            obra_id: data.obra_id,
            ...documentColumns(data),
            ...estimativaColumns(data),
            ...(data.desconto !== undefined ? { desconto: data.desconto } : {}),
            // Reemissão: a ciência da versão anterior deixa de valer e o prazo recomeça
            ...(data.emissao ? colunasEmissao(data.emissao) : {}),
            updatedAt: new Date(),
          },
          include: LIST_ITEM_INCLUDE,
        });
        if (data.trocaFiscais) {
          for (const troca of data.trocaFiscais.trocas) {
            await registrarTrocaFiscalNaOs(tx, {
              tenant_id: saved.tenant_id,
              contrato_id: data.trocaFiscais.contrato_id,
              ordemServico_id: id,
              autor: data.trocaFiscais.autor,
              troca,
            });
          }
          // OS emitida sem reemissão (ex.: antiga, sem tramitação): a edição corrige os fiscais do documento
          if (!data.emissao && !saved.aguardandoEmissao) await fotografarFiscais(tx, id);
        }
        if (data.emissao) await registrarEmissao(tx, id, data.emissao);
        return saved;
        // Com o lote novo, o desconto regrava item a item do orçamento (centenas de idas ao banco):
        // o limite padrão de 5 s não basta, como no salvamento do orçamento
      }, { timeout: 30_000 });

      const executado = await sumExecutadoPorOS([id]);
      return {
        ...withContagens(fromDb(updated)),
        empenhos: await vinculosFinanceiros(id, updated.empenhos),
        valorExecutado: (executado.get(id) ?? 0) / 100,
        ...(await planejamentoDe(updated)),
      };
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw new DomainError("Error updating ordem de serviço: " + error);
    }
  }

  async findContratoByEmpenho(empenho_id: string): Promise<OrdemServicoContratoDados | null> {
    try {
      const empenho = await prisma.empenho.findUnique({
        where: { id: empenho_id },
        select: {
          contrato: {
            select: {
              id: true,
              tenant_id: true,
              lotes: { select: { id: true, numero: true, desconto: true } },
              fiscais: { select: { id: true, tipo: true, ativo: true, fiscal: { select: { ativo: true } } } },
            },
          },
        },
      });
      return empenho?.contrato ?? null;
    } catch (error) {
      throw new DomainError("Error finding contrato of empenho: " + error);
    }
  }

  async getDocumentData(id: string): Promise<OrdemServicoDocumentData | null> {
    try {
      const row = await prisma.ordemServico.findUnique({
        where: { id },
        include: {
          empenho: {
            select: {
              description: true,
              contrato: {
                select: {
                  identificador: true,
                  ePag: true,
                  etp: true,
                  termoReferencia: true,
                  dataBaseSinapi: true,
                  endereco: true,
                  bdi: true,
                  company_id: true,
                  company: { select: { name: true, cnpj: true } },
                  lotes: { orderBy: { numero: "asc" }, select: { numero: true, nome: true, desconto: true } },
                },
              },
            },
          },
          obra: {
            select: {
              nome: true,
              identificacaoPatrimonial: true,
              idPatrimonialCompleto: true,
              apelido: true,
              areaConstruida: true,
              estadoConservacao: true,
            },
          },
          lote: { select: { numero: true, nome: true, desconto: true } },
          fiscalTecnico: { select: { nome: true, ramal: true, email: true } },
          fiscalAdministrativo: { select: { nome: true, ramal: true, email: true } },
          tenant: { select: { city: true, apelido: true } },
          itens: {
            orderBy: { ordem: "asc" },
            select: {
              ordem: true,
              codigo: true,
              descricao: true,
              etapa: true,
              unidade: true,
              quantidade: true,
              quantidadeSuprimida: true,
              quantidadeAcrescida: true,
              precoUnitario: true,
              valorTotal: true,
              precoReferencia: true,
              aditivo: { select: { numero: true } },
            },
          },
          aditivos: {
            orderBy: { numero: "asc" },
            select: {
              numero: true,
              dataAssinatura: true,
              documento: true,
              prazoAcrescidoDias: true,
              valorAcrescido: true,
              valorSuprimido: true,
            },
          },
        },
      });
      if (!row) return null;

      const {
        empenho,
        obra,
        lote,
        fiscalTecnico,
        fiscalAdministrativo,
        tenant,
        itens,
        aditivos,
        regraDesconto,
        ...ordemServico
      } = row;
      const fiscaisEmissao = parseFiscaisEmissao(row.fiscaisEmissao);
      return {
        ordemServico: fromDb(ordemServico),
        temOrcamento: itens.length > 0,
        itens: itens.map(({ aditivo, ...item }) => ({ ...itemComQtd(item), incluidoPorAditivo: aditivo?.numero ?? null })),
        aditivos,
        regraDesconto,
        empenhoDescricao: empenho.description,
        contrato: empenho.contrato,
        obra,
        lote,
        fiscalTecnico: fiscaisEmissao ? fiscaisEmissao.tecnico : fiscalTecnico,
        fiscalAdministrativo: fiscaisEmissao ? fiscaisEmissao.administrativo : fiscalAdministrativo,
        tenant,
      };
    } catch (error) {
      throw new DomainError("Error getting ordem de serviço document data: " + error);
    }
  }

  async getValorOrcamento(id: string): Promise<number | null> {
    try {
      const itens = await prisma.ordemServicoItem.findMany({
        where: { ordemServico_id: id },
        select: { quantidade: true, quantidadeSuprimida: true, quantidadeAcrescida: true, precoUnitario: true, valorTotal: true },
      });
      return itens.length === 0 ? null : itens.reduce((acc, item) => acc + valorOrcadoItem(itemComQtd(item)), 0);
    } catch (error) {
      throw new DomainError("Error loading the budget of the ordem de serviço: " + error);
    }
  }

  async getOrcamento(id: string): Promise<OrdemServicoOrcamento | null> {
    try {
      const os = await prisma.ordemServico.findUnique({
        where: { id },
        select: {
          precoBase: true,
          regraDesconto: true,
          itens: { select: ORCAMENTO_ITEM_SELECT },
          _count: { select: { medicoes: { where: { status: "FECHADA" } } } },
        },
      });
      if (!os || os.itens.length === 0) return null;
      return {
        precoBase: os.precoBase,
        regraDesconto: os.regraDesconto,
        itens: os.itens.map(itemComQtd),
        temMedicaoFechada: os._count.medicoes > 0,
      };
    } catch (error) {
      throw new DomainError("Error loading the budget of the ordem de serviço: " + error);
    }
  }

  async emitir(id: string, emissao: OrdemServicoEmissao): Promise<void> {
    try {
      await prisma.$transaction(async (tx) => {
        await conferirSaldoNaEmissao(tx, id);
        // Só a que ainda aguarda: duas emissões ao mesmo tempo não gravam dois eventos
        const { count } = await tx.ordemServico.updateMany({
          where: { id, aguardandoEmissao: true },
          data: { ...colunasEmissao(emissao), updatedAt: new Date() },
        });
        if (count === 0) throw new DomainError("This ordem de serviço was already emitted");
        await registrarEmissao(tx, id, emissao);
      });
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw new DomainError("Error emitting ordem de serviço: " + error);
    }
  }

  async listVinculos(id: string): Promise<OrdemServicoVinculo[]> {
    try {
      const rows = await prisma.ordemServicoEmpenho.findMany({
        where: { ordemServico_id: id },
        ...VINCULOS_INCLUDE,
      });
      return mapVinculos(rows);
    } catch (error) {
      throw new DomainError("Error listing ordem de serviço empenhos: " + error);
    }
  }

  async hasInvoicesForEmpenho(id: string, empenho_id: string): Promise<boolean> {
    try {
      const invoice = await prisma.invoice.findFirst({
        where: { empenho_id, ordemServico_id: id },
        select: { id: true },
      });
      return invoice !== null;
    } catch (error) {
      throw new DomainError("Error checking ordem de serviço invoices: " + error);
    }
  }

  async hasInvoices(id: string): Promise<boolean> {
    try {
      const invoice = await prisma.invoice.findFirst({ where: { ordemServico_id: id }, select: { id: true } });
      return invoice !== null;
    } catch (error) {
      throw new DomainError("Error checking ordem de serviço invoices: " + error);
    }
  }

  async updateStatus(id: string, status: OrdemServicoStatusValue): Promise<PersistedOrdemServico> {
    try {
      const updated = await prisma.ordemServico.update({
        where: { id },
        data: { status, updatedAt: new Date() },
      });

      return fromDb(updated);
    } catch (error) {
      throw new DomainError("Error updating ordem de serviço status: " + error);
    }
  }

  async hasObraVinculada(id: string): Promise<boolean> {
    try {
      const ordemServico = await prisma.ordemServico.findUnique({ where: { id }, select: { obra_id: true } });
      return Boolean(ordemServico?.obra_id);
    } catch (error) {
      throw new DomainError("Error checking ordem de serviço vínculo: " + error);
    }
  }

  async unlinkObra(id: string): Promise<void> {
    try {
      await prisma.ordemServico.update({ where: { id }, data: { obra_id: null, updatedAt: new Date() } });
    } catch (error: any) {
      if (error.code === "P2025") {
        throw new DomainError("OrdemServico not found");
      }
      throw new DomainError("Error unlinking obra from ordem de serviço: " + error);
    }
  }

  async delete(id: string): Promise<void> {
    const hasObra = await this.hasObraVinculada(id);
    if (hasObra) {
      throw new DomainError(
        "Não é possível excluir a ordem de serviço: existe uma obra vinculada a ela.",
      );
    }

    try {
      await prisma.ordemServico.delete({ where: { id } });
    } catch (error: any) {
      if (error.code === "P2025") {
        throw new DomainError("OrdemServico not found");
      }
      if (error.code === "P2003") {
        throw new DomainError(
          "Não é possível excluir a ordem de serviço: existem registros vinculados a ela.",
        );
      }
      throw new DomainError("Error deleting ordem de serviço: " + error);
    }
  }
}
