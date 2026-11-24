import type { WorkOrderRecord, WorkOrderStage } from "../../data/workOrderData";
import { ageInDays, bucketOf, deptLabel, eachDay, STAGE_ORDER, type Bucket } from "./woFormat";

// ── Table model ────────────────────────────────────────────────────────────

export type SortKey =
  | "name"
  | "date"
  | "priority"
  | "requestingDepartment"
  | "assignedDepartment"
  | "machine"
  | "defect"
  | "asset"
  | "shift"
  | "stage"
  | "completion"
  | "technicians"
  | "parts"
  | "downtime"
  | "age";

export interface SortState {
  key: SortKey;
  dir: 1 | -1;
}

export const COLUMNS: { key: SortKey; label: string; numeric: boolean }[] = [
  { key: "name", label: "Order", numeric: false },
  { key: "date", label: "Raised", numeric: false },
  { key: "priority", label: "Priority", numeric: false },
  { key: "requestingDepartment", label: "Requested by dept", numeric: false },
  { key: "assignedDepartment", label: "Assigned to", numeric: false },
  { key: "machine", label: "Machine", numeric: false },
  { key: "defect", label: "Defect reported", numeric: false },
  { key: "asset", label: "Asset", numeric: false },
  { key: "shift", label: "Shift", numeric: false },
  { key: "stage", label: "Status", numeric: false },
  { key: "completion", label: "Completion", numeric: false },
  { key: "technicians", label: "Technicians", numeric: false },
  { key: "parts", label: "Parts", numeric: true },
  { key: "downtime", label: "Downtime", numeric: true },
  { key: "age", label: "Waiting", numeric: true },
];

const PRIORITY_RANK: Record<string, number> = { Emergency: 3, Urgent: 2, Normal: 1, "": 0 };

/** Days an order has been waiting, for orders still open; null once it is not. */
export function waitingDays(r: WorkOrderRecord, now = new Date()): number | null {
  return isOpen(r) ? ageInDays(r.date, now) : null;
}

/** Not yet finished and still live (not a draft or a cancellation). */
export function isOpen(r: WorkOrderRecord): boolean {
  return r.stage === "Not Started" || r.stage === "In Progress" || r.stage === "Rework Required" || r.stage === "Pending Approval";
}

export function machineLabel(r: WorkOrderRecord): string {
  return r.machineName || r.asset || "";
}

type Sortable = string | number | null;

function valueOf(r: WorkOrderRecord, key: SortKey): Sortable {
  switch (key) {
    case "name":
      return r.name;
    case "date":
      return `${r.date} ${r.time}`;
    case "priority":
      return PRIORITY_RANK[r.priority] ?? 0;
    case "requestingDepartment":
      return r.requestingDepartment;
    case "assignedDepartment":
      return r.assignedDepartment;
    case "machine":
      return machineLabel(r).toLowerCase();
    case "defect":
      return r.defectDescription.toLowerCase();
    case "asset":
      return r.asset;
    case "shift":
      return r.shift;
    case "stage":
      return STAGE_ORDER.indexOf(r.stage);
    case "completion":
      return r.completion?.name ?? "";
    case "technicians":
      return r.completion?.technicians.map((t) => t.employeeName).join(", ") ?? "";
    case "parts":
      return r.completion?.parts.length ?? 0;
    case "downtime":
      return r.completion?.downtimeHours ?? null;
    case "age":
      return waitingDays(r);
  }
}

/** Nulls sort last whichever way the column runs — a blank is never "the most". */
export function compareOrders(a: WorkOrderRecord, b: WorkOrderRecord, key: SortKey, dir: 1 | -1): number {
  const x = valueOf(a, key);
  const y = valueOf(b, key);
  if (x === null && y === null) return 0;
  if (x === null) return 1;
  if (y === null) return -1;
  if (typeof x === "number" && typeof y === "number") return (x - y) * dir;
  return String(x).localeCompare(String(y), undefined, { numeric: true }) * dir;
}

/** Newest first: the order a maintenance supervisor reads the list in. */
export function compareNewest(a: WorkOrderRecord, b: WorkOrderRecord): number {
  return compareOrders(b, a, "date", 1) || b.name.localeCompare(a.name, undefined, { numeric: true });
}

export interface VisibleTotals {
  count: number;
  parts: number;
  partQty: number;
  downtimeHours: number;
  withDowntime: number;
}

export function totalsOf(rows: WorkOrderRecord[]): VisibleTotals {
  const t: VisibleTotals = { count: rows.length, parts: 0, partQty: 0, downtimeHours: 0, withDowntime: 0 };
  for (const r of rows) {
    const c = r.completion;
    if (!c) continue;
    t.parts += c.parts.length;
    for (const p of c.parts) t.partQty += p.qty;
    t.downtimeHours += c.downtimeHours;
    t.withDowntime += 1;
  }
  return t;
}

// ── Aggregates behind the charts ───────────────────────────────────────────

export interface DayPoint {
  date: string;
  count: number;
  waiting: number;
  active: number;
  approval: number;
  completed: number;
  void: number;
}

