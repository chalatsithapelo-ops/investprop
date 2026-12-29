import { TRPCError } from "@trpc/server";
import { env } from "~/server/env";

// ═══════════════════════════════════════════════════════════════
//  Paystack transfers for South Africa (ZAR). Recipient type is
//  "basa" (SA bank account) and bank codes come from Paystack's own
//  ZAR bank list, never a hard-coded default.
// ═══════════════════════════════════════════════════════════════

const BASE = "https://api.paystack.co";

export const paystackConfigured = () => !!env.PAYSTACK_SECRET_KEY;

async function ps(path: string, method: "GET" | "POST", body?: unknown) {
  if (!env.PAYSTACK_SECRET_KEY) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Paystack is not configured (PAYSTACK_SECRET_KEY)." });
  }
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as any;
  if (!data?.status) {
    throw new TRPCError({ code: "BAD_GATEWAY", message: data?.message ?? "Paystack request failed" });
  }
  return data;
}

interface ZarBank {
  name: string;
  code: string;
}

let bankCache: { at: number; banks: ZarBank[] } | null = null;

export async function listZarBanks(): Promise<ZarBank[]> {
  if (bankCache && Date.now() - bankCache.at < 6 * 3600_000) return bankCache.banks;
  const data = await ps("/bank?country=south%20africa&currency=ZAR&perPage=100", "GET");
  const banks: ZarBank[] = (data.data ?? []).map((b: any) => ({ name: String(b.name), code: String(b.code) }));
  bankCache = { at: Date.now(), banks };
  return banks;
}

export function matchBankCode(bankName: string, banks: ZarBank[]): string | null {
  const n = bankName.trim().toLowerCase();
  const exact = banks.find((b) => b.name.toLowerCase() === n);
  if (exact) return exact.code;
  const partial = banks.find((b) => b.name.toLowerCase().includes(n) || n.includes(b.name.toLowerCase()));
  return partial?.code ?? null;
}

export async function sendBankTransfer(args: {
  accountName: string;
  accountNumber: string;
  bankName: string;
  amountCents: number;
  reference: string;
  reason: string;
}): Promise<{ transferCode: string; status: string }> {
  const banks = await listZarBanks();
  const bankCode = matchBankCode(args.bankName, banks);
  if (!bankCode) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Paystack does not recognise the bank "${args.bankName}". Pay this one manually via the bank file.`,
    });
  }
  const recipient = await ps("/transferrecipient", "POST", {
    type: "basa",
    name: args.accountName,
    account_number: args.accountNumber,
    bank_code: bankCode,
    currency: "ZAR",
  });
  const transfer = await ps("/transfer", "POST", {
    source: "balance",
    amount: Math.round(args.amountCents),
    recipient: recipient.data.recipient_code,
    reason: args.reason.slice(0, 100),
    reference: args.reference,
    currency: "ZAR",
  });
  return { transferCode: String(transfer.data.transfer_code), status: String(transfer.data.status ?? "pending") };
}
