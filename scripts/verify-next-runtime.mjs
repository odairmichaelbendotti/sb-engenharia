// Testa o build real do Next com banco descartável e os dados fictícios do seed.
// Uso: NEXT_TEST_DATABASE_URL=<postgres local> npm run test:next
// NEXT_TEST_PDF=1 inclui os dois PDFs; configurar PUPPETEER_EXECUTABLE_PATH se necessário.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { mkdir, writeFile, readFile, readdir } from "node:fs/promises";

const root = fileURLToPath(new URL("../", import.meta.url));
const backend = fileURLToPath(new URL("../backend/", import.meta.url));
const frontend = fileURLToPath(new URL("../frontend/", import.meta.url));
const requireBackend = createRequire(new URL("../backend/package.json", import.meta.url));
const requireFrontend = createRequire(new URL("../frontend/package.json", import.meta.url));
const { Client } = requireBackend("pg");
const adminUrl = new URL(process.env.NEXT_TEST_DATABASE_URL ?? "postgresql://invalid");
if (!["localhost", "127.0.0.1"].includes(adminUrl.hostname)) {
  throw new Error("NEXT_TEST_DATABASE_URL deve apontar explicitamente para um PostgreSQL local de testes.");
}
const databaseName = `next_runtime_${Date.now()}`;
const databaseUrl = new URL(adminUrl);
databaseUrl.pathname = `/${databaseName}`;
const env = {
  ...process.env, DATABASE_URL: databaseUrl.toString(),
  JWT_SECRET: "next-runtime-isolated-fixture-secret", NODE_ENV: "production",
};
const admin = new Client({ connectionString: adminUrl.toString() });
const db = new Client({ connectionString: databaseUrl.toString() });
let server;
let logs = "";
let created = false;
let checks = 0;
const startedAt = Date.now();
const pdfSizes = {};

async function availablePort() {
  const socket = createServer();
  await new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", resolve);
  });
  const { port } = socket.address();
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

