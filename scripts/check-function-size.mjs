import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const sizeCache = new Map();
const entries = [];
const pdfTraces = [];
function visit(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) visit(filename);
    else if (filename.endsWith(".nft.json")) {
      let bytes = 0;
      for (const file of JSON.parse(readFileSync(filename, "utf8")).files) {
        const absolute = path.resolve(directory, file);
        if (!sizeCache.has(absolute)) sizeCache.set(absolute, statSync(absolute).size);
        bytes += sizeCache.get(absolute);
      }
      entries.push({ filename, bytes });
      if (/ordem-servico[\\/]document[\\/]|medicao[\\/]\[id\][\\/]document[\\/]/.test(filename)) {
        pdfTraces.push({ filename, files: new Set(JSON.parse(readFileSync(filename, "utf8")).files.map((file) => path.resolve(directory, file))) });
      }
    }
  }
}
visit("frontend/.next/server/app/api");
if (!entries.length) throw new Error("Nenhuma função encontrada no build do Next.");
const largest = entries.sort((a, b) => b.bytes - a.bytes)[0];
console.log(`Pacotes de API: ${entries.length}. Maior função: ${(largest.bytes / 1048576).toFixed(1)} MiB.`);
// Mantém margem sob o limite padrão de 250 MB, sem exigir funções grandes opcionais.
if (largest.bytes >= 240 * 1048576) throw new Error(`Pacote de função muito grande: ${largest.filename}`);
const binaries = path.resolve("node_modules/@sparticuz/chromium/bin");
if (pdfTraces.length !== 2) throw new Error("As duas funções de PDF devem existir no build.");
for (const trace of pdfTraces) {
  for (const file of readdirSync(binaries).filter((file) => file.endsWith(".br"))) {
    if (!trace.files.has(path.join(binaries, file))) throw new Error(`Chromium ausente no pacote de PDF: ${file} (${trace.filename})`);
  }
}
console.log("Artefatos Chromium incluídos nas duas funções de PDF.");
