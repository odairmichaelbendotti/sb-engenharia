import { describe, expect, it } from "vitest";
import {
  aplicarAditivo,
  comAcrescimos,
  reverterAditivo,
  validateAditivoContraMedido,
  validateAditivoItens,
  validateEdicaoAditivos,
  valorOriginalItem,
  valoresDoAditivo,
  type AditivoItensInput,
} from "./aditivo.js";
import {
  computePanorama,
  quantidadeEfetiva,
  validateOrcamentoChange,
  valorAcumuladoItem,
  valorOrcadoItem,
  type OrcamentoItemInput,
} from "./medicao-calc.js";
import type { ItemPlanilhaCompleto } from "./planilha-medicao.js";

// Reboco: 10 m² a R$ 50,00 (preço com BDI R$ 50,00, sem desconto)
const reboco: ItemPlanilhaCompleto = {
  id: "i-1",
  ordem: 1,
  codigo: null,
  etapa: null,
  descricao: "Reboco",
  unidade: "m²",
  quantidade: 1_000_000,
  quantidadeSuprimida: 0,
  quantidadeAcrescida: 0,
  precoUnitario: 5000,
  precoReferencia: 5000,
  valorTotal: null,
};
// Pintura: 20 m² a R$ 10,00
const pintura: ItemPlanilhaCompleto = { ...reboco, id: "i-2", ordem: 2, descricao: "Pintura", quantidade: 2_000_000, precoUnitario: 1000, precoReferencia: 1000 };

const vazio: AditivoItensInput = { acrescimos: [], supressoes: [], inclusoes: [] };
const qtd = (entries: [string, number][] = []) => new Map(entries);

function aplicar(aditivo: Partial<AditivoItensInput>, itens = [reboco, pintura]) {
  return aplicarAditivo({ itens, aditivo: { ...vazio, ...aditivo }, desconto: 0, regra: "SIMPLES" });
}

describe("aplicarAditivo", () => {
  it("soma acréscimo e supressão no item e inclui o item novo no fim", () => {
    const { itens, linhas } = aplicar({
      acrescimos: [{ item_id: "i-1", quantidade: 200_000 }],
      supressoes: [{ item_id: "i-2", quantidade: 500_000 }],
      inclusoes: [
        { id: "n-1", codigo: null, descricao: "Rodapé", etapa: null, unidade: "m", quantidade: 300_000, precoReferencia: 2000 },
      ],
    });
    expect(itens.map((i) => [i.id, i.quantidade, i.quantidadeAcrescida, i.quantidadeSuprimida])).toEqual([
      ["i-1", 1_000_000, 200_000, 0],
      ["i-2", 2_000_000, 0, 500_000],
      ["n-1", 300_000, 0, 0],
    ]);
    expect(quantidadeEfetiva(itens[0]!)).toBe(1_200_000);
    expect(linhas).toEqual([
      { item_id: "i-1", tipo: "ACRESCIMO", quantidade: 200_000 },
      { item_id: "i-2", tipo: "SUPRESSAO", quantidade: 500_000 },
      { item_id: "n-1", tipo: "INCLUSAO", quantidade: 300_000 },
    ]);
  });

  it("aplica o desconto da OS no item novo", () => {
    const { itens } = aplicarAditivo({
      itens: [reboco],
      aditivo: {
        ...vazio,
        inclusoes: [{ id: "n-1", codigo: null, descricao: "Rodapé", etapa: null, unidade: "m", quantidade: 100_000, precoReferencia: 1000 }],
      },
      desconto: 25,
      regra: "SIMPLES",
    });
    expect(itens[1]!.precoUnitario).toBe(750);
    expect(itens[1]!.precoReferencia).toBe(1000);
  });

  it("calcula o acrescido e o suprimido em valor", () => {
    const { itens, linhas } = aplicar({
      acrescimos: [{ item_id: "i-1", quantidade: 200_000 }],
      supressoes: [{ item_id: "i-2", quantidade: 500_000 }],
    });
    // +2 m² × 50 = 100; −5 m² × 10 = 50
    expect(valoresDoAditivo({ antes: [reboco, pintura], depois: itens, linhas })).toEqual({
      valorAcrescido: 10_000,
      valorSuprimido: 5000,
    });
  });
});

