import { DomainError } from "../errors/DomainError.js";
import {
  CODIGO_ITEM_MAX,
  DESCRICAO_ITEM_MAX,
  ETAPA_MAX,
  INT_MAX,
  QTD_MAX,
  UNIDADE_MAX,
  precoComDesconto,
  totalPorRegra,
  validateOrcamentoChange,
  valorOrcadoItem,
  type ItemPlanilha,
  type OrcamentoItemInput,
  type QuantidadesPorItem,
  type RegraDesconto,
} from "./medicao-calc.js";
import type { ItemPlanilhaCompleto } from "./planilha-medicao.js";

// Aditivo à OS: evento que inclui itens novos, acrescenta quantidade a itens existentes, suprime e
// prorroga o prazo. Os totais ficam no item (quantidadeAcrescida, quantidadeSuprimida, aditivo_id)
// e cada linha guarda o que o aditivo fez, para o histórico e para desfazer o último.

export type AditivoLinhaTipo = "INCLUSAO" | "ACRESCIMO" | "SUPRESSAO";
export const ADITIVO_LINHA_TIPOS: readonly AditivoLinhaTipo[] = ["INCLUSAO", "ACRESCIMO", "SUPRESSAO"];

export const DOCUMENTO_ADITIVO_MAX = 120;
export const OBSERVACAO_ADITIVO_MAX = 2000;
export const PRAZO_ADITIVO_MAX_DIAS = 3650;
// Limite de acréscimos da Lei 14.133 (art. 125) sobre o valor original: só aviso
export const LIMITE_ACRESCIMOS_PERCENTUAL = 25;

// Quantidades internas (5 casas) e centavos
export type AditivoLinha = { item_id: string; tipo: AditivoLinhaTipo; quantidade: number };

export type ItemNovoAditivo = {
  // Gerado antes de gravar, para a linha do aditivo apontar para o item
  id: string;
  codigo: string | null;
  descricao: string;
  etapa: string | null;
  unidade: string;
  quantidade: number;
  // Preço com BDI: o desconto da OS é aplicado pela regra dela, como no orçamento
  precoReferencia: number;
};

export type AditivoItensInput = {
  acrescimos: { item_id: string; quantidade: number }[];
  supressoes: { item_id: string; quantidade: number }[];
  inclusoes: ItemNovoAditivo[];
};

type ItemDoAditivo = Pick<
  ItemPlanilhaCompleto,
  | "id"
  | "codigo"
  | "descricao"
  | "etapa"
  | "unidade"
  | "quantidade"
  | "quantidadeSuprimida"
  | "quantidadeAcrescida"
  | "precoUnitario"
  | "valorTotal"
  | "precoReferencia"
>;

function quantidadeValida(quantidade: number): boolean {
  return Number.isInteger(quantidade) && quantidade > 0 && quantidade <= QTD_MAX;
}

/** Item gravado como entrada da planilha (o que o repository grava de volta). */
export function itemComoInput(item: ItemDoAditivo): OrcamentoItemInput {
  return {
    id: item.id,
    codigo: item.codigo,
    descricao: item.descricao,
    etapa: item.etapa,
    unidade: item.unidade,
    quantidade: item.quantidade,
    quantidadeSuprimida: item.quantidadeSuprimida ?? 0,
    quantidadeAcrescida: item.quantidadeAcrescida ?? 0,
    precoUnitario: item.precoUnitario,
    valorTotal: item.valorTotal,
    precoReferencia: item.precoReferencia ?? null,
  };
}

/**
 * Confere o pedido de aditivo antes de aplicar: ao menos um item ou prazo, itens existentes, cada
 * item uma vez só e quantidades positivas. Os limites contra o medido ficam em validateOrcamentoChange.
 */
