import { endpoint } from "../../../../../server/http";
import { UserRoutes } from "../../../../../../backend/src/http/routes/UserRoutes.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const PUT = endpoint(UserRoutes, "/user/:id/approve", "PUT");
