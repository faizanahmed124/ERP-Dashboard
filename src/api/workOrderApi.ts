// Work orders come from this site's custom "Work Order Management" module.
//
// Data flow:
//   tabWork Order Slip ──┐
//   tabWork Order Completion ── (+ Completed By, Repaired / Replaced Parts)
//   tabWork Permit ──────┘
//     → /api/resource/<Doctype>  (one unpaginated read each; the two child
//       tables are read after the completions, in chunks of parent names)
//     → this module → WorkOrdersPage
//
// A slip is the request; a completion is the maintenance team's report on it,
// linked both ways (`Work Order Slip.work_order_completion` and
// `Work Order Completion.work_order_slip`). The page is one row per slip with
// its completion joined on. Cancelled and draft documents are included — the
// list API returns every docstatus and they are real history.
//
// The two child tables and the permits are optional reads: if one fails the
// page still renders, and the section that needs it says so.

import { getDoc, getList, optional } from "./frappeClient";
import { toNumber } from "./frappeMappers";
import type {
  ComplaintType,
  PermitCheck,
  WorkOrderCompletion,
  WorkOrderPart,
  WorkOrderPriority,
  WorkOrderRecord,
  WorkOrderReport,
  WorkOrderStage,
  WorkOrderTechnician,
  WorkPermitRecord,
  WorkPermitSignatures,
} from "../data/workOrderData";
import { WORK_ORDER_STATUSES } from "../data/workOrderData";

export const WORK_ORDER_SLIP_DOCTYPE = "Work Order Slip";
export const WORK_ORDER_COMPLETION_DOCTYPE = "Work Order Completion";
export const WORK_ORDER_TECHNICIAN_DOCTYPE = "Work Order Completion Employee";
export const WORK_ORDER_PART_DOCTYPE = "Work Order Completion Part";
export const WORK_PERMIT_DOCTYPE = "Work Permit";

// ── Raw shapes, exactly as Frappe returns them ─────────────────────────────

interface RawSlip {
  name: string;
  docstatus: number;
  priority: string | null;
  reference_no: string | null;
  date: string | null;
  time: string | null;
  requesting_department: string | null;
  shift: string | null;
  asset: string | null;
  machine_name: string | null;
  defect_description: string | null;
  assigned_department: string | null;
  requested_by: string | null;
  requested_by_employee: string | null;
  requested_by_name: string | null;
  requested_by_card: string | null;
  work_status: string | null;
  work_order_completion: string | null;
  amended_from: string | null;
  owner: string;
  modified_by: string;
  creation: string;
  modified: string;
}

interface RawCompletion {
  name: string;
  docstatus: number;
  work_order_slip: string | null;
  assigned_department: string | null;
  priority: string | null;
  reference_no: string | null;
  slip_date: string | null;
  slip_time: string | null;
  requesting_department: string | null;
  shift: string | null;
  machine_name: string | null;
  asset: string | null;
  defect_description: string | null;
  details_of_defects: string | null;
  complaint_type: string | null;
  work_status: string | null;
  completed_by: string | null;
  completion_date: string | null;
  completion_time: string | null;
  downtime_hours: number | string | null;
  received_by: string | null;
  received_by_employee: string | null;
  received_by_name: string | null;
  received_by_card: string | null;
  remarks: string | null;
  approver_remarks: string | null;
  approved_by: string | null;
  approved_on: string | null;
  workflow_state: string | null;
  amended_from: string | null;
  owner: string;
  modified_by: string;
  creation: string;
  modified: string;
}

interface RawTechnician {
  parent: string;
  idx: number;
  employee: string | null;
  employee_name: string | null;
  card_no: string | null;
}

interface RawPart {
  parent: string;
  idx: number;
  part_name: string | null;
  action: string | null;
  qty: number | string | null;
  remarks: string | null;
}

const SLIP_FIELDS: (keyof RawSlip)[] = [
  "name",
  "docstatus",
  "priority",
  "reference_no",
  "date",
  "time",
  "requesting_department",
  "shift",
  "asset",
  "machine_name",
  "defect_description",
  "assigned_department",
  "requested_by",
  "requested_by_employee",
  "requested_by_name",
  "requested_by_card",
  "work_status",
  "work_order_completion",
  "amended_from",
  "owner",
  "modified_by",
  "creation",
  "modified",
];