/** Orders raised per day, every calendar day from first to last (gaps are zeros). */
export function dailySeries(rows: WorkOrderRecord[]): DayPoint[] {
  if (rows.length === 0) return [];
  const byDay = new Map<string, DayPoint>();
  let min = rows[0].date;
  let max = rows[0].date;
  for (const r of rows) {
    if (r.date < min) min = r.date;
    if (r.date > max) max = r.date;
    const p = byDay.get(r.date) ?? { date: r.date, count: 0, waiting: 0, active: 0, approval: 0, completed: 0, void: 0 };
    p.count += 1;
    p[bucketOf(r.stage)] += 1;
    byDay.set(r.date, p);
  }
  return eachDay(min, max).map(
    (date) => byDay.get(date) ?? { date, count: 0, waiting: 0, active: 0, approval: 0, completed: 0, void: 0 },
  );
}

export interface RankedRow {
  id: string;
  label: string;
  count: number;
  buckets: Record<Bucket, number>;
}

const emptyBuckets = (): Record<Bucket, number> => ({ waiting: 0, active: 0, approval: 0, completed: 0, void: 0 });

/** Orders per department (or any key), with the stage split of each. */
export function rankBy(
  rows: WorkOrderRecord[],
  keyOf: (r: WorkOrderRecord) => string,
  labelOf: (id: string) => string = (id) => id,
): RankedRow[] {
  const map = new Map<string, RankedRow>();
  for (const r of rows) {
    const id = keyOf(r);
    const row = map.get(id) ?? { id, label: labelOf(id), count: 0, buckets: emptyBuckets() };
    row.count += 1;
    row.buckets[bucketOf(r.stage)] += 1;
    map.set(id, row);
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export const rankDepartments = (rows: WorkOrderRecord[], pick: "requestingDepartment" | "assignedDepartment") =>
  rankBy(rows, (r) => r[pick], (id) => deptLabel(id));

export interface TechnicianRow {
  id: string;
  name: string;
  cardNo: string;
  jobs: number;
  completed: number;
  hours: number;
}

/** Who did the work — every technician listed on a completion, once per order. */
export function rankTechnicians(rows: WorkOrderRecord[]): TechnicianRow[] {
  const map = new Map<string, TechnicianRow>();
  for (const r of rows) {
    const c = r.completion;
    if (!c) continue;
    const seen = new Set<string>();
    for (const t of c.technicians) {
      const id = t.employee || t.employeeName;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const row = map.get(id) ?? { id, name: t.employeeName, cardNo: t.cardNo, jobs: 0, completed: 0, hours: 0 };
      row.jobs += 1;
      if (r.stage === "Completed") row.completed += 1;
      row.hours += c.downtimeHours;
      map.set(id, row);
    }
  }
  return [...map.values()].sort((a, b) => b.jobs - a.jobs || a.name.localeCompare(b.name));
}

export interface PartRow {
  id: string;
  name: string;
  qty: number;
  replaced: number;
  repaired: number;
  orders: number;
}

/** Parts repaired / replaced, grouped by name ignoring case and spacing. */
export function rankParts(rows: WorkOrderRecord[]): PartRow[] {
  const map = new Map<string, PartRow>();
  for (const r of rows) {
    const seen = new Set<string>();
    for (const p of r.completion?.parts ?? []) {
      if (!p.partName) continue;
      const id = p.partName.toLowerCase();
      const row = map.get(id) ?? { id, name: p.partName, qty: 0, replaced: 0, repaired: 0, orders: 0 };
      row.qty += p.qty;
      if (p.action === "Replaced") row.replaced += p.qty;
      if (p.action === "Repaired") row.repaired += p.qty;
      if (!seen.has(id)) {
        row.orders += 1;
        seen.add(id);
      }
      map.set(id, row);
    }
  }
  return [...map.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
}

export interface MachineRow {
  id: string;
  label: string;
  sub: string;
  count: number;
  open: number;
  hours: number;
}

/**
 * Machines raising the most orders. Grouped by asset where one is filled in
 * (a third of orders), otherwise by the machine name as typed, ignoring case
 * and spacing. Orders with neither are left out here and counted in the table.
 */
export function rankMachines(rows: WorkOrderRecord[]): { rows: MachineRow[]; unnamed: number } {
  const map = new Map<string, MachineRow>();
  let unnamed = 0;
  for (const r of rows) {
    const key = r.asset ? `asset:${r.asset.toLowerCase()}` : r.machineName ? `name:${r.machineName.toLowerCase()}` : "";
    if (!key) {
      unnamed += 1;
      continue;
    }
    const row =
      map.get(key) ??
      { id: key, label: r.asset || r.machineName, sub: r.asset ? r.machineName : "", count: 0, open: 0, hours: 0 };
    row.count += 1;
    if (isOpen(r)) row.open += 1;
    row.hours += r.completion?.downtimeHours ?? 0;
    if (!row.sub && r.asset && r.machineName) row.sub = r.machineName;
    map.set(key, row);
  }
  return {
    rows: [...map.values()].sort((a, b) => b.count - a.count || b.hours - a.hours || a.label.localeCompare(b.label)),
    unnamed,
  };
}

export function stageCounts(rows: WorkOrderRecord[]): Record<WorkOrderStage, number> {
  const counts = Object.fromEntries(STAGE_ORDER.map((s) => [s, 0])) as Record<WorkOrderStage, number>;
  for (const r of rows) counts[r.stage] += 1;
  return counts;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
