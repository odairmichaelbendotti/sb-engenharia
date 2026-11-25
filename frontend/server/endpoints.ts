import { CompanyRoutes } from "../../backend/src/http/routes/CompanyRoutes.js";
import { ContratoRoutes } from "../../backend/src/http/routes/ContratoRoutes.js";
import { EmpenhoRoutes } from "../../backend/src/http/routes/EmpenhoRoutes.js";
import { FiscalizacaoRoutes } from "../../backend/src/http/routes/FiscalizacaoRoutes.js";
import { InvoiceRoutes } from "../../backend/src/http/routes/InvoiceRoutes.js";
import { MedicaoRoutes } from "../../backend/src/http/routes/MedicaoRoutes.js";
import { ObraRoutes } from "../../backend/src/http/routes/ObraRoutes.js";
import { OrdemServicoRoutes } from "../../backend/src/http/routes/OrdemServicoRoutes.js";
import { OrdemServicoTramitacaoRoutes } from "../../backend/src/http/routes/OrdemServicoTramitacaoRoutes.js";
import { TenantRoutes } from "../../backend/src/http/routes/TenantRoutes.js";
import { UserRoutes } from "../../backend/src/http/routes/UserRoutes.js";

export const endpoints = [
  ...CompanyRoutes.definitions,
  ...ContratoRoutes.definitions,
  ...EmpenhoRoutes.definitions,
  ...FiscalizacaoRoutes.definitions,
  ...InvoiceRoutes.definitions,
  ...MedicaoRoutes.definitions,
  ...ObraRoutes.definitions,
  ...OrdemServicoRoutes.definitions,
  ...OrdemServicoTramitacaoRoutes.definitions,
  ...TenantRoutes.definitions,
  ...UserRoutes.definitions
];
