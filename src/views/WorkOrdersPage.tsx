"use client";

// payroll.css supplies the shared segmented control and select styling;
// loans.css the cards, toolbar, table, pager and drawer; expenses.css the
// pipeline keys this page reuses.
import "../styles/payroll.css";
import "../styles/loans.css";
import "../styles/expenses.css";
import "../styles/workorders.css";
import { useCallback, useMemo, useState, type CSSProperties } from "react";
import type { WorkOrderPriority, WorkOrderStage } from "../data/workOrderData";
import { WORK_ORDER_PRIORITIES } from "../data/workOrderData";
import { useWorkOrders } from "../hooks/useWorkOrders";
import { PageHead } from "../components/common/PageHead";
import { PageLoader } from "../components/common/PageLoader";
import { SectionHeader } from "../components/common/SectionHeader";
import { Segmented } from "../components/payroll/Segmented";
import { DailyOrdersChart } from "../components/workorders/DailyOrdersChart";
import { StageBars } from "../components/workorders/StageBars";
import { WorkOrderDrawer } from "../components/workorders/WorkOrderDrawer";
import { WorkOrderTable } from "../components/workorders/WorkOrderTable";
import { WorkPermitSection } from "../components/workorders/WorkPermitSection";
import {
  BUCKETS,
  PRIORITY_COLOR,
  STAGE_ORDER,
  deptLabel,
  fmtDate,
  fmtHours,
  fmtInt,
  stageColor,
} from "../components/workorders/woFormat";
import {
  compareNewest,
  compareOrders,
  dailySeries,
  isOpen,
  median,
  rankDepartments,
  rankMachines,
  rankParts,
  rankTechnicians,
  stageCounts,
  totalsOf,
  waitingDays,
  type SortKey,
  type SortState,
} from "../components/workorders/woModel";

const PAGE_SIZES = [25, 50, 100] as const;
const TOP_N = 10;

type ComplaintFilter = "all" | "New" | "Repeated";

