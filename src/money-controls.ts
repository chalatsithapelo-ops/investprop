// Pure money-control helpers (no DB). Everything here is unit-tested in
// src/tests/money-controls.test.ts and used by the money-ops / wallet /
// contractor / distribution procedures.

export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

// ─── Bank details ───────────────────────────────────────────────

/** Major SA banks and their universal branch codes (used as a hint + for CSV export). */
export const SA_BANKS: ReadonlyArray<{ name: string; branchCode: string }> = [
  { name: "ABSA", branchCode: "632005" },
  { name: "African Bank", branchCode: "430000" },
  { name: "Capitec", branchCode: "470010" },
  { name: "Discovery Bank", branchCode: "679000" },
  { name: "FNB", branchCode: "250655" },
  { name: "Investec", branchCode: "580105" },
  { name: "Nedbank", branchCode: "198765" },
  { name: "Standard Bank", branchCode: "051001" },
  { name: "TymeBank", branchCode: "678910" },
];

export interface BankDetailsInput {
  bankName: string;
  accountNumber: string;
  branchCode?: string | null;
  accountHolder?: string | null;
}

export function normaliseAccountNumber(raw: string): string {
  return raw.replace(/[\s-]/g, "");
}

export function universalBranchCode(bankName: string): string | null {
  const n = bankName.trim().toLowerCase();
  const hit = SA_BANKS.find((b) => n.includes(b.name.toLowerCase()) || b.name.toLowerCase().includes(n));
  return hit?.branchCode ?? null;
}

/** Format-level checks only; ownership still needs a bank statement / admin verification. */
export function validateBankDetails(input: BankDetailsInput): { ok: boolean; errors: string[]; accountNumber: string; branchCode: string | null } {
  const errors: string[] = [];
  const accountNumber = normaliseAccountNumber(input.accountNumber ?? "");
  if (!/^\d{6,16}$/.test(accountNumber)) errors.push("Account number must be 6-16 digits.");
  if (/^(\d)\1+$/.test(accountNumber)) errors.push("Account number looks invalid.");
  if (!input.bankName || input.bankName.trim().length < 2) errors.push("Bank name is required.");
  let branchCode = input.branchCode ? input.branchCode.replace(/\s/g, "") : null;
  if (branchCode && !/^\d{6}$/.test(branchCode)) errors.push("Branch code must be 6 digits.");
  if (!branchCode) branchCode = universalBranchCode(input.bankName ?? "");
  if (input.accountHolder !== undefined && input.accountHolder !== null && input.accountHolder.trim().length < 2) {
    errors.push("Account holder name is required.");
  }
  return { ok: errors.length === 0, errors, accountNumber, branchCode };
}

export function bankDetailsChanged(
  prev: { bankName?: string | null; accountNumber?: string | null } | null | undefined,
  next: { bankName: string; accountNumber: string },
): boolean {
  if (!prev?.accountNumber) return false; // nothing on file to compare against
  return (
    normaliseAccountNumber(prev.accountNumber) !== normaliseAccountNumber(next.accountNumber) ||
    (prev.bankName ?? "").trim().toLowerCase() !== next.bankName.trim().toLowerCase()
  );
}

// ─── Distributions ──────────────────────────────────────────────

export interface DistributableInput {
  incomeToDate: number; // rental + sale + other recorded income
  expensesToDate: number; // recorded expenses (maintenance, fees, ...)
  distributedToDate: number; // gross already distributed (excluding carry/fees separately booked)
  reserve?: number; // cash the SPV must keep back
}

/** Cash genuinely available to distribute: recorded income minus costs, past distributions and reserve. */
export function computeDistributableCash(i: DistributableInput): number {
  return Math.max(0, round2(i.incomeToDate - i.expensesToDate - i.distributedToDate - (i.reserve ?? 0)));
}

export function checkDistributionCap(
  gross: number,
  distributable: number,
  type: string,
): { ok: boolean; overBy: number } {
  // A return of capital is funded from investor capital, not income.
  if (type === "CAPITAL_RETURN") return { ok: true, overBy: 0 };
  const overBy = round2(gross - distributable);
  return { ok: overBy <= 0.009, overBy: Math.max(0, overBy) };
}

/** The checker must be a different person from the maker, unless an admin documents why. */
export function checkMakerChecker(args: {
  creatorId: number | null | undefined;
  executorId: number;
  executorRole: string;
  selfApprovalReason?: string | null;
}): { ok: boolean; selfApproval: boolean; message?: string } {
  if (!args.creatorId || args.creatorId !== args.executorId) return { ok: true, selfApproval: false };
  if (args.executorRole === "ADMIN" && (args.selfApprovalReason?.trim().length ?? 0) >= 10) {
    return { ok: true, selfApproval: true };
  }
  return {
    ok: false,
    selfApproval: true,
    message:
      "A distribution must be released by a different person from the one who created it. An admin can self-approve only with a written reason (10+ characters).",
  };
}

