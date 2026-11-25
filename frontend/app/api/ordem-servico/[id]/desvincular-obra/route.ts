import { endpoint } from "../../../../../server/http";
import { OrdemServicoRoutes } from "../../../../../../backend/src/http/routes/OrdemServicoRoutes.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const PUT = endpoint(OrdemServicoRoutes, "/ordem-servico/:id/desvincular-obra", "PUT");
