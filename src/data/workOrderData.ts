// Shapes for the Work Orders page. Everything here is read from this site's
// custom "Work Order Management" module — `Work Order Slip` (the request),
// `Work Order Completion` (the maintenance team's report on it, with its
// `Completed By` and `Repaired / Replaced Parts` child tables) and
// `Work Permit` (the hot-work safety permit). Nothing is estimated in the
// browser; the only derived values are labelled as such where they appear.

/** `Work Order Slip.work_status` options, as declared on the doctype. */
export type WorkOrderStatus =
  | "Not Started"
  | "In Progress"
  | "Pending Approval"
  | "Rework Required"
  | "Completed";

/**
 * Where an order stands. A slip that was never submitted is a Draft and a
 * cancelled one is Cancelled regardless of its `work_status`; every other
 * slip reports its own `work_status`.
 */
export type WorkOrderStage = WorkOrderStatus | "Draft" | "Cancelled";

export const WORK_ORDER_STATUSES: WorkOrderStatus[] = [
  "Not Started",
  "In Progress",
  "Pending Approval",
  "Rework Required",
  "Completed",
];

/** `Work Order Slip.priority` options. */
export type WorkOrderPriority = "Normal" | "Urgent" | "Emergency";

export const WORK_ORDER_PRIORITIES: WorkOrderPriority[] = ["Emergency", "Urgent", "Normal"];

/** `Work Order Completion.complaint_type` — blank on older records. */
export type ComplaintType = "New" | "Repeated" | "";

/** One row of `Work Order Completion Employee` — who did the work. */
export interface WorkOrderTechnician {
  idx: number;
  employee: string;
  employeeName: string;
  cardNo: string;
}

/** One row of `Work Order Completion Part`. */
export interface WorkOrderPart {
  idx: number;
  partName: string;
  action: "Repaired" | "Replaced" | "";
  qty: number;
  remarks: string;
}

/** The maintenance team's report on one slip. */
export interface WorkOrderCompletion {
  name: string;
  docstatus: 0 | 1 | 2;
  /** `Work Order Completion.workflow_state`: Draft → Pending Approval → Approved. */
  workflowState: string;
  /** `Pending` / `Completed`. */
  workStatus: string;
  complaintType: ComplaintType;
  detailsOfDefects: string;
  completionDate: string | null;
  completionTime: string | null;
  /** Hours, exactly as stored on the completion. */
  downtimeHours: number;
  completedBy: string | null;
  receivedBy: string | null;
  receivedByEmployee: string | null;
  receivedByName: string;
  receivedByCard: string;
  remarks: string;
  approverRemarks: string;
  approvedBy: string | null;
  approvedOn: string | null;
  amendedFrom: string | null;
  owner: string;
  modifiedBy: string;
  created: string;
  modified: string;
  technicians: WorkOrderTechnician[];
  parts: WorkOrderPart[];
}

/** One `Work Order Slip`, joined to its completion if one has been started. */
export interface WorkOrderRecord {
  name: string;
  docstatus: 0 | 1 | 2;
  stage: WorkOrderStage;
  priority: WorkOrderPriority | "";
  referenceNo: string;
  date: string;
  time: string;
  requestingDepartment: string;
  shift: string;
  asset: string;
  machineName: string;
  defectDescription: string;
  assignedDepartment: string;
  requestedBy: string;
  requestedByEmployee: string | null;
  requestedByName: string;
  requestedByCard: string;
  amendedFrom: string | null;
  owner: string;
  modifiedBy: string;
  created: string;
  modified: string;
  completion: WorkOrderCompletion | null;
}

export type PermitCheck = "Yes" | "No" | "N/A" | "";

/** One `Work Permit` (signatures are fetched only when its drawer opens). */
export interface WorkPermitRecord {
  name: string;
  docstatus: 0 | 1 | 2;
  permitNo: string;
  permitColor: string;
  referenceNo: string;
  department: string;
  validFrom: string | null;
  validUntil: string | null;
  validDay: string;
  validUntilWorkComplete: boolean;
  permitIssuedTo: string;
  permitIssuedToName: string;
  receiverDepartment: string;
  possibleHazards: string;
  checks: PermitCheck[];
  check6Details: string;
  check6Safety: string;
  tagIt: string | null;
  tagFt: string | null;
  tagLt: string | null;
  siteSupervisor: string;
  siteSupervisorName: string;
  siteSupervisorDesignation: string;
  additionalSafety: string;
  hseRemarks: string;
  workStatus: string;
  receiverDate: string | null;
  receiverTime: string | null;
  issuerDate: string | null;
  issuerTime: string | null;
  copies: { issuer: boolean; receiver: boolean; hse: boolean; record: boolean };
  owner: string;
  modifiedBy: string;
  created: string;
  modified: string;
}

/** The permit's signature boxes, as data-URI images (or null when unsigned). */
export interface WorkPermitSignatures {
  productionIncharge: string | null;
  permitIssuer: string | null;
  maintenanceIncharge: string | null;
  permitReceiver: string | null;
  hseIncharge: string | null;
  receiverCloseout: string | null;
  issuerCloseout: string | null;
}

export interface WorkOrderReport {
  orders: WorkOrderRecord[];
  permits: WorkPermitRecord[];
  /** Which optional reads succeeded; a failed one hides its section. */
  joins: { technicians: boolean; parts: boolean; permits: boolean };
}
