import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { db } from "~/server/db";
import { baseProcedure } from "~/server/trpc/main";
import { getAuthenticatedUser } from "~/server/trpc/auth-helpers";
import { createAuditLog } from "~/server/trpc/procedures/audit-log";
import { createNotification } from "~/server/trpc/procedures/notifications";

// Bond-originator working tools beyond the basic ack / offers flow:
// document requests, post-offer bank pipeline stages and a partner dashboard.

const BANK_STAGES = [
  "APPROVAL_IN_PRINCIPLE",
  "VALUATION",
  "GRANT_SIGNED",
  "LODGED",
  "REGISTERED",
  "PAID_OUT",
] as const;

const STAGE_LABEL: Record<(typeof BANK_STAGES)[number], string> = {
  APPROVAL_IN_PRINCIPLE: "Approval in principle",
  VALUATION: "Property valuation",
  GRANT_SIGNED: "Bond grant signed",
  LODGED: "Lodged at Deeds Office",
  REGISTERED: "Bond registered",
  PAID_OUT: "Funds paid out",
};

async function requireOriginator(authToken: string) {
  const user = await getAuthenticatedUser(authToken);
  if (user.role !== "BOND_ORIGINATOR" || !user.referralPartnerId) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Bond-originator access required." });
  }
  return { user, partnerId: user.referralPartnerId };
}

async function ownApplication(id: number, partnerId: number) {
  const app = await db.homeLoanApplication.findUnique({ where: { id } });
  if (!app || app.partnerId !== partnerId) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Application not found." });
  }
  return app;
}

/** Ask the applicant for missing paperwork; notifies them in-app. */
export const originatorRequestDocuments = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      id: z.number().int().positive(),
      message: z.string().min(5).max(1000),
    }),
  )
  .mutation(async ({ input }) => {
    const { user, partnerId } = await requireOriginator(input.authToken);
    const app = await ownApplication(input.id, partnerId);
    if (["ACCEPTED", "WITHDRAWN", "DECLINED"].includes(app.status)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "This application is closed." });
    }
    await db.homeLoanApplication.update({
      where: { id: app.id },
      data: { docsRequestedNote: input.message, docsRequestedAt: new Date() },
    });
    await createNotification(
      app.userId,
      "Your bond originator needs more documents",
      input.message,
      "WARNING",
      "INVESTMENT",
      app.id,
    ).catch(() => undefined);
    await createAuditLog(user.id, "ORIGINATOR_REQUEST_DOCUMENTS", "HomeLoanApplication", app.id, {
      message: input.message,
    });
    return { success: true as const };
  });

/** Move an application through the bank-side milestones after offers are in. */
export const originatorUpdateStage = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      id: z.number().int().positive(),
      stage: z.enum(BANK_STAGES),
      note: z.string().max(1000).optional(),
    }),
  )
  .mutation(async ({ input }) => {
    const { user, partnerId } = await requireOriginator(input.authToken);
    const app = await ownApplication(input.id, partnerId);
    if (!["OFFERS_IN", "ACCEPTED"].includes(app.status)) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Bank stages apply once the banks have returned offers.",
      });
    }
    const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
    const notes = input.note
      ? `${app.originatorNotes ? `${app.originatorNotes}\n` : ""}[${stamp}] ${STAGE_LABEL[input.stage]}: ${input.note}`
      : app.originatorNotes;
    await db.homeLoanApplication.update({
      where: { id: app.id },
      data: { bankStage: input.stage, bankStageAt: new Date(), originatorNotes: notes },
    });
    await createNotification(
      app.userId,
      `Bond update: ${STAGE_LABEL[input.stage]}`,
      input.note ?? "Your bond originator updated the progress of your home loan.",
      input.stage === "REGISTERED" || input.stage === "PAID_OUT" ? "SUCCESS" : "INFO",
      "INVESTMENT",
      app.id,
    ).catch(() => undefined);

    // Registration triggers commission: tell the admin team to expect settlement.
    if (input.stage === "REGISTERED" || input.stage === "PAID_OUT") {
      const admins = await db.user.findMany({
        where: { role: { in: ["ADMIN", "DEVELOPMENT_MANAGER"] }, status: "ACTIVE" },
        select: { id: true },
      });
      await Promise.all(
        admins.map((a) =>
          createNotification(
            a.id,
            `Home loan ${STAGE_LABEL[input.stage].toLowerCase()} (app #${app.id})`,
            `Referral commission for reference ${app.referralReference ?? "n/a"} should now be invoiced and reconciled.`,
            "INFO",
            "SYSTEM",
            null,
          ).catch(() => undefined),
        ),
      );
    }
    await createAuditLog(user.id, "ORIGINATOR_UPDATE_STAGE", "HomeLoanApplication", app.id, {
      stage: input.stage,
    });
    return { success: true as const, stage: input.stage };
  });

