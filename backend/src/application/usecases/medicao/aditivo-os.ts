// Leitura do pedido de aditivo e efeitos dele na OS (valor, empenhos, prazo e reemissão)
import { randomUUID } from "node:crypto";
import type { AuthenticatedUser } from "../../../@types/AuthenticatedUser.js";
import { calcularTermino } from "../../../domain/entities/OrdemServico.js";
import { DomainError } from "../../../domain/errors/DomainError.js";
import {
  DOCUMENTO_ADITIVO_MAX,
  OBSERVACAO_ADITIVO_MAX,
  type AditivoItensInput,
} from "../../../domain/medicao/aditivo.js";
import {
  QTD_MAX,
  toQtdInterna,
  totaisOrcamento,
  validateOrcamentoContrato,
  type OrcamentoItemInput,
} from "../../../domain/medicao/medicao-calc.js";
import { somarQuantidades } from "../../../domain/medicao/medicao-resumo.js";
import { ADITIVO_RULES, normalizeInput } from "../../../domain/normalization/input-rules.js";
import type { IEmpenhoRepository } from "../../../domain/repositories/IEmpenhoRepository.js";
import type {
  AditivoDadosInput,
  AditivoEfeitosOs,
  MedicaoOsContext,
  PlanilhaOs,
} from "../../../domain/repositories/IMedicaoRepository.js";
import { numero, parseData, parseOrcamentoItens, texto } from "./medicao-access.js";
import { conferirSaldoLivre, distribuir, reemissao, tramitaComEmpresa, type Distribuicao } from "./orcamento-valor.js";

const DIA_MS = 24 * 60 * 60 * 1000;

export function parseDados(body: Record<string, unknown>): AditivoDadosInput {
  const dataAssinatura = parseData(body.dataAssinatura, "Data de assinatura");
  const { documento, observacao } = normalizeInput(
    { documento: texto(body.documento), observacao: texto(body.observacao) },
    ADITIVO_RULES,
  );
  if (!documento) throw new DomainError("Documento is required");
  if (documento.length > DOCUMENTO_ADITIVO_MAX) {
    throw new DomainError(`Documento must have at most ${DOCUMENTO_ADITIVO_MAX} characters`);
  }
  if (observacao.length > OBSERVACAO_ADITIVO_MAX) {
    throw new DomainError(`Observação must have at most ${OBSERVACAO_ADITIVO_MAX} characters`);
  }
  const prazo = body.prazoAcrescidoDias === undefined || body.prazoAcrescidoDias === null ? 0 : numero(body.prazoAcrescidoDias);
  return { dataAssinatura, documento, observacao: observacao || null, prazoAcrescidoDias: prazo };
}

function parseLinhas(raw: unknown, nome: string): { item_id: string; quantidade: number }[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new DomainError(`${nome} must be a list`);
  return raw.map((value) => {
    const linha = (value ?? {}) as Record<string, unknown>;
    const quantidade = numero(linha.quantidade);
    if (!Number.isFinite(quantidade) || quantidade <= 0) throw new DomainError(`Invalid quantity in ${nome}`);
    const interna = toQtdInterna(quantidade);
    if (interna > QTD_MAX) throw new DomainError(`Invalid quantity in ${nome}`);
    return { item_id: texto(linha.item_id), quantidade: interna };
  });
}

/** Itens do aditivo enviados pela API (quantidades decimais, preço com BDI em reais). */
export function parseItens(body: Record<string, unknown>, os: MedicaoOsContext): AditivoItensInput {
  const inclusoesRaw = body.inclusoes === undefined || body.inclusoes === null ? [] : body.inclusoes;
  // Item novo passa pelo mesmo parse do orçamento (padronização, preço com BDI e desconto da OS)
  const inclusoes = parseOrcamentoItens(inclusoesRaw, {
    precoBase: "COM_BDI",
    desconto: os.desconto,
    regra: os.regraDesconto,
  }).map((item) => ({
    id: randomUUID(),
    codigo: item.codigo,
    descricao: item.descricao,
    etapa: item.etapa,
    unidade: item.unidade,
    quantidade: item.quantidade,
    precoReferencia: item.precoReferencia ?? item.precoUnitario,
  }));
  return {
    acrescimos: parseLinhas(body.acrescimos, "acréscimos"),
    supressoes: parseLinhas(body.supressoes, "supressões"),
    inclusoes,
  };
}

function isoData(data: Date): string {
  return data.toISOString().slice(0, 10);
}

/**
 * Prazo da OS com `dias` a mais (negativo = a menos): com prazo em dias e início, o término sai
 * deles; OS antiga sem prazo em dias só move o término.
 */
export function prazoComDias(os: MedicaoOsContext, dias: number): AditivoEfeitosOs["prazo"] {
  if (dias === 0) return null;
  if (os.prazoDias !== null && os.dataInicio) {
    const prazoDias = Math.max(1, os.prazoDias + dias);
    return { prazoDias, dataPrevisaoTermino: new Date(calcularTermino(isoData(os.dataInicio), prazoDias)) };
  }
  if (os.dataPrevisaoTermino) {
    return { prazoDias: os.prazoDias, dataPrevisaoTermino: new Date(os.dataPrevisaoTermino.getTime() + dias * DIA_MS) };
  }
  return null;
}

/** Valor, empenhos e reemissão da OS para a planilha nova (registrar ou excluir aditivo). */
export async function efeitosNaOs({
  os,
  novos,
  enviada,
  padrao,
  prazo,
  user,
  motivo,
  empenhoRepository,
}: {
  os: MedicaoOsContext;
  novos: OrcamentoItemInput[];
  enviada: unknown;
  padrao?: Distribuicao | undefined;
  prazo: AditivoEfeitosOs["prazo"];
  user: AuthenticatedUser;
  motivo: string;
  empenhoRepository: IEmpenhoRepository;
}): Promise<AditivoEfeitosOs> {
  const { totalComBdi, valorOs } = totaisOrcamento({
    itens: novos,
    precoBase: os.precoBase,
    desconto: os.desconto,
    regra: os.regraDesconto,
  });
  const escopo = os.escopoOrcamento;
  const empenhos = distribuir(os, escopo, valorOs, enviada, padrao);
  await conferirSaldoLivre(empenhoRepository, os, empenhos);
  if (escopo === "CONTRATO") {
    validateOrcamentoContrato({
      valorOrcado: valorOs,
      empenhado: empenhos.reduce((acc, v) => acc + v.valor, 0),
      contratoValor: os.contrato.valor,
    });
  }
  return {
    desconto: os.desconto,
    regra: os.regraDesconto,
    valorOrcado: valorOs,
    totalComBdi,
    empenhos,
    prazo,
    emissao: tramitaComEmpresa(os) ? reemissao(user, motivo) : null,
  };
}

export function medidoErascunho(planilha: PlanilhaOs) {
  return {
    medidoFechado: somarQuantidades(planilha.medicoes.filter((m) => m.status === "FECHADA")),
    rascunho: somarQuantidades(planilha.medicoes.filter((m) => m.status === "RASCUNHO")),
  };
}
