import { DomainError } from "../errors/DomainError.js";
import { normalizeUnidade } from "../normalization/text-normalizers.js";

// Quantidades são gravadas em cem-milésimos da unidade (3,5 m² = 350000; 10,44736 kg = 1044736),
// como o dinheiro em centavos: a conta usa 5 casas, como as planilhas, e "medido = orçado" fica exato.
// A tela mostra 2 casas
export const QTD_ESCALA = 100_000;
export const QTD_CASAS = 5;
// Maior valor de uma coluna Int do Postgres (centavos)
export const INT_MAX = 2_147_483_647;
// Maior quantidade interna aceita (coluna BIGINT; fica longe do limite seguro do JS)
export const QTD_MAX = 100_000_000_000_000;
export const DESCRICAO_ITEM_MAX = 500;
export const ETAPA_MAX = 120;
export const UNIDADE_MAX = 20;
export const CODIGO_ITEM_MAX = 40;
export const ORCAMENTO_ITENS_MAX = 500;

/** Quantidade decimal da API → unidade interna (5 casas). Mais casas são arredondadas. */
export function toQtdInterna(quantidade: number): number {
  // toFixed evita o resto do ponto flutuante (1,6245 × 100000 = 162449,99...)
  return Math.round(Number((quantidade * QTD_ESCALA).toFixed(2)));
}

export function fromQtdInterna(quantidade: number): number {
  return quantidade / QTD_ESCALA;
}

/**
 * Valor de uma quantidade de um item, em centavos, arredondado meio para cima.
 * Feito em BigInt: quantidade interna × centavos passa de 2^53 com valores grandes.
 */
export function valorItem(quantidadeMil: number, precoCent: number): number {
  const produto = BigInt(quantidadeMil) * BigInt(precoCent);
  const escala = BigInt(QTD_ESCALA);
  return Number((produto + escala / 2n) / escala);
}

// Como os preços do orçamento foram informados (OrdemServico.precoBase)
export type PrecoBase = "COM_BDI" | "COM_BDI_E_DESCONTO";
export const PRECO_BASES: readonly PrecoBase[] = ["COM_BDI", "COM_BDI_E_DESCONTO"];

// Desconto em porcentagem com até 4 casas, levado a milionésimos para a conta ser em inteiros
const DESCONTO_ESCALA = 1_000_000;

// Como o desconto é aplicado em cada preço no modo COM_BDI (OrdemServico.regraDesconto)
export type RegraDesconto = "SIMPLES" | "SCOAM";
export const REGRAS_DESCONTO: readonly RegraDesconto[] = ["SIMPLES", "SCOAM"];

/**
 * Preço com BDI menos o desconto (porcentagem), conta em BigInt, sem ponto flutuante.
 * SIMPLES: preço × (1 − desconto) arredondado no centavo; é só o preço de referência da medição
 * parcial, o total da linha sai de `totalLinhaComDesconto`.
 * SCOAM: o valor do desconto é truncado, como na planilha SCOAM (preço − TRUNCAR(preço × desconto)).
 */
export function precoComDesconto(precoCent: number, desconto: number, regra: RegraDesconto = "SIMPLES"): number {
  const descontoMilionesimos = BigInt(Math.round(desconto * 10_000));
  const preco = BigInt(precoCent);
  if (regra === "SCOAM") return Number(preco - (preco * descontoMilionesimos) / BigInt(DESCONTO_ESCALA));
  const escala = BigInt(DESCONTO_ESCALA);
  return Number((preco * (escala - descontoMilionesimos) + escala / 2n) / escala);
}

/**
 * Total da linha no desconto simples, como a planilha: o total com BDI da linha (quantidade × preço
 * c/ BDI, truncado no centavo) × (1 − desconto), arredondado no centavo; o preço unitário com
 * desconto não é cortado antes. Ex.: 235 × 0,82 = 192,70 × 0,694 = 133,73.
 */
export function totalLinhaComDesconto(quantidade: number, precoReferenciaCent: number, desconto: number): number {
  const totalComBdi = BigInt(valorItemTruncado(quantidade, precoReferenciaCent));
  const fator = BigInt(DESCONTO_ESCALA - Math.round(desconto * 10_000));
  const escala = BigInt(DESCONTO_ESCALA);
  return Number((totalComBdi * fator + escala / 2n) / escala);
}

