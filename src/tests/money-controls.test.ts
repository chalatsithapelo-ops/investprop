import { describe, expect, it } from "vitest";
import {
  agentRemittanceMath,
  amountsMatch,
  bankDetailsChanged,
  buildBankPaymentCsv,
  checkBudget,
  checkDistributionCap,
  checkInvoiceGuard,
  checkMakerChecker,
  computeDistributableCash,
  leasePeriods,
  rentChargeStatus,
  requiresSecondPerson,
  splitInvoicePayment,
  validateBankDetails,
} from "../money-controls";

describe("bank details", () => {
  it("accepts a valid account and fills the universal branch code", () => {
    const r = validateBankDetails({ bankName: "FNB", accountNumber: "6201 2345 678", accountHolder: "T Chalatsi" });
    expect(r.ok).toBe(true);
    expect(r.accountNumber).toBe("62012345678");
    expect(r.branchCode).toBe("250655");
  });
  it("rejects short, repeated-digit and bad branch codes", () => {
    expect(validateBankDetails({ bankName: "FNB", accountNumber: "123" }).ok).toBe(false);
    expect(validateBankDetails({ bankName: "FNB", accountNumber: "1111111111" }).ok).toBe(false);
    expect(validateBankDetails({ bankName: "FNB", accountNumber: "62012345678", branchCode: "12" }).ok).toBe(false);
  });
  it("flags a changed account but not a first-time entry", () => {
    expect(bankDetailsChanged(null, { bankName: "FNB", accountNumber: "1234567" })).toBe(false);
    expect(bankDetailsChanged({ bankName: "FNB", accountNumber: "1234567" }, { bankName: "fnb", accountNumber: "123 4567" })).toBe(false);
    expect(bankDetailsChanged({ bankName: "FNB", accountNumber: "1234567" }, { bankName: "FNB", accountNumber: "7654321" })).toBe(true);
  });
});

describe("distribution controls", () => {
  it("computes distributable cash and never goes negative", () => {
    expect(computeDistributableCash({ incomeToDate: 100000, expensesToDate: 20000, distributedToDate: 30000, reserve: 10000 })).toBe(40000);
    expect(computeDistributableCash({ incomeToDate: 1000, expensesToDate: 5000, distributedToDate: 0 })).toBe(0);
  });
  it("caps income distributions but not capital returns", () => {
    expect(checkDistributionCap(50000, 40000, "RENTAL_INCOME")).toEqual({ ok: false, overBy: 10000 });
    expect(checkDistributionCap(40000, 40000, "RENTAL_INCOME").ok).toBe(true);
    expect(checkDistributionCap(999999, 0, "CAPITAL_RETURN").ok).toBe(true);
  });
  it("enforces maker-checker with an admin self-approval escape hatch", () => {
    expect(checkMakerChecker({ creatorId: 1, executorId: 2, executorRole: "DEVELOPMENT_MANAGER" }).ok).toBe(true);
    expect(checkMakerChecker({ creatorId: 1, executorId: 1, executorRole: "DEVELOPMENT_MANAGER" }).ok).toBe(false);
    expect(checkMakerChecker({ creatorId: 1, executorId: 1, executorRole: "ADMIN", selfApprovalReason: "short" }).ok).toBe(false);
    expect(checkMakerChecker({ creatorId: 1, executorId: 1, executorRole: "ADMIN", selfApprovalReason: "Only one staff member available" })).toMatchObject({ ok: true, selfApproval: true });
  });
});

describe("contractor invoices", () => {
  it("blocks invoices above the agreed amount plus approved variations", () => {
    const g = checkInvoiceGuard({ agreedAmount: 100000, approvedVariationTotal: 10000, invoicedToDate: 90000, invoiceAmount: 25000 });
    expect(g.ceiling).toBe(110000);
    expect(g.remaining).toBe(20000);
    expect(g.ok).toBe(false);
    expect(g.overBy).toBe(5000);
    expect(checkInvoiceGuard({ agreedAmount: 100000, approvedVariationTotal: 0, invoicedToDate: 0, invoiceAmount: 100000 }).ok).toBe(true);
  });
  it("withholds retention on the ex-VAT amount and pays VAT in full", () => {
    const s = splitInvoicePayment({ amount: 100000, taxAmount: 15000, retentionPercent: 10 });
    expect(s).toEqual({ retentionHeld: 10000, netPayable: 105000, total: 115000 });
  });
  it("needs a second person at or above the threshold", () => {
    expect(requiresSecondPerson(99999)).toBe(false);
    expect(requiresSecondPerson(100000)).toBe(true);
  });
});

describe("budget", () => {
  it("blocks spend above the allocation and ignores uncapped budgets", () => {
    expect(checkBudget({ allocated: 100000, spent: 90000, additional: 20000 })).toEqual({ ok: false, remaining: 10000, overBy: 10000 });
    expect(checkBudget({ allocated: 100000, spent: 90000, additional: 10000 }).ok).toBe(true);
    expect(checkBudget({ allocated: 0, spent: 5, additional: 1e9 }).ok).toBe(true);
  });
});

describe("rent roll", () => {
  it("lists monthly periods from lease start to now", () => {
    expect(leasePeriods(new Date("2026-11-15T00:00:00Z"), null, new Date("2027-01-10T00:00:00Z"))).toEqual(["2026-11", "2026-12", "2027-01"]);
    expect(leasePeriods(new Date("2026-01-01T00:00:00Z"), new Date("2026-02-20T00:00:00Z"), new Date("2026-06-01T00:00:00Z"))).toEqual(["2026-01", "2026-02"]);
  });
  it("derives charge status", () => {
    const now = new Date("2026-03-10T00:00:00Z");
    expect(rentChargeStatus({ amountDue: 1000, amountReceived: 1000, dueDate: new Date("2026-03-01T00:00:00Z"), now })).toBe("PAID");
    expect(rentChargeStatus({ amountDue: 1000, amountReceived: 0, dueDate: new Date("2026-03-01T00:00:00Z"), now })).toBe("OVERDUE");
    expect(rentChargeStatus({ amountDue: 1000, amountReceived: 400, dueDate: new Date("2026-03-01T00:00:00Z"), now })).toBe("PARTIAL");
    expect(rentChargeStatus({ amountDue: 1000, amountReceived: 0, dueDate: new Date("2026-03-20T00:00:00Z"), now })).toBe("DUE");
  });
  it("computes the agent fee and net remittance", () => {
    expect(agentRemittanceMath({ grossRent: 20000, feePercent: 8, otherDeductions: 500 })).toEqual({ agentFee: 1600, netRemitted: 17900 });
  });
});

describe("bank file + reconciliation", () => {
  it("builds a CSV, quoting commas and neutralising formulas", () => {
    const csv = buildBankPaymentCsv([
      { beneficiary: "=cmd|' /C calc'!A0", bankName: "FNB", accountNumber: "62012345678", branchCode: "250655", amount: 1234.5, reference: "wd-1, test" },
    ]);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe("Beneficiary name,Bank,Account number,Branch code,Amount (ZAR),Reference");
    expect(lines[1]).toContain("'=cmd");
    expect(lines[1]).toContain("1234.50");
    expect(lines[1]).toContain('"wd-1, test"');
  });
  it("matches amounts within a cent", () => {
    expect(amountsMatch(100.004, 100)).toBe(true);
    expect(amountsMatch(100.5, 100)).toBe(false);
  });
});
