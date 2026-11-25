type RequestInit = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: string;
  credentials?: "include" | "same-origin" | "omit";
};

// Next.js serve as telas e a API na mesma origem, inclusive em desenvolvimento.
const API_BASE = "/api";

// Código do 403 que o backend devolve quando a empresa precisa dar ciência de uma OS vencida
const CIENCIA_PENDENTE = "CIENCIA_PENDENTE";
export const CIENCIA_PENDENTE_EVENT = "sb:ciencia-pendente";

export async function defaultFetch(endpoint: string, options?: RequestInit) {
  try {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
      },
    });

    // Empresa com ciência de OS vencida: o AppLayout troca a tela pela de pendências
    if (response.status === 403) {
      const body = await response.clone().json().catch(() => null);
      if (body?.code === CIENCIA_PENDENTE) window.dispatchEvent(new Event(CIENCIA_PENDENTE_EVENT));
    }

    return response;
  } catch (error) {
    console.error(error);
    throw error;
  }
}
