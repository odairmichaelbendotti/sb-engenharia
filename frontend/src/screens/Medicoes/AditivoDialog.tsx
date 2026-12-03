import { useMemo, useState } from "react";
import { AlertTriangle, CircleMinus, CirclePlus, FilePlus2, ListPlus, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { AditivoPayload, OrcamentoItem, PlanilhaOrcamento } from "../../../types/medicao";
import { useMedicoes } from "../../store/medicoes";
import { formatCurrency } from "../../utils/format-currency";
import { formatValueToCurrencyMask, maskCurrency, parseCurrencyMask } from "../../utils/masks";
import {
  arredondaQtd,
  formatQuantidade,
  parseQuantidade,
  precoComDesconto,
  quantidadeEfetiva,
  sanitizeDecimalInput,
  totalPorRegra,
  valorItem,
} from "../../utils/decimal";
import { ORDEM_SERVICO_ITEM_FIELD_RULES } from "../../utils/normalization/form-rules";
import { cx } from "../../utils/cx";
import { SearchInput } from "../../components/filters/SearchInput";
import {
  Button,
  Field,
  IconButton,
  Input,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  SegmentedControl,
  Table,
  TableBody,
  TableHead,
  Td,
  Textarea,
  Th,
  Tr,
} from "../../components/ui";
import { matchesItemSearch } from "./medicao-progress";

type Aba = "ACRESCIMOS" | "INCLUSOES" | "SUPRESSOES";

type ItemNovo = {
  key: number;
  codigo: string;
  descricao: string;
  etapa: string;
  unidade: string;
  quantidade: string;
  preco: string;
};

interface AditivoDialogProps {
  planilha: PlanilhaOrcamento;
  onClose: () => void;
  onSaved: () => void;
}

const hoje = () => new Date().toISOString().slice(0, 10);
const centavos = (valor: number) => Math.round(valor * 100);
const COLUMNS_ITENS = [undefined, "hidden sm:table-cell", undefined, "hidden md:table-cell"];

// Quantidade lançada no aditivo (decimal) ou 0
const lida = (texto: string | undefined) => parseQuantidade(texto ?? "") ?? 0;

/**
 * Aditivo à OS: um termo com número de documento e data que acrescenta quantidade a itens, inclui
 * itens novos, suprime e prorroga o prazo. O valor da OS e os empenhos acompanham; a OS que já
 * tramita com a empresa é reemitida. As contas espelham o backend (`aplicarAditivo`).
 */
export function AditivoDialog({ planilha, onClose, onSaved }: AditivoDialogProps) {
  const { itens, desconto, regraDesconto, empenhos, escopoOrcamento, resumoAditivos, ordemServico } = planilha;
  const registrarAditivo = useMedicoes((s) => s.registrarAditivo);
  const numero = (planilha.aditivos.at(-1)?.numero ?? 0) + 1;

  const [dataAssinatura, setDataAssinatura] = useState(hoje);
  const [documento, setDocumento] = useState("");
  const [observacao, setObservacao] = useState("");
  const [prazo, setPrazo] = useState("");
  const [aba, setAba] = useState<Aba>("ACRESCIMOS");
  const [busca, setBusca] = useState("");
  const [acrescimos, setAcrescimos] = useState<Record<string, string>>({});
  const [supressoes, setSupressoes] = useState<Record<string, string>>({});
  const [novos, setNovos] = useState<ItemNovo[]>([]);
  const [nextKey, setNextKey] = useState(0);
  const [distribuicao, setDistribuicao] = useState<Record<string, string>>(() =>
    Object.fromEntries(empenhos.map((e) => [e.id, formatValueToCurrencyMask(e.valor)])),
  );
  const [erro, setErro] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Contratada (original + acréscimos), efetiva e o que ainda pode ser suprimido (sem invadir o
  // medido nas fechadas nem o rascunho)
  const efetiva = (i: OrcamentoItem) => quantidadeEfetiva(i);
  const maxSupressao = (i: OrcamentoItem) => Math.max(0, arredondaQtd(efetiva(i) - i.medido - i.rascunho));

  // Valor orçado do item depois do aditivo (espelha `valorOrcadoItem` do backend)
  const valorDepois = (i: OrcamentoItem) => {
    const acrescimo = lida(acrescimos[i.id]);
    const supressao = lida(supressoes[i.id]);
    if (acrescimo === 0 && supressao === 0) return i.valorTotal;
    const nova = arredondaQtd(efetiva(i) + acrescimo - supressao);
    // A supressão derruba o total ajustado; o acréscimo soma pelo preço
    if (supressao > 0) return valorItem(nova, i.precoUnitario);
    return Math.round((i.valorTotal + valorItem(nova, i.precoUnitario) - valorItem(efetiva(i), i.precoUnitario)) * 100) / 100;
  };
  const totalNovo = (n: ItemNovo) =>
    totalPorRegra(lida(n.quantidade), parseCurrencyMask(n.preco), desconto, regraDesconto);

  const problemaItem = (i: OrcamentoItem): string | null => {
    const acrescimo = lida(acrescimos[i.id]);
    const supressao = lida(supressoes[i.id]);
    if (acrescimo > 0 && supressao > 0) return "acréscimo e supressão no mesmo item: lance um só";
    if (supressao > maxSupressao(i) + 1e-9) {
      return i.medido + i.rascunho > 0
        ? `já medidos ${formatQuantidade(i.medido)}${i.rascunho > 0 ? ` + rascunho ${formatQuantidade(i.rascunho)}` : ""}: máx. ${formatQuantidade(maxSupressao(i))}`
        : `máx. ${formatQuantidade(maxSupressao(i))} ${i.unidade}`;
    }
    return null;
  };

  const resumo = useMemo(() => {
    let acrescido = 0;
    let suprimido = 0;
    for (const i of itens) {
      const diferenca = valorDepois(i) - i.valorTotal;
      if (lida(supressoes[i.id]) > 0) suprimido -= diferenca;
      else acrescido += diferenca;
    }
    acrescido += novos.reduce((acc, n) => acc + totalNovo(n), 0);
    const valorNovo = Math.round((planilha.totais.valorOrcado + acrescido - suprimido) * 100) / 100;
    return { acrescido, suprimido, valorNovo };
    // As funções de cálculo só leem o estado listado
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itens, acrescimos, supressoes, novos, planilha.totais.valorOrcado]);

  const percentual =
    resumoAditivos.valorOriginal > 0
      ? ((resumoAditivos.valorAcrescido + resumo.acrescido) / resumoAditivos.valorOriginal) * 100
      : null;
  const acimaDoLimite = percentual !== null && percentual > resumoAditivos.limitePercentual;
  const informaEmpenhos = escopoOrcamento === "ORDEM_SERVICO" && empenhos.length > 1;
  const somaDistribuida = empenhos.reduce((acc, e) => acc + parseCurrencyMask(distribuicao[e.id] ?? ""), 0);

  const visiveis = itens.filter((i) => matchesItemSearch({ codigo: i.codigo ?? "", descricao: i.descricao }, busca));
  const contagem = {
    ACRESCIMOS: itens.filter((i) => lida(acrescimos[i.id]) > 0).length,
    INCLUSOES: novos.length,
    SUPRESSOES: itens.filter((i) => lida(supressoes[i.id]) > 0).length,
  };

  function adicionarNovo() {
    setNovos((prev) => [...prev, { key: nextKey, codigo: "", descricao: "", etapa: "", unidade: "", quantidade: "", preco: "" }]);
    setNextKey((k) => k + 1);
  }

  const atualizarNovo = (key: number, patch: Partial<ItemNovo>) =>
    setNovos((prev) => prev.map((n) => (n.key === key ? { ...n, ...patch } : n)));

  function validar(): string | null {
    if (!dataAssinatura) return "Informe a data de assinatura do aditivo.";
    if (!documento.trim()) return "Informe o documento do aditivo (nº do termo ou do processo).";
    const dias = prazo ? Number(prazo) : 0;
    if (!Number.isInteger(dias) || dias < 0) return "O prazo acrescido precisa ser um número inteiro de dias.";
    if (contagem.ACRESCIMOS + contagem.INCLUSOES + contagem.SUPRESSOES === 0 && dias === 0) {
      return "O aditivo precisa acrescentar, incluir ou suprimir ao menos um item, ou prorrogar o prazo.";
    }
    const comProblema = itens.find((i) => problemaItem(i) !== null);
    if (comProblema) return `${comProblema.descricao}: ${problemaItem(comProblema)}.`;
    for (const [index, n] of novos.entries()) {
      const pos = `Item novo ${index + 1}`;
      if (!n.descricao.trim()) return `${pos}: informe a descrição.`;
      if (!n.unidade.trim()) return `${pos}: informe a unidade.`;
      if (lida(n.quantidade) <= 0) return `${pos}: a quantidade precisa ser maior que zero.`;
      if (!n.preco) return `${pos}: informe o preço com BDI.`;
    }
    if (informaEmpenhos && centavos(somaDistribuida) !== centavos(resumo.valorNovo)) {
      return `Os empenhos precisam somar o novo valor da OS (${formatCurrency(resumo.valorNovo)}); hoje somam ${formatCurrency(somaDistribuida)}.`;
    }
    return null;
  }

  async function salvar() {
    const problema = validar();
    if (problema) {
      setErro(problema);
      return;
    }
    const payload: AditivoPayload = {
      dataAssinatura,
      documento: documento.trim(),
      observacao: observacao.trim(),
      prazoAcrescidoDias: prazo ? Number(prazo) : 0,
      acrescimos: itens.flatMap((i) => (lida(acrescimos[i.id]) > 0 ? [{ item_id: i.id, quantidade: lida(acrescimos[i.id]) }] : [])),
      supressoes: itens.flatMap((i) => (lida(supressoes[i.id]) > 0 ? [{ item_id: i.id, quantidade: lida(supressoes[i.id]) }] : [])),
      inclusoes: novos.map((n) => ({
        codigo: n.codigo,
        descricao: n.descricao,
        etapa: n.etapa,
        unidade: n.unidade,
        quantidade: lida(n.quantidade),
        precoUnitario: parseCurrencyMask(n.preco),
      })),
      ...(informaEmpenhos
        ? { empenhos: empenhos.map((e) => ({ empenho_id: e.id, valor: parseCurrencyMask(distribuicao[e.id] ?? "") })) }
        : {}),
    };
    setSaving(true);
    setErro(null);
    try {
      const { numero: registrado, reemitida } = await registrarAditivo(ordemServico.id, payload);
      toast.success(
        reemitida
          ? `Aditivo nº ${registrado} registrado e OS reemitida: a empresa precisa dar ciência de novo.`
          : `Aditivo nº ${registrado} registrado`,
      );
      onSaved();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao registrar o aditivo");
    } finally {
      setSaving(false);
    }
  }

  // Tabela de itens existentes com um campo por item (acréscimo ou supressão)
  const renderItens = (tipo: "ACRESCIMOS" | "SUPRESSOES") => {
    const valores = tipo === "ACRESCIMOS" ? acrescimos : supressoes;
    const setValores = tipo === "ACRESCIMOS" ? setAcrescimos : setSupressoes;
    return (
      <div className="border border-border rounded-xl overflow-hidden">
        <Table>
          <TableHead>
            <Th>Item</Th>
            <Th width="w-32" className={COLUMNS_ITENS[1]}>
              Vale hoje
            </Th>
            <Th width="w-40">{tipo === "ACRESCIMOS" ? "Acrescentar" : "Suprimir"}</Th>
            <Th width="w-32" className={COLUMNS_ITENS[3]}>
              Passa a valer
            </Th>
          </TableHead>
          <TableBody>
            {visiveis.map((i) => {
              const q = lida(valores[i.id]);
              const problema = q > 0 ? problemaItem(i) : null;
              const sinal = tipo === "ACRESCIMOS" ? 1 : -1;
              const bloqueado = tipo === "SUPRESSOES" && maxSupressao(i) === 0;
              return (
                <Tr key={i.id}>
                  <Td>
                    <p className="truncate font-medium text-text-primary" title={i.descricao}>
                      {i.ordem}. {i.descricao}
                    </p>
                    <p className="text-[11px] text-text-muted truncate">
                      {[i.codigo, `${formatCurrency(i.precoUnitario)}/${i.unidade}`].filter(Boolean).join(" · ")}
                      {i.medido > 0 && ` · medido ${formatQuantidade(i.medido)}`}
                    </p>
                  </Td>
                  <Td className={COLUMNS_ITENS[1]}>
                    {formatQuantidade(efetiva(i))} {i.unidade}
                  </Td>
                  <Td>
                    <div className="w-36 max-w-full mx-auto text-left">
                      <Input
                        size="sm"
                        inputMode="decimal"
                        aria-label={`${tipo === "ACRESCIMOS" ? "Acréscimo" : "Supressão"} de ${i.descricao}`}
                        placeholder={bloqueado ? "sem saldo" : "0,00"}
                        suffix={i.unidade}
                        disabled={bloqueado}
                        invalid={problema !== null}
                        value={valores[i.id] ?? ""}
                        onChange={(e) => {
                          setValores((prev) => ({ ...prev, [i.id]: sanitizeDecimalInput(e.target.value) }));
                          setErro(null);
                        }}
                      />
                      {problema && <p className="mt-0.5 text-[11px] text-danger-text">{problema}</p>}
                    </div>
                  </Td>
                  <Td className={COLUMNS_ITENS[3]}>
                    <span className={cx("block", q > 0 ? "text-text-primary" : "text-text-muted")}>
                      {formatQuantidade(Math.max(0, arredondaQtd(efetiva(i) + sinal * q)))} {i.unidade}
                    </span>
                    {q > 0 && !problema && (
                      <span className={cx("block text-[11px] tabular-nums", sinal > 0 ? "text-text-secondary" : "text-danger-text")}>
                        {sinal > 0 ? "+" : "−"}
                        {formatCurrency(Math.abs(valorDepois(i) - i.valorTotal))}
                      </span>
                    )}
                  </Td>
                </Tr>
              );
            })}
          </TableBody>
        </Table>
        {visiveis.length === 0 && <p className="py-6 text-center text-sm text-text-muted">Nenhum item encontrado para “{busca}”.</p>}
      </div>
    );
  };

  const renderNovos = () => (
    <div className="space-y-2">
      {novos.length === 0 && (
        <p className="rounded-xl border border-dashed border-border py-6 text-center text-sm text-text-muted">
          Nenhum item novo. Inclua os serviços que não estavam na planilha.
        </p>
      )}
      {novos.map((n, index) => (
        <div key={n.key} className="rounded-xl border border-border p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-text-secondary">Item novo {index + 1}</p>
            <IconButton
              icon={Trash2}
              variant="danger"
              label={`Remover item novo ${index + 1}`}
              onClick={() => setNovos((prev) => prev.filter((x) => x.key !== n.key))}
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
            <Field label="Código" className="sm:col-span-1">
              <Input
                size="sm"
                value={n.codigo}
                maxLength={40}
                onChange={(e) => atualizarNovo(n.key, { codigo: e.target.value })}
                onBlur={() => atualizarNovo(n.key, { codigo: ORDEM_SERVICO_ITEM_FIELD_RULES.codigo?.(n.codigo) ?? n.codigo })}
              />
            </Field>
            <Field label="Descrição do serviço" required className="col-span-2 sm:col-span-5">
              <Input
                size="sm"
                value={n.descricao}
                maxLength={500}
                onChange={(e) => atualizarNovo(n.key, { descricao: e.target.value })}
                onBlur={() =>
                  atualizarNovo(n.key, { descricao: ORDEM_SERVICO_ITEM_FIELD_RULES.descricao?.(n.descricao) ?? n.descricao })
                }
              />
            </Field>
            <Field label="Etapa" className="col-span-2 sm:col-span-2">
              <Input size="sm" value={n.etapa} maxLength={120} onChange={(e) => atualizarNovo(n.key, { etapa: e.target.value })} />
            </Field>
            <Field label="Un" required>
              <Input
                size="sm"
                value={n.unidade}
                maxLength={20}
                placeholder="m²"
                onChange={(e) => atualizarNovo(n.key, { unidade: e.target.value })}
                onBlur={() => atualizarNovo(n.key, { unidade: ORDEM_SERVICO_ITEM_FIELD_RULES.unidade?.(n.unidade) ?? n.unidade })}
              />
            </Field>
            <Field label="Quantidade" required>
              <Input
                size="sm"
                inputMode="decimal"
                placeholder="0,00"
                value={n.quantidade}
                onChange={(e) => atualizarNovo(n.key, { quantidade: sanitizeDecimalInput(e.target.value) })}
              />
            </Field>
            <Field
              label="Preço c/ BDI"
              required
              className="col-span-2"
              hint={n.preco ? `c/ desc. ${formatCurrency(precoComDesconto(parseCurrencyMask(n.preco), desconto, regraDesconto))} · total ${formatCurrency(totalNovo(n))}` : undefined}
            >
              <Input
                size="sm"
                inputMode="numeric"
                prefix="R$"
                placeholder="0,00"
                value={n.preco}
                onChange={(e) => atualizarNovo(n.key, { preco: maskCurrency(e.target.value) })}
              />
            </Field>
          </div>
        </div>
      ))}
      <Button variant="secondary" size="sm" icon={Plus} onClick={adicionarNovo}>
        Incluir item novo
      </Button>
    </div>
  );

  return (
    <Modal open size="2xl" onClose={onClose}>
      <ModalHeader
        icon={FilePlus2}
        title={`Aditivo nº ${numero} à OS ${ordemServico.numero}`}
        description="Acrescente quantidade, inclua itens novos, suprima e prorrogue o prazo. O valor da OS e os empenhos acompanham."
        onClose={onClose}
      />
      <ModalBody className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="Data de assinatura" required>
            <Input type="date" size="sm" value={dataAssinatura} onChange={(e) => setDataAssinatura(e.target.value)} />
          </Field>
          <Field label="Documento" required hint="Nº do termo ou do processo" className="sm:col-span-2">
            <Input size="sm" value={documento} maxLength={120} placeholder="TA 01/2026" onChange={(e) => setDocumento(e.target.value)} />
          </Field>
          <Field label="Prazo acrescido">
            <Input
              size="sm"
              inputMode="numeric"
              suffix="dias"
              placeholder="0"
              value={prazo}
              onChange={(e) => setPrazo(e.target.value.replace(/\D/g, "").slice(0, 4))}
            />
          </Field>
          <Field label="Observação" className="col-span-2 sm:col-span-4">
            <Textarea rows={2} maxLength={2000} value={observacao} onChange={(e) => setObservacao(e.target.value)} />
          </Field>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <SegmentedControl<Aba>
            label="Itens do aditivo"
            value={aba}
            onChange={setAba}
            options={[
              { value: "ACRESCIMOS", label: `Acréscimos${contagem.ACRESCIMOS ? ` (${contagem.ACRESCIMOS})` : ""}`, icon: CirclePlus },
              { value: "INCLUSOES", label: `Itens novos${contagem.INCLUSOES ? ` (${contagem.INCLUSOES})` : ""}`, icon: ListPlus },
              {
                value: "SUPRESSOES",
                label: `Supressões${contagem.SUPRESSOES ? ` (${contagem.SUPRESSOES})` : ""}`,
                icon: CircleMinus,
                tone: "danger",
              },
            ]}
          />
          {aba !== "INCLUSOES" && (
            <div className="sm:ml-auto sm:w-72">
              <SearchInput value={busca} onChange={setBusca} placeholder="Buscar item..." />
            </div>
          )}
        </div>
        {aba === "ACRESCIMOS" && renderItens("ACRESCIMOS")}
        {aba === "SUPRESSOES" && renderItens("SUPRESSOES")}
        {aba === "INCLUSOES" && renderNovos()}

        {informaEmpenhos && (
          <div className="rounded-xl border border-border p-3 space-y-2">
            <p className="text-xs font-semibold text-text-secondary">
              Valor por empenho (precisa somar {formatCurrency(resumo.valorNovo)})
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {empenhos.map((e) => (
                <Field key={e.id} label={e.numero} hint={`Livre: ${formatCurrency(e.saldoLivre)}`}>
                  <Input
                    size="sm"
                    inputMode="numeric"
                    prefix="R$"
                    value={distribuicao[e.id] ?? ""}
                    onChange={(ev) => setDistribuicao((prev) => ({ ...prev, [e.id]: maskCurrency(ev.target.value) }))}
                  />
                </Field>
              ))}
            </div>
          </div>
        )}
      </ModalBody>
      <ModalFooter>
        <div className="mr-auto min-w-0 text-xs tabular-nums space-y-0.5">
          {erro ? (
            <p className="flex items-center gap-1.5 text-danger-text">
              <AlertTriangle size={13} className="shrink-0" />
              {erro}
            </p>
          ) : (
            <>
              <p className="text-text-secondary">
                +{formatCurrency(resumo.acrescido)} · −{formatCurrency(resumo.suprimido)} · OS passa de{" "}
                {formatCurrency(planilha.totais.valorOrcado)} para{" "}
                <strong className="text-text-primary">{formatCurrency(resumo.valorNovo)}</strong>
              </p>
              {percentual !== null && (
                <p className={acimaDoLimite ? "text-warning-text" : "text-text-muted"}>
                  Acréscimos acumulados: {percentual.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% do valor original
                  {acimaDoLimite && ` (acima de ${resumoAditivos.limitePercentual}%, limite da Lei 14.133)`}
                </p>
              )}
            </>
          )}
        </div>
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        <Button loading={saving} onClick={salvar}>
          Registrar aditivo
        </Button>
      </ModalFooter>
    </Modal>
  );
}