const COMPLETION_FIELDS: (keyof RawCompletion)[] = [
  "name",
  "docstatus",
  "work_order_slip",
  "assigned_department",
  "priority",
  "reference_no",
  "slip_date",
  "slip_time",
  "requesting_department",
  "shift",
  "machine_name",
  "asset",
  "defect_description",
  "details_of_defects",
  "complaint_type",
  "work_status",
  "completed_by",
  "completion_date",
  "completion_time",
  "downtime_hours",
  "received_by",
  "received_by_employee",
  "received_by_name",
  "received_by_card",
  "remarks",
  "approver_remarks",
  "approved_by",
  "approved_on",
  "workflow_state",
  "amended_from",
  "owner",
  "modified_by",
  "creation",
  "modified",
];

// ── Mapping ────────────────────────────────────────────────────────────────

function docstatusOf(v: number): 0 | 1 | 2 {
  return v === 1 ? 1 : v === 2 ? 2 : 0;
}

const text = (v: string | null | undefined): string => (v ?? "").replace(/\s+/g, " ").trim();

function priorityOf(v: string | null): WorkOrderPriority | "" {
  const t = text(v);
  return t === "Normal" || t === "Urgent" || t === "Emergency" ? t : "";
}

function stageOf(docstatus: 0 | 1 | 2, workStatus: string): WorkOrderStage {
  if (docstatus === 2) return "Cancelled";
  if (docstatus === 0) return "Draft";
  return (WORK_ORDER_STATUSES as string[]).includes(workStatus)
    ? (workStatus as WorkOrderStage)
    : "Not Started";
}

function complaintOf(v: string | null): ComplaintType {
  const t = text(v);
  return t === "New" || t === "Repeated" ? t : "";
}

function mapCompletion(
  raw: RawCompletion,
  technicians: WorkOrderTechnician[],
  parts: WorkOrderPart[],
): WorkOrderCompletion {
  return {
    name: raw.name,
    docstatus: docstatusOf(Number(raw.docstatus)),
    workflowState: text(raw.workflow_state),
    workStatus: text(raw.work_status),
    complaintType: complaintOf(raw.complaint_type),
    detailsOfDefects: (raw.details_of_defects ?? "").trim(),
    completionDate: raw.completion_date || null,
    completionTime: raw.completion_time || null,
    downtimeHours: toNumber(raw.downtime_hours),
    completedBy: raw.completed_by || null,
    receivedBy: raw.received_by || null,
    receivedByEmployee: raw.received_by_employee || null,
    receivedByName: text(raw.received_by_name),
    receivedByCard: text(raw.received_by_card),
    remarks: (raw.remarks ?? "").trim(),
    approverRemarks: (raw.approver_remarks ?? "").trim(),
    approvedBy: raw.approved_by || null,
    approvedOn: raw.approved_on || null,
    amendedFrom: raw.amended_from || null,
    owner: raw.owner,
    modifiedBy: raw.modified_by,
    created: raw.creation,
    modified: raw.modified,
    technicians,
    parts,
  };
}

function mapSlip(raw: RawSlip, completion: WorkOrderCompletion | null): WorkOrderRecord {
  const docstatus = docstatusOf(Number(raw.docstatus));
  return {
    name: raw.name,
    docstatus,
    stage: stageOf(docstatus, text(raw.work_status)),
    priority: priorityOf(raw.priority),
    referenceNo: text(raw.reference_no),
    date: raw.date ?? raw.creation.slice(0, 10),
    time: raw.time ?? "",
    requestingDepartment: raw.requesting_department ?? "",
    shift: text(raw.shift),
    asset: text(raw.asset),
    machineName: text(raw.machine_name),
    defectDescription: (raw.defect_description ?? "").trim(),
    assignedDepartment: raw.assigned_department ?? "",
    requestedBy: raw.requested_by ?? "",
    requestedByEmployee: raw.requested_by_employee || null,
    requestedByName: text(raw.requested_by_name),
    requestedByCard: text(raw.requested_by_card),
    amendedFrom: raw.amended_from || null,
    owner: raw.owner,
    modifiedBy: raw.modified_by,
    created: raw.creation,
    modified: raw.modified,
    completion,
  };
}

