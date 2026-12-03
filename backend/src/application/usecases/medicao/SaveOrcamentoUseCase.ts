import type { AuthenticatedUser } from "../../../@types/AuthenticatedUser.js";
import { DomainError } from "../../../domain/errors/DomainError.js";
import {
  ESCOPOS_ORCAMENTO,
  manterTotaisAjustados,
  totaisOrcamento,
  validateOrcamentoContrato,
  type EscopoOrcamento,
  type PrecoBase,
} from "../../../domain/medicao/medicao-calc.js";
import type { IEmpenhoRepository } from "../../../domain/repositories/IEmpenhoRepository.js";
import type { IMedicaoRepository, MedicaoOsContext } from "../../../domain/repositories/IMedicaoRepository.js";
import { comAcrescimos } from "../../../domain/medicao/aditivo.js";
import { conferirSaldoLivre, distribuir, reemissao, tramitaComEmpresa } from "./orcamento-valor.js";
import {
  assertPodeEditar,
  loadOsComAcesso,
  parseOrcamentoItens,
} from "./medicao-access.js";

function lerEscopo(os: MedicaoOsContext, enviado: unknown): EscopoOrcamento {
  if (enviado === undefined || enviado === null) return os.escopoOrcamento;
  if (!ESCOPOS_ORCAMENTO.includes(enviado as EscopoOrcamento)) throw new DomainError("Invalid budget scope");
  return enviado as EscopoOrcamento;
}

/**
 * Grava a planilha orçamentária inteira; as regras contra o que já foi medido ficam no domínio
 * (validateOrcamentoChange), conferidas pelo repository dentro da transação. O orçamento é a base
 * de preço da OS. No escopo da OS, o valor dela passa a ser a soma dos itens, repartido entre os
 * empenhos; no do contrato, o orçamento é o valor total (até o valor do contrato) e a OS vale o
 * empenhado. A OS já emitida é reemitida para a empresa quando o orçamento, o escopo ou o valor dela
 * mudam.
 */
export class SaveOrcamentoUseCase {
  constructor(
    private repository: IMedicaoRepository,
    private empenhoRepository: IEmpenhoRepository,
  ) {}

  async execute({
    ordemServicoId,
    user,
    body,
  }: {
    ordemServicoId: string;
    user: AuthenticatedUser;
    body: Record<string, unknown>;
  }) {
    const os = await loadOsComAcesso(this.repository, ordemServicoId, user);
    assertPodeEditar(user, os);

    // Um modo só (2026-10-28): o preço digitado é sempre com BDI e o sistema aplica o desconto
    const precoBase: PrecoBase = "COM_BDI";
    // A regra não é escolhida na tela: OS nova usa o desconto simples; as convertidas das planilhas
    // SCOAM ficam com a regra delas, que reproduz os preços gravados
    const regraDesconto = os.regraDesconto;
    // Total ajustado já gravado (planilha antiga) continua enquanto o item não muda
    const atuais = (await this.repository.getPlanilhas([os.id])).get(os.id)?.itens ?? [];
    // Os acréscimos de aditivos não vêm do editor: ficam os gravados
    const itens = comAcrescimos(
      atuais,
      manterTotaisAjustados(atuais, parseOrcamentoItens(body.itens, { precoBase, desconto: os.desconto, regra: regraDesconto })),
    );
    if (itens.length === 0) throw new DomainError("The budget must have at least one item");

    const escopo = lerEscopo(os, body.escopo);
    const { totalComBdi, valorOs } = totaisOrcamento({ itens, precoBase, desconto: os.desconto, regra: regraDesconto });
    const empenhos = distribuir(os, escopo, valorOs, body.empenhos);

    await conferirSaldoLivre(this.empenhoRepository, os, empenhos);

    const empenhado = empenhos.reduce((acc, v) => acc + v.valor, 0);
    if (escopo === "CONTRATO") {
      validateOrcamentoContrato({ valorOrcado: valorOs, empenhado, contratoValor: os.contrato.valor });
    }

    // OS que já tramita com a empresa: mudou o valor, ela é reemitida e a ciência recomeça. No
    // orçamento do contrato o valor da OS (empenhado) e o orçado mudam separados
    const orcadoAntes = totaisOrcamento({ itens: atuais, precoBase, desconto: os.desconto, regra: regraDesconto }).valorOs;
    const mudouValor =
      empenhado !== os.valor || escopo !== os.escopoOrcamento || (escopo === "CONTRATO" && valorOs !== orcadoAntes);
    const reemitir = tramitaComEmpresa(os) && mudouValor;

    await this.repository.saveOrcamento({
      ordemServico_id: os.id,
      precoBase,
      regraDesconto,
      escopoOrcamento: escopo,
      itens,
      totalComBdi,
      empenhos,
      emissao: reemitir ? reemissao(user) : null,
    });
    return { reemitida: reemitir };
  }
}
