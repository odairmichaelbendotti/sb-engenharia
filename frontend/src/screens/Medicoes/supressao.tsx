import { formatQuantidade } from "../../utils/decimal";
import { StatusPill } from "../../components/ui";

// Quantidade suprimida do item, em vermelho, embaixo do orçado (que já vem sem ela)
export function SupressaoNota({ suprimido, unidade }: { suprimido: number; unidade?: string }) {
  if (suprimido <= 0) return null;
  return (
    <span
      className="block text-[11px] text-danger-text tabular-nums"
      title="Quantidade suprimida do contrato: não entra no valor nem no saldo"
    >
      −{formatQuantidade(suprimido)}
      {unidade ? ` ${unidade}` : ""} suprimido
    </span>
  );
}

// Quantidade acrescida por aditivo, embaixo do orçado (que já vem com ela)
export function AcrescimoNota({ acrescido, unidade }: { acrescido: number; unidade?: string }) {
  if (acrescido <= 0) return null;
  return (
    <span
      className="block text-[11px] text-text-secondary tabular-nums"
      title="Quantidade acrescida por aditivo: já entra no orçado e no saldo"
    >
      +{formatQuantidade(acrescido)}
      {unidade ? ` ${unidade}` : ""} aditivo
    </span>
  );
}

// Item incluído por aditivo (fora da OS original)
export function AditivoTag({ numero }: { numero: number | null }) {
  if (numero === null) return null;
  return (
    <span
      className="ml-1.5 inline-flex rounded-md border border-border px-1 text-[10.5px] font-medium text-text-secondary align-middle"
      title={`Item incluído pelo aditivo nº ${numero}`}
    >
      ADT {numero}
    </span>
  );
}

// Item suprimido por inteiro: no lugar do saldo, não há o que medir
export function SuprimidoPill() {
  return (
    <StatusPill tone="danger" size="sm">
      Suprimido
    </StatusPill>
  );
}
