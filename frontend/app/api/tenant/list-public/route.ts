import { endpoint } from "../../../../server/http";
import { TenantRoutes } from "../../../../../backend/src/http/routes/TenantRoutes.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = endpoint(TenantRoutes, "/tenant/list-public", "GET");
