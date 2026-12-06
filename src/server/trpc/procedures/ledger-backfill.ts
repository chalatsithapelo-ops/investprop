import { z } from "zod";
import { baseProcedure } from "~/server/trpc/main";
import { getAuthenticatedUser, requireRole } from "~/server/trpc/auth-helpers";
import { createAuditLog } from "~/server/trpc/procedures/audit-log";
import { backfillLedgerPostings, findUnpostedMoney } from "~/server/accounting/auto-post";

const POSTING_ROLES = ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER"] as const;

/** Post every paid contribution and executed distribution that has no journal yet. Idempotent. */
export const postMissingLedgerEntries = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .mutation(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);
    requireRole(user, [...POSTING_ROLES], "Only finance managers can post ledger entries");
    const result = await backfillLedgerPostings(user.id);
    await createAuditLog(user.id, "BACKFILL_LEDGER_POSTINGS", "JournalEntry", null, {
      contributionsPosted: result.contributionsPosted,
      distributionsPosted: result.distributionsPosted,
      failures: result.failures.length,
    });
    return result;
  });

export const getUnpostedLedgerMoney = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .query(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);
    requireRole(user, [...POSTING_ROLES, "COMPLIANCE_OFFICER"], "Finance access required");
    const m = await findUnpostedMoney();
    return {
      contributions: m.contributions.length,
      distributions: m.distributions.length,
      manualProperties: m.manualProperties,
    };
  });
