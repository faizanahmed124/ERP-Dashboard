import { useEffect, useRef, useState } from "react";
import { cleanDepartment } from "../../api/frappeMappers";
import { fmtDate, fmtInt, fmtRs, statusPillClass } from "./loanFormat";
import { COLUMNS, GRATUITY_ALERT_PCT, type LoanRow, type SortKey, type SortState, type VisibleTotals } from "./loanTableModel";

function fmtPct(v: number): string {
  return `${v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}%`;
}

/** Column header that opens a small menu: ascending, descending, clear. */
function SortHeader({
  label,
  active,
  onPick,
  numeric,
}: {
  label: string;
  active: 1 | -1 | null;
  numeric: boolean;
  onPick: (dir: 1 | -1 | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  const pick = (dir: 1 | -1 | null) => {
    onPick(dir);
    setOpen(false);
  };
  const [asc, desc] = numeric ? ["Low → High", "High → Low"] : ["A → Z", "Z → A"];
  return (
    <span className="ln-th" ref={ref}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {label}
        <span className="ln-sort">{active === 1 ? "▲" : active === -1 ? "▼" : "▾"}</span>
      </button>
      {open && (
        <div className={`ln-menu${numeric ? " right" : ""}`} role="menu">
          <button type="button" role="menuitem" className={active === 1 ? "on" : undefined} onClick={() => pick(1)}>
            Ascending <small>{asc}</small>
          </button>
          <button type="button" role="menuitem" className={active === -1 ? "on" : undefined} onClick={() => pick(-1)}>
            Descending <small>{desc}</small>
          </button>
          {active !== null && (
            <button type="button" role="menuitem" onClick={() => pick(null)}>
              Reset sort
            </button>
          )}
        </div>
      )}
    </span>
  );
}

export function LoanTable({
  rows,
  offset,
  sort,
  onSort,
  onOpen,
  footer,
  footerLabel,
}: {
  /** The rows of the current page. */
  rows: LoanRow[];
  /** Row number of the first row on this page (0-based). */
  offset: number;
  sort: SortState | null;
  onSort: (key: SortKey, dir: 1 | -1 | null) => void;
  onOpen: (loan: string) => void;
  /** Totals over every row that matches the filters (not just this page). */
  footer: VisibleTotals;
  footerLabel: string;
}) {
  return (
    <div className="ln-table-wrap">
      <table className="data-table ln-table">
        <thead>
          <tr>
            <th className="num">#</th>
            {COLUMNS.map((c) => (
              <th
                key={c.key}
                className={c.numeric ? "num" : undefined}
                aria-sort={sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
              >
                <SortHeader
                  label={c.label}
                  numeric={c.numeric}
                  active={sort?.key === c.key ? sort.dir : null}
                  onPick={(dir) => onSort(c.key, dir)}
                />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const isEncash = (r.loanSource ?? "").toLowerCase().includes("encash");
            const issues = isEncash ? [] : (r.checks?.issues ?? []);
            const offRoll = r.employeeStatus !== null && r.employeeStatus !== "Active";
            const hot = r.gratuityPct !== null && r.gratuityPct >= GRATUITY_ALERT_PCT;
            return (
              <tr
                key={r.loan}
                className={hot ? "ln-hot" : undefined}
                onClick={() => onOpen(r.loan)}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onOpen(r.loan);
                  }
                }}
                aria-label={`Open ${r.loan}`}
              >
                <td className="num muted cell-mono">{offset + i + 1}</td>
                <td className="mono cell-mono">
                  {r.loan}
                  {issues.length > 0 && (
                    <span className="ln-flag" title={issues.join("\n")} aria-label="Schedule does not reconcile">
                      !
                    </span>
                  )}
                </td>
                <td className="mono cell-mono">{r.employee}</td>
                <td className="name">
                  {r.employeeName}
                  {r.employeeStatus !== null && (
                    <span className={`ln-emp-status${offRoll ? " off" : ""}`} title="Employee status">
                      {r.employeeStatus}
                    </span>
                  )}
                </td>
                <td title={r.department}>{cleanDepartment(r.department)}</td>
                <td>{r.loanSource || "—"}</td>
                <td className="mono cell-mono">{fmtDate(r.disbursementDate)}</td>
                <td className="num cell-mono">{fmtRs(r.loanAmount)}</td>
                <td className="num cell-mono">{fmtRs(r.monthlyInstallmentAmount)}</td>
                <td className="num cell-mono">{fmtInt(r.repaymentPeriods)}</td>
                <td className="num cell-mono">{fmtInt(r.paidInstallments)}</td>
                <td className="num cell-mono">{fmtInt(r.pendingInstallments)}</td>
                <td className="num cell-mono">{fmtRs(r.totalAmountPaid)}</td>
                <td className="num cell-mono">{fmtRs(r.balanceAmount)}</td>
                <td>
                  <span className={`status-pill ${statusPillClass(r.status)}`}>
                    <span className="dot" />
                    {r.status || "—"}
                  </span>
                </td>
                <td className="num cell-mono">{r.gratuityTotal === null ? "—" : fmtRs(r.gratuityTotal)}</td>
                <td className="num cell-mono">
                  {r.gratuityPct === null ? (
                    "—"
                  ) : (
                    <span className="ln-grat" title={`${fmtPct(r.gratuityPct)} of gratuity consumed`}>
                      <span className="ln-grat-bar">
                        <span style={{ width: `${Math.min(100, r.gratuityPct)}%` }} />
                      </span>
                      {fmtPct(r.gratuityPct)}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={COLUMNS.length + 1} className="ln-empty">
                No loans match these filters.
              </td>
            </tr>
          )}
        </tbody>
        {footer.count > 0 && (
          <tfoot>
            <tr>
              <td />
              <td colSpan={6}>
                {footerLabel} · {fmtInt(footer.count)} loans
              </td>
              <td className="num">{fmtRs(footer.loanAmount)}</td>
              <td />
              <td className="num">{fmtInt(footer.repaymentPeriods)}</td>
              <td className="num">{fmtInt(footer.paidInstallments)}</td>
              <td className="num">{fmtInt(footer.pendingInstallments)}</td>
              <td className="num">{fmtRs(footer.totalAmountPaid)}</td>
              <td className="num">{fmtRs(footer.balanceAmount)}</td>
              <td />
              <td />
              <td />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