// ─── Contractor invoices ────────────────────────────────────────

export interface InvoiceGuardInput {
  agreedAmount: number;
  approvedVariationTotal: number; // approved variation cost impacts (may be negative)
  invoicedToDate: number; // approved + paid invoices (ex-VAT) excluding this one
  invoiceAmount: number; // this invoice, ex-VAT
}

export function checkInvoiceGuard(i: InvoiceGuardInput): { ok: boolean; ceiling: number; remaining: number; overBy: number } {
  const ceiling = round2(i.agreedAmount + i.approvedVariationTotal);
  const remaining = round2(ceiling - i.invoicedToDate);
  const overBy = round2(i.invoiceAmount - remaining);
  return { ok: overBy <= 0.009, ceiling, remaining, overBy: Math.max(0, overBy) };
}

/** Retention is withheld on the ex-VAT amount; VAT is paid in full. */
export function splitInvoicePayment(args: { amount: number; taxAmount: number; retentionPercent: number }) {
  const retentionHeld = round2((args.amount * Math.max(0, args.retentionPercent)) / 100);
  const total = round2(args.amount + args.taxAmount);
  return { retentionHeld, netPayable: round2(total - retentionHeld), total };
}

/** Payments above the threshold need a different payer from the approver. */
export const SECOND_APPROVER_THRESHOLD = 100_000;

export function requiresSecondPerson(amount: number, threshold = SECOND_APPROVER_THRESHOLD): boolean {
  return amount >= threshold;
}

// ─── Budget ─────────────────────────────────────────────────────

export function checkBudget(args: { allocated: number; spent: number; additional: number }) {
  if (!(args.allocated > 0)) return { ok: true, remaining: Infinity, overBy: 0 }; // no cap configured
  const remaining = round2(args.allocated - args.spent);
  const overBy = round2(args.additional - remaining);
  return { ok: overBy <= 0.009, remaining, overBy: Math.max(0, overBy) };
}

// ─── Rent roll ──────────────────────────────────────────────────

export function periodOf(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Monthly periods a lease should have charges for, from its start up to (and including) `until`. */
export function leasePeriods(start: Date, end: Date | null, until: Date): string[] {
  const out: string[] = [];
  const last = end && end < until ? end : until;
  let y = start.getUTCFullYear();
  let m = start.getUTCMonth();
  while (y < last.getUTCFullYear() || (y === last.getUTCFullYear() && m <= last.getUTCMonth())) {
    out.push(`${y}-${String(m + 1).padStart(2, "0")}`);
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
  }
  return out;
}

export function rentChargeStatus(args: { amountDue: number; amountReceived: number; dueDate: Date; now: Date }): "PAID" | "PARTIAL" | "OVERDUE" | "DUE" {
  if (args.amountReceived >= args.amountDue - 0.009) return "PAID";
  if (args.dueDate < args.now) return args.amountReceived > 0 ? "PARTIAL" : "OVERDUE";
  return args.amountReceived > 0 ? "PARTIAL" : "DUE";
}

export function agentRemittanceMath(args: { grossRent: number; feePercent: number; otherDeductions?: number }) {
  const agentFee = round2((args.grossRent * args.feePercent) / 100);
  const other = round2(args.otherDeductions ?? 0);
  return { agentFee, netRemitted: round2(args.grossRent - agentFee - other) };
}

// ─── Bank payment file ──────────────────────────────────────────

export interface BankPaymentRow {
  beneficiary: string;
  bankName: string;
  accountNumber: string;
  branchCode: string;
  amount: number;
  reference: string;
}

const csvCell = (v: string | number): string => {
  const s = String(v ?? "");
  // Neutralise spreadsheet formula injection in user-supplied text.
  const safe = /^[=+\-@]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** Bulk-EFT CSV a business bank account can import (beneficiary, bank, account, branch, amount, reference). */
export function buildBankPaymentCsv(rows: BankPaymentRow[]): string {
  const header = ["Beneficiary name", "Bank", "Account number", "Branch code", "Amount (ZAR)", "Reference"];
  const body = rows.map((r) =>
    [r.beneficiary, r.bankName, r.accountNumber, r.branchCode, round2(r.amount).toFixed(2), r.reference].map(csvCell).join(","),
  );
  return [header.join(","), ...body].join("\r\n");
}

// ─── Bank statement reconciliation ──────────────────────────────

export interface StatementRow {
  reference: string;
  amount: number;
  date?: string;
}

export function amountsMatch(a: number, b: number, tolerance = 0.01): boolean {
  return Math.abs(round2(a) - round2(b)) <= tolerance;
}
