import { BUCKETS, fmtInt } from "./woFormat";
import type { RankedRow } from "./woModel";

/**
 * Ranked bars: length = share of the busiest row; the fill is split by where
 * its orders stand. A row is a button when `onPick` is given, so a department
 * can be clicked through to the table.
 */
export function StageBars({
  rows,
  limit,
  selected,
  onPick,
}: {
  rows: RankedRow[];
  /** Show only the top `limit` rows, and say how many were left out. */
  limit?: number;
  selected?: string;
  onPick?: (id: string) => void;
}) {
  const max = Math.max(0, ...rows.map((r) => r.count));
  const shown = limit ? rows.slice(0, limit) : rows;
  const hidden = rows.length - shown.length;

  return (
    <div className="wo-bars">
      {shown.map((r) => {
        const title = `${r.label}: ${fmtInt(r.count)} orders\n${BUCKETS.filter((b) => r.buckets[b.key] > 0)
          .map((b) => `${b.label}: ${fmtInt(r.buckets[b.key])}`)
          .join("\n")}`;
        const body = (
          <>
            <span className="wo-bars-label">{r.label}</span>
            <span className="wo-bars-track">
              <span className="wo-bars-fill" style={{ width: `${max > 0 ? (r.count / max) * 100 : 0}%` }}>
                {BUCKETS.map((b) => (
                  <span
                    key={b.key}
                    style={{ width: `${(r.buckets[b.key] / r.count) * 100}%`, background: b.color }}
                  />
                ))}
              </span>
            </span>
            <span className="wo-bars-num">{fmtInt(r.count)}</span>
          </>
        );
        return onPick ? (
          <button
            type="button"
            key={r.id}
            className={`wo-bars-row${selected === r.id ? " active" : ""}`}
            onClick={() => onPick(r.id)}
            title={`${title}\n\nClick to filter the table`}
          >
            {body}
          </button>
        ) : (
          <div className="wo-bars-row" key={r.id} title={title}>
            {body}
          </div>
        );
      })}
      {rows.length === 0 && <p className="chart-sub">Nothing matches the filters.</p>}
      {hidden > 0 && (
        <p className="wo-note">
          Top {fmtInt(shown.length)} of {fmtInt(rows.length)} — the table below lists every order.
        </p>
      )}
    </div>
  );
}