/** Quantidade × preço truncado no centavo (o total do item na planilha SCOAM). */
export function valorItemTruncado(quantidadeMil: number, precoCent: number): number {
  return Number((BigInt(quantidadeMil) * BigInt(precoCent)) / BigInt(QTD_ESCALA));
}

/**
 * Total ajustado que a regra de desconto impõe ao item lançado só com BDI, quando difere de
 * quantidade × preço unitário (nulo = igual): na SIMPLES, o total da linha com desconto
 * (`totalLinhaComDesconto`); na SCOAM, o total truncado. Item com supressão não tem total ajustado.
 */
export function totalPorRegra(
  item: Pick<ItemPlanilha, "quantidade" | "quantidadeSuprimida" | "precoUnitario"> & { precoReferencia: number },
  regra: RegraDesconto,
  desconto: number,
): number | null {
  if ((item.quantidadeSuprimida ?? 0) > 0) return null;
  const total =
    regra === "SCOAM"
      ? valorItemTruncado(item.quantidade, item.precoUnitario)
      : totalLinhaComDesconto(item.quantidade, item.precoReferencia, desconto);
  return total === valorItem(item.quantidade, item.precoUnitario) ? null : total;
}

// Item da planilha em unidades internas (milésimos e centavos)
export type ItemPlanilha = {
  id: string;
  descricao: string;
  unidade: string;
  quantidade: number;
  // Parte da quantidade que saiu do contrato (supressão), em milésimos; ausente = 0
  quantidadeSuprimida?: number;
  // Acréscimos de aditivos (a quantidade continua sendo a da OS original); ausente = 0
  quantidadeAcrescida?: number;
  // Aditivos que tocaram o item: o editor não desfaz o que eles fizeram (ver aditivo.ts)
  aditivo?: ItemAditivoInfo;
  // Preço que vale nas medições (com BDI e desconto)
  precoUnitario: number;
  // Total digitado para bater com a planilha de referência; nulo = quantidade × preço
  valorTotal: number | null;
  // Preço com BDI digitado, quando o sistema aplicou o desconto; ausente no snapshot da medição
  precoReferencia?: number | null;
};

// O que os aditivos fizeram no item
export type ItemAditivoInfo = {
  // Número do aditivo que incluiu o item; nulo = item da OS original
  incluidoPor: number | null;
  // Parte da supressão que veio de aditivos (o editor não baixa abaixo disso)
  suprimido: number;
  // Algum aditivo tem linha neste item (o item não sai pelo editor)
  temLinhas: boolean;
};

type ValoresItem = Pick<
  ItemPlanilha,
  "quantidade" | "precoUnitario" | "valorTotal" | "quantidadeSuprimida" | "quantidadeAcrescida"
>;

/** Quantidade contratada com os aditivos: a original mais os acréscimos. */
export function quantidadeContratada(item: Pick<ItemPlanilha, "quantidade" | "quantidadeAcrescida">): number {
  return item.quantidade + (item.quantidadeAcrescida ?? 0);
}

/** Quantidade que vale no orçamento: a original mais os acréscimos, menos a suprimida. */
export function quantidadeEfetiva(
  item: Pick<ItemPlanilha, "quantidade" | "quantidadeSuprimida" | "quantidadeAcrescida">,
): number {
  return quantidadeContratada(item) - (item.quantidadeSuprimida ?? 0);
}

// Com supressão, o total ajustado (da quantidade cheia) deixa de valer
function totalAjustado(item: ValoresItem): number | null {
  return (item.quantidadeSuprimida ?? 0) > 0 ? null : item.valorTotal;
}

/**
 * Maior diferença aceita entre o total ajustado e quantidade × preço, em centavos: meio centavo
 * por unidade (preço com casas escondidas, ex. BDI × desconto) mais um centavo (total truncado).
 */
export function folgaValorTotal(quantidadeMil: number): number {
  return Math.ceil(quantidadeMil / (2 * QTD_ESCALA)) + 1;
}

/**
 * Valor orçado do item: quantidade efetiva × preço. Com total ajustado (da quantidade original), ele
 * vale e o acréscimo de aditivo soma pelo preço, como o medido acima da quantidade original.
 */
export function valorOrcadoItem(item: ValoresItem): number {
  if (totalAjustado(item) === null) return valorItem(quantidadeEfetiva(item), item.precoUnitario);
  return valorAcumuladoItem(item, quantidadeEfetiva(item));
}