/**
 * A completion whose slip is missing from the list (a permission gap, or a
 * slip deleted after the fact). It still carries a copy of the slip's fields,
 * so it is shown rather than silently dropped.
 */
function slipFromCompletion(c: RawCompletion): RawSlip {
  return {
    name: c.work_order_slip ?? c.name,
    docstatus: 1,
    priority: c.priority,
    reference_no: c.reference_no,
    date: c.slip_date,
    time: c.slip_time,
    requesting_department: c.requesting_department,
    shift: c.shift,
    asset: c.asset,
    machine_name: c.machine_name,
    defect_description: c.defect_description,
    assigned_department: c.assigned_department,
    requested_by: null,
    requested_by_employee: null,
    requested_by_name: null,
    requested_by_card: null,
    work_status: c.work_status === "Completed" ? "Completed" : "Pending Approval",
    work_order_completion: c.name,
    amended_from: null,
    owner: c.owner,
    modified_by: c.modified_by,
    creation: c.creation,
    modified: c.modified,
  };
}

function groupByParent<T extends { parent: string; idx: number }>(rows: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const list = map.get(r.parent) ?? [];
    list.push(r);
    map.set(r.parent, list);
  }
  for (const list of map.values()) list.sort((a, b) => a.idx - b.idx);
  return map;
}

/** Keeps an `in` filter short enough to travel in a GET query string. */
const PARENT_CHUNK_SIZE = 100;

/** Runs `read` once per chunk of `items` and concatenates the rows. */
async function inChunks<T>(items: string[], read: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const reads: Promise<T[]>[] = [];
  for (let i = 0; i < items.length; i += PARENT_CHUNK_SIZE) {
    reads.push(read(items.slice(i, i + PARENT_CHUNK_SIZE)));
  }
  return (await Promise.all(reads)).flat();
}

async function fetchTechnicians(parents: string[]): Promise<Map<string, WorkOrderTechnician[]>> {
  const rows = await inChunks(parents, (chunk) =>
    getList<RawTechnician>(WORK_ORDER_TECHNICIAN_DOCTYPE, {
      fields: ["parent", "idx", "employee", "employee_name", "card_no"],
      filters: [["parent", "in", chunk]],
      parent: WORK_ORDER_COMPLETION_DOCTYPE,
      limit: 0,
    }),
  );
  const grouped = groupByParent(rows);
  const out = new Map<string, WorkOrderTechnician[]>();
  for (const [parent, list] of grouped) {
    out.set(
      parent,
      list.map((r) => ({
        idx: toNumber(r.idx),
        employee: text(r.employee),
        employeeName: text(r.employee_name) || text(r.employee),
        cardNo: text(r.card_no),
      })),
    );
  }
  return out;
}

async function fetchParts(parents: string[]): Promise<Map<string, WorkOrderPart[]>> {
  const rows = await inChunks(parents, (chunk) =>
    getList<RawPart>(WORK_ORDER_PART_DOCTYPE, {
      fields: ["parent", "idx", "part_name", "action", "qty", "remarks"],
      filters: [["parent", "in", chunk]],
      parent: WORK_ORDER_COMPLETION_DOCTYPE,
      limit: 0,
    }),
  );
  const grouped = groupByParent(rows);
  const out = new Map<string, WorkOrderPart[]>();
  for (const [parent, list] of grouped) {
    out.set(
      parent,
      list.map((r) => ({
        idx: toNumber(r.idx),
        partName: text(r.part_name),
        action: r.action === "Repaired" || r.action === "Replaced" ? r.action : "",
        qty: toNumber(r.qty),
        remarks: (r.remarks ?? "").trim(),
      })),
    );
  }
  return out;
}

// ── Work permits ───────────────────────────────────────────────────────────

