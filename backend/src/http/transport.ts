import type { AuthenticatedUser } from "../@types/AuthenticatedUser.js";

// Contrato HTTP independente de Express e de Next. Regras e controllers compartilham
// apenas dados da requisição; a resposta final é uma Web Response nativa.
export class HttpRequest {
  user!: AuthenticatedUser;
  constructor(
    public method: string,
    public path: string,
    public params: Record<string, string | undefined>,
    public query: Record<string, string | string[] | undefined>,
    // O domínio valida os DTOs de cada operação; o transporte garante um objeto JSON.
    public body: any,
    public cookies: Record<string, string | undefined>,
  ) {}
}

export type CookieOptions = {
  httpOnly?: boolean; secure?: boolean; sameSite?: "lax" | "strict" | "none";
  maxAge?: number; path?: string; expires?: Date;
};

export class HttpResponse {
  private code = 200;
  private content: string | Uint8Array<ArrayBuffer> | null = null;
  readonly headers = new Headers({ "Cache-Control": "private, no-store" });
  completed = false;

  status(code: number) { this.code = code; return this; }
  setHeader(name: string, value: string | number) { this.headers.set(name, String(value)); return this; }
  set(name: string, value: string) { return this.setHeader(name, value); }
  json(value: unknown) {
    this.setHeader("Content-Type", "application/json; charset=utf-8");
    return this.send(JSON.stringify(value));
  }
  send(value?: string | Uint8Array) {
    this.completed = true;
    this.content = value === undefined ? null : typeof value === "string" ? value : new Uint8Array(value);
    return this;
  }
  cookie(name: string, value: string, options: CookieOptions = {}) {
    const parts = [`${encodeURIComponent(name)}=${encodeURIComponent(value)}`, `Path=${options.path ?? "/"}`];
    if (options.httpOnly) parts.push("HttpOnly");
    if (options.secure) parts.push("Secure");
    if (options.sameSite) parts.push(`SameSite=${options.sameSite}`);
    if (options.maxAge !== undefined) parts.push(`Max-Age=${Math.floor(options.maxAge / 1000)}`);
    if (options.expires) parts.push(`Expires=${options.expires.toUTCString()}`);
    this.headers.append("Set-Cookie", parts.join("; "));
    return this;
  }
  clearCookie(name: string, options: CookieOptions = {}) {
    return this.cookie(name, "", { ...options, maxAge: 0, expires: new Date(0) });
  }
  toResponse(): Response {
    return new Response(this.code === 204 || this.code === 304 ? null : this.content, { status: this.code, headers: this.headers });
  }
}

export type NextFunction = () => void;
export type HttpHandler = (request: HttpRequest, response: HttpResponse, next: NextFunction) => unknown;
export type Endpoint = { method: string; path: string; handlers: HttpHandler[] };

export class EndpointRegistry {
  readonly definitions: Endpoint[] = [];
  private add(method: string, path: string, handlers: HttpHandler[]) {
    this.definitions.push({ method, path, handlers });
  }
  get(path: string, ...handlers: HttpHandler[]) { this.add("GET", path, handlers); }
  post(path: string, ...handlers: HttpHandler[]) { this.add("POST", path, handlers); }
  put(path: string, ...handlers: HttpHandler[]) { this.add("PUT", path, handlers); }
  delete(path: string, ...handlers: HttpHandler[]) { this.add("DELETE", path, handlers); }
}

export async function executeEndpoint(endpoint: Endpoint, request: HttpRequest): Promise<Response> {
  const response = new HttpResponse();
  try {
    for (const handler of endpoint.handlers) {
      let proceed = false;
      await handler(request, response, () => { proceed = true; });
      if (response.completed) return response.toResponse();
      if (!proceed) throw new Error(`Endpoint did not return a response: ${endpoint.method} ${endpoint.path}`);
    }
    throw new Error(`Endpoint has no controller: ${endpoint.path}`);
  } catch (error) {
    console.error("HTTP endpoint failed", error);
    return Response.json({ message: "Internal server error" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
