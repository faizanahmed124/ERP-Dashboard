// Reconciliation: the Work Orders page vs. the raw doctypes, against the LIVE
// site in `.env`.
//
//   npm test
//
// The reference side is Frappe's own `get_count` (a COUNT(*) in SQL, with its
// own filters), never this app's adapter, so a row the adapter drops, doubles
// or mis-stages shows up as a difference rather than agreeing with itself.

import { describe, expect, it } from "vitest";
import { getCount } from "./frappeClient";
import {
  WORK_ORDER_COMPLETION_DOCTYPE,
  WORK_ORDER_PART_DOCTYPE,
  WORK_ORDER_SLIP_DOCTYPE,
  WORK_ORDER_TECHNICIAN_DOCTYPE,
  WORK_PERMIT_DOCTYPE,
  fetchWorkOrders,
} from "./workOrderApi";
import type { WorkOrderReport } from "../data/workOrderData";
import { STAGE_ORDER } from "../components/workorders/woFormat";
import { dailySeries, rankMachines, rankParts, rankTechnicians, stageCounts, totalsOf } from "../components/workorders/woModel";

describe("Work Orders page vs Frappe", () => {
  let report: WorkOrderReport;

  it("loads", async () => {
    report = await fetchWorkOrders();
    expect(report.joins).toEqual({ technicians: true, parts: true, permits: true });
  });

  it("has one row per Work Order Slip, none dropped or doubled", async () => {
    const [total, draft, cancelled] = await Promise.all([
      getCount(WORK_ORDER_SLIP_DOCTYPE),
      getCount(WORK_ORDER_SLIP_DOCTYPE, [["docstatus", "=", 0]]),
      getCount(WORK_ORDER_SLIP_DOCTYPE, [["docstatus", "=", 2]]),
    ]);
    expect(report.orders.length).toBe(total);
    expect(new Set(report.orders.map((o) => o.name)).size).toBe(total);
    const counts = stageCounts(report.orders);
    expect(counts.Draft).toBe(draft);
    expect(counts.Cancelled).toBe(cancelled);
  });

  it("stages every submitted slip by its own work_status", async () => {
    const counts = stageCounts(report.orders);
    for (const status of ["Not Started", "In Progress", "Pending Approval", "Rework Required", "Completed"] as const) {
      const expected = await getCount(WORK_ORDER_SLIP_DOCTYPE, [
        ["docstatus", "=", 1],
        ["work_status", "=", status],
      ]);
      expect(counts[status], status).toBe(expected);
    }
    expect(STAGE_ORDER.reduce((s, k) => s + counts[k], 0)).toBe(report.orders.length);
  });

  it("joins every Work Order Completion to exactly one slip", async () => {
    const total = await getCount(WORK_ORDER_COMPLETION_DOCTYPE);
    const joined = report.orders.filter((o) => o.completion);
    expect(joined.length).toBe(total);
    expect(new Set(joined.map((o) => o.completion!.name)).size).toBe(total);
  });

  it("keeps every technician and part row", async () => {
    const [techRows, partRows] = await Promise.all([
      getCount(WORK_ORDER_TECHNICIAN_DOCTYPE, [["parenttype", "=", WORK_ORDER_COMPLETION_DOCTYPE]]),
      getCount(WORK_ORDER_PART_DOCTYPE, [["parenttype", "=", WORK_ORDER_COMPLETION_DOCTYPE]]),
    ]);
    const techs = report.orders.reduce((s, o) => s + (o.completion?.technicians.length ?? 0), 0);
    const parts = report.orders.reduce((s, o) => s + (o.completion?.parts.length ?? 0), 0);
    expect(techs).toBe(techRows);
    expect(parts).toBe(partRows);
  });

  it("keeps every work permit", async () => {
    expect(report.permits.length).toBe(await getCount(WORK_PERMIT_DOCTYPE));
  });

  it("aggregates add back up to the rows they came from", () => {
    // Daily chart: every order lands on exactly one day.
    expect(dailySeries(report.orders).reduce((s, d) => s + d.count, 0)).toBe(report.orders.length);

    // Technicians: one credit per person per order.
    const credits = report.orders.reduce(
      (s, o) => s + new Set((o.completion?.technicians ?? []).map((t) => t.employee || t.employeeName)).size,
      0,
    );
    expect(rankTechnicians(report.orders).reduce((s, t) => s + t.jobs, 0)).toBe(credits);

    // Parts: total quantity is conserved by the grouping.
    const qty = report.orders.reduce((s, o) => s + (o.completion?.parts ?? []).reduce((p, x) => p + x.qty, 0), 0);
    const named = report.orders.reduce(
      (s, o) => s + (o.completion?.parts ?? []).filter((x) => x.partName).reduce((p, x) => p + x.qty, 0),
      0,
    );
    expect(rankParts(report.orders).reduce((s, p) => s + p.qty, 0)).toBeCloseTo(named, 6);
    expect(totalsOf(report.orders).partQty).toBeCloseTo(qty, 6);

    // Machines: every order is either ranked or counted as unnamed.
    const m = rankMachines(report.orders);
    expect(m.rows.reduce((s, r) => s + r.count, 0) + m.unnamed).toBe(report.orders.length);
  });
});