describe("validateAditivoItens", () => {
  const run = (aditivo: Partial<AditivoItensInput>, prazo = 0) =>
    validateAditivoItens({ itens: [reboco, pintura], aditivo: { ...vazio, ...aditivo }, prazoAcrescidoDias: prazo });

  it("exige item ou prazo", () => {
    expect(() => run({})).toThrow(/at least one item or the deadline/);
    expect(() => run({}, 30)).not.toThrow();
  });

  it("recusa item fora do orçamento, repetido ou quantidade inválida", () => {
    expect(() => run({ acrescimos: [{ item_id: "x", quantidade: 1 }] })).toThrow(/not in the budget/);
    expect(() =>
      run({ acrescimos: [{ item_id: "i-1", quantidade: 1 }], supressoes: [{ item_id: "i-1", quantidade: 1 }] }),
    ).toThrow(/twice/);
    expect(() => run({ supressoes: [{ item_id: "i-1", quantidade: 0 }] })).toThrow(/Invalid/);
  });
});

describe("aditivo contra o medido", () => {
  it("não suprime o que já foi medido nem o rascunho", () => {
    // 10 m², 6 medidos e 2 no rascunho: cabem 2 de supressão
    const run = (quantidade: number) => {
      const { itens } = aplicar({ supressoes: [{ item_id: "i-1", quantidade }] }, [reboco]);
      validateOrcamentoChange({
        atuais: [reboco],
        novos: itens,
        medidoFechado: qtd([["i-1", 600_000]]),
        rascunho: qtd([["i-1", 200_000]]),
      });
    };
    expect(() => run(200_000)).not.toThrow();
    expect(() => run(200_001)).toThrow(/draft medição/);
  });

  it("aceita o item incluído (id gerado) na conferência contra o medido", () => {
    const aplicado = aplicar({
      supressoes: [{ item_id: "i-1", quantidade: 200_000 }],
      inclusoes: [{ id: "n-1", codigo: null, descricao: "Rodapé", etapa: null, unidade: "m", quantidade: 300_000, precoReferencia: 2000 }],
    });
    expect(() =>
      validateAditivoContraMedido({ atuais: [reboco, pintura], aplicado, medidoFechado: qtd([["i-1", 800_000]]) }),
    ).not.toThrow();
    expect(() =>
      validateAditivoContraMedido({ atuais: [reboco, pintura], aplicado, medidoFechado: qtd([["i-1", 800_001]]) }),
    ).toThrow(/already measured/);
  });

  it("acréscimo libera saldo para medir além da quantidade original", () => {
    const { itens } = aplicar({ acrescimos: [{ item_id: "i-1", quantidade: 500_000 }] }, [reboco]);
    const panorama = computePanorama({ itens: itens.map((i) => ({ ...i, id: i.id! })), medidoFechado: qtd([["i-1", 1_000_000]]), rascunho: qtd() });
    expect(panorama.itens[0]!.saldo).toBe(500_000);
    expect(panorama.itens[0]!.acrescido).toBe(500_000);
  });
});

describe("total ajustado com acréscimo", () => {
  // Total ajustado de 10 m²: R$ 499,99 (truncado da planilha)
  const ajustado = { ...reboco, valorTotal: 49_999 };

  it("o acréscimo soma pelo preço e o medido por inteiro vale o orçado", () => {
    const comAcrescimo = { ...ajustado, quantidadeAcrescida: 200_000 };
    expect(valorOrcadoItem(comAcrescimo)).toBe(49_999 + 10_000);
    expect(valorAcumuladoItem(comAcrescimo, quantidadeEfetiva(comAcrescimo))).toBe(valorOrcadoItem(comAcrescimo));
  });

  it("acrescentar a item medido por inteiro não muda o valor já medido", () => {
    const { itens } = aplicar({ acrescimos: [{ item_id: "i-1", quantidade: 200_000 }] }, [ajustado]);
    expect(() =>
      validateOrcamentoChange({ atuais: [ajustado], novos: itens, medidoFechado: qtd([["i-1", 1_000_000]]) }),
    ).not.toThrow();
  });
});

