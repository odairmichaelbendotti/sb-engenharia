import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";

const connectionString = `${process.env.DATABASE_URL}`;

// O hot reload do Next não deve abrir um novo pool em cada recompilação.
// Em serverless, cada instância ainda tem seu pool; usar o pooler do Supabase em produção.
const globalForPrisma = globalThis as unknown as { sbPrisma?: PrismaClient };
const prisma = globalForPrisma.sbPrisma ?? new PrismaClient({
  adapter: new PrismaPg({ connectionString, max: 5, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 10_000 }),
});
if (process.env.NODE_ENV !== "production") globalForPrisma.sbPrisma = prisma;
export { prisma };