/**
 * Valor de uma quantidade acumulada do item. Com total ajustado, o parcial segue quantidade × preço
 * (limitado ao total) e o item medido por inteiro vale o total: a última medição absorve a diferença.
 */
export function valorAcumuladoItem(item: ValoresItem, quantidadeMil: number): number {
  const calculado = valorItem(quantidadeMil, item.precoUnitario);
  const total = totalAjustado(item);
  if (total === null) return calculado;
  if (quantidadeMil < item.quantidade) return Math.min(calculado, total);
  // Acima da quantidade original (acréscimo de aditivo, ou rascunho lançado antes de o orçamento
  // diminuir) soma o excedente pelo preço
  return total + calculado - valorItem(item.quantidade, item.precoUnitario);
}

// Quantidade por item (milésimos)
export type QuantidadesPorItem = ReadonlyMap<string, number>;

export type PanoramaItem = {
  item_id: string;
  // Quantidade efetiva (contratada + acrescida − suprimida)
  orcado: number;
  suprimido: number;
  acrescido: number;
  valorOrcado: number;
  // Soma das medições fechadas
  medido: number;
  valorMedido: number;
  saldo: number;
  valorSaldo: number;
  // Quantidade no rascunho aberto (não conta no medido)
  rascunho: number;
  // O rascunho passou do saldo (ex.: o orçamento mudou depois que ele foi lançado)
  excedeSaldo: boolean;
  completo: boolean;
};

export type PanoramaTotais = {
  valorOrcado: number;
  valorMedido: number;
  valorSaldo: number;
  valorRascunho: number;
};

/**
 * Orçado, medido e saldo de cada item. Os valores medidos saem da diferença dos valores
 * acumulados, então a soma das medições de um item bate centavo a centavo com o orçado.
 */
export function computePanorama({
  itens,
  medidoFechado,
  rascunho,
}: {
  itens: readonly ItemPlanilha[];
  medidoFechado: QuantidadesPorItem;
  rascunho: QuantidadesPorItem;
}): { itens: PanoramaItem[]; totais: PanoramaTotais } {
  const linhas = itens.map((item): PanoramaItem => {
    const medido = medidoFechado.get(item.id) ?? 0;
    const emRascunho = rascunho.get(item.id) ?? 0;
    const valorOrcado = valorOrcadoItem(item);
    const valorMedido = valorAcumuladoItem(item, medido);
    const orcado = quantidadeEfetiva(item);
    const saldo = orcado - medido;
    return {
      item_id: item.id,
      orcado,
      suprimido: item.quantidadeSuprimida ?? 0,
      acrescido: item.quantidadeAcrescida ?? 0,
      valorOrcado,
      medido,
      valorMedido,
      saldo,
      valorSaldo: valorOrcado - valorMedido,
      rascunho: emRascunho,
      excedeSaldo: emRascunho > saldo,
      completo: saldo <= 0,
    };
  });

  const totais = linhas.reduce<PanoramaTotais>(
    (acc, l, i) => {
      acc.valorOrcado += l.valorOrcado;
      acc.valorMedido += l.valorMedido;
      acc.valorSaldo += l.valorSaldo;
      acc.valorRascunho += valorAcumuladoItem(itens[i]!, l.medido + l.rascunho) - l.valorMedido;
      return acc;
    },
    { valorOrcado: 0, valorMedido: 0, valorSaldo: 0, valorRascunho: 0 },
  );

  return { itens: linhas, totais };
}

export type LinhaMedicao = {
  item_id: string;
  // Quantidade efetiva (contratada + acrescida − suprimida)
  orcado: number;
  suprimido: number;
  acrescido: number;
  // Acumulado das medições fechadas anteriores a esta
  anterior: number;
  esta: number;
  acumulado: number;
  saldo: number;
  valorOrcado: number;
  valorAnterior: number;
  valorEsta: number;
  valorAcumulado: number;
  valorSaldo: number;
};

export type TotaisMedicao = {
  valorOrcado: number;
  valorAnterior: number;
  valorEsta: number;
  valorAcumulado: number;
  valorSaldo: number;
};

