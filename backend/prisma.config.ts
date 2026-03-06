/**
 * prisma.config.ts — Prisma 7 configuration file
 *
 * In Prisma 7, the datasource URL is no longer set in prisma/schema.prisma.
 * All connection strings must be provided here via prisma.config.ts.
 *
 * Docs: https://pris.ly/d/prisma7-client-config
 */
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
