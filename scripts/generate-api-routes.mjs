// Regenera somente as entradas nativas do Next a partir do inventário dos domínios.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const base = path.resolve("backend/src/http");

// Gera as entradas do App Router a partir do inventário tipado de cada domínio.
const routeDir = path.join(base, "routes");
const imports = [];
const registries = [];
const routes = new Map();
for (const name of fs.readdirSync(routeDir)) {
  if (!name.endsWith(".ts") || name === "HealthRoutes.ts") continue;
  const code = fs.readFileSync(path.join(routeDir, name), "utf8");
  const source = ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true);
  const registry = /export const (\w+) = new EndpointRegistry/.exec(code)?.[1];
  if (!registry) throw new Error(`Registry missing: ${name}`);
  imports.push(`import { ${registry} } from "../../backend/src/http/routes/${name.replace(/\.ts$/, ".js")}";`);
  registries.push(`${registry}.definitions`);
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.expression.getText(source) === registry && ts.isStringLiteral(node.arguments[0])) {
      const method = node.expression.name.text.toUpperCase();
      const route = node.arguments[0].text;
      if (!routes.has(route)) routes.set(route, []);
      routes.get(route).push({ method, registry, filename: name });
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}
fs.writeFileSync("frontend/server/endpoints.ts", `${imports.join("\n")}\n\nexport const endpoints = [\n  ${registries.map((registry) => `...${registry}`).join(",\n  ")}\n];\n`);
for (const [route, methods] of routes) {
  const directory = path.join("frontend/app/api", route.replace(/^\//, "").replace(/:([A-Za-z_]+)/g, "[$1]"));
  fs.mkdirSync(directory, { recursive: true });
  const relative = path.relative(directory, "frontend/server/http").replaceAll("\\", "/");
  const domainImports = [...new Map(methods.map(({ registry, filename }) => [registry, `import { ${registry} } from "${path.relative(directory, `backend/src/http/routes/${filename.replace(/\.ts$/, ".js")}`).replaceAll("\\", "/")}";`])).values()];
  fs.writeFileSync(path.join(directory, "route.ts"), `import { endpoint } from "${relative}";\n${domainImports.join("\n")}\n\nexport const runtime = "nodejs";\nexport const dynamic = "force-dynamic";\nexport const maxDuration = 60;\n\n${methods.map(({ method, registry }) => `export const ${method} = endpoint(${registry}, ${JSON.stringify(route)}, ${JSON.stringify(method)});`).join("\n")}\n`);
}
console.log(`${routes.size} caminhos gerados; ${[...routes.values()].flat().length} operações HTTP nativas.`);
