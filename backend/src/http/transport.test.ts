import { describe, expect, it, vi } from "vitest";
import { executeEndpoint, HttpRequest, HttpResponse } from "./transport.js";

const input = () => new HttpRequest("GET", "/test", {}, {}, {}, {});

describe("Transporte HTTP nativo", () => {
  it("aguarda autenticação e controller assíncronos na ordem correta", async () => {
    const order: string[] = [];
    const response = await executeEndpoint({ method: "GET", path: "/test", handlers: [
      async (_, __, next) => { await Promise.resolve(); order.push("auth"); next(); },
      async (_, res) => { await Promise.resolve(); order.push("controller"); res.status(201).json({ ok: true }); },
    ] }, input());
    expect(order).toEqual(["auth", "controller"]);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it("encerra na recusa do guard sem executar regras de negócio", async () => {
    const controller = vi.fn();
    const response = await executeEndpoint({ method: "GET", path: "/test", handlers: [
      (_, res) => res.status(403).json({ message: "Forbidden" }), controller,
    ] }, input());
    expect(response.status).toBe(403);
    expect(controller).not.toHaveBeenCalled();
  });
  it("preserva respostas vazias e o conteúdo binário do PDF", async () => {
    expect(await new HttpResponse().status(204).json({ ignored: true }).toResponse().text()).toBe("");
    const response = new HttpResponse().setHeader("Content-Type", "application/pdf").send(Buffer.from("%PDF-1.7")).toResponse();
    expect(await response.text()).toBe("%PDF-1.7");
  });
  it("remove o cookie com os mesmos atributos de segurança do login", () => {
    const options = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" };
    const header = new HttpResponse().clearCookie("auth", options).send().toResponse().headers.get("set-cookie");
    expect(header).toContain("Max-Age=0");
    expect(header).toContain("HttpOnly");
    expect(header).toContain("Secure");
    expect(header).toContain("SameSite=lax");
    expect(header).toContain("Path=/");
  });
});