export function validateAditivoItens({
  itens,
  aditivo,
  prazoAcrescidoDias,
}: {
  itens: readonly Pick<ItemPlanilha, "id" | "descricao">[];
  aditivo: AditivoItensInput;
  prazoAcrescidoDias: number;
}): void {
  const { acrescimos, supressoes, inclusoes } = aditivo;
  if (!Number.isInteger(prazoAcrescidoDias) || prazoAcrescidoDias < 0 || prazoAcrescidoDias > PRAZO_ADITIVO_MAX_DIAS) {
    throw new DomainError("Prazo acrescido is invalid");
  }
  if (acrescimos.length + supressoes.length + inclusoes.length === 0 && prazoAcrescidoDias === 0) {
    throw new DomainError("The aditivo must change at least one item or the deadline");
  }
  const porId = new Map(itens.map((i) => [i.id, i]));
  const vistos = new Set<string>();
  for (const [lista, nome] of [
    [acrescimos, "acréscimo"],
    [supressoes, "supressão"],
  ] as const) {
    for (const linha of lista) {
      const item = porId.get(linha.item_id);
      if (!item) throw new DomainError(`The ${nome} has an item that is not in the budget`);
      if (vistos.has(item.id)) throw new DomainError(`Item "${item.descricao}" appears twice in the aditivo`);
      vistos.add(item.id);
      if (!quantidadeValida(linha.quantidade)) throw new DomainError(`Invalid ${nome} quantity for item "${item.descricao}"`);
    }
  }
  inclusoes.forEach((novo, index) => {
    const pos = `New item ${index + 1}`;
    if (!novo.descricao) throw new DomainError(`${pos}: descrição is required`);
    if (novo.descricao.length > DESCRICAO_ITEM_MAX) {
      throw new DomainError(`${pos}: descrição must have at most ${DESCRICAO_ITEM_MAX} characters`);
    }
    if (novo.etapa && novo.etapa.length > ETAPA_MAX) {
      throw new DomainError(`${pos}: etapa must have at most ${ETAPA_MAX} characters`);
    }
    if (!novo.unidade) throw new DomainError(`${pos}: unidade is required`);
    if (novo.unidade.length > UNIDADE_MAX) throw new DomainError(`${pos}: unidade must have at most ${UNIDADE_MAX} characters`);
    if (novo.codigo && novo.codigo.length > CODIGO_ITEM_MAX) {
      throw new DomainError(`${pos}: código must have at most ${CODIGO_ITEM_MAX} characters`);
    }
    if (!quantidadeValida(novo.quantidade)) throw new DomainError(`${pos}: quantidade must be greater than zero`);
    if (!Number.isInteger(novo.precoReferencia) || novo.precoReferencia < 0 || novo.precoReferencia > INT_MAX) {
      throw new DomainError(`${pos}: preço unitário is invalid`);
    }
  });
}

/**
 * Planilha depois do aditivo: acréscimos somam em `quantidadeAcrescida`, supressões em
 * `quantidadeSuprimida` (o item suprimido perde o total ajustado, como no editor) e os itens novos
 * entram no fim, com o desconto da OS aplicado pela regra dela. Devolve também as linhas do aditivo.
 */