/** Planilha de uma medição: anterior, esta, acumulado e saldo de cada item, em quantidade e valor. */
export function computeLinhasMedicao({
  itens,
  anterior,
  esta,
}: {
  itens: readonly ItemPlanilha[];
  anterior: QuantidadesPorItem;
  esta: QuantidadesPorItem;
}): { linhas: LinhaMedicao[]; totais: TotaisMedicao } {
  const linhas = itens.map((item): LinhaMedicao => {
    const qAnterior = anterior.get(item.id) ?? 0;
    const qEsta = esta.get(item.id) ?? 0;
    const acumulado = qAnterior + qEsta;
    const orcado = quantidadeEfetiva(item);
    const valorOrcado = valorOrcadoItem(item);
    const valorAnterior = valorAcumuladoItem(item, qAnterior);
    const valorAcumulado = valorAcumuladoItem(item, acumulado);
    return {
      item_id: item.id,
      orcado,
      suprimido: item.quantidadeSuprimida ?? 0,
      acrescido: item.quantidadeAcrescida ?? 0,
      anterior: qAnterior,
      esta: qEsta,
      acumulado,
      saldo: orcado - acumulado,
      valorOrcado,
      valorAnterior,
      valorEsta: valorAcumulado - valorAnterior,
      valorAcumulado,
      valorSaldo: valorOrcado - valorAcumulado,
    };
  });

  const totais = linhas.reduce<TotaisMedicao>(
    (acc, l) => {
      acc.valorOrcado += l.valorOrcado;
      acc.valorAnterior += l.valorAnterior;
      acc.valorEsta += l.valorEsta;
      acc.valorAcumulado += l.valorAcumulado;
      acc.valorSaldo += l.valorSaldo;
      return acc;
    },
    { valorOrcado: 0, valorAnterior: 0, valorEsta: 0, valorAcumulado: 0, valorSaldo: 0 },
  );

  return { linhas, totais };
}

export type LinhaMedicaoInput = { item_id: string; quantidade: number };

function formatQtd(quantidade: number, unidade: string): string {
  const texto = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    fromQtdInterna(quantidade),
  );
  return `${texto} ${unidade}`;
}

/**
 * Confere as quantidades de uma medição contra o saldo de cada item (orçado − medições fechadas).
 * Lança DomainError com o primeiro problema.
 */
export function validateMedicaoQuantidades({
  itens,
  medidoFechado,
  linhas,
}: {
  itens: readonly ItemPlanilha[];
  medidoFechado: QuantidadesPorItem;
  linhas: readonly LinhaMedicaoInput[];
}): void {
  const porId = new Map(itens.map((i) => [i.id, i]));
  const vistos = new Set<string>();
  for (const linha of linhas) {
    const item = porId.get(linha.item_id);
    if (!item) throw new DomainError("Medição has an item that is not in the budget");
    if (vistos.has(item.id)) throw new DomainError(`Item "${item.descricao}" appears twice in the medição`);
    vistos.add(item.id);
    if (!Number.isInteger(linha.quantidade) || linha.quantidade <= 0 || linha.quantidade > QTD_MAX) {
      throw new DomainError(`Invalid quantity for item "${item.descricao}"`);
    }
    const efetiva = quantidadeEfetiva(item);
    if (efetiva === 0 && item.quantidade > 0) throw new DomainError(`Item "${item.descricao}" was suppressed from the budget`);
    const saldo = efetiva - (medidoFechado.get(item.id) ?? 0);
    if (saldo <= 0) throw new DomainError(`Item "${item.descricao}" is already fully measured`);
    if (linha.quantidade > saldo) {
      throw new DomainError(
        `Quantity for item "${item.descricao}" exceeds the remaining balance (max ${formatQtd(saldo, item.unidade)})`,
      );
    }
  }
}

export type OrcamentoItemInput = {
  // Ausente nos itens novos
  id?: string | undefined;
  codigo: string | null;
  descricao: string;
  // Etapa que agrupa o item; nulo = sem etapa
  etapa: string | null;
  unidade: string;
  quantidade: number;
  // Supressão (milésimos): sai do contrato sem apagar o item; 0 = nenhuma
  quantidadeSuprimida: number;
  // Acréscimos de aditivos: o editor não envia (vem do gravado, ver `comAcrescimos`); ausente = 0
  quantidadeAcrescida?: number;
  // Preço que vale (no modo COM_BDI, já calculado com o desconto)
  precoUnitario: number;
  // Total ajustado; nulo = quantidade × preço. No modo COM_BDI, só o truncado da regra SCOAM
  valorTotal: number | null;
  // Preço com BDI digitado (modo COM_BDI); nulo no modo com desconto
  precoReferencia: number | null;
};

