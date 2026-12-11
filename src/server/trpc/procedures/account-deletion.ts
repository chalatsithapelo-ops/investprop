import { z } from "zod";
import { TRPCError } from "@trpc/server";
import bcryptjs from "bcryptjs";
import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "~/server/db";
import { baseProcedure } from "~/server/trpc/main";
import { getAuthenticatedUser } from "~/server/trpc/auth-helpers";
import { createAuditLog } from "~/server/trpc/procedures/audit-log";
import { checkRateLimit, RATE_LIMITS } from "~/server/utils/rate-limiter";

// Self-service account deletion (Google Play and App Store both require it).
// Money, shares, open applications and open complaints must be settled first. What we then
// remove is everything that is not a regulatory record; identity, KYC and transaction records
// stay locked until the retention date because FICA and the Companies Act require it.

const SELF_DELETE_ROLES = ["INVESTOR", "PROPERTY_OWNER"] as const;
const RETENTION_YEARS = 5;

async function findBlockers(userId: number): Promise<string[]> {
  const [holdings, wallet, withdrawals, orders, settlements, contributions, payouts, complaints, proposals, partnerships] = await Promise.all([
    db.shareHolding.count({ where: { investorId: userId, sharesOwned: { gt: 0 } } }),
    db.wallet.findUnique({ where: { userId }, select: { balanceCents: true } }),
    db.walletWithdrawal.count({ where: { userId, status: { in: ["REQUESTED", "APPROVED", "PROCESSING"] } } }),
    db.shareOrder.count({ where: { investorId: userId, status: { in: ["OPEN", "PARTIALLY_FILLED"] } } }),
    db.shareTradeSettlement.count({
      where: { OR: [{ buyerId: userId }, { sellerId: userId }], status: { in: ["PENDING_PAYMENT", "POP_SUBMITTED"] } },
    }),
    db.investorContribution.count({
      where: { investorId: userId, deletedAt: null, cancelledAt: null, status: { in: ["PENDING", "APPROVED"] }, paymentStatus: { not: "PAID" } },
    }),
    db.distributionPayout.count({ where: { investorId: userId, status: { in: ["PENDING", "PROCESSING"] } } }),
    db.complianceCase.count({ where: { investorId: userId, caseType: "COMPLAINT", status: { in: ["OPEN", "INVESTIGATING", "REPORTED"] } } }),
    db.ownerSaleProposal.count({ where: { ownerId: userId, status: { in: ["PENDING", "UNDER_REVIEW", "ACCEPTED"] } } }),
    db.landPartnership.count({ where: { ownerId: userId, status: { notIn: ["REJECTED", "WITHDRAWN"] } } }),
  ]);

  const out: string[] = [];
  if (holdings > 0) out.push("You still hold shares. Sell or exit them first.");
  if ((wallet?.balanceCents ?? 0) > 0) out.push("Your wallet still has a balance. Withdraw it first.");
  if (withdrawals > 0) out.push("You have a withdrawal that is still being processed.");
  if (orders > 0) out.push("You have open share orders. Cancel them first.");
  if (settlements > 0) out.push("You have a share trade that has not settled yet.");
  if (contributions > 0) out.push("You have an investment awaiting payment or approval. Cancel it first.");
  if (payouts > 0) out.push("You have a distribution payout that has not been paid yet.");
  if (complaints > 0) out.push("You have an open complaint. It must be resolved first.");
  if (proposals > 0) out.push("You have a property sale proposal in progress. Withdraw it first.");
  if (partnerships > 0) out.push("You have a property partnership in progress. Withdraw it first.");
  return out;
}

export const getAccountDeletionStatus = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .query(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);
    if (!(SELF_DELETE_ROLES as readonly string[]).includes(user.role)) {
      return { canDelete: false, blockers: ["This account type cannot be deleted in the app. Contact support@investprop.io."], retentionYears: RETENTION_YEARS };
    }
    const blockers = await findBlockers(user.id);
    return { canDelete: blockers.length === 0, blockers, retentionYears: RETENTION_YEARS };
  });

export const deleteMyAccount = baseProcedure
  .input(z.object({ authToken: z.string(), password: z.string().min(1), confirmation: z.literal("DELETE") }))
  .mutation(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);
    if (!(SELF_DELETE_ROLES as readonly string[]).includes(user.role)) {
      throw new TRPCError({ code: "FORBIDDEN", message: "This account type cannot be deleted in the app. Contact support@investprop.io." });
    }
    const limit = checkRateLimit(`delete-account:${user.id}`, RATE_LIMITS.LOGIN);
    if (!limit.allowed) {
      throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: `Too many attempts. Try again in ${limit.retryAfter} seconds.` });
    }
    if (!(await bcryptjs.compare(input.password, user.password))) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Incorrect password" });
    }
    const blockers = await findBlockers(user.id);
    if (blockers.length > 0) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: blockers.join(" ") });
    }

    const now = new Date();
    const retentionUntil = new Date(now);
    retentionUntil.setFullYear(retentionUntil.getFullYear() + RETENTION_YEARS);
    const randomPassword = await bcryptjs.hash(crypto.randomBytes(32).toString("hex"), 10);

    await db.$transaction(async (tx) => {
      const convoIds = (await tx.officeConversation.findMany({ where: { userId: user.id }, select: { id: true } })).map((c) => c.id);
      if (convoIds.length > 0) await tx.officeMessage.deleteMany({ where: { conversationId: { in: convoIds } } });
      await tx.officeConversation.deleteMany({ where: { userId: user.id } });
      await tx.pushSubscription.deleteMany({ where: { userId: user.id } });
      await tx.deviceToken.deleteMany({ where: { userId: user.id } });
      await tx.notification.deleteMany({ where: { userId: user.id } });
      await tx.propertyChatMessage.deleteMany({ where: { userId: user.id } });
      await tx.portfolioInsight.deleteMany({ where: { investorId: user.id } });
      await tx.distressedAlertSubscription.deleteMany({ where: { userId: user.id } });
      await tx.prequalification.deleteMany({ where: { userId: user.id } });
      await tx.passwordResetToken.deleteMany({ where: { userId: user.id } });
      await tx.emailVerification.deleteMany({ where: { userId: user.id } });
      await tx.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } });
      await tx.user.update({
        where: { id: user.id },
        data: {
          status: "DELETED",
          deletedAt: now,
          retentionUntil,
          email: `deleted-${user.id}@deleted.invalid`,
          password: randomPassword,
          phoneNumber: null,
          investorPreferences: Prisma.DbNull,
          officeAgentMemory: Prisma.DbNull,
          voiceLanguage: null,
          aiDigestOptOut: true,
          tokenVersion: { increment: 1 },
        },
      });
    });

    await createAuditLog(user.id, "DELETE_ACCOUNT", "User", user.id, { retentionUntil: retentionUntil.toISOString() });
    return { success: true, retentionUntil };
  });
