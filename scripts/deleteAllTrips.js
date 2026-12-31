#!/usr/bin/env node

/**
 * DELETE ALL TRIPS SCRIPT
 * 
 * CAUTION: This script deletes ALL trips from the production database.
 * 
 * Usage:
 *   node scripts/deleteAllTrips.js --confirm
 * 
 * Features:
 *   1. Shows summary of trips before deletion
 *   2. Creates backup file of trip data
 *   3. Requires explicit --confirm flag
 *   4. Logs deletion results
 */

import { PrismaClient } from "../generated/prisma/index.js";
import { writeFileSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";

const __dirname = join(fileURLToPath(import.meta.url), "..");
const prisma = new PrismaClient();

async function main() {
  console.log("🚨 DELETE ALL TRIPS SCRIPT");
  console.log("═".repeat(60));

  // Check for --confirm flag
  const hasConfirmFlag = process.argv.includes("--confirm");

  try {
    // 1. Get trip summary
    console.log("\n📊 FETCHING TRIP SUMMARY...");
    const totalTrips = await prisma.trip.count();
    const tripsByStatus = await prisma.trip.groupBy({
      by: ["status"],
      _count: {
        id: true,
      },
    });

    console.log(`\n   Total Trips: ${totalTrips}`);
    console.log("\n   By Status:");
    tripsByStatus.forEach((s) => {
      console.log(`     • ${s.status}: ${s._count.id}`);
    });

    if (totalTrips === 0) {
      console.log("\n✅ No trips to delete. Database is already clean.");
      await prisma.$disconnect();
      process.exit(0);
    }

    // 2. Create backup
    console.log("\n💾 CREATING BACKUP...");
    const trips = await prisma.trip.findMany({
      select: {
        id: true,
        tripNumber: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    const backupFile = join(__dirname, `trip-backup-${Date.now()}.json`);
    writeFileSync(backupFile, JSON.stringify(trips, null, 2));
    console.log(`   ✓ Backup saved to: ${backupFile}`);

    // 3. Check for --confirm flag
    if (!hasConfirmFlag) {
      console.log("\n⚠️  DELETION PREVENTED - Missing --confirm flag");
      console.log("\n   To proceed with deletion, run:");
      console.log("   node scripts/deleteAllTrips.js --confirm");
      console.log("\n   This will PERMANENTLY DELETE:");
      console.log(`   • ${totalTrips} trips`);
      console.log(`   • All associated trip logs, photos, and records`);
      await prisma.$disconnect();
      process.exit(1);
    }

    // 4. DELETE - Point of no return
    console.log("\n🗑️  DELETING ALL TRIPS...");
    console.log("   WARNING: This action is PERMANENT and IRREVERSIBLE!");

    // Delete in order of foreign key dependencies
    console.log("   • Deleting trip logs...");
    const logsDeleted = await prisma.tripLog.deleteMany({});
    console.log(`     ✓ Deleted ${logsDeleted.count} trip logs`);

    console.log("   • Deleting trip expenses...");
    const expensesDeleted = await prisma.tripExpense.deleteMany({});
    console.log(`     ✓ Deleted ${expensesDeleted.count} trip expenses`);

    console.log("   • Deleting trips...");
    const tripsDeleted = await prisma.trip.deleteMany({});
    console.log(`     ✓ Deleted ${tripsDeleted.count} trips`);

    // 5. Verify deletion
    console.log("\n✅ VERIFYING DELETION...");
    const remainingTrips = await prisma.trip.count();
    console.log(`   Remaining trips: ${remainingTrips}`);

    if (remainingTrips === 0) {
      console.log("\n✨ SUCCESS! All trips have been deleted.");
      console.log(`\n📋 Summary:`);
      console.log(`   • Total trips deleted: ${tripsDeleted.count}`);
      console.log(`   • Backup file: ${backupFile}`);
      console.log(`   • Timestamp: ${new Date().toISOString()}`);
    } else {
      console.log(
        `\n❌ ERROR: ${remainingTrips} trips remain. Deletion may have failed.`
      );
      process.exit(1);
    }
  } catch (error) {
    console.error("\n❌ ERROR:", error.message);
    console.error("\nStack:", error.stack);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