interface RawPermit {
  name: string;
  docstatus: number;
  permit_no: string | null;
  permit_color: string | null;
  reference_no: string | null;
  department: string | null;
  valid_from: string | null;
  valid_until: string | null;
  valid_day: string | null;
  valid_until_work_complete: number | boolean | null;
  permit_issued_to: string | null;
  permit_issued_to_name: string | null;
  receiver_department: string | null;
  possible_hazards: string | null;
  check_1: string | null;
  check_2: string | null;
  check_3: string | null;
  check_4: string | null;
  check_5: string | null;
  check_6: string | null;
  check_7: string | null;
  check_6_details: string | null;
  check_6_safety: string | null;
  tag_it: string | null;
  tag_ft: string | null;
  tag_lt: string | null;
  site_supervisor: string | null;
  site_supervisor_name: string | null;
  site_supervisor_designation: string | null;
  additional_safety: string | null;
  hse_remarks: string | null;
  work_status: string | null;
  receiver_date: string | null;
  receiver_time: string | null;
  issuer_date: string | null;
  issuer_time: string | null;
  copy_issuer: number | boolean | null;
  copy_receiver: number | boolean | null;
  copy_hse: number | boolean | null;
  copy_record: number | boolean | null;
  owner: string;
  modified_by: string;
  creation: string;
  modified: string;
}

// The five signature fields are base64 images — hundreds of KB each — so the
// list read leaves them out and the drawer fetches them for one permit.
const PERMIT_FIELDS: (keyof RawPermit)[] = [
  "name",
  "docstatus",
  "permit_no",
  "permit_color",
  "reference_no",
  "department",
  "valid_from",
  "valid_until",
  "valid_day",
  "valid_until_work_complete",
  "permit_issued_to",
  "permit_issued_to_name",
  "receiver_department",
  "possible_hazards",
  "check_1",
  "check_2",
  "check_3",
  "check_4",
  "check_5",
  "check_6",
  "check_7",
  "check_6_details",
  "check_6_safety",
  "tag_it",
  "tag_ft",
  "tag_lt",
  "site_supervisor",
  "site_supervisor_name",
  "site_supervisor_designation",
  "additional_safety",
  "hse_remarks",
  "work_status",
  "receiver_date",
  "receiver_time",
  "issuer_date",
  "issuer_time",
  "copy_issuer",
  "copy_receiver",
  "copy_hse",
  "copy_record",
  "owner",
  "modified_by",
  "creation",
  "modified",
];

function checkOf(v: string | null): PermitCheck {
  const t = text(v);
  return t === "Yes" || t === "No" || t === "N/A" ? t : "";
}

function mapPermit(raw: RawPermit): WorkPermitRecord {
  return {
    name: raw.name,
    docstatus: docstatusOf(Number(raw.docstatus)),
    permitNo: text(raw.permit_no),
    permitColor: text(raw.permit_color),
    referenceNo: text(raw.reference_no),
    department: raw.department ?? "",
    validFrom: raw.valid_from || null,
    validUntil: raw.valid_until || null,
    validDay: text(raw.valid_day),
    validUntilWorkComplete: Boolean(Number(raw.valid_until_work_complete)),
    permitIssuedTo: text(raw.permit_issued_to),
    permitIssuedToName: text(raw.permit_issued_to_name),
    receiverDepartment: raw.receiver_department ?? "",
    possibleHazards: (raw.possible_hazards ?? "").trim(),
    checks: [raw.check_1, raw.check_2, raw.check_3, raw.check_4, raw.check_5, raw.check_6, raw.check_7].map(checkOf),
    check6Details: (raw.check_6_details ?? "").trim(),
    check6Safety: (raw.check_6_safety ?? "").trim(),
    tagIt: raw.tag_it || null,
    tagFt: raw.tag_ft || null,
    tagLt: raw.tag_lt || null,
    siteSupervisor: text(raw.site_supervisor),
    siteSupervisorName: text(raw.site_supervisor_name),
    siteSupervisorDesignation: text(raw.site_supervisor_designation),
    additionalSafety: (raw.additional_safety ?? "").trim(),
    hseRemarks: (raw.hse_remarks ?? "").trim(),
    workStatus: text(raw.work_status),
    receiverDate: raw.receiver_date || null,
    receiverTime: raw.receiver_time || null,
    issuerDate: raw.issuer_date || null,
    issuerTime: raw.issuer_time || null,
    copies: {
      issuer: Boolean(Number(raw.copy_issuer)),
      receiver: Boolean(Number(raw.copy_receiver)),
      hse: Boolean(Number(raw.copy_hse)),
      record: Boolean(Number(raw.copy_record)),
    },
    owner: raw.owner,
    modifiedBy: raw.modified_by,
    created: raw.creation,
    modified: raw.modified,
  };
}