/**
 * Confere a planilha nova contra a atual e o que já foi medido em medições fechadas:
 * item medido não sai, não fica abaixo do medido, não muda de preço nem de unidade e o total
 * ajustado não altera o valor já medido.
 * O total ajustado só pode diferir de quantidade × preço dentro da folga (`folgaValorTotal`).
 * Itens só com quantidade em rascunho mudam à vontade (o rascunho é revalidado ao fechar), menos a
 * supressão: aumentá-la não pode invadir o medido nas fechadas mais o lançado no rascunho aberto.
 */
export function validateOrcamentoChange({
  atuais,
  novos,
  medidoFechado,
  rascunho = new Map(),
}: {
  atuais: readonly ItemPlanilha[];
  novos: readonly OrcamentoItemInput[];
  medidoFechado: QuantidadesPorItem;
  // Quantidades do rascunho aberto; ausente = nenhum
  rascunho?: QuantidadesPorItem;
}): void {
  if (novos.length > ORCAMENTO_ITENS_MAX) {
    throw new DomainError(`The budget can have at most ${ORCAMENTO_ITENS_MAX} items`);
  }
  const atuaisPorId = new Map(atuais.map((i) => [i.id, i]));
  const enviados = new Set<string>();

  novos.forEach((novo, index) => {
    const pos = `Item ${index + 1}`;
    if (!novo.descricao) throw new DomainError(`${pos}: descrição is required`);
    if (novo.descricao.length > DESCRICAO_ITEM_MAX) {
      throw new DomainError(`${pos}: descrição must have at most ${DESCRICAO_ITEM_MAX} characters`);
    }
    if (novo.etapa && novo.etapa.length > ETAPA_MAX) {
      throw new DomainError(`${pos}: etapa must have at most ${ETAPA_MAX} characters`);
    }
    if (!novo.unidade) throw new DomainError(`${pos}: unidade is required`);
    if (novo.unidade.length > UNIDADE_MAX) {
      throw new DomainError(`${pos}: unidade must have at most ${UNIDADE_MAX} characters`);
    }
    if (novo.codigo && novo.codigo.length > CODIGO_ITEM_MAX) {
      throw new DomainError(`${pos}: código must have at most ${CODIGO_ITEM_MAX} characters`);
    }
    if (!Number.isInteger(novo.quantidade) || novo.quantidade <= 0 || novo.quantidade > QTD_MAX) {
      throw new DomainError(`${pos}: quantidade must be greater than zero`);
    }
    if (
      !Number.isInteger(novo.quantidadeSuprimida) ||
      novo.quantidadeSuprimida < 0 ||
      novo.quantidadeSuprimida > quantidadeContratada(novo)
    ) {
      throw new DomainError(`${pos}: quantidade suprimida must be between zero and the item quantity`);
    }
    const acrescida = novo.quantidadeAcrescida ?? 0;
    if (!Number.isInteger(acrescida) || acrescida < 0 || acrescida > QTD_MAX) {
      throw new DomainError(`${pos}: quantidade acrescida is invalid`);
    }
    if (!Number.isInteger(novo.precoUnitario) || novo.precoUnitario < 0 || novo.precoUnitario > INT_MAX) {
      throw new DomainError(`${pos}: preço unitário is invalid`);
    }
    if (novo.precoReferencia !== null) {
      if (!Number.isInteger(novo.precoReferencia) || novo.precoReferencia < 0 || novo.precoReferencia > INT_MAX) {
        throw new DomainError(`${pos}: preço unitário is invalid`);
      }
    }
    if (novo.valorTotal !== null) {
      if (!Number.isInteger(novo.valorTotal) || novo.valorTotal < 0 || novo.valorTotal > INT_MAX) {
        throw new DomainError(`${pos}: valor total is invalid`);
      }
      const diferenca = Math.abs(novo.valorTotal - valorItem(novo.quantidade, novo.precoUnitario));
      if (diferenca > folgaValorTotal(novo.quantidade)) {
        throw new DomainError(`${pos}: valor total is too far from quantidade × preço unitário`);
      }
      if (novo.quantidadeSuprimida > 0) throw new DomainError(`${pos}: valor total cannot be adjusted on a suppressed item`);
    }

    if (novo.id === undefined) return;
    const atual = atuaisPorId.get(novo.id);
    if (!atual) throw new DomainError(`${pos}: item not found in this budget`);
    if (enviados.has(novo.id)) throw new DomainError(`${pos}: item sent twice`);
    enviados.add(novo.id);

    const medido = medidoFechado.get(novo.id) ?? 0;
    // Supressão nova (ou maior) conta também o rascunho: senão ele só estoura ao fechar
    const emRascunho = rascunho.get(novo.id) ?? 0;
    if (
      emRascunho > 0 &&
      novo.quantidadeSuprimida > (atual.quantidadeSuprimida ?? 0) &&
      quantidadeEfetiva(novo) < medido + emRascunho
    ) {
      throw new DomainError(
        `${pos}: the suppression cannot reach what was already measured (${formatQtd(medido, atual.unidade)}) plus the draft medição (${formatQtd(emRascunho, atual.unidade)})`,
      );
    }
    if (medido === 0) return;
    if (quantidadeContratada(novo) < medido) {
      throw new DomainError(
        `${pos}: quantidade cannot be lower than what was already measured (${formatQtd(medido, atual.unidade)})`,
      );
    }
    if (quantidadeEfetiva(novo) < medido) {
      throw new DomainError(
        `${pos}: the suppression cannot reach what was already measured (${formatQtd(medido, atual.unidade)})`,
      );
    }
    if (
      novo.precoUnitario !== atual.precoUnitario ||
      (atual.precoReferencia !== undefined && novo.precoReferencia !== atual.precoReferencia)
    ) {
      throw new DomainError(`${pos}: preço unitário of a measured item cannot change`);
    }
    // O total ajustado pode mudar só se não mexer no valor já medido (ex.: item medido por inteiro)
    if (valorAcumuladoItem(novo, medido) !== valorAcumuladoItem(atual, medido)) {
      throw new DomainError(`${pos}: valor total would change the value already measured`);
    }
    // Compara padronizado: item gravado antes da padronização ("M²") não conta como troca
    if (normalizeUnidade(novo.unidade) !== normalizeUnidade(atual.unidade)) {
      throw new DomainError(`${pos}: unidade of a measured item cannot change`);
    }
  });

  for (const atual of atuais) {
    if (!enviados.has(atual.id) && (medidoFechado.get(atual.id) ?? 0) > 0) {
      throw new DomainError(`Item "${atual.descricao}" was already measured and cannot be removed`);
    }
  }
}