/** Internal working note on an application (not shown to the applicant). */
export const originatorAddNote = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      id: z.number().int().positive(),
      note: z.string().min(1).max(1000),
    }),
  )
  .mutation(async ({ input }) => {
    const { user, partnerId } = await requireOriginator(input.authToken);
    const app = await ownApplication(input.id, partnerId);
    const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
    await db.homeLoanApplication.update({
      where: { id: app.id },
      data: {
        originatorNotes: `${app.originatorNotes ? `${app.originatorNotes}\n` : ""}[${stamp}] ${input.note}`,
      },
    });
    await createAuditLog(user.id, "ORIGINATOR_ADD_NOTE", "HomeLoanApplication", app.id);
    return { success: true as const };
  });

/** Partner dashboard: funnel, SLA health, pipeline value and commission position. */
export const getOriginatorDashboard = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .query(async ({ input }) => {
    const { partnerId } = await requireOriginator(input.authToken);
    const [apps, leads, partner] = await Promise.all([
      db.homeLoanApplication.findMany({
        where: { partnerId },
        select: {
          status: true,
          submittedAt: true,
          originatorConfirmedAt: true,
          bankStage: true,
          requestedBondAmount: true,
          docsRequestedAt: true,
        },
      }),
      db.referralLead.findMany({
        where: { partnerId },
        select: {
          status: true,
          commissionAmount: true,
          commissionReceivedAt: true,
          commissionReceivedAmount: true,
        },
      }),
      db.referralPartner.findUnique({
        where: { id: partnerId },
        select: { name: true, commissionBps: true, commissionFlat: true },
      }),
    ]);

    const now = Date.now();
    const byStatus: Record<string, number> = {};
    const byStage: Record<string, number> = {};
    let slaBreached = 0;
    let ackHoursTotal = 0;
    let ackCount = 0;
    let pipelineValue = 0;
    let acceptedValue = 0;
    let awaitingDocs = 0;
    for (const a of apps) {
      byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;
      if (a.bankStage) byStage[a.bankStage] = (byStage[a.bankStage] ?? 0) + 1;
      if (a.status === "SUBMITTED" && !a.originatorConfirmedAt && now - a.submittedAt.getTime() > 24 * 3_600_000) {
        slaBreached++;
      }
      if (a.originatorConfirmedAt) {
        ackHoursTotal += (a.originatorConfirmedAt.getTime() - a.submittedAt.getTime()) / 3_600_000;
        ackCount++;
      }
      if (["SUBMITTED", "BANKS_REVIEWING", "OFFERS_IN"].includes(a.status)) pipelineValue += a.requestedBondAmount;
      if (a.status === "ACCEPTED") acceptedValue += a.requestedBondAmount;
      if (a.docsRequestedAt && ["SUBMITTED", "BANKS_REVIEWING"].includes(a.status)) awaitingDocs++;
    }

    const converted = leads.filter((l) => l.status === "CONVERTED");
    const commissionEarned = converted.reduce((s, l) => s + l.commissionAmount, 0);
    const commissionSettled = converted
      .filter((l) => l.commissionReceivedAt)
      .reduce((s, l) => s + (l.commissionReceivedAmount ?? 0), 0);
    const total = apps.length;
    return {
      partnerName: partner?.name ?? null,
      total,
      byStatus,
      byStage,
      stageLabels: STAGE_LABEL,
      slaBreached,
      awaitingDocs,
      avgAcknowledgeHours: ackCount ? Math.round((ackHoursTotal / ackCount) * 10) / 10 : null,
      pipelineValue,
      acceptedValue,
      conversionRate: total ? Math.round(((byStatus.ACCEPTED ?? 0) / total) * 100) : 0,
      commission: {
        convertedLeads: converted.length,
        earned: commissionEarned,
        settled: commissionSettled,
        outstanding: Math.max(0, commissionEarned - commissionSettled),
        rule: partner ? { bps: partner.commissionBps, flat: partner.commissionFlat } : null,
      },
    };
  });
