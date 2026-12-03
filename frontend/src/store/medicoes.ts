import { create } from "zustand";
import type {
  AditivoPayload,
  MedicaoDetalhe,
  MedicaoPayload,
  OrcamentoPayload,
  PainelMedicaoItem,
  PlanilhaOrcamento,
  RelatorioPlanilhaTipo,
} from "../../types/medicao";
import { defaultFetch } from "../services/api";

// Orçamento e medições da OS. Sem estado: cada tela guarda o que buscou e recarrega depois de
// cada ação
type MedicoesState = {
  fetchPainel: () => Promise<PainelMedicaoItem[]>;
  fetchPlanilha: (ordemServicoId: string) => Promise<PlanilhaOrcamento>;
  // Devolve se a OS foi reemitida para a empresa (o valor mudou)
  saveOrcamento: (ordemServicoId: string, orcamento: OrcamentoPayload) => Promise<{ reemitida: boolean }>;
  emitirOrdemServico: (ordemServicoId: string) => Promise<void>;
  registrarAditivo: (ordemServicoId: string, aditivo: AditivoPayload) => Promise<{ numero: number; reemitida: boolean }>;
  excluirAditivo: (
    ordemServicoId: string,
    aditivoId: string,
    empenhos?: { empenho_id: string; valor: number }[],
  ) => Promise<{ reemitida: boolean }>;
  fetchMedicao: (medicaoId: string) => Promise<MedicaoDetalhe>;
  createMedicao: (ordemServicoId: string, dados: MedicaoPayload) => Promise<string>;
  updateMedicao: (medicaoId: string, dados: MedicaoPayload) => Promise<void>;
  deleteMedicao: (medicaoId: string) => Promise<void>;
  fecharMedicao: (medicaoId: string) => Promise<void>;
  reabrirMedicao: (medicaoId: string) => Promise<void>;
  fetchMedicaoDocument: (medicaoId: string) => Promise<Blob>;
  // Relatório da planilha da OS em PDF (falta medir, medidos, suprimidos, OS original)
  fetchRelatorioPlanilha: (ordemServicoId: string, tipo: RelatorioPlanilhaTipo) => Promise<Blob>;
};

async function send<T>(
  endpoint: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  body: object | undefined,
  fallback: string,
): Promise<T> {
  const response = await defaultFetch(endpoint, {
    method,
    credentials: "include",
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.message || fallback);
  return data as T;
}

export const useMedicoes = create<MedicoesState>(() => ({
  fetchPainel: () => send("/medicao/painel", "GET", undefined, "Erro ao carregar as medições"),

  fetchPlanilha: (ordemServicoId) =>
    send(`/ordem-servico/${ordemServicoId}/orcamento`, "GET", undefined, "Erro ao carregar o orçamento da OS"),

  saveOrcamento: async (ordemServicoId, orcamento) => {
    const { reemitida } = await send<{ reemitida?: boolean }>(
      `/ordem-servico/${ordemServicoId}/orcamento`,
      "PUT",
      orcamento,
      "Erro ao salvar o orçamento",
    );
    return { reemitida: Boolean(reemitida) };
  },

  emitirOrdemServico: async (ordemServicoId) => {
    await send(`/ordem-servico/${ordemServicoId}/emitir`, "POST", {}, "Erro ao emitir a ordem de serviço");
  },

  registrarAditivo: async (ordemServicoId, aditivo) => {
    const { numero, reemitida } = await send<{ numero: number; reemitida?: boolean }>(
      `/ordem-servico/${ordemServicoId}/aditivos`,
      "POST",
      aditivo,
      "Erro ao registrar o aditivo",
    );
    return { numero, reemitida: Boolean(reemitida) };
  },

  excluirAditivo: async (ordemServicoId, aditivoId, empenhos) => {
    const { reemitida } = await send<{ reemitida?: boolean }>(
      `/ordem-servico/${ordemServicoId}/aditivos/${aditivoId}`,
      "DELETE",
      empenhos ? { empenhos } : {},
      "Erro ao excluir o aditivo",
    );
    return { reemitida: Boolean(reemitida) };
  },

  fetchMedicao: (medicaoId) => send(`/medicao/${medicaoId}`, "GET", undefined, "Erro ao carregar a medição"),

  createMedicao: async (ordemServicoId, dados) => {
    const { id } = await send<{ id: string }>(
      "/medicao/create",
      "POST",
      { ordemServico_id: ordemServicoId, ...dados },
      "Erro ao criar a medição",
    );
    return id;
  },

  updateMedicao: async (medicaoId, dados) => {
    await send(`/medicao/${medicaoId}`, "PUT", dados, "Erro ao salvar a medição");
  },

  deleteMedicao: async (medicaoId) => {
    await send(`/medicao/${medicaoId}`, "DELETE", undefined, "Erro ao excluir a medição");
  },

  fecharMedicao: async (medicaoId) => {
    await send(`/medicao/${medicaoId}/fechar`, "POST", {}, "Erro ao fechar a medição");
  },

  reabrirMedicao: async (medicaoId) => {
    await send(`/medicao/${medicaoId}/reabrir`, "POST", {}, "Erro ao reabrir a medição");
  },

  fetchMedicaoDocument: async (medicaoId) => {
    const response = await defaultFetch(`/medicao/${medicaoId}/document`, { credentials: "include" });
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new Error(error?.message || "Erro ao gerar o PDF da medição");
    }
    return response.blob();
  },

  fetchRelatorioPlanilha: async (ordemServicoId, tipo) => {
    const response = await defaultFetch(`/ordem-servico/${ordemServicoId}/relatorio?tipo=${tipo}`, {
      credentials: "include",
    });
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new Error(error?.message || "Erro ao gerar o relatório");
    }
    return response.blob();
  },
}));
