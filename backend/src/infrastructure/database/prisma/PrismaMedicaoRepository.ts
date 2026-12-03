import { DomainError } from "../../../domain/errors/DomainError.js";
import { randomUUID } from "node:crypto";
import {
  totaisOrcamento,
  validateMedicaoNoEmpenhado,
  validateMedicaoQuantidades,
  validateOrcamentoChange,
  type EscopoOrcamento,
  type ItemAditivoInfo,
  type OrcamentoItemInput,
  type PrecoBase,
  type RegraDesconto,
} from "../../../domain/medicao/medicao-calc.js";
import {
  ADITIVO_LINHA_TIPOS,
  aplicarAditivo,
  comAcrescimos,
  reverterAditivo,
  validateAditivoContraMedido,
  validateAditivoItens,
  validateEdicaoAditivos,
  valoresDoAditivo,
  type AditivoItensInput,
  type AditivoLinhaTipo,
} from "../../../domain/medicao/aditivo.js";
import { itemComQtd, medicaoComQtd } from "./quantidade-db.js";
import { somarQuantidades } from "../../../domain/medicao/medicao-resumo.js";
import {
  buildPlanilhaMedicao,
  calcularPlanilhaMedicao,
  parsePlanilhaMedicao,
  type ItemPlanilhaCompleto,
} from "../../../domain/medicao/planilha-medicao.js";
import type {
  AditivoDadosInput,
  AditivoEfeitosOs,
  AditivoRegistro,
  IMedicaoRepository,
  MedicaoAutor,
  MedicaoDadosInput,
  MedicaoDocumentData,
  MedicaoOsContext,
  MedicaoResumo,
  NotaFiscalDaMedicao,
  PainelOsRow,
  PlanilhaOs,
  RelatorioPlanilhaData,
} from "../../../domain/repositories/IMedicaoRepository.js";
import { Prisma } from "../../../generated/prisma/client.js";
import type { TransactionClient } from "../../../generated/prisma/internal/prismaNamespace.js";
import { colunasEmissao, registrarEmissao } from "./tramitacao-tx.js";
import type { OrdemServicoEmissao } from "../../../domain/repositories/IOrdemServicoRepository.js";
import { prisma } from "../../prisma/prisma.js";
import { osDaEmpresa } from "./os-escopo.js";

const ITEM_SELECT = {
  id: true,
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
  aditivoLinhas: { select: { tipo: true, quantidade: true } },
} as const;

type ItemRow = {
  quantidade: bigint;
  quantidadeSuprimida: bigint;
  quantidadeAcrescida: bigint;
  aditivo: { numero: number } | null;
  aditivoLinhas: { tipo: AditivoLinhaTipo; quantidade: bigint }[];
};

// Item gravado → item da planilha: quantidades em number e o que os aditivos fizeram nele
function itemDaPlanilha<T extends ItemRow>(row: T) {
  const { aditivo, aditivoLinhas, ...item } = row;
  const base = itemComQtd(item);
  if (!aditivo && aditivoLinhas.length === 0) return base;
  const info: ItemAditivoInfo = {
    incluidoPor: aditivo?.numero ?? null,
    suprimido: aditivoLinhas.filter((l) => l.tipo === "SUPRESSAO").reduce((acc, l) => acc + Number(l.quantidade), 0),
    temLinhas: aditivoLinhas.length > 0,
  };
  return { ...base, aditivo: info };
}

const ADITIVO_SELECT = {
  id: true,
  numero: true,
  dataAssinatura: true,
  documento: true,
  observacao: true,
  prazoAcrescidoDias: true,
  valorAcrescido: true,
  valorSuprimido: true,
  vinculosAntes: true,
  autorNome: true,
  createdAt: true,
  linhas: { select: { item_id: true, tipo: true, quantidade: true } },
} as const;

function parseVinculos(json: unknown): { empenho_id: string; valor: number }[] | null {
  if (!Array.isArray(json)) return null;
  const vinculos = json.flatMap((v) => {
    const item = (v ?? {}) as Record<string, unknown>;
    return typeof item.empenho_id === "string" && typeof item.valor === "number"
      ? [{ empenho_id: item.empenho_id, valor: item.valor }]
      : [];
  });
  return vinculos.length === json.length ? vinculos : null;
}

const MEDICAO_SELECT = {
  id: true,
  ordemServico_id: true,
  numero: true,
  status: true,
  periodoInicio: true,
  periodoFim: true,
  observacao: true,
  createdAt: true,
  criadoPorNome: true,
  fechadaEm: true,
  fechadaPorNome: true,
  reabertaEm: true,
  reabertaPorNome: true,
  itens: { select: { item_id: true, quantidade: true } },
} as const;

