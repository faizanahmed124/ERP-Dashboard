import type { WorkOrderPriority, WorkOrderStage } from "../../data/workOrderData";
import { toIsoDate } from "../../api/frappeMappers";

export { fmtDate, fmtInt } from "../loans/loanFormat";

/** `10:16:30` → `10:16 AM`; null → em dash. */
export function fmtTime(t: string | null | undefined): string {
  if (!t) return "—";
  const [h, m] = t.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return t;
  const suffix = h >= 12 ? "PM" : "AM";
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** `2026-11-24 10:06:47.36` → `24 Nov 2026 · 10:06 AM`. */
export function fmtDateTime(dt: string | null | undefined): string {
  if (!dt) return "—";
  const [d, t] = dt.replace("T", " ").split(" ");
  const date = new Date(`${d}T00:00:00`);
  const day = Number.isNaN(date.getTime())
    ? d
    : date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  return t ? `${day} · ${fmtTime(t)}` : day;
}

/** Hours with one decimal: `21.8 h`. */
export function fmtHours(h: number): string {
  return `${h.toLocaleString("en-US", { maximumFractionDigits: 1 })} h`;
}

/** Hours as days once they pass two days, for scale: `127.4 h (5.3 d)`. */
export function fmtHoursLong(h: number): string {
  return h >= 48 ? `${fmtHours(h)} (${(h / 24).toLocaleString("en-US", { maximumFractionDigits: 1 })} d)` : fmtHours(h);
}

/** Whole days from an ISO date to today (never negative). */
export function ageInDays(iso: string, now = new Date()): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return 0;
  const from = new Date(y, m - 1, d).getTime();
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.max(0, Math.round((to - from) / 86_400_000));
}

/** `2026-11-24` for each day from `from` to `to`, inclusive. */
export function eachDay(from: string, to: string): string[] {
  const [y, m, d] = from.split("-").map(Number);
  const out: string[] = [];
  for (let cursor = new Date(y, m - 1, d); ; cursor.setDate(cursor.getDate() + 1)) {
    const iso = toIsoDate(cursor);
    if (iso > to) break;
    out.push(iso);
  }
  return out;
}

// ── Stages ─────────────────────────────────────────────────────────────────

/** Stages in process order, then the two that sit outside the process. */
export const STAGE_ORDER: WorkOrderStage[] = [
  "Not Started",
  "In Progress",
  "Pending Approval",
  "Rework Required",
  "Completed",
  "Draft",
  "Cancelled",
];

/** Coarser grouping for the daily chart, which cannot carry seven series. */
export type Bucket = "waiting" | "active" | "approval" | "completed" | "void";

export function bucketOf(stage: WorkOrderStage): Bucket {
  switch (stage) {
    case "Not Started":
    case "Rework Required":
      return "waiting";
    case "In Progress":
      return "active";
    case "Pending Approval":
      return "approval";
    case "Completed":
      return "completed";
    default:
      return "void";
  }
}

export const BUCKETS: { key: Bucket; label: string; color: string }[] = [
  { key: "completed", label: "Completed", color: "var(--data-green)" },
  { key: "approval", label: "Pending approval", color: "var(--data-indigo)" },
  { key: "active", label: "In progress", color: "var(--data-amber)" },
  { key: "waiting", label: "Not started / rework", color: "var(--data-rust)" },
  { key: "void", label: "Draft / cancelled", color: "var(--ink-muted)" },
];

export function stageColor(stage: WorkOrderStage): string {
  return BUCKETS.find((b) => b.key === bucketOf(stage))!.color;
}

/** Pill class (see global.css / loans.css) per stage. */
export function stagePillClass(stage: WorkOrderStage): string {
  switch (stage) {
    case "Completed":
      return "done";
    case "Pending Approval":
      return "info";
    case "In Progress":
      return "processing";
    case "Not Started":
    case "Rework Required":
      return "absent";
    default:
      return "pending";
  }
}

export function priorityPillClass(p: WorkOrderPriority | ""): string {
  if (p === "Emergency") return "absent";
  if (p === "Urgent") return "processing";
  return "pending";
}

export const PRIORITY_COLOR: Record<WorkOrderPriority | "", string> = {
  Emergency: "var(--data-rust)",
  Urgent: "var(--data-amber)",
  Normal: "var(--data-indigo)",
  "": "var(--ink-muted)",
};

/** The permit's colour band, as the paper permit is colour-coded. */
export function permitColorVar(color: string): string {
  switch (color) {
    case "Red":
      return "var(--data-rust)";
    case "Green":
      return "var(--data-green)";
    case "Yellow":
      return "var(--data-amber)";
    case "Blue":
      return "var(--data-indigo)";
    default:
      return "var(--ink-muted)";
  }
}

/** "ELECTRICAL - ATS" → "ELECTRICAL" (the company suffix is noise here). */
export function deptLabel(raw: string): string {
  return raw ? raw.replace(/\s-\s[A-Z0-9]{1,6}$/i, "").trim() || raw : "—";
}
