import prisma from "../config/db.js";

const expenseCategories = [
  {
    categoryName: "Diesel",
    categoryCode: "DSL",
    expenseType: "TRANSPORT",
    approvalRequired: true,
    description: "Diesel fuel expenses for vehicles",
  },
  {
    categoryName: "Toll",
    categoryCode: "TOL",
    expenseType: "TRANSPORT",
    approvalRequired: false,
    description: "Highway toll charges",
  },
  {
    categoryName: "Freight",
    categoryCode: "FRT",
    expenseType: "TRANSPORT",
    approvalRequired: true,
    description: "Freight and cargo charges",
  },
  {
    categoryName: "Driver Expenses",
    categoryCode: "DRV",
    expenseType: "TRANSPORT",
    approvalRequired: true,
    description: "Driver allowance and expenses",
  },
  {
    categoryName: "Transporter Bills",
    categoryCode: "TRB",
    expenseType: "TRANSPORT",
    approvalRequired: true,
    description: "Third-party transporter invoices",
  },
  {
    categoryName: "Maintenance Expenses",
    categoryCode: "MNT",
    expenseType: "MAINTENANCE",
    approvalRequired: true,
    description: "Vehicle and equipment maintenance",
  },
  {
    categoryName: "Other Expenses",
    categoryCode: "OTH",
    expenseType: "ADMINISTRATIVE",
    approvalRequired: true,
    description: "Miscellaneous administrative expenses",
  },
];

async function main() {
  console.log("🌱 Seeding Expense Categories...");

  for (let i = 0; i < expenseCategories.length; i++) {
    const category = expenseCategories[i];
    const categoryId = `EXP-${String(i + 1).padStart(4, "0")}`;

    const existing = await prisma.expenseCategory.findFirst({
      where: { categoryCode: category.categoryCode },
    });

    if (existing) {
      console.log(`⚠️  ${category.categoryName} already exists. Skipping.`);
      continue;
    }

    await prisma.expenseCategory.create({
      data: {
        categoryId,
        ...category,
        status: "ACTIVE",
      },
    });

    console.log(`✅ Created: ${categoryId} - ${category.categoryName}`);
  }

  console.log("✨ Expense Categories seeded successfully!");
}

main()
  .catch((e) => {
    console.error("❌ Error seeding expense categories:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
