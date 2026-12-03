import type { IRelatorioPlanilhaGenerator } from "../../domain/documents/IRelatorioPlanilhaGenerator.js";
import type { RelatorioPlanilhaModel } from "../../domain/documents/relatorio-planilha-document.js";
import { renderPdf } from "./chrome.js";
import { renderRelatorioPlanilhaFooter, renderRelatorioPlanilhaHtml } from "./relatorio-planilha-html.js";

export class PuppeteerRelatorioPlanilhaGenerator implements IRelatorioPlanilhaGenerator {
  async generate(model: RelatorioPlanilhaModel): Promise<Buffer> {
    try {
      return await renderPdf(renderRelatorioPlanilhaHtml(model), {
        landscape: true,
        margin: { top: "12mm", bottom: "16mm", left: "12mm", right: "12mm" },
        footerTemplate: renderRelatorioPlanilhaFooter(model),
      });
    } catch (error) {
      // O controller responde só "Internal server error": o motivo (Chrome ausente, timeout) fica no log
      console.error("Failed to render the budget report PDF:", error);
      throw error;
    }
  }
}
