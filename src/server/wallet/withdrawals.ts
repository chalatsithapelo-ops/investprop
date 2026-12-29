import { db } from "~/server/db";
import { creditWallet } from "~/server/wallet/wallet";
import { centsToRands } from "~/wallet-calculations";
import { recordPlatformFee } from "~/server/fees/platform-fees";
import { createNotification } from "~/server/trpc/procedures/notifications";
import { createAuditLog } from "~/server/trpc/procedures/audit-log";

/** Finalise a withdrawal as paid (shared by the manual review path and the Paystack transfer webhook). */
export async function finaliseWithdrawalPaid(
  withdrawalId: number,
  by: { userId: number | null; notes?: string | null; method: "MANUAL" | "PAYSTACK" },
) {
  const wd = await db.walletWithdrawal.findUnique({ where: { id: withdrawalId } });
  if (!wd) return { ok: false as const, reason: "not found" };
  if (wd.status === "PAID") return { ok: true as const, alreadyPaid: true };
  if (!["REQUESTED", "APPROVED", "PROCESSING"].includes(wd.status)) return { ok: false as const, reason: `status ${wd.status}` };

  await db.walletWithdrawal.update({
    where: { id: wd.id },
    data: {
      status: "PAID",
      payoutMethod: by.method,
      reviewedById: by.userId ?? wd.reviewedById,
      reviewedAt: wd.reviewedAt ?? new Date(),
      reviewNotes: by.notes ?? wd.reviewNotes,
      processedAt: new Date(),
    },
  });
  if (wd.feeCents > 0) {
    try {
      await recordPlatformFee({
        feeType: "WITHDRAWAL",
        sourceType: "WalletWithdrawal",
        sourceId: wd.id,
        baseAmount: centsToRands(wd.amountCents),
        feeBps: 0,
        feeAmount: centsToRands(wd.feeCents),
        description: `Wallet withdrawal fee - Withdrawal #${wd.id}`,
      });
    } catch (err) {
      console.error("[platform-fees] withdrawal fee capture failed:", err);
    }
  }
  await createNotification(
    wd.userId,
    "Withdrawal paid",
    `Your withdrawal has been paid to ${wd.bankName}: R${centsToRands(wd.netCents).toFixed(2)} net (R${centsToRands(wd.amountCents).toFixed(2)} gross less R${centsToRands(wd.feeCents).toFixed(2)} fee).`,
    "SUCCESS",
    "INVESTMENT",
  );
  await createAuditLog(by.userId ?? 0, "WITHDRAWAL_PAID", "WalletWithdrawal", wd.id, {
    method: by.method,
    netRands: centsToRands(wd.netCents),
  });
  return { ok: true as const, alreadyPaid: false };
}

/** A payout that failed or was reversed: return the reserved funds to the wallet exactly once. */
export async function failWithdrawalAndRefund(withdrawalId: number, reason: string, status: "REJECTED" | "FAILED", userId: number | null) {
  const wd = await db.walletWithdrawal.findUnique({ where: { id: withdrawalId } });
  if (!wd) return { ok: false as const, reason: "not found" };
  if (["PAID", "REJECTED", "FAILED"].includes(wd.status)) return { ok: true as const, alreadyClosed: true };

  await db.$transaction(async (tx) => {
    await creditWallet(tx, {
      userId: wd.userId,
      amountCents: wd.amountCents,
      type: "REFUND",
      reference: `wd-refund-${wd.id}`,
      description: `Withdrawal #${wd.id} ${status === "FAILED" ? "failed" : "rejected"} - funds returned`,
      withdrawalId: wd.id,
    });
    await tx.walletWithdrawal.update({
      where: { id: wd.id },
      data: {
        status,
        failureReason: reason,
        reviewedById: userId ?? wd.reviewedById,
        reviewedAt: wd.reviewedAt ?? new Date(),
        reviewNotes: reason,
      },
    });
  });
  await createNotification(
    wd.userId,
    status === "FAILED" ? "Withdrawal failed" : "Withdrawal rejected",
    `Your withdrawal of R${centsToRands(wd.amountCents).toFixed(2)} could not be paid and the funds were returned to your wallet. Reason: ${reason}`,
    "WARNING",
    "INVESTMENT",
  );
  await createAuditLog(userId ?? 0, "WITHDRAWAL_FAILED_REFUNDED", "WalletWithdrawal", wd.id, { reason, status });
  return { ok: true as const, alreadyClosed: false };
}
