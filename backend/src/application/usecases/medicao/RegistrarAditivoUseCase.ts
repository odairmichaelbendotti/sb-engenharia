import type { AuthenticatedUser } from "../../../@types/AuthenticatedUser.js";
import { DomainError } from "../../../domain/errors/DomainError.js";
import { aplicarAditivo, validateAditivoContraMedido, validateAditivoItens } from "../../../domain/medicao/aditivo.js";
import type { IEmpenhoRepository } from "../../../domain/repositories/IEmpenhoRepository.js";
import type { IMedicaoRepository } from "../../../domain/repositories/IMedicaoRepository.js";
import { efeitosNaOs, medidoErascunho, parseDados, parseItens, prazoComDias } from "./aditivo-os.js";
import { assertPodeEditar, autorDe, loadOsComAcesso } from "./medicao-access.js";

/**
 * Registra um aditivo na OS emitida: itens novos, acréscimos, supressões e prazo. Valor da OS,
 * empenhos e prazo acompanham, e a OS que tramita com a empresa é reemitida.
 */
export class RegistrarAditivoUseCase {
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
    if (os.aguardandoEmissao) {
      throw new DomainError("A planned ordem de serviço has no aditivo: change its budget instead");
    }
    const planilha = await this.repository.getPlanilha(os.id);
    if (planilha.itens.length === 0) throw new DomainError("This ordem de serviço has no budget yet");

    const dados = parseDados(body);
    const itens = parseItens(body, os);
    validateAditivoItens({ itens: planilha.itens, aditivo: itens, prazoAcrescidoDias: dados.prazoAcrescidoDias });
    const aplicado = aplicarAditivo({ itens: planilha.itens, aditivo: itens, desconto: os.desconto, regra: os.regraDesconto });
    // Conferido aqui para responder antes de mexer nos empenhos; a transação confere de novo
    validateAditivoContraMedido({ atuais: planilha.itens, aplicado, ...medidoErascunho(planilha) });

    const efeitos = await efeitosNaOs({
      os,
      novos: aplicado.itens,
      enviada: body.empenhos,
      prazo: prazoComDias(os, dados.prazoAcrescidoDias),
      user,
      motivo: "OS alterada por aditivo",
      empenhoRepository: this.empenhoRepository,
    });
    const numeroAditivo = await this.repository.registrarAditivo({
      ordemServico_id: os.id,
      dados,
      itens,
      vinculosAntes: os.empenhos.map((v) => ({ empenho_id: v.empenho_id, valor: v.valor })),
      efeitos,
      autor: autorDe(user),
    });
    return { numero: numeroAditivo, reemitida: efeitos.emissao !== null };
  }
}