/**
 * Total ajustado já gravado (ex.: planilha com quantidade de mais de 3 casas) continua valendo
 * enquanto o item não muda de quantidade, supressão nem preço; o que vier calculado pela regra
 * de desconto só vale para item novo ou alterado.
 */
export function manterTotaisAjustados<T extends OrcamentoItemInput>(
  atuais: readonly Pick<ItemPlanilha, "id" | "quantidade" | "quantidadeSuprimida" | "precoUnitario" | "valorTotal">[],
  novos: readonly T[],
): T[] {
  const porId = new Map(atuais.map((i) => [i.id, i]));
  return novos.map((novo) => {
    const atual = novo.id === undefined ? undefined : porId.get(novo.id);
    if (
      !atual ||
      atual.valorTotal === null ||
      atual.quantidade !== novo.quantidade ||
      (atual.quantidadeSuprimida ?? 0) !== novo.quantidadeSuprimida ||
      atual.precoUnitario !== novo.precoUnitario
    ) {
      return novo;
    }
    return { ...novo, valorTotal: atual.valorTotal };
  });
}

/**
 * Totais do orçamento em centavos. O valor da OS é a soma dos itens (preços com desconto). O total
 * com BDI é a soma pelo preço de referência quando o sistema aplicou o desconto (truncada item a item,
 * como a planilha); com os preços já descontados (OS antigas), é o valor da OS sem o desconto
 * (arredondado).
 */
export function totaisOrcamento({
  itens,
  precoBase,
  desconto,
  regra = "SIMPLES",
}: {
  itens: readonly Pick<
    ItemPlanilha,
    "quantidade" | "quantidadeSuprimida" | "quantidadeAcrescida" | "precoUnitario" | "valorTotal" | "precoReferencia"
  >[];
  precoBase: PrecoBase;
  desconto: number;
  regra?: RegraDesconto;
}): { totalComBdi: number; valorOs: number } {
  const valorOs = itens.reduce((acc, item) => acc + valorOrcadoItem(item), 0);
  if (precoBase === "COM_BDI") {
    const totalComBdi = itens.reduce(
      (acc, item) => acc + valorItemTruncado(quantidadeEfetiva(item), item.precoReferencia ?? item.precoUnitario),
      0,
    );
    return { totalComBdi, valorOs };
  }
  const fator = 1 - desconto / 100;
  return { totalComBdi: fator > 0 ? Math.round(valorOs / fator) : valorOs, valorOs };
}

