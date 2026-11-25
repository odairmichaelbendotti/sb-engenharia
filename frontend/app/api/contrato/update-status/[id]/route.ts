import { endpoint } from "../../../../../server/http";
import { ContratoRoutes } from "../../../../../../backend/src/http/routes/ContratoRoutes.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const PUT = endpoint(ContratoRoutes, "/contrato/update-status/:id", "PUT");
