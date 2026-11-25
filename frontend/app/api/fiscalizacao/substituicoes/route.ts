import { endpoint } from "../../../../server/http";
import { FiscalizacaoRoutes } from "../../../../../backend/src/http/routes/FiscalizacaoRoutes.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const POST = endpoint(FiscalizacaoRoutes, "/fiscalizacao/substituicoes", "POST");
