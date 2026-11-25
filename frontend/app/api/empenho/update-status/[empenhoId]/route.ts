import { endpoint } from "../../../../../server/http";
import { EmpenhoRoutes } from "../../../../../../backend/src/http/routes/EmpenhoRoutes.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const PUT = endpoint(EmpenhoRoutes, "/empenho/update-status/:empenhoId", "PUT");