// DomainError lançado dentro da transação segue como está; o resto vira DomainError com contexto
function rethrow(error: unknown, contexto: string): never {
  if (error instanceof DomainError) throw error;
  if ((error as { code?: string } | null)?.code === "P2002") {
    throw new DomainError("There is already a draft medição for this ordem de serviço");
  }
  throw new DomainError(`${contexto}: ${error}`);
}

// Trava a OS até o fim da transação: as escritas de orçamento e medição da mesma OS ficam em fila
async function travarOs(tx: TransactionClient, ordemServico_id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "OrdemServico" WHERE "id" = ${ordemServico_id} FOR UPDATE`;
  if (rows.length === 0) throw new DomainError("OrdemServico not found");
}

async function loadPlanilha(tx: TransactionClient | typeof prisma, ordemServico_id: string): Promise<PlanilhaOs> {
  const [itens, medicoes] = await Promise.all([
    tx.ordemServicoItem.findMany({ where: { ordemServico_id }, orderBy: { ordem: "asc" }, select: ITEM_SELECT }),
    tx.medicao.findMany({ where: { ordemServico_id }, orderBy: { numero: "asc" }, select: MEDICAO_SELECT }),
  ]);
  return { itens: itens.map(itemDaPlanilha), medicoes: medicoes.map(medicaoComQtd) };
}

function somaRascunho(medicoes: MedicaoResumo[]): Map<string, number> {
  return somarQuantidades(medicoes.filter((m) => m.status === "RASCUNHO"));
}

/**
 * Grava nos itens existentes o que o aditivo mudou (acréscimo, supressão e o total ajustado que a
 * supressão derruba); os demais campos do item não mudam por aditivo.
 */
async function gravarMudancasDoAditivo(
  tx: TransactionClient,
  atuais: PlanilhaOs["itens"],
  novos: OrcamentoItemInput[],
  now: Date,
) {
  const porId = new Map(atuais.map((i) => [i.id, i]));
  for (const novo of novos) {
    const atual = novo.id ? porId.get(novo.id) : undefined;
    if (!atual) continue;
    const data = {
      quantidadeAcrescida: novo.quantidadeAcrescida ?? 0,
      quantidadeSuprimida: novo.quantidadeSuprimida,
      valorTotal: novo.valorTotal,
    };
    if (
      data.quantidadeAcrescida !== (atual.quantidadeAcrescida ?? 0) ||
      data.quantidadeSuprimida !== (atual.quantidadeSuprimida ?? 0) ||
      data.valorTotal !== atual.valorTotal
    ) {
      await tx.ordemServicoItem.update({ where: { id: atual.id }, data: { ...data, updatedAt: now } });
    }
  }
}

/** Valor, empenhos, prazo e reemissão da OS depois do aditivo (registrar ou excluir). */
async function gravarEfeitosNaOs(
  tx: TransactionClient,
  ordemServico_id: string,
  novos: OrcamentoItemInput[],
  efeitos: AditivoEfeitosOs,
  now: Date,
) {
  // O orçamento pode ter mudado entre a leitura do caso de uso e a transação
  const { valorOs } = totaisOrcamento({ itens: novos, precoBase: "COM_BDI", desconto: efeitos.desconto, regra: efeitos.regra });
  if (valorOs !== efeitos.valorOrcado) {
    throw new DomainError("The budget changed in the meantime; reload the page and try again");
  }
  for (const vinculo of efeitos.empenhos) {
    await tx.ordemServicoEmpenho.update({
      where: { ordemServico_id_empenho_id: { ordemServico_id, empenho_id: vinculo.empenho_id } },
      data: { valor: vinculo.valor },
    });
  }
  await tx.ordemServico.update({
    where: { id: ordemServico_id },
    data: {
      totalComBdi: efeitos.totalComBdi,
      valor: efeitos.empenhos.reduce((acc, v) => acc + v.valor, 0),
      ...(efeitos.prazo ? efeitos.prazo : {}),
      ...(efeitos.emissao ? colunasEmissao(efeitos.emissao) : {}),
      updatedAt: now,
    },
  });
  if (efeitos.emissao) await registrarEmissao(tx, ordemServico_id, efeitos.emissao);
}

/** Soma por item das medições fechadas, opcionalmente só as de número menor que `antesDe`. */
function somaFechadas(medicoes: MedicaoResumo[], antesDe = Infinity): Map<string, number> {
  return somarQuantidades(medicoes.filter((m) => m.status === "FECHADA" && m.numero < antesDe));
}

async function loadMedicaoNaTransacao(tx: TransactionClient, medicao_id: string) {
  const medicao = await tx.medicao.findUnique({ where: { id: medicao_id }, select: { ordemServico_id: true } });
  if (!medicao) throw new DomainError("Medição not found");
  await travarOs(tx, medicao.ordemServico_id);
  const planilha = await loadPlanilha(tx, medicao.ordemServico_id);
  const atual = planilha.medicoes.find((m) => m.id === medicao_id);
  if (!atual) throw new DomainError("Medição not found");
  return { planilha, atual };
}

function assertRascunho(medicao: MedicaoResumo) {
  if (medicao.status !== "RASCUNHO") throw new DomainError("Only a draft medição can be changed");
}

// Reabrir e excluir uma fechada: só a última da OS e sem rascunho aberto (as seguintes nunca mudam)
function assertUltimaFechada(planilha: PlanilhaOs, medicao: MedicaoResumo, acao: "reopened" | "deleted") {
  if (medicao.status !== "FECHADA") throw new DomainError(`Only a closed medição can be ${acao}`);
  if (planilha.medicoes.some((m) => m.status === "RASCUNHO")) {
    throw new DomainError(`Finish or delete the draft medição before this one can be ${acao}`);
  }
  if (planilha.medicoes.at(-1)?.id !== medicao.id) {
    throw new DomainError(`Only the last closed medição can be ${acao}`);
  }
}

// A medição paga por uma nota fiscal não cancelada fica como está: reabrir ou excluir mudaria o que a nota cobrou
async function assertSemNotaFiscal(tx: TransactionClient, medicao_id: string, acao: "reopened" | "deleted") {
  const nota = await tx.invoice.findFirst({
    where: { medicao_id, status: { not: "CANCELADO" } },
    select: { numero: true },
  });
  if (nota) throw new DomainError(`This medição is paid by invoice ${nota.numero} and cannot be ${acao}`);
}

function validarDados(planilha: PlanilhaOs, dados: MedicaoDadosInput) {
  validateMedicaoQuantidades({
    itens: planilha.itens,
    medidoFechado: somaFechadas(planilha.medicoes),
    linhas: dados.linhas,
  });
}

function medicaoData(dados: MedicaoDadosInput) {
  return { periodoInicio: dados.periodoInicio, periodoFim: dados.periodoFim, observacao: dados.observacao };
}

export class PrismaMedicaoRepository implements IMedicaoRepository {
  async findOsContext(ordemServico_id: string): Promise<MedicaoOsContext | null> {
    try {
      const row = await prisma.ordemServico.findUnique({
        where: { id: ordemServico_id },
        select: {
          id: true,
          numero: true,
          tenant_id: true,
          status: true,
          empenho_id: true,
          totalComBdi: true,
          valor: true,
          desconto: true,
          precoBase: true,
          regraDesconto: true,
          escopoOrcamento: true,
          lote_id: true,
          aguardandoEmissao: true,
          emitidaEm: true,
          cienciaPrazoAte: true,
          cienciaDispensada: true,
          dataInicio: true,
          dataPrevisaoTermino: true,
          prazoDias: true,
          obra: { select: { id: true, nome: true } },
          empenhos: {
            orderBy: { createdAt: "asc" },
            select: { empenho_id: true, valor: true, empenho: { select: { numero: true } } },
          },
          empenho: {
            select: {
              description: true,
              contrato: {
                select: {
                  id: true,
                  identificador: true,
                  cor: true,
                  valor: true,
                  company_id: true,
                  company: { select: { id: true, name: true } },
                  _count: { select: { lotes: true } },
                },
              },
            },
          },
        },
      });
      if (!row) return null;
      const { empenho, empenhos, lote_id, ...os } = row;
      const { company, company_id, _count, ...contrato } = empenho.contrato;
      // Principal primeiro: é por ele que se chega ao contrato
      const vinculos = empenhos
        .map((v) => ({ empenho_id: v.empenho_id, numero: v.empenho.numero, valor: v.valor }))
        .sort((a, b) => Number(b.empenho_id === os.empenho_id) - Number(a.empenho_id === os.empenho_id));
      return {
        ...os,
        semLote: lote_id === null && _count.lotes > 0,
        company_id,
        empenhos: vinculos,
        descricaoEmpenho: empenho.description,
        contrato,
        empresa: company,
      };
    } catch (error) {
      rethrow(error, "Error finding ordem de serviço");
    }
  }

  async findOrdemServicoIdDaMedicao(medicao_id: string): Promise<string | null> {
    try {
      const row = await prisma.medicao.findUnique({ where: { id: medicao_id }, select: { ordemServico_id: true } });
      return row?.ordemServico_id ?? null;
    } catch (error) {
      rethrow(error, "Error finding medição");
    }
  }

  async getPlanilha(ordemServico_id: string): Promise<PlanilhaOs> {
    try {
      return await loadPlanilha(prisma, ordemServico_id);
    } catch (error) {
      rethrow(error, "Error loading the budget");
    }
  }

  async getPlanilhas(ordemServico_ids: string[]): Promise<Map<string, PlanilhaOs>> {
    try {
      const planilhas = new Map<string, PlanilhaOs>(ordemServico_ids.map((id) => [id, { itens: [], medicoes: [] }]));
      if (ordemServico_ids.length === 0) return planilhas;
      const where = { ordemServico_id: { in: ordemServico_ids } };
      const [itens, medicoes] = await Promise.all([
        prisma.ordemServicoItem.findMany({
          where,
          orderBy: { ordem: "asc" },
          select: { ...ITEM_SELECT, ordemServico_id: true },
        }),
        prisma.medicao.findMany({ where, orderBy: { numero: "asc" }, select: MEDICAO_SELECT }),
      ]);
      for (const { ordemServico_id, ...item } of itens) planilhas.get(ordemServico_id)?.itens.push(itemDaPlanilha(item));
      for (const medicao of medicoes) planilhas.get(medicao.ordemServico_id)?.medicoes.push(medicaoComQtd(medicao));
      return planilhas;
    } catch (error) {
      rethrow(error, "Error loading the budgets");
    }
  }

  async listOsDoPainel({
    tenant_id,
    company_id,
  }: {
    tenant_id: string | undefined;
    company_id: string | undefined;
  }): Promise<PainelOsRow[]> {
    try {
      const rows = await prisma.ordemServico.findMany({
        // Empresa: pelo empenho principal, o mesmo critério da lista de OS e do acesso à planilha
        where: {
          ...(tenant_id ? { tenant_id } : {}),
          ...(company_id ? osDaEmpresa(company_id) : {}),
        },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          numero: true,
          tenant_id: true,
          status: true,
          dataInicio: true,
          dataPrevisaoTermino: true,
          valor: true,
          escopoOrcamento: true,
          aguardandoEmissao: true,
          estimativaComBdi: true,
          desconto: true,
          lote_id: true,
          obra: { select: { id: true, nome: true } },
          empenhos: { orderBy: { createdAt: "asc" }, select: { empenho: { select: { id: true, numero: true } } } },
          empenho: {
            select: {
              description: true,
              contrato: {
                select: {
                  id: true,
                  identificador: true,
                  cor: true,
                  company: { select: { id: true, name: true } },
                  _count: { select: { lotes: true } },
                },
              },
            },
          },
        },
      });
      return rows.map(({ empenho, empenhos, lote_id, ...os }) => ({
        ...os,
        semLote: lote_id === null && empenho.contrato._count.lotes > 0,
        descricaoEmpenho: empenho.description,
        contrato: {
          id: empenho.contrato.id,
          identificador: empenho.contrato.identificador,
          cor: empenho.contrato.cor,
        },
        empresa: empenho.contrato.company,
        empenhos: empenhos.map((v) => v.empenho),
      }));
    } catch (error) {
      rethrow(error, "Error listing ordens de serviço for medições");
    }
  }

  async findNotasFiscais(medicao_ids: string[]): Promise<Map<string, NotaFiscalDaMedicao>> {
    if (medicao_ids.length === 0) return new Map();
    try {
      const notas = await prisma.invoice.findMany({
        where: { medicao_id: { in: medicao_ids }, status: { not: "CANCELADO" } },
        select: { id: true, numero: true, medicao_id: true },
      });
      return new Map(notas.map((n) => [n.medicao_id!, { id: n.id, numero: n.numero }]));
    } catch (error) {
      rethrow(error, "Error finding invoices of medições");
    }
  }

  async hasMedicaoFechada(ordemServico_id: string): Promise<boolean> {
    try {
      return (await prisma.medicao.count({ where: { ordemServico_id, status: "FECHADA" } })) > 0;
    } catch (error) {
      rethrow(error, "Error checking medições");
    }
  }

  async saveOrcamento({
    ordemServico_id,
    precoBase,
    regraDesconto,
    escopoOrcamento,
    itens,
    totalComBdi,
    empenhos,
    emissao,
  }: {
    ordemServico_id: string;
    precoBase: PrecoBase;
    regraDesconto: RegraDesconto;
    escopoOrcamento: EscopoOrcamento;
    itens: OrcamentoItemInput[];
    totalComBdi: number;
    empenhos: { empenho_id: string; valor: number }[];
    emissao: OrdemServicoEmissao | null;
  }) {
    try {
      await prisma.$transaction(async (tx) => {
        await travarOs(tx, ordemServico_id);
        const planilha = await loadPlanilha(tx, ordemServico_id);
        // Acréscimos sempre os gravados (o editor não os muda) e o que os aditivos fizeram fica
        const novosItens = comAcrescimos(planilha.itens, itens);
        validateEdicaoAditivos({ atuais: planilha.itens, novos: novosItens });
        validateOrcamentoChange({
          atuais: planilha.itens,
          novos: novosItens,
          medidoFechado: somaFechadas(planilha.medicoes),
          rascunho: somaRascunho(planilha.medicoes),
        });

        // Itens que saem levam as linhas do rascunho em cascata (os de medição fechada já foram barrados)
        const mantidos = new Set(itens.flatMap((i) => (i.id ? [i.id] : [])));
        const removidos = planilha.itens.filter((i) => !mantidos.has(i.id)).map((i) => i.id);
        if (removidos.length > 0) {
          await tx.ordemServicoItem.deleteMany({ where: { id: { in: removidos } } });
        }

        // Uma ida ao banco por item estourava o tempo da transação em planilhas grandes (banco remoto):
        // os novos entram num createMany só e os existentes só são gravados se algo mudou
        const atuais = new Map(planilha.itens.map((i) => [i.id, i]));
        const now = new Date();
        const novos = [];
        const alterados = [];
        for (const [index, item] of itens.entries()) {
          const data = {
            ordem: index + 1,
            codigo: item.codigo,
            descricao: item.descricao,
            etapa: item.etapa,
            unidade: item.unidade,
            quantidade: item.quantidade,
            quantidadeSuprimida: item.quantidadeSuprimida,
            precoUnitario: item.precoUnitario,
            valorTotal: item.valorTotal,
            precoReferencia: item.precoReferencia,
          };
          if (!item.id) {
            novos.push({ ...data, ordemServico_id });
            continue;
          }
          const atual = atuais.get(item.id);
          const mudou =
            !atual ||
            (Object.keys(data) as (keyof typeof data)[]).some((campo) => atual[campo] !== data[campo]);
          if (mudou) alterados.push({ id: item.id, data });
        }

        for (const { id, data } of alterados) {
          await tx.ordemServicoItem.update({ where: { id }, data: { ...data, updatedAt: now } });
        }
        if (novos.length > 0) {
          await tx.ordemServicoItem.createMany({ data: novos });
        }

        // Cada empenho recebe o que lhe cabe e a OS soma os vínculos: o orçamento no escopo da OS, o
        // empenhado no do contrato
        for (const vinculo of empenhos) {
          await tx.ordemServicoEmpenho.update({
            where: { ordemServico_id_empenho_id: { ordemServico_id, empenho_id: vinculo.empenho_id } },
            data: { valor: vinculo.valor },
          });
        }
        await tx.ordemServico.update({
          where: { id: ordemServico_id },
          data: {
            precoBase,
            regraDesconto,
            escopoOrcamento,
            totalComBdi,
            valor: empenhos.reduce((acc, v) => acc + v.valor, 0),
            ...(emissao ? colunasEmissao(emissao) : {}),
            updatedAt: now,
          },
        });
        if (emissao) await registrarEmissao(tx, ordemServico_id, emissao);
      }, { timeout: 30_000 });
    } catch (error) {
      rethrow(error, "Error saving the budget");
    }
  }

  async listAditivos(ordemServico_id: string): Promise<AditivoRegistro[]> {
    try {
      const rows = await prisma.ordemServicoAditivo.findMany({
        where: { ordemServico_id },
        orderBy: { numero: "asc" },
        select: ADITIVO_SELECT,
      });
      return rows.map(({ linhas, vinculosAntes, ...aditivo }) => ({
        ...aditivo,
        vinculosAntes: parseVinculos(vinculosAntes),
        linhas: linhas.map((l) => ({ item_id: l.item_id, tipo: l.tipo, quantidade: Number(l.quantidade) })),
      }));
    } catch (error) {
      rethrow(error, "Error listing aditivos");
    }
  }

  async registrarAditivo({
    ordemServico_id,
    dados,
    itens,
    vinculosAntes,
    efeitos,
    autor,
  }: {
    ordemServico_id: string;
    dados: AditivoDadosInput;
    itens: AditivoItensInput;
    vinculosAntes: { empenho_id: string; valor: number }[];
    efeitos: AditivoEfeitosOs;
    autor: MedicaoAutor;
  }): Promise<number> {
    try {
      return await prisma.$transaction(
        async (tx) => {
          await travarOs(tx, ordemServico_id);
          const planilha = await loadPlanilha(tx, ordemServico_id);
          validateAditivoItens({ itens: planilha.itens, aditivo: itens, prazoAcrescidoDias: dados.prazoAcrescidoDias });
          const aplicado = aplicarAditivo({ itens: planilha.itens, aditivo: itens, desconto: efeitos.desconto, regra: efeitos.regra });
          validateAditivoContraMedido({
            atuais: planilha.itens,
            aplicado,
            medidoFechado: somaFechadas(planilha.medicoes),
            rascunho: somaRascunho(planilha.medicoes),
          });

          const ultimo = await tx.ordemServicoAditivo.aggregate({ where: { ordemServico_id }, _max: { numero: true } });
          const numero = (ultimo._max.numero ?? 0) + 1;
          const aditivo_id = randomUUID();
          const now = new Date();
          await tx.ordemServicoAditivo.create({
            data: {
              id: aditivo_id,
              ordemServico_id,
              numero,
              dataAssinatura: dados.dataAssinatura,
              documento: dados.documento,
              observacao: dados.observacao,
              prazoAcrescidoDias: dados.prazoAcrescidoDias,
              ...valoresDoAditivo({ antes: planilha.itens, depois: aplicado.itens, linhas: aplicado.linhas }),
              vinculosAntes,
              autor_id: autor.id,
              autorNome: autor.nome,
            },
          });

          await gravarMudancasDoAditivo(tx, planilha.itens, aplicado.itens, now);
          const atuais = new Set(planilha.itens.map((i) => i.id));
          const incluidos = aplicado.itens.filter((i) => i.id && !atuais.has(i.id));
          if (incluidos.length > 0) {
            await tx.ordemServicoItem.createMany({
              data: incluidos.map((item, index) => ({
                id: item.id!,
                ordem: planilha.itens.length + index + 1,
                codigo: item.codigo,
                descricao: item.descricao,
                etapa: item.etapa,
                unidade: item.unidade,
                quantidade: item.quantidade,
                quantidadeSuprimida: 0,
                quantidadeAcrescida: 0,
                precoUnitario: item.precoUnitario,
                valorTotal: item.valorTotal,
                precoReferencia: item.precoReferencia,
                aditivo_id,
                ordemServico_id,
              })),
            });
          }
          if (aplicado.linhas.length > 0) {
            await tx.ordemServicoAditivoItem.createMany({
              data: aplicado.linhas.map((l) => ({ aditivo_id, item_id: l.item_id, tipo: l.tipo, quantidade: l.quantidade })),
            });
          }
          await gravarEfeitosNaOs(tx, ordemServico_id, aplicado.itens, efeitos, now);
          return numero;
        },
        { timeout: 30_000 },
      );
    } catch (error) {
      rethrow(error, "Error registering the aditivo");
    }
  }

  async excluirAditivo({
    ordemServico_id,
    aditivo_id,
    efeitos,
  }: {
    ordemServico_id: string;
    aditivo_id: string;
    efeitos: AditivoEfeitosOs;
  }): Promise<void> {
    try {
      await prisma.$transaction(
        async (tx) => {
          await travarOs(tx, ordemServico_id);
          const aditivos = await tx.ordemServicoAditivo.findMany({
            where: { ordemServico_id },
            orderBy: { numero: "asc" },
            select: { id: true, linhas: { select: { item_id: true, tipo: true, quantidade: true } } },
          });
          const ultimo = aditivos.at(-1);
          if (!ultimo || ultimo.id !== aditivo_id) throw new DomainError("Only the last aditivo can be deleted");
          const linhas = ultimo.linhas
            .filter((l) => ADITIVO_LINHA_TIPOS.includes(l.tipo))
            .map((l) => ({ item_id: l.item_id, tipo: l.tipo, quantidade: Number(l.quantidade) }));

          const planilha = await loadPlanilha(tx, ordemServico_id);
          const revertidos = reverterAditivo({ itens: planilha.itens, linhas, desconto: efeitos.desconto, regra: efeitos.regra });
          validateOrcamentoChange({
            atuais: planilha.itens,
            novos: revertidos,
            medidoFechado: somaFechadas(planilha.medicoes),
          });

          const now = new Date();
          await gravarMudancasDoAditivo(tx, planilha.itens, revertidos, now);
          // Os itens incluídos saem com o aditivo (as linhas de rascunho deles vão junto)
          await tx.ordemServicoItem.deleteMany({ where: { aditivo_id } });
          await tx.ordemServicoAditivo.delete({ where: { id: aditivo_id } });
          // Mantém a numeração da planilha seguida depois de tirar os incluídos
          const restantes = await tx.ordemServicoItem.findMany({
            where: { ordemServico_id },
            orderBy: { ordem: "asc" },
            select: { id: true, ordem: true },
          });
          for (const [index, item] of restantes.entries()) {
            if (item.ordem !== index + 1) {
              await tx.ordemServicoItem.update({ where: { id: item.id }, data: { ordem: index + 1 } });
            }
          }
          await gravarEfeitosNaOs(tx, ordemServico_id, revertidos, efeitos, now);
        },
        { timeout: 30_000 },
      );
    } catch (error) {
      rethrow(error, "Error deleting the aditivo");
    }
  }

  async createMedicao({
    ordemServico_id,
    dados,
    autor,
  }: {
    ordemServico_id: string;
    dados: MedicaoDadosInput;
    autor: MedicaoAutor;
  }): Promise<string> {
    try {
      return await prisma.$transaction(async (tx) => {
        await travarOs(tx, ordemServico_id);
        const planilha = await loadPlanilha(tx, ordemServico_id);
        if (planilha.itens.length === 0) throw new DomainError("This ordem de serviço has no budget yet");
        if (planilha.medicoes.some((m) => m.status === "RASCUNHO")) {
          throw new DomainError("There is already a draft medição for this ordem de serviço");
        }
        validarDados(planilha, dados);

        const numero = (planilha.medicoes.at(-1)?.numero ?? 0) + 1;
        const created = await tx.medicao.create({
          data: {
            ...medicaoData(dados),
            numero,
            ordemServico_id,
            criadoPor_id: autor.id,
            criadoPorNome: autor.nome,
            itens: { create: dados.linhas.map((l) => ({ item_id: l.item_id, quantidade: l.quantidade })) },
          },
          select: { id: true },
        });
        return created.id;
      });
    } catch (error) {
      rethrow(error, "Error creating medição");
    }
  }

  async updateMedicao({ medicao_id, dados }: { medicao_id: string; dados: MedicaoDadosInput }) {
    try {
      await prisma.$transaction(async (tx) => {
        const { planilha, atual } = await loadMedicaoNaTransacao(tx, medicao_id);
        assertRascunho(atual);
        validarDados(planilha, dados);

        await tx.medicaoItem.deleteMany({ where: { medicao_id } });
        await tx.medicao.update({
          where: { id: medicao_id },
          data: {
            ...medicaoData(dados),
            updatedAt: new Date(),
            itens: { create: dados.linhas.map((l) => ({ item_id: l.item_id, quantidade: l.quantidade })) },
          },
        });
      });
    } catch (error) {
      rethrow(error, "Error updating medição");
    }
  }

  async deleteMedicao(medicao_id: string) {
    try {
      await prisma.$transaction(async (tx) => {
        const { planilha, atual } = await loadMedicaoNaTransacao(tx, medicao_id);
        if (atual.status === "FECHADA") {
          assertUltimaFechada(planilha, atual, "deleted");
          await assertSemNotaFiscal(tx, medicao_id, "deleted");
          // O gatilho do banco barra excluir a fechada, mas aceita a volta para rascunho
          await tx.medicao.update({
            where: { id: medicao_id },
            data: {
              status: "RASCUNHO",
              fechadaEm: null,
              fechadaPor_id: null,
              fechadaPorNome: null,
              planilhaFechamento: Prisma.DbNull,
            },
          });
        }
        // As quantidades saem com as linhas (cascata) e voltam ao saldo do orçamento
        await tx.medicao.delete({ where: { id: medicao_id } });
      });
    } catch (error) {
      rethrow(error, "Error deleting medição");
    }
  }

  async fecharMedicao({ medicao_id, autor, now }: { medicao_id: string; autor: MedicaoAutor; now: Date }) {
    try {
      await prisma.$transaction(async (tx) => {
        const { planilha, atual } = await loadMedicaoNaTransacao(tx, medicao_id);
        assertRascunho(atual);
        if (atual.itens.length === 0) throw new DomainError("The medição has no measured quantity");
        // O orçamento pode ter mudado depois que o rascunho foi lançado
        validateMedicaoQuantidades({
          itens: planilha.itens,
          medidoFechado: somaFechadas(planilha.medicoes),
          linhas: atual.itens,
        });

        const os = await tx.ordemServico.findUniqueOrThrow({
          where: { id: atual.ordemServico_id },
          select: {
            valor: true,
            escopoOrcamento: true,
            fiscalTecnico: { select: { nome: true } },
            fiscalAdministrativo: { select: { nome: true } },
          },
        });
        const snapshot = buildPlanilhaMedicao({
          itens: planilha.itens,
          anterior: somaFechadas(planilha.medicoes),
          esta: new Map(atual.itens.map((l) => [l.item_id, l.quantidade])),
          fiscais: {
            tecnico: os.fiscalTecnico?.nome ?? null,
            administrativo: os.fiscalAdministrativo?.nome ?? null,
          },
        });
        // Orçamento do contrato: o que passar do empenhado espera o próximo empenho
        if (os.escopoOrcamento === "CONTRATO") {
          validateMedicaoNoEmpenhado({
            valorAcumulado: calcularPlanilhaMedicao(snapshot).totais.valorAcumulado,
            empenhado: os.valor,
          });
        }

        await tx.medicao.update({
          where: { id: medicao_id },
          data: {
            status: "FECHADA",
            fechadaEm: now,
            fechadaPor_id: autor.id,
            fechadaPorNome: autor.nome,
            planilhaFechamento: snapshot,
            updatedAt: now,
          },
        });
      });
    } catch (error) {
      rethrow(error, "Error closing medição");
    }
  }

  async reabrirMedicao({ medicao_id, autor, now }: { medicao_id: string; autor: MedicaoAutor; now: Date }) {
    try {
      await prisma.$transaction(async (tx) => {
        const { planilha, atual } = await loadMedicaoNaTransacao(tx, medicao_id);
        assertUltimaFechada(planilha, atual, "reopened");
        await assertSemNotaFiscal(tx, medicao_id, "reopened");
        await tx.medicao.update({
          where: { id: medicao_id },
          data: {
            status: "RASCUNHO",
            fechadaEm: null,
            fechadaPor_id: null,
            fechadaPorNome: null,
            planilhaFechamento: Prisma.DbNull,
            reabertaEm: now,
            reabertaPorNome: autor.nome,
            updatedAt: now,
          },
        });
      });
    } catch (error) {
      rethrow(error, "Error reopening medição");
    }
  }

  async getDocumentData(medicao_id: string): Promise<MedicaoDocumentData | null> {
    try {
      const row = await prisma.medicao.findUnique({
        where: { id: medicao_id },
        select: {
          ...MEDICAO_SELECT,
          planilhaFechamento: true,
          ordemServico: {
            select: {
              id: true,
              numero: true,
              tenant_id: true,
              descricaoProblema: true,
              obra: {
                select: { nome: true, identificacaoPatrimonial: true, idPatrimonialCompleto: true, apelido: true },
              },
              lote: { select: { numero: true, nome: true } },
              fiscalTecnico: { select: { nome: true } },
              fiscalAdministrativo: { select: { nome: true } },
              tenant: { select: { city: true } },
              empenho: {
                select: {
                  contrato: {
                    select: {
                      identificador: true,
                      ePag: true,
                      company_id: true,
                      company: { select: { name: true, cnpj: true } },
                    },
                  },
                },
              },
            },
          },
        },
      });
      if (!row) return null;
      const { ordemServico: os, planilhaFechamento, ...lida } = row;
      const medicao = medicaoComQtd(lida);

      let planilha = medicao.status === "FECHADA" ? parsePlanilhaMedicao(planilhaFechamento) : null;
      if (!planilha) {
        // Rascunho: orçamento atual, com as fechadas de antes como acumulado anterior
        const atual = await loadPlanilha(prisma, medicao.ordemServico_id);
        const itens: ItemPlanilhaCompleto[] = atual.itens;
        planilha = buildPlanilhaMedicao({
          itens,
          anterior: somaFechadas(atual.medicoes, medicao.numero),
          esta: new Map(medicao.itens.map((l) => [l.item_id, l.quantidade])),
          fiscais: { tecnico: os.fiscalTecnico?.nome ?? null, administrativo: os.fiscalAdministrativo?.nome ?? null },
        });
      }

      return {
        medicao,
        planilha,
        ordemServico: { id: os.id, numero: os.numero, tenant_id: os.tenant_id, descricao: os.descricaoProblema },
        contrato: os.empenho.contrato,
        obra: os.obra,
        lote: os.lote,
        tenant: os.tenant,
      };
    } catch (error) {
      rethrow(error, "Error getting medição document data");
    }
  }

  async getRelatorioData(ordemServico_id: string): Promise<RelatorioPlanilhaData | null> {
    try {
      const os = await prisma.ordemServico.findUnique({
        where: { id: ordemServico_id },
        select: {
          id: true,
          numero: true,
          tenant_id: true,
          descricaoProblema: true,
          obra: { select: { nome: true, identificacaoPatrimonial: true, idPatrimonialCompleto: true, apelido: true } },
          lote: { select: { numero: true, nome: true } },
          tenant: { select: { city: true } },
          empenho: {
            select: {
              contrato: {
                select: { identificador: true, ePag: true, company_id: true, company: { select: { name: true, cnpj: true } } },
              },
            },
          },
        },
      });
      if (!os) return null;
      return {
        planilha: await loadPlanilha(prisma, os.id),
        ordemServico: { id: os.id, numero: os.numero, tenant_id: os.tenant_id, descricao: os.descricaoProblema },
        contrato: os.empenho.contrato,
        obra: os.obra,
        lote: os.lote,
        tenant: os.tenant,
      };
    } catch (error) {
      rethrow(error, "Error getting the budget report data");
    }
  }
}
