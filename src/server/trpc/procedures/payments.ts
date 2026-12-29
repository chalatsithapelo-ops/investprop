import { z } from "zod";
import { db } from "~/server/db";
import { baseProcedure } from "~/server/trpc/main";
import { getAuthenticatedUser, requireAuthenticatedUser } from "~/server/trpc/auth-helpers";
import { TRPCError } from "@trpc/server";
import { env } from "~/server/env";
import { createNotification } from "./notifications";
import { createAuditLog } from "./audit-log";

// ═══════════════════════════════════════════════════════════════
//  Paystack Payment Gateway Integration
//  For distribution payouts and share purchases
// ═══════════════════════════════════════════════════════════════

const PAYSTACK_BASE = "https://api.paystack.co";

async function paystackRequest(path: string, method: string, body?: any) {
  if (!env.PAYSTACK_SECRET_KEY) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Payment gateway not configured. Set PAYSTACK_SECRET_KEY in environment.",
    });
  }

  const res = await fetch(`${PAYSTACK_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json();
  if (!data.status) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: data.message ?? "Payment gateway error",
    });
  }
  return data;
}

// ─── Initiate Distribution Payout via Paystack ─────────────────

// Distribution payouts: retired bank-transfer path.
// Distributions are now credited to each investor's in-app wallet when released
// (executeDistribution); investors withdraw to their own verified bank account
// (requestWithdrawal -> reviewWithdrawal, bank file or Paystack transfer). The old
// direct-to-bank loop used Nigerian recipient settings and a default bank code.
export const initiateDistributionPayout = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      distributionId: z.number(),
    })
  )
  .mutation(async ({ input }) => {
    await requireAuthenticatedUser(
      input.authToken,
      ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "PROPERTY_OWNER"],
      "Only managers can initiate distribution payouts."
    );
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        "Distribution payouts are now credited to investor wallets when the distribution is released. Investors withdraw to their bank from the Wallet; process those in Money Operations.",
    });
  });

// Verify a Paystack transfer
export const verifyPaystackTransfer = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      transferCode: z.string(),
    })
  )
  .query(async ({ input }) => {
    await requireAuthenticatedUser(
      input.authToken,
      ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "COMPLIANCE_OFFICER"],
      "Only managers or compliance can verify payout transfers.",
    );
    const result = await paystackRequest(`/transfer/verify/${input.transferCode}`, "GET");
    return {
      status: result.data.status,
      amount: result.data.amount / 100,
      recipient: result.data.recipient,
      reference: result.data.reference,
      createdAt: result.data.createdAt,
    };
  });

// ─── Initialize Payment (for share purchase) ─────────────────

export const initializePayment = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      amount: z.number().positive(),
      email: z.string().email(),
      reference: z.string(),
      metadata: z.record(z.any()).optional(),
      callbackUrl: z.string().optional(),
    })
  )
  .mutation(async ({ input }) => {
    await getAuthenticatedUser(input.authToken);

    const result = await paystackRequest("/transaction/initialize", "POST", {
      amount: Math.round(input.amount * 100),
      email: input.email,
      reference: input.reference,
      currency: "ZAR",
      callback_url: input.callbackUrl,
      metadata: input.metadata,
    });

    return {
      authorizationUrl: result.data.authorization_url,
      accessCode: result.data.access_code,
      reference: result.data.reference,
    };
  });

// ─── Verify Payment (after callback) ──────────────────────────

export const verifyPayment = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      reference: z.string(),
    })
  )
  .query(async ({ input }) => {
    await getAuthenticatedUser(input.authToken);
    const result = await paystackRequest(`/transaction/verify/${input.reference}`, "GET");

    return {
      status: result.data.status,
      amount: result.data.amount / 100,
      currency: result.data.currency,
      reference: result.data.reference,
      paidAt: result.data.paid_at,
      channel: result.data.channel,
      gatewayResponse: result.data.gateway_response,
    };
  });

// ─── Get Paystack Balance ─────────────────────────────────────

export const getPaystackBalance = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .query(async ({ input }) => {
    await requireAuthenticatedUser(
      input.authToken,
      ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "PROPERTY_OWNER"],
      "Only managers can view the platform balance."
    );
    const result = await paystackRequest("/balance", "GET");
    return result.data.map((b: any) => ({
      currency: b.currency,
      balance: b.balance / 100,
    }));
  });

// ─── Get Payment Gateway Status ───────────────────────────────

export const getPaymentGatewayStatus = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .query(async ({ input }) => {
    await getAuthenticatedUser(input.authToken);
    return {
      configured: !!env.PAYSTACK_SECRET_KEY,
      provider: "Paystack",
      supportedCurrencies: ["ZAR", "NGN", "USD", "GHS"],
      features: {
        bankTransfers: true,
        cardPayments: true,
        bulkTransfers: true,
        recurringCharges: true,
      },
    };
  });