export function WorkOrdersPage() {
  const { data: report, loading, error } = useWorkOrders();

  const [query, setQuery] = useState("");
  const [stage, setStage] = useState<"all" | WorkOrderStage>("all");
  const [priority, setPriority] = useState<"all" | WorkOrderPriority>("all");
  const [assigned, setAssigned] = useState("all");
  const [requesting, setRequesting] = useState("all");
  const [shift, setShift] = useState("all");
  const [complaint, setComplaint] = useState<ComplaintFilter>("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sort, setSort] = useState<SortState | null>(null);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  // The page index is remembered together with the filter set it belongs
  // to, so any change to the filters implicitly returns to the first page.
  const filterKey = JSON.stringify([
    query, stage, priority, assigned, requesting, shift, complaint, fromDate, toDate, sort, pageSize,
  ]);
  const [pageState, setPageState] = useState({ key: filterKey, page: 0 });
  const page = pageState.key === filterKey ? pageState.page : 0;
  const setPage = (next: number | ((p: number) => number)) =>
    setPageState({ key: filterKey, page: typeof next === "function" ? next(page) : next });
  const [openOrder, setOpenOrder] = useState<string | null>(null);

  const orders = report?.orders;

  const assignedDepts = useMemo(() => [...new Set((orders ?? []).map((r) => r.assignedDepartment))].filter(Boolean).sort(), [orders]);
  const requestingDepts = useMemo(() => [...new Set((orders ?? []).map((r) => r.requestingDepartment))].filter(Boolean).sort(), [orders]);
  const shifts = useMemo(() => [...new Set((orders ?? []).map((r) => r.shift))].filter(Boolean).sort(), [orders]);
  const counts = useMemo(() => stageCounts(orders ?? []), [orders]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (orders ?? []).filter((r) => {
      if (stage !== "all" && r.stage !== stage) return false;
      if (priority !== "all" && r.priority !== priority) return false;
      if (assigned !== "all" && r.assignedDepartment !== assigned) return false;
      if (requesting !== "all" && r.requestingDepartment !== requesting) return false;
      if (shift !== "all" && r.shift !== shift) return false;
      if (complaint !== "all" && r.completion?.complaintType !== complaint) return false;
      if (fromDate && r.date < fromDate) return false;
      if (toDate && r.date > toDate) return false;
      if (q) {
        const c = r.completion;
        const haystack = [
          r.name,
          r.referenceNo,
          r.machineName,
          r.asset,
          r.defectDescription,
          r.requestedByName,
          r.requestedBy,
          r.requestedByCard,
          r.requestingDepartment,
          r.assignedDepartment,
          c?.name,
          c?.detailsOfDefects,
          c?.remarks,
          ...(c?.technicians.flatMap((t) => [t.employeeName, t.employee, t.cardNo]) ?? []),
          ...(c?.parts.map((p) => p.partName) ?? []),
        ]
          .join("\n")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [orders, query, stage, priority, assigned, requesting, shift, complaint, fromDate, toDate]);

  // No column chosen → newest first, the way a supervisor reads the queue.
  const sorted = useMemo(
    () =>
      [...filtered].sort((a, b) =>
        sort ? compareOrders(a, b, sort.key, sort.dir) || compareNewest(a, b) : compareNewest(a, b),
      ),
    [filtered, sort],
  );

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = sorted.slice(safePage * pageSize, safePage * pageSize + pageSize);

  const visibleTotals = useMemo(() => totalsOf(filtered), [filtered]);
  const filtering = orders !== undefined && filtered.length !== orders.length;

  // ── Chart data (all follow the filters) ──
  const daily = useMemo(() => dailySeries(filtered), [filtered]);
  const byAssigned = useMemo(() => rankDepartments(filtered, "assignedDepartment"), [filtered]);
  const byRequesting = useMemo(() => rankDepartments(filtered, "requestingDepartment"), [filtered]);
  const technicians = useMemo(() => rankTechnicians(filtered), [filtered]);
  const parts = useMemo(() => rankParts(filtered), [filtered]);
  const machines = useMemo(() => rankMachines(filtered), [filtered]);

  const mix = useMemo(() => {
    const byPriority = WORK_ORDER_PRIORITIES.map((p) => ({ id: p, count: filtered.filter((r) => r.priority === p).length }));
    const none = filtered.filter((r) => !r.priority).length;
    const byShift = [...new Set(filtered.map((r) => r.shift))]
      .map((s) => ({ id: s, label: s || "Not recorded", count: filtered.filter((r) => r.shift === s).length }))
      .sort((a, b) => b.count - a.count);
    const withCompletion = filtered.filter((r) => r.completion);
    const byComplaint = (["New", "Repeated", ""] as const)
      .map((t) => ({ id: t, label: t || "Not recorded", count: withCompletion.filter((r) => r.completion!.complaintType === t).length }))
      .filter((t) => t.count > 0);
    return { byPriority, none, byShift, byComplaint, withCompletion: withCompletion.length };
  }, [filtered]);

  function toggleSort(key: SortKey, numeric: boolean) {
    const first = numeric ? -1 : 1;
    setSort((s) => {
      if (!s || s.key !== key) return { key, dir: first };
      if (s.dir === first) return { key, dir: -first as 1 | -1 };
      return null;
    });
  }

  function clearFilters() {
    setQuery("");
    setStage("all");
    setPriority("all");
    setAssigned("all");
    setRequesting("all");
    setShift("all");
    setComplaint("all");
    setFromDate("");
    setToDate("");
  }

  const closeDrawer = useCallback(() => setOpenOrder(null), []);
  const openRecord = openOrder ? (orders ?? []).find((r) => r.name === openOrder) ?? null : null;

  const head = (
    <PageHead
      title="Work Orders"
      subtitle="Maintenance requests, completion reports, parts used and work permits — ATS Synthetic"
    />
  );

  if (loading) {
    return (
      <div className="ln-page wo-page">
        {head}
        <PageLoader message="Loading work orders…" />
      </div>
    );
  }

  if (!report || !orders) {
    return (
      <div className="ln-page wo-page">
        {head}
        <div className="ln-card ln-error">
          <div className="chart-title">Work orders could not be loaded</div>
          <p className="chart-sub" style={{ marginTop: 6 }}>
            {error ?? "No response from Frappe."} No figures are shown until they load.
          </p>
        </div>
      </div>
    );
  }

  // ── Summary (over every order, not the filters) ──
  const live = orders.filter((r) => r.docstatus === 1);
  const waiting = orders.filter((r) => r.stage === "Not Started" || r.stage === "Rework Required");
  const urgentWaiting = waiting.filter((r) => r.priority === "Emergency" || r.priority === "Urgent").length;
  const oldestWait = Math.max(0, ...waiting.map((r) => waitingDays(r) ?? 0));
  const completed = orders.filter((r) => r.stage === "Completed");
  const completedHours = completed.map((r) => r.completion?.downtimeHours ?? 0);
  const totalHours = completedHours.reduce((s, h) => s + h, 0);
  const openCount = orders.filter(isOpen).length;
  const first = orders.reduce((m, r) => (r.date < m ? r.date : m), orders[0]?.date ?? "");
  const last = orders.reduce((m, r) => (r.date > m ? r.date : m), orders[0]?.date ?? "");

  const reported = orders.filter((r) => r.completion);
  const newCount = reported.filter((r) => r.completion!.complaintType === "New").length;
  const repeatedCount = reported.filter((r) => r.completion!.complaintType === "Repeated").length;
  const pct = (n: number) => (reported.length > 0 ? `${((n / reported.length) * 100).toFixed(1)}% of reported complaints` : "—");

  const tiles: { label: string; value: string; foot: string; accent: string; wide?: boolean }[] = [
    {
      label: "Work Orders",
      value: fmtInt(orders.length),
      foot: `${fmtInt(openCount)} open${counts.Cancelled + counts.Draft > 0 ? ` · ${fmtInt(counts.Cancelled)} cancelled · ${fmtInt(counts.Draft)} draft` : ""}`,
      accent: "var(--data-indigo)",
    },
    {
      label: "Not Started",
      value: fmtInt(waiting.length),
      foot:
        waiting.length === 0
          ? "nothing waiting"
          : `${fmtInt(urgentWaiting)} urgent or emergency · oldest ${fmtInt(oldestWait)} d`,
      accent: "var(--data-rust)",
    },
    {
      label: "In Progress",
      value: fmtInt(counts["In Progress"]),
      foot: "completion report started",
      accent: "var(--data-amber)",
    },
    {
      label: "Pending Approval",
      value: fmtInt(counts["Pending Approval"]),
      foot: "work logged, awaiting approver",
      accent: "var(--data-indigo)",
    },
    {
      label: "Completed",
      value: fmtInt(completed.length),
      foot: live.length > 0 ? `${((completed.length / live.length) * 100).toFixed(1)}% of submitted orders` : "—",
      accent: "var(--data-green)",
    },
    {
      label: "Avg Downtime",
      value: completed.length > 0 ? fmtHours(totalHours / completed.length) : "—",
      foot:
        completed.length > 0
          ? `median ${fmtHours(median(completedHours))} · completed orders`
          : "no completed orders yet",
      accent: "var(--data-green)",
    },
    {
      label: "All Complaints",
      value: fmtInt(reported.length),
      foot: `orders with a completion report · ${fmtInt(newCount + repeatedCount)} classified`,
      accent: "var(--data-indigo)",
      wide: true,
    },
    {
      label: "New Complaints",
      value: fmtInt(newCount),
      foot: pct(newCount),
      accent: "var(--data-green)",
      wide: true,
    },
    {
      label: "Repeated Complaints",
      value: fmtInt(repeatedCount),
      foot: pct(repeatedCount),
      accent: "var(--data-rust)",
      wide: true,
    },
  ];

  const stageOptions: { value: "all" | WorkOrderStage; label: string; count: number; color?: string }[] = [
    { value: "all", label: "All", count: orders.length },
    ...STAGE_ORDER.filter((s) => counts[s] > 0).map((s) => ({
      value: s,
      label: s,
      count: counts[s],
      color: stageColor(s),
    })),
  ];

  const pipeline = STAGE_ORDER.map((s) => ({
    state: s,
    count: filtered.filter((r) => r.stage === s).length,
    hours: filtered.reduce((t, r) => (r.stage === s ? t + (r.completion?.downtimeHours ?? 0) : t), 0),
  })).filter((p) => p.count > 0);
  const pipelineTotal = pipeline.reduce((s, p) => s + p.count, 0);

  const priorityTotal = mix.byPriority.reduce((s, p) => s + p.count, 0) + mix.none;

  return (
    <div className="ln-page wo-page">
      {head}

      {orders.length === 0 ? (
        <div className="ln-card">
          <div className="chart-title">No work orders</div>
          <p className="chart-sub" style={{ marginTop: 6 }}>
            The Work Order Slip list is empty on this site.
          </p>
        </div>
      ) : (
        <>
          <SectionHeader index="01" title="Summary" />
          <div className="ln-stats wo-stats">
            {tiles.map((t, i) => (
              <div
                key={t.label}
                className={`ln-stat load-in load-in-${Math.min(i + 1, 4)}${t.wide ? " wo-stat-wide" : ""}`}
                style={{ "--ln-accent": t.accent } as CSSProperties}
              >
                <div className="ln-stat-label">{t.label}</div>
                <div className="ln-stat-value" title={t.value}>
                  {t.value}
                </div>
                <div className="ln-stat-foot">{t.foot}</div>
              </div>
            ))}
          </div>

          <SectionHeader index="02" title="Flow and load" />
          <div className="ln-grid wo-grid">
            <div className="ln-card load-in">
              <div className="ln-card-head">
                <div>
                  <div className="chart-title">Orders raised per day</div>
                  <p className="chart-sub">
                    {fmtDate(first)} – {fmtDate(last)} · coloured by where each order stands now ·{" "}
                    {filtering ? "orders matching the filters below" : "all orders"}
                  </p>
                </div>
                <div className="wo-legend">
                  {BUCKETS.map((b) => (
                    <span className="ln-key" key={b.key}>
                      <span className="ln-key-dot" style={{ background: b.color }} />
                      <span className="ln-key-label">{b.label}</span>
                    </span>
                  ))}
                </div>
              </div>
              {daily.length > 0 ? <DailyOrdersChart points={daily} /> : <p className="chart-sub">Nothing matches the filters.</p>}

              <div className="ln-card-head" style={{ marginTop: 22 }}>
                <div>
                  <div className="chart-title">Workload by assigned department</div>
                  <p className="chart-sub">
                    Who the work was sent to · {fmtInt(byAssigned.length)} departments · click one to filter the table
                  </p>
                </div>
              </div>
              <StageBars
                rows={byAssigned}
                limit={12}
                selected={assigned}
                onPick={(id) => setAssigned(assigned === id ? "all" : id)}
              />
            </div>

            <div className="ln-card load-in load-in-2">
              <div className="ln-card-head">
                <div>
                  <div className="chart-title">Status pipeline</div>
                  <p className="chart-sub">Orders at each stage · downtime as recorded on their completions</p>
                </div>
              </div>
              {pipeline.length > 0 ? (
                <>
                  <div className="ln-meter ec-pipeline" role="img" aria-label="Orders by status">
                    {pipeline.map((p) => (
                      <span
                        key={p.state}
                        style={{ width: `${(p.count / pipelineTotal) * 100}%`, background: stageColor(p.state) }}
                        title={`${p.state}: ${fmtInt(p.count)} orders`}
                      />
                    ))}
                  </div>
                  <div className="ec-pipeline-keys">
                    {pipeline.map((p) => (
                      <button
                        type="button"
                        key={p.state}
                        className={`ec-pipeline-key${stage === p.state ? " active" : ""}`}
                        onClick={() => setStage(stage === p.state ? "all" : p.state)}
                        title="Filter the table to this status"
                      >
                        <span className="ln-key-dot" style={{ background: stageColor(p.state) }} />
                        <span className="ec-pipeline-state">{p.state}</span>
                        <span className="ec-pipeline-count">{fmtInt(p.count)}</span>
                        <span className="ec-pipeline-amt">{p.hours > 0 ? fmtHours(p.hours) : "—"}</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p className="chart-sub">Nothing matches the filters.</p>
              )}

              <div className="ln-card-head" style={{ marginTop: 22 }}>
                <div>
                  <div className="chart-title">Priority</div>
                  <p className="chart-sub">Orders by the priority they were raised with</p>
                </div>
              </div>
              {priorityTotal > 0 ? (
                <>
                  <div className="ln-meter" role="img" aria-label="Orders by priority">
                    {mix.byPriority.map((p) => (
                      <span key={p.id} style={{ width: `${(p.count / priorityTotal) * 100}%`, background: PRIORITY_COLOR[p.id] }} />
                    ))}
                    <span style={{ width: `${(mix.none / priorityTotal) * 100}%`, background: PRIORITY_COLOR[""] }} />
                  </div>
                  <div className="ec-benef-grid">
                    {mix.byPriority.map((p) => (
                      <button
                        type="button"
                        key={p.id}
                        className={`ec-benef-tile${priority === p.id ? " active" : ""}`}
                        onClick={() => setPriority(priority === p.id ? "all" : p.id)}
                        title="Filter the table to this priority"
                      >
                        <span className="ec-benef-name">
                          <span className="ln-key-dot" style={{ background: PRIORITY_COLOR[p.id] }} />
                          {p.id}
                        </span>
                        <span className="ec-benef-amt">{fmtInt(p.count)}</span>
                        <span className="ec-benef-sub">{((p.count / priorityTotal) * 100).toFixed(1)}% of orders</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p className="chart-sub">Nothing matches the filters.</p>
              )}

              <div className="ln-card-head" style={{ marginTop: 22 }}>
                <div>
                  <div className="chart-title">Shift</div>
                  <p className="chart-sub">When the request was raised</p>
                </div>
              </div>
              <div className="ec-benef-grid">
                {mix.byShift.map((s) => (
                  <button
                    type="button"
                    key={s.id || "none"}
                    className={`ec-benef-tile${shift === s.id ? " active" : ""}`}
                    onClick={() => (s.id ? setShift(shift === s.id ? "all" : s.id) : undefined)}
                    disabled={!s.id}
                    title={s.id ? "Filter the table to this shift" : undefined}
                  >
                    <span className="ec-benef-name">{s.label}</span>
                    <span className="ec-benef-amt">{fmtInt(s.count)}</span>
                    <span className="ec-benef-sub">{filtered.length > 0 ? `${((s.count / filtered.length) * 100).toFixed(1)}% of orders` : "—"}</span>
                  </button>
                ))}
              </div>

              {mix.byComplaint.length > 0 && (
                <>
                  <div className="ln-card-head" style={{ marginTop: 22 }}>
                    <div>
                      <div className="chart-title">New vs repeated complaints</div>
                      <p className="chart-sub">From the completion reports · {fmtInt(mix.withCompletion)} orders have one</p>
                    </div>
                  </div>
                  <div className="ec-benef-grid">
                    {mix.byComplaint.map((t) => (
                      <button
                        type="button"
                        key={t.id || "none"}
                        className={`ec-benef-tile${complaint === t.id ? " active" : ""}`}
                        onClick={() => (t.id ? setComplaint(complaint === t.id ? "all" : t.id) : undefined)}
                        disabled={!t.id}
                        title={t.id ? "Filter the table to this complaint type" : undefined}
                      >
                        <span className="ec-benef-name">{t.label}</span>
                        <span className="ec-benef-amt">{fmtInt(t.count)}</span>
                        <span className="ec-benef-sub">{((t.count / mix.withCompletion) * 100).toFixed(1)}% of reports</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          <SectionHeader index="03" title="Who raises it, who fixes it, what it takes" />
          <div className="wo-grid-3">
            <div className="ln-card load-in">
              <div className="ln-card-head">
                <div>
                  <div className="chart-title">Requesting departments</div>
                  <p className="chart-sub">Where the faults come from · {fmtInt(byRequesting.length)} departments</p>
                </div>
              </div>
              <StageBars
                rows={byRequesting}
                limit={TOP_N}
                selected={requesting}
                onPick={(id) => setRequesting(requesting === id ? "all" : id)}
              />
            </div>

            <div className="ln-card load-in load-in-2">
              <div className="ln-card-head">
                <div>
                  <div className="chart-title">Machines raising the most orders</div>
                  <p className="chart-sub">Grouped by asset, else by machine name as typed</p>
                </div>
              </div>
              <div className="wo-list">
                {machines.rows.slice(0, TOP_N).map((m, i) => (
                  <div className="wo-list-row" key={m.id}>
                    <span className="wo-rank">{i + 1}</span>
                    <span className="wo-list-main">
                      <span className="wo-list-name" title={m.label}>{m.label}</span>
                      <span className="wo-list-sub">
                        {[m.sub, m.open > 0 ? `${fmtInt(m.open)} open` : "", m.hours > 0 ? `${fmtHours(m.hours)} downtime` : ""]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </span>
                    </span>
                    <span className="wo-list-value">{fmtInt(m.count)}</span>
                  </div>
                ))}
              </div>
              {machines.rows.length === 0 && <p className="chart-sub">Nothing matches the filters.</p>}
              {machines.unnamed > 0 && (
                <p className="wo-note">{fmtInt(machines.unnamed)} orders name neither a machine nor an asset.</p>
              )}
            </div>

            <div className="ln-card load-in load-in-3">
              <div className="ln-card-head">
                <div>
                  <div className="chart-title">Technicians</div>
                  <p className="chart-sub">Orders each person is credited on · {fmtInt(technicians.length)} people</p>
                </div>
              </div>
              {report.joins.technicians ? (
                <div className="wo-list">
                  {technicians.slice(0, TOP_N).map((t, i) => (
                    <div className="wo-list-row" key={t.id}>
                      <span className="wo-rank">{i + 1}</span>
                      <span className="wo-list-main">
                        <span className="wo-list-name" title={t.name}>{t.name}</span>
                        <span className="wo-list-sub">
                          {t.id}
                          {` · ${fmtInt(t.completed)} completed`}
                        </span>
                      </span>
                      <span className="wo-list-value">{fmtInt(t.jobs)}</span>
                    </div>
                  ))}
                  {technicians.length === 0 && <p className="chart-sub">Nothing matches the filters.</p>}
                </div>
              ) : (
                <p className="chart-sub">The Completed By table could not be read, so technicians are not shown.</p>
              )}
            </div>

            <div className="ln-card load-in" style={{ gridColumn: "1 / -1" }}>
              <div className="ln-card-head">
                <div>
                  <div className="chart-title">Parts repaired or replaced</div>
                  <p className="chart-sub">
                    By total quantity · {fmtInt(parts.length)} distinct parts · {fmtInt(visibleTotals.partQty)} units across{" "}
                    {fmtInt(visibleTotals.parts)} lines
                  </p>
                </div>
              </div>
              {report.joins.parts ? (
                parts.length > 0 ? (
                  <div className="wo-list">
                    {parts.slice(0, TOP_N).map((p, i) => (
                      <div className="wo-list-row" key={p.id}>
                        <span className="wo-rank">{i + 1}</span>
                        <span className="wo-list-main">
                          <span className="wo-list-name" title={p.name}>{p.name}</span>
                          <span className="wo-list-sub">
                            {[p.replaced > 0 ? `${fmtInt(p.replaced)} replaced` : "", p.repaired > 0 ? `${fmtInt(p.repaired)} repaired` : "", `${fmtInt(p.orders)} orders`]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                        <span className="wo-list-value">{p.qty.toLocaleString("en-US")}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="chart-sub">No parts recorded for these orders.</p>
                )
              ) : (
                <p className="chart-sub">The parts table could not be read, so parts are not shown.</p>
              )}
              {parts.length > TOP_N && (
                <p className="wo-note">
                  Top {TOP_N} of {fmtInt(parts.length)} — open an order to see every part on it.
                </p>
              )}
            </div>
          </div>

          <SectionHeader index="04" title="All work orders" />
          <div className="ln-card load-in">
            <div className="ln-toolbar">
              <Segmented value={stage} options={stageOptions} onChange={setStage} label="Status" />
              <label className="ln-search">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <circle cx="11" cy="11" r="7" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  type="text"
                  placeholder="Search order, machine, defect, technician, part, requester…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Search work orders"
                />
              </label>
              <span className="ln-count">
                {fmtInt(filtered.length)} of {fmtInt(orders.length)} orders
              </span>
            </div>

            <div className="ln-toolbar">
              <label className="py-select">
                <span>Priority</span>
                <select value={priority} onChange={(e) => setPriority(e.target.value as "all" | WorkOrderPriority)} aria-label="Filter by priority">
                  <option value="all">All</option>
                  {WORK_ORDER_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
              <label className="py-select">
                <span>Requested by</span>
                <select value={requesting} onChange={(e) => setRequesting(e.target.value)} aria-label="Filter by requesting department">
                  <option value="all">All departments</option>
                  {requestingDepts.map((d) => (
                    <option key={d} value={d}>
                      {deptLabel(d)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="py-select">
                <span>Assigned to</span>
                <select value={assigned} onChange={(e) => setAssigned(e.target.value)} aria-label="Filter by assigned department">
                  <option value="all">All departments</option>
                  {assignedDepts.map((d) => (
                    <option key={d} value={d}>
                      {deptLabel(d)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="py-select">
                <span>Shift</span>
                <select value={shift} onChange={(e) => setShift(e.target.value)} aria-label="Filter by shift">
                  <option value="all">All</option>
                  {shifts.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label className="py-select">
                <span>Complaint</span>
                <select value={complaint} onChange={(e) => setComplaint(e.target.value as ComplaintFilter)} aria-label="Filter by complaint type">
                  <option value="all">Any</option>
                  <option value="New">New</option>
                  <option value="Repeated">Repeated</option>
                </select>
              </label>
              <label className="ln-date">
                <span>Raised from</span>
                <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} aria-label="Raised from" />
              </label>
              <label className="ln-date">
                <span>to</span>
                <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} aria-label="Raised to" />
              </label>
              {filtering && (
                <button type="button" className="ln-clear" onClick={clearFilters}>
                  Clear filters
                </button>
              )}
            </div>

            <WorkOrderTable
              rows={pageRows}
              offset={safePage * pageSize}
              sort={sort}
              onSort={toggleSort}
              onOpen={setOpenOrder}
              footer={visibleTotals}
              footerLabel={filtering ? "Total (filtered)" : "Grand Total"}
            />

            <div className="ln-pager">
              <span>
                {sorted.length === 0
                  ? "No rows"
                  : `Rows ${fmtInt(safePage * pageSize + 1)}–${fmtInt(Math.min(sorted.length, (safePage + 1) * pageSize))} of ${fmtInt(sorted.length)}`}
              </span>
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <div className="range-toggle" role="group" aria-label="Rows per page">
                  {PAGE_SIZES.map((n) => (
                    <button key={n} type="button" className={pageSize === n ? "active" : undefined} onClick={() => setPageSize(n)}>
                      {n}
                    </button>
                  ))}
                </div>
                <div className="range-toggle" role="group" aria-label="Page">
                  <button type="button" onClick={() => setPage(0)} disabled={safePage === 0}>
                    «
                  </button>
                  <button type="button" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={safePage === 0}>
                    ‹
                  </button>
                  <button type="button" className="active">
                    {safePage + 1} / {pageCount}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                    disabled={safePage >= pageCount - 1}
                  >
                    ›
                  </button>
                  <button type="button" onClick={() => setPage(pageCount - 1)} disabled={safePage >= pageCount - 1}>
                    »
                  </button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      <SectionHeader index="05" title="Work permits" />
      {report.joins.permits ? (
        <WorkPermitSection permits={report.permits} />
      ) : (
        <div className="ln-card">
          <div className="chart-title">Work permits could not be read</div>
          <p className="chart-sub" style={{ marginTop: 6 }}>
            The API user cannot read the Work Permit doctype, so no permits are shown.
          </p>
        </div>
      )}

      {openRecord && <WorkOrderDrawer record={openRecord} onClose={closeDrawer} />}
    </div>
  );
}
