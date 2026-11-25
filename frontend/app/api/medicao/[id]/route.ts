import { endpoint } from "../../../../server/http";
import { MedicaoRoutes } from "../../../../../backend/src/http/routes/MedicaoRoutes.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = endpoint(MedicaoRoutes, "/medicao/:id", "GET");
export const PUT = endpoint(MedicaoRoutes, "/medicao/:id", "PUT");
export const DELETE = endpoint(MedicaoRoutes, "/medicao/:id", "DELETE");
