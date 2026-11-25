import type { NextRequest } from "next/server";
import { HttpRequest, executeEndpoint, type EndpointRegistry } from "../../backend/src/http/transport.js";

type Context = { params: Promise<Record<string, string>> };
const MAX_BODY = 1024 * 1024;

async function readBody(request: NextRequest): Promise<Record<string, any>> {
  if (["GET", "HEAD"].includes(request.method) || !request.body) return {};
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > MAX_BODY) throw Object.assign(new Error("Request body too large"), { status: 413 });
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (!length) return {};
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw Object.assign(new Error("Content-Type must be application/json"), { status: 415 });
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid body");
    return value;
  } catch { throw Object.assign(new Error("Invalid JSON body"), { status: 400 }); }
}

export function endpoint(registry: EndpointRegistry, path: string, method: string) {
  const definition = registry.definitions.find((item) => item.path === path && item.method === method);
  if (!definition) throw new Error(`Endpoint not registered: ${method} ${path}`);
  return async (request: NextRequest, context: Context): Promise<Response> => {
    try {
      const origin = request.headers.get("origin");
      if (!["GET", "HEAD", "OPTIONS"].includes(method) && origin && origin !== request.nextUrl.origin) {
        return Response.json({ message: "Invalid request origin" }, { status: 403 });
      }
      const query: Record<string, string | string[]> = {};
      for (const key of new Set(request.nextUrl.searchParams.keys())) {
        const values = request.nextUrl.searchParams.getAll(key);
        query[key] = values.length === 1 ? values[0]! : values;
      }
      const input = new HttpRequest(method, path, await context.params, query, await readBody(request),
        Object.fromEntries(request.cookies.getAll().map(({ name, value }) => [name, value])));
      return executeEndpoint(definition, input);
    } catch (error) {
      const status = typeof error === "object" && error && "status" in error ? Number(error.status) : 500;
      if (status === 500) console.error("Request failed", error);
      return Response.json({ message: status === 500 ? "Internal server error" : (error as Error).message }, { status, headers: { "Cache-Control": "no-store" } });
    }
  };
}
