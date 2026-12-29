import { db } from "~/server/db";
import { computeDistributableCash } from "~/money-controls";

/**
 * Cash a property can genuinely distribute: recorded income minus recorded
 * expenses minus everything already distributed (income-type distributions).
 */
export async function getDistributableCash(propertyId: number, excludeDistributionId?: number) {
  const [income, expenses, distributed] = await Promise.all([
    db.propertyFinancialEntry.aggregate({ where: { propertyId, type: "INCOME" }, _sum: { amount: true } }),
    db.propertyFinancialEntry.aggregate({ where: { propertyId, type: "EXPENSE" }, _sum: { amount: true } }),
    db.distribution.aggregate({
      where: {
        propertyId,
        deletedAt: null,
        type: { not: "CAPITAL_RETURN" },
        status: { in: ["APPROVED", "DISTRIBUTED"] },
        ...(excludeDistributionId ? { id: { not: excludeDistributionId } } : {}),
      },
      _sum: { grossAmount: true },
    }),
  ]);
  const incomeToDate = income._sum.amount ?? 0;
  const expensesToDate = expenses._sum.amount ?? 0;
  const distributedToDate = distributed._sum.grossAmount ?? 0;
  return {
    incomeToDate,
    expensesToDate,
    distributedToDate,
    distributable: computeDistributableCash({ incomeToDate, expensesToDate, distributedToDate }),
  };
}
