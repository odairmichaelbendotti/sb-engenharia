import { endpoint } from "../../../../../server/http";
import { MedicaoRoutes } from "../../../../../../backend/src/http/routes/MedicaoRoutes.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = endpoint(MedicaoRoutes, "/ordem-servico/:id/orcamento", "GET");
export const PUT = endpoint(MedicaoRoutes, "/ordem-servico/:id/orcamento", "PUT");
