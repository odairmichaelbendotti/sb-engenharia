import { createRequire } from "node:module";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";

const requireBackend = createRequire(new URL("../backend/package.json", import.meta.url));
const fonts = [
  ...[[400, "normal"], [400, "italic"], [600, "normal"], [600, "italic"], [700, "normal"]]
    .map(([weight, style]) => ({ family: "Source Serif 4", weight, style, file: `@fontsource/source-serif-4/files/source-serif-4-latin-${weight}-${style}.woff2` })),
  ...[400, 500, 600, 700].map((weight) => ({ family: "Inter", weight, style: "normal", file: `@fontsource/inter/files/inter-latin-${weight}-normal.woff2` })),
];
const rules = fonts.map((font) => {
  const base64 = readFileSync(requireBackend.resolve(font.file)).toString("base64");
  return `@font-face{font-family:"${font.family}";font-weight:${font.weight};font-style:${font.style};src:url(data:font/woff2;base64,${base64}) format("woff2");}`;
});
mkdirSync(new URL("../backend/src/generated/", import.meta.url), { recursive: true });
writeFileSync(new URL("../backend/src/generated/pdf-fonts.ts", import.meta.url),
  `// Gerado por scripts/generate-pdf-fonts.mjs. Não editar.\nexport const PDF_FONT_CSS = ${JSON.stringify(rules.join("\n"))};\nexport const PDF_FOOTER_FONT_CSS = ${JSON.stringify(rules[5])};\n`);
console.log(`Fontes PDF incorporadas: ${fonts.length} arquivos.`);
