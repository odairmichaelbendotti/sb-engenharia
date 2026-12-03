import {
  cleanText,
  digitsOnly,
  normalizeCode,
  normalizeEmail,
  normalizeEmpenhoNumero,
  normalizeFreeText,
  normalizeMultilineText,
  normalizeProperName,
  normalizeUf,
  normalizeUnidade,
  normalizeUpperName,
} from "./text-normalizers.js";

type Normalizer = (value: string) => string;
export type InputRules = Record<string, Normalizer>;

/**
 * Aplica as regras só aos campos de texto presentes — serve tanto para criação
 * quanto para edição parcial. Campos fora das regras passam intactos.
 */
export function normalizeInput<T extends object>(data: T, rules: InputRules): T {
  const normalized = { ...data } as Record<string, unknown>;
  for (const [field, normalize] of Object.entries(rules)) {
    const value = normalized[field];
    if (typeof value === "string") normalized[field] = normalize(value);
  }
  return normalized as T;
}

// Regras por entidade — o que é gravado no banco sai sempre neste formato

export const COMPANY_RULES: InputRules = {
  name: normalizeUpperName,
  cnpj: digitsOnly,
  cep: digitsOnly,
  phone: digitsOnly,
  city: normalizeProperName,
  state: normalizeUf,
  address: normalizeFreeText,
  email: normalizeEmail,
};

export const TENANT_RULES: InputRules = {
  name: normalizeFreeText,
  apelido: normalizeCode,
  cnpj: digitsOnly,
  cep: digitsOnly,
  phone: digitsOnly,
  city: normalizeProperName,
  state: normalizeUf,
  address: normalizeFreeText,
  email: normalizeEmail,
};

export const USER_RULES: InputRules = {
  name: normalizeProperName,
  email: normalizeEmail,
};

export const CONTRATO_RULES: InputRules = {
  identificador: normalizeCode,
  descricaoCurta: normalizeFreeText,
  ePag: normalizeCode,
  etp: normalizeCode,
  termoReferencia: normalizeCode,
  dataBaseSinapi: normalizeFreeText,
  endereco: normalizeFreeText,
};

// Lotes e fiscais vão aninhados no contrato, então têm regras próprias
export const LOTE_RULES: InputRules = {
  nome: normalizeCode,
};

export const FISCAL_CONTRATO_RULES: InputRules = {
  nome: normalizeUpperName,
  ramal: normalizeFreeText,
  email: normalizeEmail,
};

export const EMPENHO_RULES: InputRules = {
  numero: normalizeEmpenhoNumero,
  description: normalizeFreeText,
};

export const ORDEM_SERVICO_RULES: InputRules = {
  numero: normalizeCode,
  setorRequisitante: normalizeCode,
  // Linha livre (posto, nome, ramal e e-mail): só a limpeza de espaços, sem forçar maiúsculas
  fiscalSetorial: cleanText,
  descricaoProblema: normalizeMultilineText,
  estimativaReferencia: normalizeFreeText,
};

export const INVOICE_RULES: InputRules = {
  numero: normalizeCode,
  description: normalizeFreeText,
};

export const OBRA_RULES: InputRules = {
  nome: normalizeFreeText,
  identificacaoPatrimonial: normalizeCode,
  descricao: normalizeMultilineText,
  responsavelTecnico: normalizeProperName,
  anotacoes: normalizeMultilineText,
  idPatrimonialCompleto: normalizeCode,
  apelido: normalizeCode,
  estadoConservacao: normalizeFreeText,
};

// Itens da planilha orçamentária e medições da OS
export const ORDEM_SERVICO_ITEM_RULES: InputRules = {
  codigo: normalizeCode,
  descricao: normalizeFreeText,
  etapa: normalizeFreeText,
  unidade: normalizeUnidade,
};

export const MEDICAO_RULES: InputRules = {
  observacao: normalizeMultilineText,
};

// Aditivo à OS: o documento é código (termo/processo), a observação texto livre
export const ADITIVO_RULES: InputRules = {
  documento: normalizeCode,
  observacao: normalizeMultilineText,
};