/** Only genuine image data URIs are ever rendered. */
function signatureOf(v: unknown): string | null {
  return typeof v === "string" && /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(v) ? v : null;
}

/** One permit's signature boxes, read fresh when its drawer opens. */
export async function fetchWorkPermitSignatures(name: string): Promise<WorkPermitSignatures> {
  const doc = await getDoc<Record<string, unknown>>(WORK_PERMIT_DOCTYPE, name);
  return {
    productionIncharge: signatureOf(doc["sign_production_incharge"]),
    permitIssuer: signatureOf(doc["sign_permit_issuer"]),
    maintenanceIncharge: signatureOf(doc["sign_maintenance_incharge"]),
    permitReceiver: signatureOf(doc["sign_permit_receiver"]),
    hseIncharge: signatureOf(doc["sign_hse_incharge"]),
    receiverCloseout: signatureOf(doc["sign_receiver_closeout"]),
    issuerCloseout: signatureOf(doc["sign_issuer_closeout"]),
  };
}

// ── The report ─────────────────────────────────────────────────────────────

export async function fetchWorkOrders(): Promise<WorkOrderReport> {
  const [slips, completions, permits] = await Promise.all([
    getList<RawSlip>(WORK_ORDER_SLIP_DOCTYPE, {
      fields: SLIP_FIELDS,
      orderBy: "creation desc",
      limit: 0,
    }),
    getList<RawCompletion>(WORK_ORDER_COMPLETION_DOCTYPE, {
      fields: COMPLETION_FIELDS,
      orderBy: "creation desc",
      limit: 0,
    }),
    optional(
      "Work Permit",
      getList<RawPermit>(WORK_PERMIT_DOCTYPE, { fields: PERMIT_FIELDS, orderBy: "creation desc", limit: 0 }),
      null,
    ),
  ]);

  // The child tables are read for the completions just listed, so they follow.
  const completionNames = [...new Set(completions.map((c) => c.name).filter(Boolean))];
  const [technicians, parts] = await Promise.all([
    optional("Work Order Completion technicians", fetchTechnicians(completionNames), null),
    optional("Work Order Completion parts", fetchParts(completionNames), null),
  ]);

  const completionByName = new Map<string, WorkOrderCompletion>();
  const completionBySlip = new Map<string, WorkOrderCompletion>();
  const rawBySlip = new Map<string, RawCompletion>();
  for (const raw of completions) {
    if (!raw.name || completionByName.has(raw.name)) {
      console.warn("[frappe] Work Order Completion list returned a blank or duplicate row", raw);
      continue;
    }
    const c = mapCompletion(raw, technicians?.get(raw.name) ?? [], parts?.get(raw.name) ?? []);
    completionByName.set(raw.name, c);
    if (raw.work_order_slip) {
      completionBySlip.set(raw.work_order_slip, c);
      rawBySlip.set(raw.work_order_slip, raw);
    }
  }

  const seen = new Set<string>();
  const orders: WorkOrderRecord[] = [];
  for (const raw of slips) {
    if (!raw.name || seen.has(raw.name)) {
      console.warn("[frappe] Work Order Slip list returned a blank or duplicate row", raw);
      continue;
    }
    seen.add(raw.name);
    // The slip's own link wins; the completion's back-link covers a slip
    // whose forward link was never written.
    const completion =
      (raw.work_order_completion ? completionByName.get(raw.work_order_completion) : undefined) ??
      completionBySlip.get(raw.name) ??
      null;
    orders.push(mapSlip(raw, completion));
  }

  // Completions that no slip in the list points to.
  for (const [slipName, c] of completionBySlip) {
    if (seen.has(slipName)) continue;
    const raw = rawBySlip.get(slipName)!;
    console.warn(`[frappe] ${c.name} refers to ${slipName}, which is not in the Work Order Slip list`);
    seen.add(slipName);
    orders.push(mapSlip(slipFromCompletion(raw), c));
  }

  return {
    orders,
    permits: permits ? permits.map(mapPermit) : [],
    joins: { technicians: technicians !== null, parts: parts !== null, permits: permits !== null },
  };
}
