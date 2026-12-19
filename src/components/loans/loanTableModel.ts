import type { LoanRecord } from "../../data/loanData";

/** A loan plus the borrower's gratuity position (null when no gratuity row exists). */
export type LoanRow = LoanRecord & {
  gratuityTotal: number | null;
  gratuityPct: number | null;
};

/** Consumed-gratuity share at or above which a row is highlighted. */
export const GRATUITY_ALERT_PCT = 50;

export type SortKey =
  | "loan"
  | "employee"
  | "employeeName"
  | "department"
  | "loanSource"
  | "disbursementDate"
  | "loanAmount"
  | "monthlyInstallmentAmount"
  | "repaymentPeriods"
  | "paidInstallments"
  | "pendingInstallments"
  | "totalAmountPaid"
  | "balanceAmount"
  | "status"
  | "gratuityTotal"
  | "gratuityPct";

export interface SortState {
  key: SortKey;
  dir: 1 | -1;
}

/** Columns in the report's own order, with its labels. */
export const COLUMNS: { key: SortKey; label: string; numeric: boolean }[] = [
  { key: "loan", label: "Loan ID", numeric: false },
  { key: "employee", label: "Employee ID", numeric: false },
  { key: "employeeName", label: "Employee Name", numeric: false },
  { key: "department", label: "Department", numeric: false },
  { key: "loanSource", label: "Repayment Source", numeric: false },
  { key: "disbursementDate", label: "Disbursement Date", numeric: false },
  { key: "loanAmount", label: "Loan Amount", numeric: true },
  { key: "monthlyInstallmentAmount", label: "Monthly Installment", numeric: true },
  { key: "repaymentPeriods", label: "Total Installments", numeric: true },
  { key: "paidInstallments", label: "Paid Installments", numeric: true },
  { key: "pendingInstallments", label: "Pending Installments", numeric: true },
  { key: "totalAmountPaid", label: "Amount Paid", numeric: true },
  { key: "balanceAmount", label: "Balance Remaining", numeric: true },
  { key: "status", label: "Status", numeric: false },
  { key: "gratuityTotal", label: "Total Gratuity", numeric: true },
  { key: "gratuityPct", label: "Gratuity Consumed", numeric: true },
];

/** Options for the "Sort by" filter above the table. */
export const SORT_OPTIONS: { value: string; label: string; key: SortKey; dir: 1 | -1 }[] = [
  { value: "gratuityPct:-1", label: "Gratuity consumed — most first", key: "gratuityPct", dir: -1 },
  { value: "gratuityPct:1", label: "Gratuity consumed — least first", key: "gratuityPct", dir: 1 },
  { value: "gratuityTotal:-1", label: "Total gratuity — highest first", key: "gratuityTotal", dir: -1 },
  { value: "loanAmount:-1", label: "Loan amount — highest first", key: "loanAmount", dir: -1 },
  { value: "balanceAmount:-1", label: "Balance remaining — highest first", key: "balanceAmount", dir: -1 },
  { value: "employee:1", label: "Employee ID", key: "employee", dir: 1 },
];

export function compareLoans(a: LoanRow, b: LoanRow, key: SortKey): number {
  let x = a[key];
  let y = b[key];
  // Borrowers without a gratuity record always rank below those who have one.
  if ((key === "gratuityTotal" || key === "gratuityPct") && (x === null || y === null)) {
    x = x ?? -1;
    y = y ?? -1;
  }
  if (typeof x === "number" && typeof y === "number") return x - y;
  return String(x ?? "").localeCompare(String(y ?? ""), undefined, { numeric: true });
}

export interface VisibleTotals {
  count: number;
  loanAmount: number;
  totalAmountPaid: number;
  balanceAmount: number;
  repaymentPeriods: number;
  paidInstallments: number;
  pendingInstallments: number;
}

export function totalsOf(rows: LoanRecord[]): VisibleTotals {
  const t: VisibleTotals = {
    count: rows.length,
    loanAmount: 0,
    totalAmountPaid: 0,
    balanceAmount: 0,
    repaymentPeriods: 0,
    paidInstallments: 0,
    pendingInstallments: 0,
  };
  for (const r of rows) {
    t.loanAmount += r.loanAmount;
    t.totalAmountPaid += r.totalAmountPaid;
    t.balanceAmount += r.balanceAmount;
    t.repaymentPeriods += r.repaymentPeriods;
    t.paidInstallments += r.paidInstallments;
    t.pendingInstallments += r.pendingInstallments;
  }
  return t;
}
