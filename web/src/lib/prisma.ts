import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { __dialbridgePrisma?: PrismaClient };

export const prisma: PrismaClient =
  globalForPrisma.__dialbridgePrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (!globalForPrisma.__dialbridgePrisma) {
  globalForPrisma.__dialbridgePrisma = prisma;
}
