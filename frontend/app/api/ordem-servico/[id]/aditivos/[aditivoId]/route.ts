import { endpoint } from "../../../../../../server/http";
import { MedicaoRoutes } from "../../../../../../../backend/src/http/routes/MedicaoRoutes.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const DELETE = endpoint(MedicaoRoutes, "/ordem-servico/:id/aditivos/:aditivoId", "DELETE");
