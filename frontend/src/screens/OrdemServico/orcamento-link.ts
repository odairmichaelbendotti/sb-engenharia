/** Endereço da planilha orçamentária da OS (tela Medições); `aditivo` já abre o lançamento do aditivo. */
export function orcamentoHref(ordemServicoId: string, { aditivo = false }: { aditivo?: boolean } = {}) {
  return `/medicoes/${ordemServicoId}/orcamento${aditivo ? "?aditivo=novo" : ""}`;
}

/** Abre a planilha orçamentária da OS em uma aba nova. */
export function abrirOrcamento(ordemServicoId: string, opcoes: { aditivo?: boolean } = {}) {
  window.open(orcamentoHref(ordemServicoId, opcoes), "_blank", "noopener");
}