try {
  await admin.connect();
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  created = true;
  execFileSync(process.execPath, [requireBackend.resolve("prisma/build/index.js"), "db", "push"], { cwd: backend, env, stdio: "pipe" });
  execFileSync(process.execPath, [requireBackend.resolve("tsx/cli"), "prisma/seed-local.ts"], { cwd: backend, env, stdio: "pipe" });
  await db.connect();
  // Aplica os gatilhos existentes, sem repetir alterações de escala das migrações antigas.
  for (const [filename, marker] of [
    ["2026-10-24-orcamento-medicoes.sql", 'CREATE OR REPLACE FUNCTION "medicao_fechada_imutavel"'],
    ["2026-10-23-os-ciencia-empresa.sql", 'CREATE OR REPLACE FUNCTION "ordem_servico_evento_imutavel"'],
  ]) {
    const sql = await readFile(new URL(`../backend/prisma/manual-migrations/${filename}`, import.meta.url), "utf8");
    assert.ok(sql.includes(marker));
    await db.query(sql.slice(sql.indexOf(marker)).replace(/COMMIT;\s*$/, ""));
  }
  await db.query(`
    INSERT INTO "Tenant" (id,name,apelido,cnpj,cep,city,state,address,phone,email)
    VALUES ('next-other-tenant','Unidade isolada','NEXT-OTHER','next-other-cnpj','1','Cidade','SC','Rua','1','other@example.com');
    INSERT INTO "User" (id,name,email,password,role,approved,tenant_id)
    SELECT 'next-other-user','Outro Gestor','other@local.dev',password,'MASTER',true,'next-other-tenant'
    FROM "User" WHERE email = 'teste@local.dev';
  `);
  for (const role of ["PLATFORM_ADMIN", "COORDENACAO", "ADMINISTRATIVO", "USER"]) {
    await db.query(`INSERT INTO "User" (id,name,email,password,role,approved,tenant_id)
      SELECT $1,$1,$2,password,$3::"UserRole",true,tenant_id FROM "User" WHERE email = 'teste@local.dev'`,
      [`next-${role}`, `${role.toLowerCase()}@local.dev`, role]);
  }
  await db.query(`INSERT INTO "User" (id,name,email,password,role,approved,tenant_id)
    SELECT 'next-pending','Pendente','pending@local.dev',password,'USER',false,tenant_id FROM "User" WHERE email = 'teste@local.dev'`);
  const os = (await db.query(`SELECT * FROM "OrdemServico" WHERE status = 'ATIVO' AND "aguardandoEmissao" = false AND "fiscalTecnico_id" IS NOT NULL ORDER BY numero LIMIT 1`)).rows[0];
  assert.ok(os, "Fixture sem OS ativa");
  await db.query(`INSERT INTO "OrdemServicoItem" (id,ordem,descricao,unidade,quantidade,"precoUnitario","ordemServico_id") VALUES ('next-item',1,'Serviço de teste','m²',1000000,5000,$1)`, [os.id]);
  // Mantém a OS fictícia, o anexo orçamentário e os vínculos financeiros coerentes.
  await db.query('UPDATE "OrdemServico" SET valor=50000, "totalComBdi"=$2 WHERE id=$1', [os.id, Math.round(50000 / (1 - os.desconto / 100))]);
  await db.query('UPDATE "OrdemServicoEmpenho" SET valor=50000 WHERE "ordemServico_id"=$1', [os.id]);

  const port = await availablePort();
  const base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [requireFrontend.resolve("next/dist/bin/next"), "start", frontend, "-H", "127.0.0.1", "-p", String(port)], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  server.on("error", (error) => { logs += error.message; });
  for (const stream of [server.stdout, server.stderr]) stream.on("data", (data) => { logs = (logs + data).slice(-12000); });
  let ready = false;
  for (let attempt = 0; attempt < 120; attempt++) {
    if (server.exitCode !== null) throw new Error(`Next encerrou durante a inicialização: ${logs}`);
    try { ready = (await fetch(`${base}/signin`, { signal: AbortSignal.timeout(1000) })).ok; } catch { /* inicializando */ }
    if (ready) break;
    await delay(250);
  }
  assert.ok(ready, `Next não iniciou: ${logs}`);

  async function request(path, { status = 200, cookie, method = "GET", body } = {}) {
    const response = await fetch(`${base}${path}`, {
      method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(45000),
    });
    if (response.status !== status) {
      assert.fail(`${method} ${path}: esperado ${status}, recebido ${response.status}: ${(await response.text()).slice(0, 300)}`);
    }
    checks++;
    return response;
  }
  async function login(email) {
    const response = await request("/api/signin", { method: "POST", body: { email, password: "senha-local-123" } });
    const cookie = response.headers.get("set-cookie");
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /Secure/i);
    assert.equal((await response.json()).email, email);
    return cookie.split(";")[0];
  }
  for (const path of ["/signin", "/signup", "/mapa-obras", `/medicoes/${os.id}/orcamento`]) {
    assert.match(await (await request(path)).text(), /SB Engenharia/);
  }
  const health = await request("/api/health");
  assert.match(health.headers.get("cache-control"), /no-store/);
  assert.equal((await health.json()).database, "ok");
  for (const path of ["/api/me", "/api/company/list", "/api/contrato/list", "/api/empenho/list", "/api/invoices/list", "/api/obra/list", "/api/ordem-servico/list", "/api/medicao/painel", "/api/fiscalizacao", "/api/notificacoes"]) {
    assert.equal((await (await request(path, { status: 401 })).json()).message, "Token not provided");
  }
  await request("/api/me", { status: 401, cookie: "auth=invalid-token" });
  await request("/api/signin", { status: 409, method: "POST", body: { email: "teste@local.dev", password: "wrong" } });
  await request("/api/tenant/list-public");
  const apiRoot = new URL("../frontend/app/api/", import.meta.url);
  for (const file of (await readdir(apiRoot, { recursive: true })).filter((file) => file.endsWith("route.ts"))) {
    const code = await readFile(new URL(file.replaceAll("\\", "/"), apiRoot), "utf8");
    for (const match of code.matchAll(/export const (GET|POST|PUT|DELETE) = endpoint\(\w+, "([^"]+)"/g)) {
      const [, method, path] = match;
      if (["/signup", "/signin", "/logout", "/tenant/list-public"].includes(path)) continue;
      await request(`/api${path.replace(/:[A-Za-z_]+/g, "test-id")}`, { status: 401, method, ...(!["GET", "HEAD"].includes(method) ? { body: {} } : {}) });
    }
  }
  assert.equal((await fetch(`${base}/api/signin`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://other.example" }, body: "{}" })).status, 403);
  assert.equal((await fetch(`${base}/api/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{invalid" })).status, 400);
  assert.equal((await fetch(`${base}/api/signin`, { method: "DELETE" })).status, 405);
  const master = await login("teste@local.dev");
  const engenharia = await login("engenharia@local.dev");
  const empresa = await login("empresa@local.dev");
  const other = await login("other@local.dev");
  const roleSessions = { MASTER: master, ENGENHARIA: engenharia, EMPRESA: empresa };
  for (const role of ["platform_admin", "coordenacao", "administrativo", "user"]) {
    const session = await login(`${role}@local.dev`);
    roleSessions[role.toUpperCase()] = session;
    await request("/api/me", { cookie: session });
    await request("/api/company/list", { cookie: session });
    await request("/api/fiscalizacao", { cookie: session, status: ["platform_admin", "coordenacao"].includes(role) ? 200 : 403 });
  }
  const pending = await login("pending@local.dev");
  await request("/api/me", { cookie: pending });
  await request("/api/company/list", { cookie: pending, status: 403 });
  assert.equal((await (await request("/api/me", { cookie: master })).json()).role, "MASTER");
  for (const path of ["/api/company/list", "/api/contrato/list", "/api/empenho/list", "/api/invoices/list", "/api/obra/list", "/api/ordem-servico/list", "/api/medicao/painel", "/api/fiscalizacao", "/api/notificacoes"]) await request(path, { cookie: master });
  await request("/api/fiscalizacao", { status: 403, cookie: engenharia });
  await request("/api/company/list", { status: 403, cookie: empresa });
  await request("/api/ordem-servico/create", { method: "POST", cookie: engenharia, body: {}, status: 400 });
  await db.query('UPDATE "User" SET role=\'USER\' WHERE email=\'engenharia@local.dev\'');
  await request("/api/ordem-servico/create", { method: "POST", cookie: engenharia, body: {}, status: 403 });
  await db.query('UPDATE "User" SET role=\'ENGENHARIA\' WHERE email=\'engenharia@local.dev\'');
  assert.equal((await (await request("/api/ordem-servico/list", { cookie: other })).json()).ordensServico.length, 0);
  await request(`/api/ordem-servico/document/${os.id}`, { status: 400, cookie: other });
  await request("/api/ordem-servico/proximo-numero?ano=2027", { cookie: master });
  console.log("OK: telas, health, JSON, cookies, JWT, permissões, parâmetros e isolamento entre organizações.");

  // Requisições simultâneas precisam reservar números diferentes no próprio banco.
  const osBody = {
    empenhos: [{ empenho_id: os.empenho_id, valor: 100 }],
    dataInicio: os.dataInicio.toISOString().slice(0, 10), prazoDias: os.prazoDias,
    dataEmissao: os.dataEmissao.toISOString().slice(0, 10), lote_id: os.lote_id,
    setorRequisitante: os.setorRequisitante, urgencia: os.urgencia,
    dataVistoria: os.dataVistoria.toISOString().slice(0, 10), descricaoProblema: "Verificação Next",
    fiscalSetorial: os.fiscalSetorial, fiscalTecnico_id: os.fiscalTecnico_id,
    fiscalAdministrativo_id: os.fiscalAdministrativo_id,
  };
  const simultaneousOs = await Promise.all(Array.from({ length: 4 }, async () =>
    (await request("/api/ordem-servico/create", { method: "POST", status: 201, cookie: master, body: osBody })).json()));
  assert.equal(new Set(simultaneousOs.map((item) => item.numero)).size, 4);
  const planned = simultaneousOs[0];
  await request(`/api/ordem-servico/${planned.id}/orcamento`, { method: "PUT", cookie: master, body: {
    itens: [{ descricao: "Serviço", unidade: "m²", quantidade: 2, precoUnitario: 50 }],
  } });
  await request(`/api/ordem-servico/${planned.id}/emitir`, { method: "POST", cookie: master });
  assert.equal((await db.query('SELECT "aguardandoEmissao" FROM "OrdemServico" WHERE id=$1', [planned.id])).rows[0].aguardandoEmissao, false);
  await request(`/api/ordem-servico/${planned.id}/contestacoes`, { method: "POST", status: 201, cookie: empresa, body: { texto: "Conferir o prazo da mobilização." } });
  const contestacao = (await db.query('SELECT id FROM "OrdemServicoContestacao" WHERE "ordemServico_id"=$1', [planned.id])).rows[0];
  await request(`/api/ordem-servico/contestacoes/${contestacao.id}/resposta`, { method: "PUT", cookie: master, body: { decisao: "ACATADA", resposta: "Prazo será ajustado." } });
  await request(`/api/ordem-servico/contestacoes/${contestacao.id}/resposta`, { method: "PUT", status: 400, cookie: master, body: { decisao: "RECUSADA", resposta: "Outra decisão." } });
  await assert.rejects(db.query('UPDATE "OrdemServicoContestacao" SET texto=$1 WHERE id=$2', ["Alterado", contestacao.id]), /only be decided once/);
  await db.query('UPDATE "OrdemServico" SET "cienciaPrazoAte"=now()-interval \'1 hour\' WHERE id=$1', [planned.id]);
  await request("/api/medicao/painel", { status: 403, cookie: empresa });
  await request(`/api/ordem-servico/${planned.id}/ciencia`, { method: "POST", status: 201, cookie: empresa });
  await request("/api/medicao/painel", { cookie: empresa });
  await assert.rejects(db.query('UPDATE "OrdemServicoEvento" SET texto=$1 WHERE "ordemServico_id"=$2', ["Alterado", planned.id]), /immutable/);
  console.log("OK: numeração concorrente, orçamento, emissão, contestações, prazo de ciência e histórico imutável.");

  const day = os.dataInicio.toISOString().slice(0, 10);
  const createdMedicao = await request("/api/medicao/create", { status: 201, method: "POST", cookie: master, body: { ordemServico_id: os.id, periodoInicio: day, periodoFim: day, itens: [{ item_id: "next-item", quantidade: 2 }] } });
  const { id: medicaoId } = await createdMedicao.json();
  const concurrentDraft = await fetch(`${base}/api/medicao/create`, { method: "POST", headers: { Cookie: master, "Content-Type": "application/json" }, body: JSON.stringify({ ordemServico_id: os.id, periodoInicio: day, periodoFim: day, itens: [{ item_id: "next-item", quantidade: 2 }] }) });
  assert.equal(concurrentDraft.status, 400);
  await request(`/api/medicao/${medicaoId}`, { cookie: master });
  await request(`/api/medicao/${medicaoId}`, { cookie: empresa, status: 400 });

  if (process.env.NEXT_TEST_PDF === "1") {
    const output = new URL("../output/next-migration-tests/", import.meta.url);
    await mkdir(output, { recursive: true });
    for (const [name, path] of [["ordem-servico.pdf", `/api/ordem-servico/document/${os.id}`], ["medicao.pdf", `/api/medicao/${medicaoId}/document`]]) {
      const response = await request(path, { cookie: master });
      assert.match(response.headers.get("content-type"), /application\/pdf/);
      const pdf = Buffer.from(await response.arrayBuffer());
      assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
      assert.ok(pdf.length > 1000);
      assert.ok(pdf.length < 4.5 * 1024 * 1024, "PDF excede o limite de resposta da função");
      pdfSizes[name] = pdf.length;
      await writeFile(new URL(name, output), pdf);
    }
    console.log("OK: PDFs de OS e medição gerados pelo build do Next.");
  }

  await request(`/api/medicao/${medicaoId}/fechar`, { method: "POST", cookie: master });
  assert.equal((await db.query('SELECT status FROM "Medicao" WHERE id = $1', [medicaoId])).rows[0].status, "FECHADA");
  await assert.rejects(db.query('UPDATE "Medicao" SET observacao=$1 WHERE id=$2', ["Alterado", medicaoId]), /cannot be changed/);
  await assert.rejects(db.query('UPDATE "MedicaoItem" SET quantidade=1 WHERE medicao_id=$1', [medicaoId]), /closed Medicao/);
  await assert.rejects(db.query('DELETE FROM "OrdemServicoItem" WHERE id=$1', ["next-item"]), /cannot be deleted/);
  const companyId = (await db.query('SELECT c.company_id FROM "Contrato" c JOIN "Empenho" e ON e.contrato_id=c.id WHERE e.id=$1', [os.empenho_id])).rows[0].company_id;
  const beforeTotals = (await db.query('SELECT "totalPaid" FROM "Empenho" WHERE id=$1', [os.empenho_id])).rows[0].totalPaid;
  const invoiceBody = { numero: "NEXT-TEST-001", description: "Pagamento da medição", vencimento: "2026-12-20", value: 1,
    empenho_id: os.empenho_id, company_id: companyId, obra_id: os.obra_id, ordemServico_id: os.id, medicao_id: medicaoId };
  const invoice = await (await request("/api/invoices/create", { method: "POST", status: 201, cookie: master, body: invoiceBody })).json();
  assert.equal(invoice.value, 100, "A nota usa o valor da medição em reais");
  assert.equal((await db.query('SELECT "totalPaid" FROM "Empenho" WHERE id=$1', [os.empenho_id])).rows[0].totalPaid, beforeTotals + 10000);
  const editedInvoice = await (await request(`/api/invoices/update/${invoice.id}`, { method: "PUT", cookie: master, body: { ...invoiceBody, value: 999, numero: "NEXT-TEST-002" } })).json();
  assert.equal(editedInvoice.value, 100);
  await request(`/api/invoices/delete/${invoice.id}`, { method: "DELETE", status: 400, cookie: other });
  await request(`/api/medicao/${medicaoId}/reabrir`, { method: "POST", status: 400, cookie: master });
  if (os.obra_id) {
    const totals = (await db.query('SELECT o."valorExecutado", (SELECT COALESCE(SUM(value),0)::int FROM nota_fiscal WHERE obra_id=o.id AND status<>\'CANCELADO\') AS esperado FROM "Obra" o WHERE o.id=$1', [os.obra_id])).rows[0];
    assert.equal(totals.valorExecutado, totals.esperado);
  }
  await request(`/api/invoices/delete/${invoice.id}`, { method: "DELETE", cookie: master });
  assert.equal((await db.query('SELECT "totalPaid" FROM "Empenho" WHERE id=$1', [os.empenho_id])).rows[0].totalPaid, beforeTotals);
  console.log("OK: valores em reais, nota da medição, edição, exclusão, saldos transacionais e trava de reabertura com NF.");
  await request(`/api/medicao/${medicaoId}/reabrir`, { method: "POST", cookie: master });
  assert.equal((await db.query('SELECT status FROM "Medicao" WHERE id = $1', [medicaoId])).rows[0].status, "RASCUNHO");
  await request(`/api/medicao/${medicaoId}`, { method: "DELETE", cookie: master });
  await request(`/api/medicao/${medicaoId}`, { cookie: master, status: 400 });
  await request("/api/logout", { method: "POST", cookie: master });
  let browserResult = null;
  if (process.env.NEXT_TEST_BROWSER === "1") {
    const { verifyBrowser } = await import("./verify-browser.mjs");
    browserResult = await verifyBrowser(base, os.id, roleSessions);
  }
  console.log(`OK: criação, fechamento, reabertura e exclusão de medição. ${checks} requisições verificadas.`);
  let peakMemoryBytes = null;
  try { peakMemoryBytes = Number((await readFile("/sys/fs/cgroup/memory.peak", "utf8")).trim()); } catch { /* Windows/local sem cgroup */ }
  const output = new URL("../output/next-migration-tests/", import.meta.url);
  await mkdir(output, { recursive: true });
  await writeFile(new URL("result.json", output), JSON.stringify({ checks, elapsedMs: Date.now() - startedAt,
    pdfMode: process.env.PDF_CHROMIUM_MODE ?? "local", pdfSizes, peakMemoryBytes, platform: process.platform, browserResult }, null, 2));
} catch (error) {
  if (logs) console.error(logs);
  throw error;
} finally {
  if (server && server.exitCode === null) {
    const stopped = new Promise((resolve) => server.once("exit", resolve));
    server.kill();
    await stopped;
  }
  await db.end().catch(() => undefined);
  if (created) await admin.query(`DROP DATABASE "${databaseName}" WITH (FORCE)`);
  await admin.end();
}
