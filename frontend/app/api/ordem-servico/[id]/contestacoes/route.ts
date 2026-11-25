import { endpoint } from "../../../../../server/http";
import { OrdemServicoTramitacaoRoutes } from "../../../../../../backend/src/http/routes/OrdemServicoTramitacaoRoutes.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const POST = endpoint(OrdemServicoTramitacaoRoutes, "/ordem-servico/:id/contestacoes", "POST");
