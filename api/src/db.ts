import { PrismaClient } from "@prisma/client";
import { config } from "./env.js";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasources: {
      db: {
        url: config.databaseUrl,
      },
    },
  });

if (!config.isProduction) {
  globalForPrisma.prisma = prisma;
}
