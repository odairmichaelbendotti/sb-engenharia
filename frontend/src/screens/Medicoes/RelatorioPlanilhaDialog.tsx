import { useState } from "react";
import { FileDown, FileText } from "lucide-react";
import { toast } from "sonner";
import type { RelatorioPlanilhaTipo } from "../../../types/medicao";
import { useMedicoes } from "../../store/medicoes";
import { downloadBlob, toFilename } from "../../utils/download-file";
import { cx } from "../../utils/cx";
import { Button, Modal, ModalBody, ModalFooter, ModalHeader } from "../../components/ui";

// Os quatro relatórios da planilha (backend: domain/documents/relatorio-planilha-document.ts)
const RELATORIOS: { tipo: RelatorioPlanilhaTipo; titulo: string; descricao: string; arquivo: string }[] = [
  {
    tipo: "FALTA_MEDIR",
    titulo: "Falta medir",
    descricao: "Itens com saldo: orçado, já medido e o que falta, em quantidade e valor.",
    arquivo: "Falta-medir",
  },
  {
    tipo: "MEDIDOS",
    titulo: "Já medidos (acumulado)",
    descricao: "Itens com medição: quantidade e valor acumulados nas medições fechadas.",
    arquivo: "Medidos",
  },
  {
    tipo: "SUPRIMIDOS",
    titulo: "Somente suprimidos",
    descricao: "Itens com supressão: quanto saiu do contrato, se foi avulsa ou por aditivo, e o valor.",
    arquivo: "Suprimidos",
  },
  {
    tipo: "ORIGINAL",
    titulo: "OS original",
    descricao: "A planilha como emitida, sem acréscimos, itens novos de aditivo e supressões.",
    arquivo: "OS-original",
  },
];

interface RelatorioPlanilhaDialogProps {
  ordemServicoId: string;
  numero: string;
  onClose: () => void;
}

/** Escolhe e baixa um relatório da planilha da OS em PDF (só contam as medições fechadas). */
export function RelatorioPlanilhaDialog({ ordemServicoId, numero, onClose }: RelatorioPlanilhaDialogProps) {
  const fetchRelatorioPlanilha = useMedicoes((s) => s.fetchRelatorioPlanilha);
  const [tipo, setTipo] = useState<RelatorioPlanilhaTipo>("FALTA_MEDIR");
  const [loading, setLoading] = useState(false);

  async function baixar() {
    setLoading(true);
    try {
      const blob = await fetchRelatorioPlanilha(ordemServicoId, tipo);
      const arquivo = RELATORIOS.find((r) => r.tipo === tipo)!.arquivo;
      downloadBlob(blob, `${arquivo}-${toFilename(numero)}.pdf`);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar o relatório");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open size="md" onClose={onClose}>
      <ModalHeader
        icon={FileText}
        title="Relatórios da planilha (PDF)"
        description={`OS ${numero.replace(/^OS\s*/i, "")} · considera as medições fechadas`}
        onClose={onClose}
      />
      <ModalBody>
        <div role="radiogroup" aria-label="Relatório" className="space-y-2">
          {RELATORIOS.map((r) => (
            <label
              key={r.tipo}
              className={cx(
                "flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors",
                tipo === r.tipo ? "border-primary-500 bg-surface-muted" : "border-border hover:bg-surface-muted",
              )}
            >
              <input
                type="radio"
                name="relatorio-planilha"
                value={r.tipo}
                checked={tipo === r.tipo}
                onChange={() => setTipo(r.tipo)}
                className="mt-0.5 cursor-pointer"
              />
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold text-text-primary">{r.titulo}</span>
                <span className="block text-xs text-text-secondary">{r.descricao}</span>
              </span>
            </label>
          ))}
        </div>
      </ModalBody>
      <ModalFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        <Button icon={FileDown} loading={loading} onClick={baixar}>
          Baixar PDF
        </Button>
      </ModalFooter>
    </Modal>
  );
}
