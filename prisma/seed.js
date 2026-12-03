/**
 * Seed script – creates the initial SUPERADMIN account.
 * Run with: npm run seed
 *
 * Required environment variables:
 *   SEED_SUPERADMIN_NAME
 *   SEED_SUPERADMIN_EMAIL
 *   SEED_SUPERADMIN_PHONE
 *   SEED_SUPERADMIN_GENDER   (MALE | FEMALE | OTHER)
 *   SEED_SUPERADMIN_PASSWORD
 */

import { PrismaClient } from "../generated/prisma/index.js";
import { generateUserId } from "../utils/generateUserId.js";
import dotenv from "dotenv";

dotenv.config();

const prisma = new PrismaClient();

async function main() {
  const name = process.env.SEED_SUPERADMIN_NAME;
  const email = process.env.SEED_SUPERADMIN_EMAIL?.toLowerCase().trim();
  const phone = process.env.SEED_SUPERADMIN_PHONE?.trim();
  const gender = process.env.SEED_SUPERADMIN_GENDER?.toUpperCase();
  const password = process.env.SEED_SUPERADMIN_PASSWORD;

  if (!name || !email || !phone || !gender || !password) {
    console.error(
      "ERROR: Missing seed environment variables. Set SEED_SUPERADMIN_NAME, SEED_SUPERADMIN_EMAIL, SEED_SUPERADMIN_PHONE, SEED_SUPERADMIN_GENDER and SEED_SUPERADMIN_PASSWORD."
    );
    process.exit(1);
  }

  const validGenders = ["MALE", "FEMALE", "OTHER"];
  if (!validGenders.includes(gender)) {
    console.error(`ERROR: SEED_SUPERADMIN_GENDER must be one of ${validGenders.join(", ")}`);
    process.exit(1);
  }

  // Check whether a SuperAdmin already exists
  const existingSuperAdmin = await prisma.user.findFirst({
    where: { roles: { has: "SUPERADMIN" } },
  });

  if (existingSuperAdmin) {
    console.log(
      `Seed skipped – a SUPERADMIN account already exists (userId: ${existingSuperAdmin.userId}).`
    );
    return;
  }

  // Check for duplicate email / phone
  const existingByEmail = await prisma.user.findUnique({ where: { email } });
  if (existingByEmail) {
    console.error(`ERROR: Email ${email} is already registered.`);
    process.exit(1);
  }

  const existingByPhone = await prisma.user.findUnique({ where: { phone } });
  if (existingByPhone) {
    console.error(`ERROR: Phone ${phone} is already registered.`);
    process.exit(1);
  }

  // Generate unique userId
  const userId = await generateUserId(prisma);

  const superAdmin = await prisma.user.create({
    data: {
      userId,
      name: name.trim(),
      phone,
      email,
      gender,
      password, // Dev-only: plaintext. Replace with bcrypt/Argon2 before production.
      roles: ["SUPERADMIN"],
      status: "ACTIVE",
      mustChangePassword: true,
    },
  });

  console.log(`SUPERADMIN account created successfully.`);
  console.log(`  Name   : ${superAdmin.name}`);
  console.log(`  UserId : ${superAdmin.userId}`);
  console.log(`  Email  : ${superAdmin.email}`);
  console.log(`  Phone  : ${superAdmin.phone}`);
  // Password intentionally not printed.
}

main()
  .catch((err) => {
    console.error("Seed failed:", err.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
