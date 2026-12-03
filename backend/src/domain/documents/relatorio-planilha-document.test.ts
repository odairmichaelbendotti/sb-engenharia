import { describe, expect, it } from "vitest";
import { buildRelatorioPlanilhaModel, parseRelatorioTipo, type RelatorioTipo } from "./relatorio-planilha-document.js";
import type { ItemPlanilhaCompleto } from "../medicao/planilha-medicao.js";
import type { AditivoRegistro, MedicaoResumo, RelatorioPlanilhaData } from "../repositories/IMedicaoRepository.js";

const base = { codigo: null, etapa: null, quantidadeSuprimida: 0, quantidadeAcrescida: 0, precoReferencia: null, valorTotal: null };
const itens: ItemPlanilhaCompleto[] = [
  // Reboco: 10 m² a R$ 50,00, 4 medidos
  { ...base, id: "i-1", ordem: 1, etapa: "Alvenaria", descricao: "Reboco", unidade: "m²", quantidade: 1_000_000, precoUnitario: 5000 },
  // Pintura: 20 m² a R$ 10,00, 5 suprimidos (3 pelo ADT 1, 2 avulsos)
  {
    ...base,
    id: "i-2",
    ordem: 2,
    descricao: "Pintura",
    unidade: "m²",
    quantidade: 2_000_000,
    quantidadeSuprimida: 500_000,
    precoUnitario: 1000,
    aditivo: { incluidoPor: null, suprimido: 300_000, temLinhas: true },
  },
  // Rodapé: incluído pelo ADT 1, 3 m a R$ 20,00
  {
    ...base,
    id: "i-3",
    ordem: 3,
    descricao: "Rodapé",
    unidade: "m",
    quantidade: 300_000,
    precoUnitario: 2000,
    aditivo: { incluidoPor: 1, suprimido: 0, temLinhas: true },
  },
  // Forro: 2 m² a R$ 100,00 + 1 do ADT 1, medido por inteiro
  {
    ...base,
    id: "i-4",
    ordem: 4,
    descricao: "Forro",
    unidade: "m²",
    quantidade: 200_000,
    quantidadeAcrescida: 100_000,
    precoUnitario: 10_000,
    aditivo: { incluidoPor: null, suprimido: 0, temLinhas: true },
  },
];

const medicao = (numero: number, status: "FECHADA" | "RASCUNHO", linhas: [string, number][]): MedicaoResumo => ({
  id: `m-${numero}`,
  ordemServico_id: "os-1",
  numero,
  status,
  periodoInicio: new Date("2026-11-01"),
  periodoFim: new Date("2026-11-30"),
  observacao: null,
  createdAt: new Date("2026-11-30"),
  criadoPorNome: "Fiscal",
  fechadaEm: status === "FECHADA" ? new Date("2026-12-01T15:00:00Z") : null,
  fechadaPorNome: null,
  reabertaEm: null,
  reabertaPorNome: null,
  itens: linhas.map(([item_id, quantidade]) => ({ item_id, quantidade })),
});

const data: RelatorioPlanilhaData = {
  planilha: {
    itens,
    medicoes: [
      medicao(1, "FECHADA", [
        ["i-1", 400_000],
        ["i-4", 300_000],
      ]),
      // O rascunho não conta
      medicao(2, "RASCUNHO", [["i-1", 100_000]]),
    ],
  },
  ordemServico: { id: "os-1", numero: "OS 010/BAFL/2026-L4", tenant_id: "t-1", descricao: null },
  contrato: { identificador: "19/BAFL/2026", ePag: "67000.000001/2026-00", company_id: "c-1", company: { name: "ACME LTDA", cnpj: "12345678000190" } },
  obra: null,
  lote: { numero: 4, nome: "Lote 4" },
  tenant: { city: "Florianópolis" },
};

