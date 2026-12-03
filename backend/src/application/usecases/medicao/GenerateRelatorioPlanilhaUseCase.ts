import type { AuthenticatedUser } from "../../../@types/AuthenticatedUser.js";
import type { IRelatorioPlanilhaGenerator } from "../../../domain/documents/IRelatorioPlanilhaGenerator.js";
import { buildRelatorioPlanilhaModel, parseRelatorioTipo } from "../../../domain/documents/relatorio-planilha-document.js";
import { DomainError } from "../../../domain/errors/DomainError.js";
import type { IMedicaoRepository } from "../../../domain/repositories/IMedicaoRepository.js";
import { loadOsComAcesso } from "./medicao-access.js";

// Relatórios da planilha da OS em PDF (falta medir, medidos, suprimidos, OS original). Mesmo acesso
// do orçamento: a empresa só das próprias OS emitidas; só contam as medições fechadas
export class GenerateRelatorioPlanilhaUseCase {
  constructor(
    private repository: IMedicaoRepository,
    private generator: IRelatorioPlanilhaGenerator,
  ) {}

  async execute({ ordemServicoId, tipo, user }: { ordemServicoId: string; tipo: unknown; user: AuthenticatedUser }) {
    const relatorio = parseRelatorioTipo(tipo);
    const os = await loadOsComAcesso(this.repository, ordemServicoId, user);
    const [data, aditivos] = await Promise.all([
      this.repository.getRelatorioData(os.id),
      this.repository.listAditivos(os.id),
    ]);
    if (!data) throw new DomainError("OrdemServico not found");
    if (data.planilha.itens.length === 0) throw new DomainError("The ordem de serviço has no budget");

    const model = buildRelatorioPlanilhaModel({ data, aditivos, tipo: relatorio, emitidoEm: new Date() });
    return { filename: model.arquivo, content: await this.generator.generate(model) };
  }
}
