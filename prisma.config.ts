import path from "node:path";
import dotenv from "dotenv";
import type { PrismaConfig } from "prisma";

// .env load karo taaki DATABASE_URL mil sake
dotenv.config();

export default {
  // prismaSchemaFolder ke liye folder path do, schema.prisma file nahi
  schema: path.join("prisma"),
} satisfies PrismaConfig;
