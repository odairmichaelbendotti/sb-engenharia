// E2E de navegador em Linux. Usa somente os usuários fictícios do banco descartável.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const requireBackend = createRequire(new URL("../backend/package.json", import.meta.url));

export async function verifyBrowser(base, osId, roleSessions) {
  const puppeteerModule = requireBackend("puppeteer-core");
  const puppeteer = puppeteerModule.default ?? puppeteerModule;
  const chromiumModule = requireBackend("@sparticuz/chromium");
  const chromium = chromiumModule.default ?? chromiumModule;
  const browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: "shell" });
  const output = new URL("../output/next-migration-tests/", import.meta.url);
  await mkdir(output, { recursive: true });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const budget = `/medicoes/${osId}/orcamento`;
  const medicoes = `/medicoes/${osId}/medicoes`;
  async function clickButton(text) {
    for (const button of await page.$$("button")) {
      if ((await button.evaluate((element) => element.textContent?.trim())) === text) { await button.click(); return; }
    }
    throw new Error(`Botão não encontrado: ${text}`);
  }
  try {
    await page.goto(`${base}/signin`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('input[type="email"]', { visible: true });
    await page.type('input[type="email"]', "teste@local.dev");
    await page.type('input[type="password"]', "senha-local-123");
    await page.click('button[type="submit"]');
    await page.waitForFunction(() => location.pathname === "/");
    await page.waitForSelector('a[href="/medicoes"]');
    await page.waitForFunction(() => !document.body.innerText.includes("Carregando dashboard...") && document.body.innerText.toLowerCase().includes("contratos ativos"));
    await page.screenshot({ path: fileURLToPath(new URL("dashboard.png", output)), fullPage: true });
    await page.goto(`${base}${budget}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[aria-label="Descrição do item 1"]', { visible: true });
    await page.click('[aria-label="Descrição do item 1"]');
    await page.waitForSelector('input[aria-label="Descrição do item 1"]');
    await page.keyboard.down("Control"); await page.keyboard.press("A"); await page.keyboard.up("Control");
    await page.keyboard.type("Alteração não salva");
    await page.keyboard.press("Tab");
    await page.click(`a[href="${medicoes}"]`);
    await page.waitForFunction(() => document.body.innerText.includes("Sair sem salvar?"));
    assert.equal(new URL(page.url()).pathname, budget);
    await page.screenshot({ path: fileURLToPath(new URL("alteracoes-nao-salvas.png", output)), fullPage: true });
    await clickButton("Continuar editando");
    assert.equal(new URL(page.url()).pathname, budget);
    await page.click(`a[href="${medicoes}"]`);
    await page.waitForFunction(() => document.body.innerText.includes("Sair sem salvar?"));
    await clickButton("Sair sem salvar");
    await page.waitForFunction((path) => location.pathname.startsWith(path), {}, medicoes);
    await page.goBack({ waitUntil: "domcontentloaded" });
    await page.waitForFunction((path) => location.pathname === path, {}, budget);
    await page.waitForSelector('[aria-label="Descrição do item 1"]');
    await page.goto(`${base}/mapa-obras`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".leaflet-container", { visible: true });
    await page.waitForSelector(".leaflet-marker-icon", { visible: true });
    await page.screenshot({ path: fileURLToPath(new URL("mapa-desktop.png", output)), fullPage: true });
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(".leaflet-container", { visible: true });
    await page.waitForSelector(".leaflet-marker-icon", { visible: true });
    await page.screenshot({ path: fileURLToPath(new URL("mapa-mobile.png", output)), fullPage: true });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Overflow horizontal no mobile");
    await page.setViewport({ width: 1440, height: 1000, isMobile: false, hasTouch: false });
    for (const [role, session] of Object.entries(roleSessions)) {
        // Chromium serverless usa um processo só; documentos novos isolam o store
        // sem criar contextos incognito, que esse modo do Chromium não suporta.
        await page.deleteCookie({ name: "auth", url: base });
        await page.setCookie({ name: "auth", value: session.slice("auth=".length), url: base, httpOnly: true, secure: true, sameSite: "Lax" });
        await page.goto(`${base}/fiscalizacao`, { waitUntil: "domcontentloaded" });
        const authorized = ["MASTER", "COORDENACAO", "PLATFORM_ADMIN"].includes(role);
        const expected = authorized ? "/fiscalizacao" : role === "EMPRESA" ? "/mapa-obras" : "/";
        await page.waitForFunction((path) => location.pathname === path && document.querySelector('a[href="/medicoes"]'), {}, expected);
        assert.equal(Boolean(await page.$('a[href="/usuarios"]')), authorized, `Menu de usuários: ${role}`);
        assert.equal(Boolean(await page.$('a[href="/organizacoes"]')), role === "PLATFORM_ADMIN", `Menu de organizações: ${role}`);
    }
    assert.deepEqual(errors, [], "Erros de JavaScript no navegador");
    console.log("OK: navegador Linux — 7 perfis, login real, navegação nativa, aviso de alterações não salvas, voltar, F5, mapa e mobile.");
    return { passed: true, profiles: Object.keys(roleSessions).length, screenshots: 4 };
  } catch (error) {
    await page.screenshot({ path: fileURLToPath(new URL("browser-failure.png", output)), fullPage: true }).catch(() => undefined);
    console.error("Browser errors:", errors);
    throw error;
  } finally { await browser.close().catch(() => undefined); }
}
