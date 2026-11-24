import type { WorkOrderRecord } from "../../data/workOrderData";
import { deptLabel, fmtDate, fmtHours, fmtInt, fmtTime, priorityPillClass, stagePillClass } from "./woFormat";
import { COLUMNS, machineLabel, waitingDays, type SortKey, type SortState, type VisibleTotals } from "./woModel";

/** An order open this many days is flagged as overdue in the Waiting column. */
const STALE_AFTER_DAYS = 3;

export function WorkOrderTable({
  rows,
  offset,
  sort,
  onSort,
  onOpen,
  footer,
  footerLabel,
}: {
  /** The rows of the current page. */
  rows: WorkOrderRecord[];
  /** Row number of the first row on this page (0-based). */
  offset: number;
  sort: SortState | null;
  onSort: (key: SortKey, numeric: boolean) => void;
  onOpen: (name: string) => void;
  /** Totals over every row that matches the filters (not just this page). */
  footer: VisibleTotals;
  footerLabel: string;
}) {
  // Column positions the footer needs: it sums Parts and Downtime and spans
  // the text columns before them.
  const partsAt = COLUMNS.findIndex((c) => c.key === "parts");

  return (
    <div className="ln-table-wrap">
      <table className="data-table ln-table wo-table">
        <thead>
          <tr>
            <th className="num">#</th>
            {COLUMNS.map((c) => (
              <th
                key={c.key}
                className={c.numeric ? "num" : undefined}
                aria-sort={sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
              >
                <button type="button" onClick={() => onSort(c.key, c.numeric)}>
                  {c.label}
                  <span className="ln-sort">{sort?.key === c.key ? (sort.dir === 1 ? "▲" : "▼") : ""}</span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const c = r.completion;
            const wait = waitingDays(r);
            const techs = c?.technicians.map((t) => t.employeeName).join(", ") ?? "";
            return (
              <tr
                key={r.name}
                className={r.stage === "Cancelled" ? "wo-void wo-cancelled" : r.stage === "Draft" ? "wo-void" : undefined}
                onClick={() => onOpen(r.name)}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onOpen(r.name);
                  }
                }}
                aria-label={`Open ${r.name}`}
              >
                <td className="num muted cell-mono">{offset + i + 1}</td>
                <td className="mono cell-mono">{r.name}</td>
                <td className="cell-mono">
                  {fmtDate(r.date)}
                  <span className="ln-emp-status">{fmtTime(r.time)}</span>
                </td>
                <td>
                  <span className={`status-pill ${priorityPillClass(r.priority)}`}>
                    <span className="dot" />
                    {r.priority || "—"}
                  </span>
                </td>
                <td title={r.requestingDepartment}>{deptLabel(r.requestingDepartment)}</td>
                <td title={r.assignedDepartment}>{deptLabel(r.assignedDepartment)}</td>
                <td className="name">{machineLabel(r) || "—"}</td>
                <td className="wo-defect" title={r.defectDescription}>
                  <span className="wo-clamp">{r.defectDescription || "—"}</span>
                </td>
                <td className="cell-mono">{r.asset || "—"}</td>
                <td>{r.shift || "—"}</td>
                <td>
                  <span className={`status-pill ${stagePillClass(r.stage)}`}>
                    <span className="dot" />
                    {r.stage}
                  </span>
                </td>
                <td className="mono cell-mono">{c?.name ?? "—"}</td>
                <td className="wo-techs" title={techs}>
                  <span className="wo-clamp">{techs || "—"}</span>
                </td>
                <td className="num cell-mono">{c ? fmtInt(c.parts.length) : "—"}</td>
                <td className="num cell-mono">{c ? fmtHours(c.downtimeHours) : "—"}</td>
                <td className="num cell-mono">
                  {wait === null ? (
                    "—"
                  ) : (
                    <span className={`wo-wait${wait >= STALE_AFTER_DAYS ? " old" : ""}`}>
                      {wait === 0 ? "today" : `${fmtInt(wait)} d`}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={COLUMNS.length + 1} className="ln-empty">
                No work orders match these filters.
              </td>
            </tr>
          )}
        </tbody>
        {footer.count > 0 && (
          <tfoot>
            <tr>
              <td />
              <td colSpan={partsAt}>
                {footerLabel} · {fmtInt(footer.count)} orders
              </td>
              <td className="num" title={`${fmtInt(footer.partQty)} units in total`}>
                {fmtInt(footer.parts)}
              </td>
              <td className="num" title={`Across ${fmtInt(footer.withDowntime)} orders with a completion`}>
                {fmtHours(footer.downtimeHours)}
              </td>
              <td />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
