import { useEffect } from "react";
import type { WorkOrderRecord } from "../../data/workOrderData";
import {
  deptLabel,
  fmtDate,
  fmtDateTime,
  fmtHoursLong,
  fmtInt,
  fmtTime,
  priorityPillClass,
  stagePillClass,
} from "./woFormat";
import { machineLabel, waitingDays } from "./woModel";

function Fact({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="ln-fact-label">{label}</div>
      <div className={`ln-fact-value${mono ? " mono" : ""}`}>{value}</div>
    </div>
  );
}

function TextBlock({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <>
      <div className="wo-text-label">{label}</div>
      <p className="wo-text">{value}</p>
    </>
  );
}

/**
 * One work order in full: the slip, the completion report joined to it, the
 * people who did the work and the parts they touched. Every field comes from
 * the list read, so there is nothing to wait for.
 */
export function WorkOrderDrawer({ record, onClose }: { record: WorkOrderRecord; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const r = record;
  const c = r.completion;
  const wait = waitingDays(r);
  const partUnits = c?.parts.reduce((s, p) => s + p.qty, 0) ?? 0;
  const requester = r.requestedByName || r.requestedBy || "—";
  const completedAt = c?.completionDate ? `${fmtDate(c.completionDate)} · ${fmtTime(c.completionTime)}` : null;

  return (
    <>
      <div className="ln-drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="ln-drawer" role="dialog" aria-modal="true" aria-label={`Work order ${r.name}`}>
        <div className="ln-drawer-head">
          <div>
            <h2>{r.name}</h2>
            <p className="chart-sub">
              {machineLabel(r) || "No machine given"} · {deptLabel(r.requestingDepartment)} →{" "}
              {deptLabel(r.assignedDepartment)}
            </p>
          </div>
          <div className="ec-drawer-pills">
            <span className={`status-pill ${priorityPillClass(r.priority)}`}>
              <span className="dot" />
              {r.priority || "No priority"}
            </span>
            <span className={`status-pill ${stagePillClass(r.stage)}`}>
              <span className="dot" />
              {r.stage}
            </span>
            <button type="button" className="ln-drawer-close" onClick={onClose} aria-label="Close">
              ×
            </button>
          </div>
        </div>

        <div className="ln-drawer-body">
          <div className="wo-drawer-hero">
            <div>
              <div className="ln-fact-label">Raised</div>
              <div className="wo-hero-value">{fmtDate(r.date)}</div>
              <div className="wo-hero-sub">{fmtTime(r.time)}</div>
            </div>
            <div>
              <div className="ln-fact-label">{c ? "Downtime" : "Waiting"}</div>
              <div className="wo-hero-value" style={{ color: !c && wait !== null && wait >= 3 ? "var(--data-rust)" : undefined }}>
                {c ? fmtHoursLong(c.downtimeHours) : wait === null ? "—" : wait === 0 ? "Today" : `${fmtInt(wait)} d`}
              </div>
              <div className="wo-hero-sub">{c ? "as recorded on the completion" : "no completion report yet"}</div>
            </div>
            <div>
              <div className="ln-fact-label">Parts</div>
              <div className="wo-hero-value">{c ? fmtInt(c.parts.length) : "—"}</div>
              <div className="wo-hero-sub">{c ? `${fmtInt(partUnits)} units · ${fmtInt(c.technicians.length)} technicians` : "—"}</div>
            </div>
          </div>

          <ol className="wo-steps">
            <li className={`wo-step${r.docstatus === 1 ? " done" : ""}`}>
              <span className="wo-step-title">1 · Requested</span>
              <span className="wo-step-when">
                {fmtDate(r.date)} · {fmtTime(r.time)}
              </span>
              <span className="wo-step-who" title={requester}>
                {requester}
              </span>
            </li>
            <li className={`wo-step${completedAt ? " done" : ""}`}>
              <span className="wo-step-title">2 · Work logged</span>
              <span className="wo-step-when">{completedAt ?? (r.stage === "Rework Required" ? "Rework required" : "Not yet")}</span>
              <span className="wo-step-who">
                {c && c.technicians.length > 0 ? c.technicians.map((t) => t.employeeName).join(", ") : "—"}
              </span>
            </li>
            <li className={`wo-step${c?.approvedOn ? " done" : ""}`}>
              <span className="wo-step-title">3 · Approved</span>
              <span className="wo-step-when">{c?.approvedOn ? fmtDateTime(c.approvedOn) : "Not yet"}</span>
              <span className="wo-step-who" title={c?.approvedBy ?? ""}>
                {c?.approvedBy ?? (c ? c.workflowState || "—" : "—")}
              </span>
            </li>
          </ol>

          <TextBlock label="Defect reported" value={r.defectDescription} />
          {c && <TextBlock label="Defects found & repair done" value={c.detailsOfDefects} />}
          {c && <TextBlock label="Remarks" value={c.remarks} />}
          {c && <TextBlock label="Approver remarks" value={c.approverRemarks} />}

          <div className="ln-facts">
            <Fact label="Priority" value={r.priority || "—"} />
            <Fact label="Status" value={r.stage} />
            <Fact label="Document" value={r.docstatus === 1 ? "Submitted" : r.docstatus === 2 ? "Cancelled" : "Draft"} />
            <Fact label="Reference no." value={r.referenceNo || "—"} />
            <Fact label="Requesting department" value={deptLabel(r.requestingDepartment)} />
            <Fact label="Assigned to department" value={deptLabel(r.assignedDepartment)} />
            <Fact label="Shift" value={r.shift || "—"} />
            <Fact label="Machine name" value={r.machineName || "—"} />
            <Fact label="Asset" value={r.asset || "—"} mono />
            <Fact label="Requested by" value={requester} />
            <Fact label="Requester card no." value={r.requestedByCard || "—"} mono />
            <Fact label="Requester login" value={r.requestedBy || "—"} mono />
            {r.requestedByEmployee && <Fact label="Requester employee" value={r.requestedByEmployee} mono />}
            {wait !== null && <Fact label="Waiting" value={wait === 0 ? "Raised today" : `${fmtInt(wait)} days`} />}
            {c && (
              <>
                <Fact label="Completion" value={c.name} mono />
                <Fact label="Completion document" value={c.docstatus === 1 ? "Submitted" : c.docstatus === 2 ? "Cancelled" : "Draft"} />
                <Fact label="Workflow state" value={c.workflowState || "—"} />
                <Fact label="Completion status" value={c.workStatus || "—"} />
                <Fact label="Complaint type" value={c.complaintType || "—"} />
                <Fact label="Completed on" value={completedAt ?? "—"} mono />
                <Fact label="Completed by (login)" value={c.completedBy ?? "—"} mono />
                <Fact
                  label="Received by (requesting dept)"
                  value={c.receivedByName || c.receivedByEmployee || c.receivedBy || "—"}
                />
                <Fact label="Receiver card no." value={c.receivedByCard || "—"} mono />
                <Fact label="Approved by" value={c.approvedBy ?? "—"} mono />
                <Fact label="Approved on" value={fmtDateTime(c.approvedOn)} mono />
                {c.amendedFrom && <Fact label="Completion amended from" value={c.amendedFrom} mono />}
              </>
            )}
            {r.amendedFrom && <Fact label="Amended from" value={r.amendedFrom} mono />}
            <Fact label="Created by" value={r.owner} mono />
            <Fact label="Created" value={fmtDateTime(r.created)} mono />
            <Fact label="Last modified" value={`${fmtDateTime(r.modified)} · ${r.modifiedBy}`} mono />
            {c && <Fact label="Completion last modified" value={`${fmtDateTime(c.modified)} · ${c.modifiedBy}`} mono />}
          </div>

          {!c ? (
            <p className="chart-sub wo-section-gap">
              {r.stage === "Cancelled"
                ? "This order was cancelled before any work was reported."
                : r.stage === "Draft"
                  ? "This order has not been submitted, so it has no completion report."
                  : "The maintenance team has not started a completion report for this order."}
            </p>
          ) : (
            <>
              <div className="chart-card-head wo-section-gap">
                <div>
                  <div className="chart-title">Completed by</div>
                  <p className="ln-sched-summary">
                    <span>
                      <b>{fmtInt(c.technicians.length)}</b> {c.technicians.length === 1 ? "technician" : "technicians"}
                    </span>
                  </p>
                </div>
              </div>
              {c.technicians.length === 0 ? (
                <p className="chart-sub">No technicians are listed on this completion.</p>
              ) : (
                <div className="ln-table-wrap">
                  <table className="data-table ln-sched">
                    <thead>
                      <tr>
                        <th className="num">#</th>
                        <th>Employee ID</th>
                        <th>Name</th>
                        <th>Card no.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.technicians.map((t) => (
                        <tr key={`${t.idx}-${t.employee}`}>
                          <td className="num cell-mono">{t.idx}</td>
                          <td className="cell-mono">{t.employee || "—"}</td>
                          <td>{t.employeeName || "—"}</td>
                          <td className="cell-mono">{t.cardNo || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="chart-card-head wo-section-gap">
                <div>
                  <div className="chart-title">Repaired / replaced parts</div>
                  <p className="ln-sched-summary">
                    <span>
                      <b>{fmtInt(c.parts.length)}</b> lines
                    </span>
                    <span>
                      <b>{fmtInt(partUnits)}</b> units
                    </span>
                  </p>
                </div>
              </div>
              {c.parts.length === 0 ? (
                <p className="chart-sub">No parts were recorded against this order.</p>
              ) : (
                <div className="ln-table-wrap">
                  <table className="data-table ln-sched">
                    <thead>
                      <tr>
                        <th className="num">#</th>
                        <th>Part</th>
                        <th>Action</th>
                        <th className="num">Qty</th>
                        <th>Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.parts.map((p) => (
                        <tr key={`${p.idx}-${p.partName}`}>
                          <td className="num cell-mono">{p.idx}</td>
                          <td>{p.partName || "—"}</td>
                          <td>{p.action || "—"}</td>
                          <td className="num cell-mono">{p.qty.toLocaleString("en-US")}</td>
                          <td style={{ whiteSpace: "normal" }}>{p.remarks || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </>
  );
}
