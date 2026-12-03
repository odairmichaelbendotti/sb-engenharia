import type { RelatorioLinha, RelatorioPlanilhaModel } from "../../domain/documents/relatorio-planilha-document.js";
import { escapeHtml, LETTERHEAD_STYLES, renderLetterhead } from "./document-base-html.js";
import { embeddedFontFaces, embeddedFooterFontFace } from "./fonts.js";

// Relatório da planilha da OS (falta medir, medidos, suprimidos, OS original), no mesmo visual do
// boletim de medição: A4 paisagem, timbre, faixa de identificação, quadros de resumo e planilha

function v(text: string): string {
  return text ? escapeHtml(text) : "–";
}

function renderTitle(m: RelatorioPlanilhaModel): string {
  return `
<section class="title">
  <p class="eyebrow">Ordem de Serviço ${escapeHtml(m.ordemServico)}</p>
  <h1>${escapeHtml(m.titulo)}</h1>
  <p class="lead">${escapeHtml(m.descricao)}</p>
  <div class="idstrip">
    <div><span class="label">Contrato</span><span class="value">${v(m.contrato)}</span></div>
    <div><span class="label">Processo (e-PAG)</span><span class="value">${v(m.processo)}</span></div>
    <div><span class="label">Considera</span><span class="value">${escapeHtml(m.base)}</span></div>
    <div><span class="label">Emitido em</span><span class="value">${escapeHtml(m.emitidoEm)}</span></div>
  </div>
</section>`;
}

function renderIdentificacao(m: RelatorioPlanilhaModel): string {
  const lote = m.lote ? `<div><dt>Lote</dt><dd>${escapeHtml(m.lote)}</dd></div>` : "";
  return `
<dl class="ident">
  <div><dt>Contratada</dt><dd><strong>${v(m.empresa)}</strong>${m.cnpj ? ` <span class="muted">— CNPJ ${escapeHtml(m.cnpj)}</span>` : ""}</dd></div>
  ${lote}
  <div><dt>Obra</dt><dd>${v(m.obra)}</dd></div>
  <div><dt>Edificação</dt><dd>${v(m.edificacao)}</dd></div>
</dl>`;
}

function renderResumo(m: RelatorioPlanilhaModel): string {
  return `
<section class="summary">
  ${m.resumo
    .map(
      (c) =>
        `<div class="card${c.destaque ? " accent" : ""}"><span class="label">${escapeHtml(c.label)}</span><span class="big">${escapeHtml(c.valor)}</span><span class="sub">${escapeHtml(c.sub)}</span></div>`,
    )
    .join("")}
</section>`;
}

function renderLinha(m: RelatorioPlanilhaModel, l: RelatorioLinha): string {
  const codigo = l.codigo ? `<span class="code">${escapeHtml(l.codigo)}</span>` : "";
  const nota = l.nota ? `<span class="code">${escapeHtml(l.nota)}</span>` : "";
  const celulas = l.celulas
    .map((c, index) => `<td class="${m.colunas[index]?.num ? "num" : "c"}">${escapeHtml(c)}</td>`)
    .join("");
  return `<tr>
<td class="c">${escapeHtml(l.item)}</td>
<td class="desc">${escapeHtml(l.descricao)}${codigo}${nota}</td>
<td class="c">${escapeHtml(l.unidade)}</td>
${celulas}
</tr>`;
}

// Faixa da etapa que começa nesta linha, com o subtotal na última coluna
function renderEtapa(m: RelatorioPlanilhaModel, index: number): string {
  const etapa = m.etapas.find((e) => e.inicio === index);
  if (!etapa) return "";
  return `<tr class="stage">
<td colspan="${m.colunas.length + 2}">${escapeHtml(etapa.titulo)}</td>
<td class="num">${escapeHtml(etapa.total)}</td>
</tr>`;
}

function renderPlanilha(m: RelatorioPlanilhaModel): string {
  if (m.linhas.length === 0) return `<p class="empty">${escapeHtml(m.vazio)}</p>`;
  return `
<table class="sheet">
  <colgroup>
    <col style="width:9mm" /><col /><col style="width:12mm" />
    ${m.colunas.map((c) => `<col style="width:${c.largura}" />`).join("")}
  </colgroup>
  <thead>
    <tr>
      <th class="c">Item</th><th>Descrição do serviço</th><th class="c">Un</th>
      ${m.colunas.map((c) => `<th class="${c.num ? "num" : "c"}">${escapeHtml(c.titulo)}</th>`).join("")}
    </tr>
  </thead>
  <tbody>
    ${m.linhas.map((l, index) => renderEtapa(m, index) + renderLinha(m, l)).join("")}
  </tbody>
  <tfoot>
    <tr>
      <td colspan="${m.colunas.length + 2}" class="total-label">${escapeHtml(m.total.rotulo)} <span>(${m.linhas.length} ${m.linhas.length === 1 ? "item" : "itens"})</span></td>
      <td class="num">${escapeHtml(m.total.valor)}</td>
    </tr>
  </tfoot>
</table>
<p class="note">${escapeHtml(m.nota)}</p>`;
}

