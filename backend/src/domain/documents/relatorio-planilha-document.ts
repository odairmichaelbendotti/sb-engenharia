import { DomainError } from "../errors/DomainError.js";
import { valorOriginalItem } from "../medicao/aditivo.js";
import { computePanorama, valorItem, type PanoramaItem } from "../medicao/medicao-calc.js";
import { somarQuantidades } from "../medicao/medicao-resumo.js";
import { gruposPorEtapa, type ItemPlanilhaCompleto } from "../medicao/planilha-medicao.js";
import type { AditivoRegistro, RelatorioPlanilhaData } from "../repositories/IMedicaoRepository.js";
import { formatQuantidade } from "./medicao-document.js";
import { formatCnpj, formatDataCurta, formatEdificacao, formatMoeda, formatPercentual } from "./ordem-servico-document.js";

// Relatórios da planilha da OS em PDF: o que falta medir, o que já foi medido, o que foi suprimido e
// a OS original (sem aditivo nem supressão). Contam só as medições fechadas (o rascunho é trabalho
// interno e a empresa também baixa os relatórios)

export const RELATORIO_TIPOS = ["FALTA_MEDIR", "MEDIDOS", "SUPRIMIDOS", "ORIGINAL"] as const;
export type RelatorioTipo = (typeof RELATORIO_TIPOS)[number];

export function parseRelatorioTipo(value: unknown): RelatorioTipo {
  if (typeof value === "string" && (RELATORIO_TIPOS as readonly string[]).includes(value)) {
    return value as RelatorioTipo;
  }
  throw new DomainError(`Invalid report type; use one of ${RELATORIO_TIPOS.join(", ")}`);
}

const TITULOS: Record<RelatorioTipo, { titulo: string; descricao: string; arquivo: string }> = {
  FALTA_MEDIR: {
    titulo: "Itens a medir",
    descricao: "Itens com saldo a medir: orçado, já medido e o que falta, em quantidade e valor.",
    arquivo: "Falta-medir",
  },
  MEDIDOS: {
    titulo: "Itens medidos",
    descricao: "Itens com medição: quantidade e valor acumulados nas medições fechadas.",
    arquivo: "Medidos",
  },
  SUPRIMIDOS: {
    titulo: "Itens suprimidos",
    descricao: "Itens com supressão: a quantidade que saiu do contrato, a origem e o valor.",
    arquivo: "Suprimidos",
  },
  ORIGINAL: {
    titulo: "Ordem de Serviço original",
    descricao: "Itens como emitidos na OS, sem os acréscimos, itens novos e supressões posteriores.",
    arquivo: "OS-original",
  },
};

export type RelatorioColuna = { titulo: string; largura: string; num?: boolean };

export type RelatorioLinha = {
  item: string;
  codigo: string;
  descricao: string;
  unidade: string;
  // Valores já formatados, na ordem das colunas variáveis
  celulas: string[];
  // Nota curta embaixo da descrição (ex.: "incluído no ADT 1")
  nota: string;
};

// Faixa de etapa antes da linha `inicio`, com o subtotal da coluna de valor do relatório
export type RelatorioEtapa = { titulo: string; inicio: number; total: string };

export type RelatorioPlanilhaModel = {
  tipo: RelatorioTipo;
  titulo: string;
  descricao: string;
  arquivo: string;
  ordemServico: string;
  contrato: string;
  processo: string;
  empresa: string;
  cnpj: string;
  obra: string;
  edificacao: string;
  lote: string;
  emitidoEm: string;
  // Até que medição o relatório considera
  base: string;
  resumo: { label: string; valor: string; sub: string; destaque?: boolean }[];
  colunas: RelatorioColuna[];
  linhas: RelatorioLinha[];
  etapas: RelatorioEtapa[];
  total: { rotulo: string; valor: string };
  vazio: string;
  nota: string;
};

const moeda = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const valor = (centavos: number) => moeda.format(centavos / 100);
const reais = (centavos: number) => formatMoeda(centavos / 100);
const percentual = (parte: number, todo: number) =>
  formatPercentual(todo > 0 ? Math.round((parte / todo) * 10_000) / 100 : 0);

type Linha = { item: ItemPlanilhaCompleto; panorama: PanoramaItem };

/** Origem da supressão do item: avulsa (editor) e/ou os aditivos que suprimiram. */
function origemSupressao(item: ItemPlanilhaCompleto, aditivos: readonly AditivoRegistro[]): string {
  const partes: string[] = [];
  let porAditivos = 0;
  for (const aditivo of aditivos) {
    const linha = aditivo.linhas.find((l) => l.item_id === item.id && l.tipo === "SUPRESSAO");
    if (!linha) continue;
    porAditivos += linha.quantidade;
    partes.push(`ADT ${aditivo.numero}`);
  }
  if ((item.quantidadeSuprimida ?? 0) > porAditivos) partes.unshift("avulsa");
  return partes.join(" + ");
}

