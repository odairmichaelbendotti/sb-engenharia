import type { AuthenticatedUser } from "../../../@types/AuthenticatedUser.js";
import { DomainError } from "../../../domain/errors/DomainError.js";
import type { EscopoOrcamento } from "../../../domain/medicao/medicao-calc.js";
import type { IEmpenhoRepository } from "../../../domain/repositories/IEmpenhoRepository.js";
import type { MedicaoOsContext } from "../../../domain/repositories/IMedicaoRepository.js";
import type { OrdemServicoEmissao } from "../../../domain/repositories/IOrdemServicoRepository.js";
import { calcularPrazoCiencia, isCienciaDispensada } from "../../../domain/tramitacao/ciencia.js";
import { autorDe } from "../ordem-servico-tramitacao/tramitacao-access.js";

// Valor da OS a partir do orçamento: quanto cada empenho destina, o saldo livre e a reemissão.
// Compartilhado pelo salvar orçamento e pelo aditivo

export type Distribuicao = { empenho_id: string; valor: number }[];

/** Distribuição enviada pelo usuário (reais) em centavos, com exatamente os empenhos da OS. */
function lerDistribuicao(os: MedicaoOsContext, enviada: unknown[]): Distribuicao {
  const atuais = os.empenhos;
  const porId = new Map<string, number>();
  for (const value of enviada) {
    const item = (value ?? {}) as Record<string, unknown>;
    const valor = typeof item.valor === "number" ? item.valor : Number(item.valor);
    if (typeof item.empenho_id !== "string" || !Number.isFinite(valor) || valor < 0) {
      throw new DomainError("Invalid empenho distribution");
    }
    porId.set(item.empenho_id, Math.round(valor * 100));
  }
  if (porId.size !== atuais.length || atuais.some((v) => !porId.has(v.empenho_id))) {
    throw new DomainError("The distribution must have exactly the empenhos of the ordem de serviço");
  }
  return atuais.map((v) => ({ empenho_id: v.empenho_id, valor: porId.get(v.empenho_id)! }));
}

/**
 * Quanto cada empenho destina à OS (centavos).
 * - Escopo da OS: os empenhos somam o valor do orçamento. Com um empenho só, ele recebe tudo; com
 *   vários, a distribuição vem do usuário quando o valor muda (ou `padrao`, se somar o valor).
 * - Escopo do contrato: os empenhos somam o empenhado, que fica abaixo do orçamento até chegarem os
 *   próximos. Sem distribuição enviada, ficam como estão.
 */
export function distribuir(
  os: MedicaoOsContext,
  escopo: EscopoOrcamento,
  valorOs: number,
  enviada: unknown,
  padrao?: Distribuicao,
): Distribuicao {
  const atuais = os.empenhos.map((v) => ({ empenho_id: v.empenho_id, valor: v.valor }));
  if (enviada !== undefined && enviada !== null && !Array.isArray(enviada)) {
    throw new DomainError("Empenhos must be a list");
  }
  if (escopo === "CONTRATO") return Array.isArray(enviada) ? lerDistribuicao(os, enviada) : atuais;

  if (atuais.length === 1) return [{ empenho_id: atuais[0]!.empenho_id, valor: valorOs }];
  if (!Array.isArray(enviada)) {
    for (const candidata of [atuais, padrao]) {
      if (
        candidata &&
        candidata.length === atuais.length &&
        atuais.every((v) => candidata.some((c) => c.empenho_id === v.empenho_id)) &&
        candidata.reduce((acc, v) => acc + v.valor, 0) === valorOs
      ) {
        return candidata;
      }
    }
    throw new DomainError("Distribute the budget value among the empenhos of the ordem de serviço");
  }
  const distribuicao = lerDistribuicao(os, enviada);
  if (distribuicao.reduce((acc, v) => acc + v.valor, 0) !== valorOs) {
    throw new DomainError("The empenhos must add up to the budget value");
  }
  return distribuicao;
}

/**
 * O que cada empenho destina precisa caber no saldo livre dele (sem contar esta OS). A OS
 * planejada não reserva saldo: a emissão confere.
 */
export async function conferirSaldoLivre(
  empenhoRepository: IEmpenhoRepository,
  os: MedicaoOsContext,
  empenhos: Distribuicao,
): Promise<void> {
  for (const vinculo of os.aguardandoEmissao ? [] : empenhos) {
    const saldo = Math.round((await empenhoRepository.getSaldoDisponivel(vinculo.empenho_id, os.id)) * 100);
    if (vinculo.valor > saldo) {
      const numero = os.empenhos.find((v) => v.empenho_id === vinculo.empenho_id)?.numero ?? "";
      throw new DomainError(
        `O valor do orçamento destinado ao empenho ${numero} (${vinculo.valor / 100}) excede o saldo disponível dele (${saldo / 100}).`,
      );
    }
  }
}

/** OS que já tramita com a empresa: a mudança a reemite e a ciência recomeça. */
export function tramitaComEmpresa(os: MedicaoOsContext): boolean {
  return (
    os.status === "ATIVO" &&
    !os.aguardandoEmissao &&
    !isCienciaDispensada({ ...os, cienteEm: null, contestacoesAbertas: 0 })
  );
}

export function reemissao(user: AuthenticatedUser, motivo?: string): OrdemServicoEmissao {
  const emitidaEm = new Date();
  return {
    tipo: "REEMITIDA",
    emitidaEm,
    cienciaPrazoAte: calcularPrazoCiencia(emitidaEm),
    autor: autorDe(user),
    ...(motivo ? { motivo } : {}),
  };
}