export function aplicarAditivo({
  itens,
  aditivo,
  desconto,
  regra,
}: {
  itens: readonly ItemDoAditivo[];
  aditivo: AditivoItensInput;
  desconto: number;
  regra: RegraDesconto;
}): { itens: OrcamentoItemInput[]; linhas: AditivoLinha[] } {
  const acrescimos = new Map(aditivo.acrescimos.map((l) => [l.item_id, l.quantidade]));
  const supressoes = new Map(aditivo.supressoes.map((l) => [l.item_id, l.quantidade]));

  const atualizados = itens.map((item): OrcamentoItemInput => {
    const base = itemComoInput(item);
    const acrescida = (base.quantidadeAcrescida ?? 0) + (acrescimos.get(item.id) ?? 0);
    const suprimida = base.quantidadeSuprimida + (supressoes.get(item.id) ?? 0);
    return {
      ...base,
      quantidadeAcrescida: acrescida,
      quantidadeSuprimida: suprimida,
      valorTotal: suprimida > 0 ? null : base.valorTotal,
    };
  });

  const incluidos = aditivo.inclusoes.map((novo): OrcamentoItemInput => {
    const precoUnitario = precoComDesconto(novo.precoReferencia, desconto, regra);
    return {
      id: novo.id,
      codigo: novo.codigo,
      descricao: novo.descricao,
      etapa: novo.etapa,
      unidade: novo.unidade,
      quantidade: novo.quantidade,
      quantidadeSuprimida: 0,
      quantidadeAcrescida: 0,
      precoUnitario,
      valorTotal: totalPorRegra(
        { quantidade: novo.quantidade, quantidadeSuprimida: 0, precoUnitario, precoReferencia: novo.precoReferencia },
        regra,
        desconto,
      ),
      precoReferencia: novo.precoReferencia,
    };
  });

  const linhas: AditivoLinha[] = [
    ...aditivo.acrescimos.map((l) => ({ item_id: l.item_id, tipo: "ACRESCIMO" as const, quantidade: l.quantidade })),
    ...aditivo.supressoes.map((l) => ({ item_id: l.item_id, tipo: "SUPRESSAO" as const, quantidade: l.quantidade })),
    ...aditivo.inclusoes.map((n) => ({ item_id: n.id, tipo: "INCLUSAO" as const, quantidade: n.quantidade })),
  ];
  return { itens: [...atualizados, ...incluidos], linhas };
}

/**
 * Confere o resultado do aditivo contra o medido (fechadas e rascunho). Os itens incluídos já têm
 * id gerado, mas para a validação são itens novos: entram sem id.
 */
export function validateAditivoContraMedido({
  atuais,
  aplicado,
  medidoFechado,
  rascunho,
}: {
  atuais: readonly ItemPlanilha[];
  aplicado: { itens: readonly OrcamentoItemInput[]; linhas: readonly AditivoLinha[] };
  medidoFechado: QuantidadesPorItem;
  rascunho?: QuantidadesPorItem;
}): void {
  const incluidos = new Set(aplicado.linhas.filter((l) => l.tipo === "INCLUSAO").map((l) => l.item_id));
  const novos = aplicado.itens.map((item) => {
    if (item.id === undefined || !incluidos.has(item.id)) return item;
    const { id: _incluido, ...semId } = item;
    return semId;
  });
  validateOrcamentoChange({ atuais, novos, medidoFechado, ...(rascunho ? { rascunho } : {}) });
}

/**
 * Planilha sem o aditivo (para excluir o último): tira os acréscimos e as supressões dele e os itens
 * que ele incluiu. O item que volta a ficar sem supressão recupera o total da regra de desconto.
 */
export function reverterAditivo({
  itens,
  linhas,
  desconto,
  regra,
}: {
  itens: readonly ItemDoAditivo[];
  linhas: readonly AditivoLinha[];
  desconto: number;
  regra: RegraDesconto;
}): OrcamentoItemInput[] {
  const porItem = new Map(linhas.map((l) => [l.item_id, l]));
  return itens.flatMap((item): OrcamentoItemInput[] => {
    const linha = porItem.get(item.id);
    const base = itemComoInput(item);
    if (!linha) return [base];
    if (linha.tipo === "INCLUSAO") return [];
    if (linha.tipo === "ACRESCIMO") {
      return [{ ...base, quantidadeAcrescida: Math.max(0, (base.quantidadeAcrescida ?? 0) - linha.quantidade) }];
    }
    const suprimida = Math.max(0, base.quantidadeSuprimida - linha.quantidade);
    const valorTotal =
      suprimida > 0
        ? null
        : base.quantidadeSuprimida > 0 && base.precoReferencia !== null
          ? totalPorRegra(
              { ...base, quantidadeSuprimida: 0, precoReferencia: base.precoReferencia },
              regra,
              desconto,
            )
          : base.valorTotal;
    return [{ ...base, quantidadeSuprimida: suprimida, valorTotal }];
  });
}

