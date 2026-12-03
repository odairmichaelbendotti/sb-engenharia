import type { AuthenticatedUser } from "../../../@types/AuthenticatedUser.js";
import { DomainError } from "../../../domain/errors/DomainError.js";
import { reverterAditivo } from "../../../domain/medicao/aditivo.js";
import { validateOrcamentoChange } from "../../../domain/medicao/medicao-calc.js";
import type { IEmpenhoRepository } from "../../../domain/repositories/IEmpenhoRepository.js";
import type { IMedicaoRepository } from "../../../domain/repositories/IMedicaoRepository.js";
import { efeitosNaOs, medidoErascunho, prazoComDias } from "./aditivo-os.js";
import { assertPodeEditar, loadOsComAcesso } from "./medicao-access.js";

/**
 * Exclui o último aditivo da OS: desfaz acréscimos e supressões, tira os itens incluídos (barrado se
 * algum já foi medido em medição fechada) e devolve o prazo. Com vários empenhos, volta à divisão de
 * antes do aditivo, se ela ainda somar o valor.
 */
export class ExcluirAditivoUseCase {
  constructor(
    private repository: IMedicaoRepository,
    private empenhoRepository: IEmpenhoRepository,
  ) {}

  async execute({
    ordemServicoId,
    aditivoId,
    user,
    body,
  }: {
    ordemServicoId: string;
    aditivoId: string;
    user: AuthenticatedUser;
    body: Record<string, unknown>;
  }) {
    const os = await loadOsComAcesso(this.repository, ordemServicoId, user);
    assertPodeEditar(user, os);
    const aditivos = await this.repository.listAditivos(os.id);
    const aditivo = aditivos.find((a) => a.id === aditivoId);
    if (!aditivo) throw new DomainError("Aditivo not found");
    if (aditivos.at(-1)?.id !== aditivo.id) throw new DomainError("Only the last aditivo can be deleted");

    const planilha = await this.repository.getPlanilha(os.id);
    const revertidos = reverterAditivo({
      itens: planilha.itens,
      linhas: aditivo.linhas,
      desconto: os.desconto,
      regra: os.regraDesconto,
    });
    validateOrcamentoChange({
      atuais: planilha.itens,
      novos: revertidos,
      medidoFechado: medidoErascunho(planilha).medidoFechado,
    });

    const efeitos = await efeitosNaOs({
      os,
      novos: revertidos,
      enviada: body.empenhos,
      padrao: aditivo.vinculosAntes ?? undefined,
      prazo: prazoComDias(os, -aditivo.prazoAcrescidoDias),
      user,
      motivo: `Aditivo nº ${aditivo.numero} excluído: OS alterada`,
      empenhoRepository: this.empenhoRepository,
    });
    await this.repository.excluirAditivo({ ordemServico_id: os.id, aditivo_id: aditivo.id, efeitos });
    return { reemitida: efeitos.emissao !== null };
  }
}
