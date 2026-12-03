import type { RelatorioPlanilhaModel } from "./relatorio-planilha-document.js";

export interface IRelatorioPlanilhaGenerator {
  /** Renderiza o relatório da planilha da OS em PDF. */
  generate(model: RelatorioPlanilhaModel): Promise<Buffer>;
}