describe("reverterAditivo", () => {
  it("desfaz acréscimo, supressão e tira o item incluído", () => {
    const aplicado = aplicar({
      acrescimos: [{ item_id: "i-1", quantidade: 200_000 }],
      supressoes: [{ item_id: "i-2", quantidade: 500_000 }],
      inclusoes: [{ id: "n-1", codigo: null, descricao: "Rodapé", etapa: null, unidade: "m", quantidade: 300_000, precoReferencia: 2000 }],
    });
    const depois = aplicado.itens.map((i, index) => ({ ...reboco, ...i, id: i.id!, ordem: index + 1 }));
    const revertido = reverterAditivo({ itens: depois, linhas: aplicado.linhas, desconto: 0, regra: "SIMPLES" });
    expect(revertido.map((i) => [i.id, i.quantidadeAcrescida, i.quantidadeSuprimida])).toEqual([
      ["i-1", 0, 0],
      ["i-2", 0, 0],
    ]);
  });
});

describe("editor com aditivos", () => {
  const tocado: ItemPlanilhaCompleto = {
    ...pintura,
    quantidadeSuprimida: 500_000,
    aditivo: { incluidoPor: null, suprimido: 500_000, temLinhas: true },
  };
  const incluido: ItemPlanilhaCompleto = {
    ...reboco,
    id: "n-1",
    aditivo: { incluidoPor: 1, suprimido: 0, temLinhas: true },
  };
  const input = (item: ItemPlanilhaCompleto, patch: Partial<OrcamentoItemInput> = {}): OrcamentoItemInput => ({
    id: item.id,
    codigo: null,
    descricao: item.descricao,
    etapa: null,
    unidade: item.unidade,
    quantidade: item.quantidade,
    quantidadeSuprimida: item.quantidadeSuprimida ?? 0,
    precoUnitario: item.precoUnitario,
    valorTotal: null,
    precoReferencia: item.precoReferencia ?? null,
    ...patch,
  });

  it("não remove item tocado por aditivo", () => {
    expect(() => validateEdicaoAditivos({ atuais: [tocado, incluido], novos: [input(incluido)] })).toThrow(/delete the aditivo/);
  });

  it("não muda a quantidade do item incluído nem baixa a supressão do aditivo", () => {
    expect(() =>
      validateEdicaoAditivos({ atuais: [tocado, incluido], novos: [input(tocado), input(incluido, { quantidade: 1 })] }),
    ).toThrow(/included by aditivo 1/);
    expect(() =>
      validateEdicaoAditivos({
        atuais: [tocado, incluido],
        novos: [input(tocado, { quantidadeSuprimida: 400_000 }), input(incluido)],
      }),
    ).toThrow(/below what the aditivos suppressed/);
    expect(() =>
      validateEdicaoAditivos({
        atuais: [tocado, incluido],
        novos: [input(tocado, { quantidadeSuprimida: 600_000 }), input(incluido)],
      }),
    ).not.toThrow();
  });

  it("o editor recebe os acréscimos gravados", () => {
    const gravado = { ...reboco, quantidadeAcrescida: 200_000 };
    expect(comAcrescimos([gravado], [input(reboco), input(reboco, { id: undefined })]).map((i) => i.quantidadeAcrescida)).toEqual([
      200_000, 0,
    ]);
  });
});

describe("valorOriginalItem", () => {
  it("ignora acréscimo e supressão; item incluído por aditivo vale 0", () => {
    expect(valorOriginalItem({ ...reboco, quantidadeAcrescida: 200_000, quantidadeSuprimida: 100_000 } as never)).toBe(50_000);
    expect(valorOriginalItem({ ...reboco, aditivo: { incluidoPor: 2, suprimido: 0, temLinhas: true } })).toBe(0);
  });
});
