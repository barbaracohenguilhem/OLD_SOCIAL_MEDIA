// Shared Prisma client singleton.
//
// Next.js hot-reloads modules in development, which would otherwise create a
// brand-new PrismaClient (and a new database connection pool) on every reload
// until the database refuses new connections. Caching the client on the Node
// `globalThis` keeps exactly one instance across reloads. In production a
// single module instance is used, so no global caching is needed.

import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
