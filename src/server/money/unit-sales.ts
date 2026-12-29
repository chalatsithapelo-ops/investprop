import { db } from "~/server/db";
import { postUnitSale } from "~/server/accounting/auto-post-ops";

/**
 * Record the proceeds of a development unit that has transferred: an INCOME
 * SALE_PROCEEDS entry (so it counts as distributable cash) and the revenue
 * journal. Idempotent per unit (reference UNIT-SALE-<id>).
 */
export async function recordUnitSaleProceeds(
  unitId: number,
  actorId: number,
  opts: { costOfSale?: number; vatApplicable?: boolean; date?: Date } = {},
) {
  const unit = await db.developmentUnit.findUnique({ where: { id: unitId } });
  if (!unit || !unit.soldPrice || unit.soldPrice <= 0) return { recorded: false as const, reason: "no sale price" };
  const reference = `UNIT-SALE-${unit.id}`;
  const existing = await db.propertyFinancialEntry.findFirst({ where: { propertyId: unit.propertyId, reference }, select: { id: true } });
  if (existing) return { recorded: false as const, reason: "already recorded" };

  const date = opts.date ?? unit.transferredAt ?? new Date();
  await db.propertyFinancialEntry.create({
    data: {
      propertyId: unit.propertyId,
      type: "INCOME",
      category: "SALE_PROCEEDS",
      amount: unit.soldPrice,
      description: `Sale of unit ${unit.unitNumber}${unit.buyerName ? ` to ${unit.buyerName}` : ""}`,
      date,
      reference,
      recordedById: actorId,
      period: `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`,
    },
  });
  try {
    await postUnitSale(
      {
        unitId: unit.id,
        propertyId: unit.propertyId,
        unitNumber: unit.unitNumber,
        saleValue: unit.soldPrice,
        costOfSale: opts.costOfSale ?? 0,
        depositApplied: unit.depositPaid,
        vatApplicable: opts.vatApplicable ?? false,
        date,
      },
      actorId,
    );
  } catch (err) {
    console.error("[ledger] unit sale auto-post failed:", err);
  }
  return { recorded: true as const };
}
