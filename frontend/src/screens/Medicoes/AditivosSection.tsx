import { useState } from "react";
import { FilePlus2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { AditivoOs, PlanilhaOrcamento } from "../../../types/medicao";
import { useMedicoes } from "../../store/medicoes";
import { formatCurrency, formatDateOnly } from "../../utils/format-currency";
import { ConfirmDialog, FormSection, IconButton } from "../../components/ui";

// Resumo do que o aditivo fez nos itens ("2 acréscimos · 1 item novo · 3 supressões")
function resumoItens(aditivo: AditivoOs) {
  const contagem = { INCLUSAO: 0, ACRESCIMO: 0, SUPRESSAO: 0 };
  for (const item of aditivo.itens) contagem[item.tipo]++;
  const partes = [
    contagem.ACRESCIMO && `${contagem.ACRESCIMO} ${contagem.ACRESCIMO === 1 ? "acréscimo" : "acréscimos"}`,
    contagem.INCLUSAO && `${contagem.INCLUSAO} ${contagem.INCLUSAO === 1 ? "item novo" : "itens novos"}`,
    contagem.SUPRESSAO && `${contagem.SUPRESSAO} ${contagem.SUPRESSAO === 1 ? "supressão" : "supressões"}`,
    aditivo.prazoAcrescidoDias > 0 && `+${aditivo.prazoAcrescidoDias} dias`,
  ].filter(Boolean);
  return partes.join(" · ");
}

/**
 * Aditivos da OS, do mais antigo ao mais novo. Só o último pode ser excluído (desfaz os itens e o
 * prazo e reemite a OS que tramita com a empresa).
 */
export function AditivosSection({ planilha, onChanged }: { planilha: PlanilhaOrcamento; onChanged?: () => void }) {
  const excluirAditivo = useMedicoes((s) => s.excluirAditivo);
  const [excluindo, setExcluindo] = useState<AditivoOs | null>(null);
  const [loading, setLoading] = useState(false);
  const { aditivos, resumoAditivos } = planilha;
  if (aditivos.length === 0) return null;

  async function confirmarExclusao() {
    if (!excluindo) return;
    setLoading(true);
    try {
      const { reemitida } = await excluirAditivo(planilha.ordemServico.id, excluindo.id);
      toast.success(
        reemitida
          ? `Aditivo nº ${excluindo.numero} excluído e OS reemitida: a empresa precisa dar ciência de novo.`
          : `Aditivo nº ${excluindo.numero} excluído`,
      );
      setExcluindo(null);
      onChanged?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao excluir o aditivo");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-4 rounded-xl border border-border bg-surface p-3 sm:p-4">
    <FormSection title="Aditivos" icon={FilePlus2} count={aditivos.length}>
      <ul className="divide-y divide-border">
        {aditivos.map((a) => (
          <li key={a.id} className="flex items-start gap-3 py-2 first:pt-0 last:pb-0">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-text-primary">
                Aditivo nº {a.numero}
                <span className="ml-2 font-normal text-text-secondary">
                  {a.documento} · {formatDateOnly(a.dataAssinatura)}
                </span>
              </p>
              <p className="text-[11px] text-text-muted tabular-nums">
                {[
                  resumoItens(a),
                  a.valorAcrescido > 0 && `+${formatCurrency(a.valorAcrescido)}`,
                  a.valorSuprimido > 0 && `−${formatCurrency(a.valorSuprimido)}`,
                  `por ${a.autorNome}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {a.observacao && <p className="mt-0.5 text-xs text-text-secondary whitespace-pre-line">{a.observacao}</p>}
            </div>
            {a.podeExcluir && (
              <IconButton
                icon={Trash2}
                variant="danger"
                label={`Excluir o aditivo nº ${a.numero}`}
                onClick={() => setExcluindo(a)}
              />
            )}
          </li>
        ))}
      </ul>
      {resumoAditivos.percentualAcrescido !== null && resumoAditivos.valorAcrescido > 0 && (
        <p
          className={
            resumoAditivos.percentualAcrescido > resumoAditivos.limitePercentual
              ? "text-[11px] text-warning-text"
              : "text-[11px] text-text-muted"
          }
        >
          Acréscimos: {formatCurrency(resumoAditivos.valorAcrescido)} (
          {resumoAditivos.percentualAcrescido.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% de{" "}
          {formatCurrency(resumoAditivos.valorOriginal)}, valor original da OS)
        </p>
      )}
      <ConfirmDialog
        open={excluindo !== null}
        tone="danger"
        title={`Excluir o aditivo nº ${excluindo?.numero ?? ""}?`}
        confirmLabel="Excluir aditivo"
        loading={loading}
        onConfirm={confirmarExclusao}
        onCancel={() => setExcluindo(null)}
      >
        Os acréscimos e supressões dele são desfeitos, os itens que ele incluiu saem da planilha e o prazo volta.
        {excluindo && excluindo.itens.some((i) => i.tipo === "INCLUSAO") && (
          <> Itens incluídos que já foram medidos impedem a exclusão.</>
        )}{" "}
        A OS que já tramita com a empresa é reemitida.
      </ConfirmDialog>
    </FormSection>
    </div>
  );
}