/** Monta o relatório da planilha da OS do tipo pedido, já formatado. */
export function buildRelatorioPlanilhaModel({
  data,
  aditivos,
  tipo,
  emitidoEm,
}: {
  data: RelatorioPlanilhaData;
  aditivos: readonly AditivoRegistro[];
  tipo: RelatorioTipo;
  emitidoEm: Date;
}): RelatorioPlanilhaModel {
  const { planilha, ordemServico, contrato, obra, lote } = data;
  const fechadas = planilha.medicoes.filter((m) => m.status === "FECHADA");
  const panorama = computePanorama({ itens: planilha.itens, medidoFechado: somarQuantidades(fechadas), rascunho: new Map() });
  const todas: Linha[] = planilha.itens.map((item, index) => ({ item, panorama: panorama.itens[index]! }));
  const ultima = fechadas.at(-1);
  const t = panorama.totais;
  const valorOriginal = planilha.itens.reduce((acc, i) => acc + valorOriginalItem(i), 0);

  // Colunas, filtro e valor principal de cada tipo
  const unitario = (l: Linha) => valor(l.item.precoUnitario);
  const config: Record<
    RelatorioTipo,
    {
      filtro: (l: Linha) => boolean;
      colunas: RelatorioColuna[];
      celulas: (l: Linha) => string[];
      valor: (l: Linha) => number;
      total: string;
      card: string;
      vazio: string;
    }
  > = {
    FALTA_MEDIR: {
      filtro: (l) => l.panorama.saldo > 0,
      colunas: [
        { titulo: "Qtd. orçada", largura: "22mm", num: true },
        { titulo: "Medido", largura: "22mm", num: true },
        { titulo: "Falta medir", largura: "22mm", num: true },
        { titulo: "Preço unit. (R$)", largura: "22mm", num: true },
        { titulo: "Valor a medir (R$)", largura: "26mm", num: true },
      ],
      celulas: (l) => [
        formatQuantidade(l.panorama.orcado),
        formatQuantidade(l.panorama.medido),
        formatQuantidade(l.panorama.saldo),
        unitario(l),
        valor(l.panorama.valorSaldo),
      ],
      valor: (l) => l.panorama.valorSaldo,
      total: "Total a medir",
      card: "Falta medir",
      vazio: "Todos os itens já foram medidos por inteiro.",
    },
    MEDIDOS: {
      filtro: (l) => l.panorama.medido > 0,
      colunas: [
        { titulo: "Qtd. orçada", largura: "22mm", num: true },
        { titulo: "Medido acum.", largura: "22mm", num: true },
        { titulo: "% do item", largura: "16mm", num: true },
        { titulo: "Preço unit. (R$)", largura: "22mm", num: true },
        { titulo: "Valor medido (R$)", largura: "26mm", num: true },
        { titulo: "Saldo", largura: "20mm", num: true },
      ],
      celulas: (l) => [
        formatQuantidade(l.panorama.orcado),
        formatQuantidade(l.panorama.medido),
        percentual(l.panorama.medido, l.panorama.orcado),
        unitario(l),
        valor(l.panorama.valorMedido),
        l.panorama.saldo > 0 ? formatQuantidade(l.panorama.saldo) : "–",
      ],
      valor: (l) => l.panorama.valorMedido,
      total: "Total medido",
      card: "Medido",
      vazio: "Nenhum item foi medido em medição fechada.",
    },
    SUPRIMIDOS: {
      filtro: (l) => (l.item.quantidadeSuprimida ?? 0) > 0,
      colunas: [
        { titulo: "Qtd. contratada", largura: "22mm", num: true },
        { titulo: "Suprimido", largura: "22mm", num: true },
        { titulo: "Origem", largura: "24mm" },
        { titulo: "Qtd. que vale", largura: "22mm", num: true },
        { titulo: "Preço unit. (R$)", largura: "22mm", num: true },
        { titulo: "Valor suprimido (R$)", largura: "26mm", num: true },
      ],
      celulas: (l) => [
        formatQuantidade(l.item.quantidade + (l.item.quantidadeAcrescida ?? 0)),
        formatQuantidade(l.item.quantidadeSuprimida ?? 0),
        origemSupressao(l.item, aditivos),
        formatQuantidade(l.panorama.orcado),
        unitario(l),
        valor(valorItem(l.item.quantidadeSuprimida ?? 0, l.item.precoUnitario)),
      ],
      valor: (l) => valorItem(l.item.quantidadeSuprimida ?? 0, l.item.precoUnitario),
      total: "Total suprimido",
      card: "Suprimido",
      vazio: "Nenhum item tem supressão.",
    },
    ORIGINAL: {
      filtro: (l) => l.item.aditivo?.incluidoPor == null,
      colunas: [
        { titulo: "Quantidade", largura: "24mm", num: true },
        { titulo: "Preço unit. (R$)", largura: "24mm", num: true },
        { titulo: "Total (R$)", largura: "28mm", num: true },
      ],
      celulas: (l) => [formatQuantidade(l.item.quantidade), unitario(l), valor(valorOriginalItem(l.item))],
      valor: (l) => valorOriginalItem(l.item),
      total: "Valor original da OS",
      card: "Valor original",
      vazio: "A OS não tem itens.",
    },
  };

  const c = config[tipo];
  const selecionadas = todas.filter(c.filtro);
  const totalTipo = selecionadas.reduce((acc, l) => acc + c.valor(l), 0);

  // Faixas de etapa sobre os itens do relatório, com o subtotal do valor principal
  const etapas: RelatorioEtapa[] = [];
  let inicio = 0;
  for (const grupo of gruposPorEtapa(selecionadas.map((l) => ({ ...l, etapa: l.item.etapa ?? null })))) {
    if (grupo.etapa !== null) {
      etapas.push({ titulo: grupo.etapa, inicio, total: valor(grupo.itens.reduce((acc, l) => acc + c.valor(l), 0)) });
    }
    inicio += grupo.itens.length;
  }

  const notaDoItem = (l: Linha) => {
    const notas: string[] = [];
    if (l.item.aditivo?.incluidoPor != null) notas.push(`incluído no ADT ${l.item.aditivo.incluidoPor}`);
    if (tipo !== "ORIGINAL" && (l.item.quantidadeAcrescida ?? 0) > 0) {
      notas.push(`+${formatQuantidade(l.item.quantidadeAcrescida!)} aditivo`);
    }
    if (tipo !== "ORIGINAL" && tipo !== "SUPRIMIDOS" && (l.item.quantidadeSuprimida ?? 0) > 0) {
      notas.push(`−${formatQuantidade(l.item.quantidadeSuprimida!)} suprimido`);
    }
    return notas.join(" · ");
  };

  const titulos = TITULOS[tipo];
  const os = ordemServico.numero.replace(/[\/:*?"<>|]+/g, "-");
  return {
    tipo,
    titulo: titulos.titulo,
    descricao: titulos.descricao,
    arquivo: `${titulos.arquivo}-${os}.pdf`,
    ordemServico: ordemServico.numero,
    contrato: contrato.identificador,
    processo: contrato.ePag,
    empresa: contrato.company.name,
    cnpj: formatCnpj(contrato.company.cnpj),
    obra: obra?.nome ?? "",
    edificacao: formatEdificacao(obra),
    lote: lote ? `${String(lote.numero).padStart(2, "0")} – ${lote.nome}` : "",
    emitidoEm: formatDataCurta(new Date(emitidoEm.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }))),
    base: ultima
      ? `Medições fechadas até a nº ${String(ultima.numero).padStart(2, "0")} (período até ${formatDataCurta(ultima.periodoFim)})`
      : "Nenhuma medição fechada",
    // Valor original, orçado atual e medido; o quarto quadro é o total deste relatório (na OS
    // original e nos medidos, que já são o primeiro e o terceiro, entra o saldo a medir)
    resumo: [
      {
        label: "Valor original",
        valor: reais(valorOriginal),
        sub: "OS sem aditivo nem supressão",
        destaque: tipo === "ORIGINAL",
      },
      { label: "Orçado atual", valor: reais(t.valorOrcado), sub: "com aditivos e supressões" },
      {
        label: "Medido",
        valor: reais(t.valorMedido),
        sub: `${percentual(t.valorMedido, t.valorOrcado)} do orçado`,
        destaque: tipo === "MEDIDOS",
      },
      tipo === "ORIGINAL" || tipo === "MEDIDOS"
        ? { label: "Saldo a medir", valor: reais(t.valorSaldo), sub: "para as próximas medições" }
        : {
            label: c.card,
            valor: reais(totalTipo),
            sub: `${selecionadas.length} ${selecionadas.length === 1 ? "item" : "itens"} neste relatório`,
            destaque: true,
          },
    ],
    colunas: c.colunas,
    linhas: selecionadas.map((l) => ({
      item: String(l.item.ordem),
      codigo: l.item.codigo ?? "",
      descricao: l.item.descricao,
      unidade: l.item.unidade,
      celulas: c.celulas(l),
      nota: notaDoItem(l),
    })),
    etapas,
    total: { rotulo: c.total, valor: valor(totalTipo) },
    vazio: c.vazio,
    nota:
      tipo === "SUPRIMIDOS"
        ? "Valor suprimido = quantidade suprimida × preço unitário (com BDI e desconto do lote)."
        : tipo === "ORIGINAL"
          ? "Quantidades e totais da OS original; itens incluídos por aditivo ficam de fora."
          : "Preços unitários com BDI e desconto do lote. Só contam as medições fechadas.",
  };
}
