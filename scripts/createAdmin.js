/**
 * CLI script to create an ADMIN user interactively or via environment variables.
 *
 * Usage:
 *   node scripts/createAdmin.js
 *
 * Environment variables (optional override):
 *   ADMIN_NAME, ADMIN_EMAIL, ADMIN_PHONE, ADMIN_GENDER
 */

import { PrismaClient } from "../generated/prisma/index.js";
import { generateUserId } from "../utils/generateUserId.js";
import { generateInitialPassword, hashPassword } from "../utils/generatePassword.js";
import dotenv from "dotenv";

dotenv.config();

const prisma = new PrismaClient();

async function main() {
  const name = process.env.ADMIN_NAME;
  const email = process.env.ADMIN_EMAIL?.toLowerCase().trim();
  const phone = process.env.ADMIN_PHONE?.trim();
  const gender = process.env.ADMIN_GENDER?.toUpperCase();

  if (!name || !email || !phone || !gender) {
    console.error(
      "Set ADMIN_NAME, ADMIN_EMAIL, ADMIN_PHONE and ADMIN_GENDER environment variables."
    );
    process.exit(1);
  }

  const existing = await prisma.user.findFirst({
    where: { OR: [{ email }, { phone }] },
  });

  if (existing) {
    console.error("An account with this email or phone already exists.");
    process.exit(1);
  }

  const userId = await generateUserId(prisma);
  const plainPassword = generateInitialPassword(name.trim());
  const hashedPassword = await hashPassword(plainPassword);

  const admin = await prisma.user.create({
    data: {
      userId,
      name: name.trim(),
      phone,
      email,
      gender,
      password: hashedPassword,
      roles: ["ADMIN"],
      status: "ACTIVE",
      mustChangePassword: true,
    },
  });

  console.log(`Admin created: userId=${admin.userId}, email=${admin.email}`);
  console.log(`Initial password: ${plainPassword}`);
  console.log("⚠️  Share this password securely. It is not stored in plaintext in production.");
}

main()
  .catch((err) => {
    console.error("Failed:", err.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
