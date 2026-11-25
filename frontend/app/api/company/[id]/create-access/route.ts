import { endpoint } from "../../../../../server/http";
import { CompanyRoutes } from "../../../../../../backend/src/http/routes/CompanyRoutes.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const POST = endpoint(CompanyRoutes, "/company/:id/create-access", "POST");
