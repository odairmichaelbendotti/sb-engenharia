import { endpoint } from "../../../../server/http";
import { ObraRoutes } from "../../../../../backend/src/http/routes/ObraRoutes.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = endpoint(ObraRoutes, "/obra/list-for-ordem-servico", "GET");
