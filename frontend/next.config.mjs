import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const directory = path.dirname(fileURLToPath(import.meta.url));
function buildRevision() {
  if (process.env.VERCEL_GIT_COMMIT_SHA || process.env.SB_BUILD_REVISION) return process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.SB_BUILD_REVISION;
  try { return execFileSync("git", ["rev-parse", "HEAD"], { cwd: directory, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return "unversioned"; }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: {
    SB_BUILD_REVISION: buildRevision(),
    SB_BUILD_AT: new Date().toISOString(),
  },
  experimental: { externalDir: true, cpus: 2 },
  transpilePackages: ["backend"],
  outputFileTracingRoot: path.resolve(directory, ".."),
  serverExternalPackages: ["@prisma/client", "@prisma/adapter-pg", "pg", "bcrypt", "puppeteer-core", "@sparticuz/chromium"],
  outputFileTracingIncludes: {
    "/api/*": [
      "../node_modules/@sparticuz/chromium/bin/**",
    ],
  },
  webpack(config) {
    // Imports ESM do backend usam .js, mas o código compartilhado é TypeScript.
    config.resolve.extensionAlias = { ...config.resolve.extensionAlias, ".js": [".ts", ".tsx", ".js"] };
    return config;
  },
};

export default nextConfig;
