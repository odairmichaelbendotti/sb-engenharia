import { prisma } from "../../../server/prisma";
import { BUILD_INFO } from "../../../../backend/src/infrastructure/runtime/build-info.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Primeira rota nativa. As demais continuam na API Route de transição.
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json({ status: "ok", database: "ok", ...BUILD_INFO }, { headers });
  } catch (error) {
    console.error("Health check: banco indisponível", error);
    return Response.json(
      { status: "error", database: "unavailable", ...BUILD_INFO },
      { status: 503, headers },
    );
  }
}