const aditivos: AditivoRegistro[] = [
  {
    id: "a-1",
    numero: 1,
    dataAssinatura: new Date("2026-11-15"),
    documento: "TA 01/2026",
    observacao: null,
    prazoAcrescidoDias: 0,
    valorAcrescido: 16_000,
    valorSuprimido: 3000,
    vinculosAntes: null,
    autorNome: "Fiscal",
    createdAt: new Date("2026-11-15"),
    linhas: [
      { item_id: "i-2", tipo: "SUPRESSAO", quantidade: 300_000 },
      { item_id: "i-3", tipo: "INCLUSAO", quantidade: 300_000 },
      { item_id: "i-4", tipo: "ACRESCIMO", quantidade: 100_000 },
    ],
  },
];

const build = (tipo: RelatorioTipo) =>
  buildRelatorioPlanilhaModel({ data, aditivos, tipo, emitidoEm: new Date("2026-12-03T14:00:00Z") });
const itensDo = (tipo: RelatorioTipo) => build(tipo).linhas.map((l) => l.descricao);

describe("buildRelatorioPlanilhaModel", () => {
  it("falta medir: itens com saldo, só com as fechadas", () => {
    const m = build("FALTA_MEDIR");
    expect(itensDo("FALTA_MEDIR")).toEqual(["Reboco", "Pintura", "Rodapé"]);
    // Reboco: 10 orçados, 4 medidos (o rascunho de 1 não conta), 6 a medir = R$ 300,00
    expect(m.linhas[0]!.celulas).toEqual(["10,00", "4,00", "6,00", "50,00", "300,00"]);
    expect(m.total.valor).toBe("510,00");
    expect(m.base).toContain("nº 01");
    expect(m.etapas).toEqual([{ titulo: "Alvenaria", inicio: 0, total: "300,00" }]);
  });

  it("medidos: acumulado das fechadas; falta medir + medido = orçado", () => {
    const m = build("MEDIDOS");
    expect(itensDo("MEDIDOS")).toEqual(["Reboco", "Forro"]);
    expect(m.linhas[1]!.celulas[1]).toBe("3,00");
    expect(m.linhas[1]!.celulas[5]).toBe("–");
    expect(m.linhas[1]!.nota).toBe("+1,00 aditivo");
    expect(m.total.valor).toBe("500,00");
    // 510 a medir + 500 medidos = 1.010 orçados
    expect(m.resumo.find((c) => c.label === "Orçado atual")!.valor).toContain("1.010,00");
  });

  it("suprimidos: origem avulsa e do aditivo, valor pelo preço", () => {
    const m = build("SUPRIMIDOS");
    expect(itensDo("SUPRIMIDOS")).toEqual(["Pintura"]);
    expect(m.linhas[0]!.celulas).toEqual(["20,00", "5,00", "avulsa + ADT 1", "15,00", "10,00", "50,00"]);
    expect(m.total.valor).toBe("50,00");
  });

  it("OS original: sem o item incluído, quantidades e totais originais", () => {
    const m = build("ORIGINAL");
    expect(itensDo("ORIGINAL")).toEqual(["Reboco", "Pintura", "Forro"]);
    expect(m.linhas[2]!.celulas).toEqual(["2,00", "100,00", "200,00"]);
    expect(m.linhas[2]!.nota).toBe("");
    expect(m.total.valor).toBe("900,00");
    expect(m.arquivo).toBe("OS-original-OS 010-BAFL-2026-L4.pdf");
  });

  it("item incluído leva a nota do aditivo", () => {
    expect(build("FALTA_MEDIR").linhas[2]!.nota).toBe("incluído no ADT 1");
  });

  it("recusa tipo desconhecido", () => {
    expect(parseRelatorioTipo("MEDIDOS")).toBe("MEDIDOS");
    expect(() => parseRelatorioTipo("TUDO")).toThrow(/Invalid report type/);
    expect(() => parseRelatorioTipo(undefined)).toThrow(/Invalid report type/);
  });
});
