import { endpoint } from "../../../../server/http";
import { InvoiceRoutes } from "../../../../../backend/src/http/routes/InvoiceRoutes.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = endpoint(InvoiceRoutes, "/invoices/company-options", "GET");