type ItemComReferencia = Pick<
  ItemPlanilha,
  "id" | "quantidade" | "quantidadeSuprimida" | "quantidadeAcrescida" | "precoUnitario" | "valorTotal" | "precoReferencia"
>;

/**
 * Preços do orçamento com outro desconto (ex.: a OS antiga recebeu o lote): o item com preço de
 * referência (modo COM_BDI) recebe o desconto de novo pela regra da OS; os demais ficam como estão.
 * Devolve os preços (e totais ajustados) que mudaram e o novo valor da OS (centavos).
 */
export function aplicarDesconto(
  itens: readonly ItemComReferencia[],
  desconto: number,
  regra: RegraDesconto = "SIMPLES",
): { precos: { id: string; precoUnitario: number; valorTotal: number | null }[]; valorOs: number } {
  const precos: { id: string; precoUnitario: number; valorTotal: number | null }[] = [];
  let valorOs = 0;
  for (const item of itens) {
    if (item.precoReferencia === null || item.precoReferencia === undefined) {
      valorOs += valorOrcadoItem(item);
      continue;
    }
    const precoUnitario = precoComDesconto(item.precoReferencia, desconto, regra);
    const valorTotal = totalPorRegra({ ...item, precoUnitario, precoReferencia: item.precoReferencia }, regra, desconto);
    if (precoUnitario !== item.precoUnitario || valorTotal !== item.valorTotal) {
      precos.push({ id: item.id, precoUnitario, valorTotal });
    }
    valorOs += valorOrcadoItem({ ...item, precoUnitario, valorTotal });
  }
  return { precos, valorOs };
}

/**
 * Diferença entre a soma dos itens e o valor da OS (soma dos empenhos), em centavos. Nula quando
 * bate. Salvar o orçamento acerta os empenhos; sobra diferença em OS que ainda não foi salva assim.
 */
export function divergenciaTotal(somaItens: number, valorOs: number): { diferenca: number } | null {
  const diferenca = somaItens - valorOs;
  return diferenca === 0 ? null : { diferenca };
}

// O que o orçamento da OS representa: a parcela da OS (valor da OS = orçamento) ou o contrato
// inteiro (o valor da OS é o empenhado, que pode ficar abaixo do orçamento)
export type EscopoOrcamento = "ORDEM_SERVICO" | "CONTRATO";
export const ESCOPOS_ORCAMENTO: readonly EscopoOrcamento[] = ["ORDEM_SERVICO", "CONTRATO"];

const moedaFormat = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** Centavos → "R$ 1.234,56" para as mensagens de erro */
export function formatCentavos(valor: number): string {
  return moedaFormat.format(valor / 100).replace(/\u00a0/g, " ");
}

/**
 * Orçamento do contrato: o orçado não passa do valor do contrato e o empenhado (soma dos empenhos
 * da OS) não passa do orçado. Lança DomainError com o primeiro problema.
 */
export function validateOrcamentoContrato({
  valorOrcado,
  empenhado,
  contratoValor,
}: {
  valorOrcado: number;
  empenhado: number;
  contratoValor: number;
}): void {
  if (valorOrcado > contratoValor) {
    throw new DomainError(
      `O orçamento (${formatCentavos(valorOrcado)}) passa do valor do contrato (${formatCentavos(contratoValor)}).`,
    );
  }
  if (empenhado > valorOrcado) {
    throw new DomainError(
      `O valor empenhado na OS (${formatCentavos(empenhado)}) passa do orçamento (${formatCentavos(valorOrcado)}).`,
    );
  }
}

/**
 * Orçamento do contrato: a medição só fecha se o acumulado medido (fechadas + esta) couber no que
 * já foi empenhado na OS; o resto espera o próximo empenho.
 */
export function validateMedicaoNoEmpenhado({ valorAcumulado, empenhado }: { valorAcumulado: number; empenhado: number }): void {
  if (valorAcumulado > empenhado) {
    throw new DomainError(
      `A medição acumulada (${formatCentavos(valorAcumulado)}) passa do valor empenhado na OS (${formatCentavos(empenhado)}). ` +
        `Falta empenhar ${formatCentavos(valorAcumulado - empenhado)}.`,
    );
  }
}