/**
 * O editor do orçamento não envia os acréscimos dos aditivos: eles vêm do item gravado.
 */
export function comAcrescimos<T extends OrcamentoItemInput>(
  atuais: readonly Pick<ItemPlanilha, "id" | "quantidadeAcrescida">[],
  novos: readonly T[],
): T[] {
  const porId = new Map(atuais.map((i) => [i.id, i.quantidadeAcrescida ?? 0]));
  return novos.map((novo) => ({ ...novo, quantidadeAcrescida: novo.id === undefined ? 0 : (porId.get(novo.id) ?? 0) }));
}

/**
 * Travas do editor sobre o que os aditivos fizeram: item tocado por aditivo não sai, item incluído
 * por aditivo não muda de quantidade e a supressão não fica abaixo da que veio de aditivos. Para
 * desfazer, exclui-se o aditivo.
 */
export function validateEdicaoAditivos({
  atuais,
  novos,
}: {
  atuais: readonly Pick<ItemPlanilha, "id" | "descricao" | "quantidade" | "aditivo">[];
  novos: readonly OrcamentoItemInput[];
}): void {
  const novosPorId = new Map(novos.flatMap((n) => (n.id ? [[n.id, n] as const] : [])));
  for (const atual of atuais) {
    const info = atual.aditivo;
    if (!info) continue;
    const novo = novosPorId.get(atual.id);
    if (!novo) {
      if (info.temLinhas) {
        throw new DomainError(`Item "${atual.descricao}" was changed by an aditivo and cannot be removed; delete the aditivo instead`);
      }
      continue;
    }
    if (info.incluidoPor !== null && novo.quantidade !== atual.quantidade) {
      throw new DomainError(`Item "${atual.descricao}" was included by aditivo ${info.incluidoPor}: its quantity cannot change`);
    }
    if (novo.quantidadeSuprimida < info.suprimido) {
      throw new DomainError(`Item "${atual.descricao}": the suppression cannot go below what the aditivos suppressed`);
    }
  }
}

/** Valor do item na OS original: quantidade original, sem acréscimo nem supressão. */
export function valorOriginalItem(
  item: Pick<ItemPlanilha, "quantidade" | "precoUnitario" | "valorTotal" | "precoReferencia"> & {
    aditivo?: { incluidoPor: number | null } | undefined;
  },
): number {
  if (item.aditivo?.incluidoPor != null) return 0;
  return valorOrcadoItem({ ...item, quantidadeSuprimida: 0, quantidadeAcrescida: 0 });
}

/**
 * Quanto o aditivo acrescentou e suprimiu (centavos), pela diferença do valor orçado de cada item
 * tocado por ele.
 */
export function valoresDoAditivo({
  antes,
  depois,
  linhas,
}: {
  antes: readonly (Pick<ItemPlanilha, "id"> & Parameters<typeof valorOrcadoItem>[0])[];
  depois: readonly OrcamentoItemInput[];
  linhas: readonly AditivoLinha[];
}): { valorAcrescido: number; valorSuprimido: number } {
  const antesPorId = new Map(antes.map((i) => [i.id, valorOrcadoItem(i)]));
  const depoisPorId = new Map(depois.flatMap((i) => (i.id ? [[i.id, valorOrcadoItem(i)] as const] : [])));
  let valorAcrescido = 0;
  let valorSuprimido = 0;
  for (const linha of linhas) {
    const diferenca = (depoisPorId.get(linha.item_id) ?? 0) - (antesPorId.get(linha.item_id) ?? 0);
    if (linha.tipo === "SUPRESSAO") valorSuprimido += -diferenca;
    else valorAcrescido += diferenca;
  }
  return { valorAcrescido, valorSuprimido };
}