const STYLES = `
@page { size: A4 landscape; }
:root {
  --ink: #111111; --text: #1f1f1f; --muted: #555555; --faint: #7a7a7a;
  --rule: #c8c8c8; --hair: #e0e0e0; --tint: #f3f3f3;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: "Source Serif 4", Georgia, serif; font-size: 9.5pt; line-height: 1.45; color: var(--text); }
strong { font-weight: 600; color: var(--ink); }
.muted { color: var(--muted); font-weight: 400; }
.label {
  display: block; font-family: Inter, Arial, sans-serif; font-size: 6.4pt; font-weight: 600;
  letter-spacing: .08em; text-transform: uppercase; color: var(--faint); margin-bottom: .6mm;
}
${LETTERHEAD_STYLES}
.letterhead { padding-bottom: 2mm; }
.brasao { height: 12mm; margin-bottom: 1.4mm; }

.title { margin: 3mm 0 2.6mm; text-align: center; }
.eyebrow { font-family: Inter, Arial, sans-serif; font-size: 7pt; font-weight: 500; letter-spacing: .14em; text-transform: uppercase; color: var(--muted); }
h1 { font-size: 15pt; font-weight: 700; line-height: 1.2; letter-spacing: .16em; text-transform: uppercase; color: var(--ink); margin-top: 1.2mm; }
.lead { font-size: 8.6pt; color: var(--muted); margin-top: .8mm; }
.idstrip {
  display: grid; grid-template-columns: 1fr 1.2fr 1.8fr .8fr; text-align: left; margin-top: 2.6mm;
  border-top: .75pt solid var(--ink); border-bottom: .75pt solid var(--ink);
}
.idstrip > div { padding: 1.8mm 3mm 2mm; border-left: .5pt solid var(--rule); }
.idstrip > div:first-child { border-left: 0; padding-left: 0; }
.idstrip .value { font-family: Inter, Arial, sans-serif; font-size: 8.8pt; font-weight: 600; color: var(--ink); }

.ident { display: grid; grid-template-columns: 1.6fr 1fr 1fr; gap: 1.2mm 6mm; margin-bottom: 3mm; }
.ident > div { display: flex; gap: 2.4mm; align-items: baseline; min-width: 0; }
.ident dt { flex: none; font-family: Inter, Arial, sans-serif; font-size: 6.4pt; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--faint); }
.ident dd { font-size: 9pt; }

.summary { display: grid; grid-template-columns: repeat(4, 1fr); margin-bottom: 3.2mm; border: .75pt solid var(--ink); break-inside: avoid; }
.card { padding: 1.8mm 3.4mm 2mm; border-left: .5pt solid var(--rule); font-family: Inter, Arial, sans-serif; }
.card:first-child { border-left: 0; }
.card.accent { background: var(--tint); }
.card .big { display: block; font-size: 11.5pt; font-weight: 700; line-height: 1.25; color: var(--ink); font-variant-numeric: tabular-nums; }
.card .sub { display: block; font-size: 6.8pt; color: var(--muted); margin-top: .5mm; }

/* Planilha: o cabeçalho se repete a cada página e a linha não quebra no meio */
.sheet { width: 100%; border-collapse: collapse; table-layout: fixed; font-family: Inter, Arial, sans-serif; font-size: 7.4pt; font-variant-numeric: tabular-nums; }
.sheet thead { display: table-header-group; }
.sheet tfoot { display: table-row-group; }
.sheet tr { break-inside: avoid; }
.sheet th {
  padding: 1.3mm 1.6mm; text-align: left; vertical-align: bottom; border-bottom: .5pt solid var(--ink);
  font-size: 6pt; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--muted);
}
.sheet td { padding: 1mm 1.6mm; border-bottom: .5pt solid var(--hair); vertical-align: top; }
.sheet .num { text-align: right; white-space: nowrap; }
.sheet th.num { white-space: normal; }
.sheet .c { text-align: center; }
.sheet .desc { overflow-wrap: anywhere; }
.sheet .code { display: block; font-size: 6.2pt; color: var(--faint); margin-top: .3mm; }
.sheet tr.stage td { background: var(--hair); color: var(--ink); font-weight: 700; font-size: 7.5pt; text-transform: uppercase; letter-spacing: .02em; break-after: avoid; }
.sheet tfoot td { border-top: .75pt solid var(--ink); border-bottom: .75pt solid var(--ink); background: var(--tint); font-weight: 700; color: var(--ink); font-size: 8pt; padding: 1.8mm 1.6mm; }
.sheet .total-label span { font-size: 6.8pt; font-weight: 400; color: var(--muted); margin-left: 1.6mm; }
.note { margin-top: 1.6mm; font-family: Inter, Arial, sans-serif; font-size: 6.8pt; color: var(--muted); }
.empty { margin-top: 4mm; padding: 4mm; text-align: center; border: .5pt dashed var(--rule); font-family: Inter, Arial, sans-serif; font-size: 8.4pt; color: var(--muted); }
`;

/** Relatório da planilha em HTML autocontido (fontes e brasão embutidos), para A4 paisagem. */
export function renderRelatorioPlanilhaHtml(m: RelatorioPlanilhaModel): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(`${m.titulo} – ${m.ordemServico}`)}</title>
<style>${embeddedFontFaces()}${STYLES}</style>
</head>
<body>
${renderLetterhead()}
${renderTitle(m)}
${renderIdentificacao(m)}
${renderResumo(m)}
${renderPlanilha(m)}
</body>
</html>`;
}

/** Rodapé de cada página (OS, relatório e paginação), no formato de template do Chrome. */
export function renderRelatorioPlanilhaFooter(m: RelatorioPlanilhaModel): string {
  return `<style>${embeddedFooterFontFace()}</style>
<div style="width:100%;padding:0 12mm;box-sizing:border-box;font-family:Inter,Arial,sans-serif;font-size:7pt;color:#7a7a7a;letter-spacing:0.02em;">
<div style="display:flex;justify-content:space-between;border-top:0.5pt solid #c8c8c8;padding-top:2mm;">
<span>${escapeHtml(m.ordemServico)} &nbsp;·&nbsp; ${escapeHtml(m.titulo)} &nbsp;·&nbsp; emitido em ${escapeHtml(m.emitidoEm)} &nbsp;·&nbsp; Base Aérea de Florianópolis &nbsp;·&nbsp; Seção de Engenharia</span>
<span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span>
</div>
</div>`;
}
