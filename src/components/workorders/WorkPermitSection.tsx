import { useEffect, useState } from "react";
import type { PermitCheck, WorkPermitRecord, WorkPermitSignatures } from "../../data/workOrderData";
import { fetchWorkPermitSignatures } from "../../api/workOrderApi";
import { deptLabel, fmtDate, fmtDateTime, fmtInt, fmtTime, permitColorVar } from "./woFormat";

/** The seven questions on the paper permit, in order. */
const CHECKLIST = [
  "Power supply switched off and electrical equipment etc. moved away.",
  "Safety locks / tags etc. applied.",
  "All necessary valves closed, locked and tagged.",
  "The relevant area has been cleaned and flammable materials removed from it.",
  "Notice / warning placed at the relevant area.",
  "Is there any other fire hazard besides these? If yes, explain and list the necessary safety arrangements.",
  "Fire fighter duty assigned and HSE department informed.",
];

function answerClass(a: PermitCheck): string {
  return a === "Yes" ? "yes" : a === "No" ? "no" : "na";
}

/** "5 of 7 yes · 1 no" — and the No is what a safety reviewer looks for. */
function checkSummary(checks: PermitCheck[]): { text: string; flagged: boolean } {
  const yes = checks.filter((c) => c === "Yes").length;
  const no = checks.filter((c) => c === "No").length;
  const na = checks.filter((c) => c === "N/A").length;
  const blank = checks.filter((c) => c === "").length;
  const parts = [`${yes} of ${checks.length} yes`];
  if (no > 0) parts.push(`${no} no`);
  if (na > 0) parts.push(`${na} n/a`);
  if (blank > 0) parts.push(`${blank} unanswered`);
  return { text: parts.join(" · "), flagged: no > 0 };
}

function validity(p: WorkPermitRecord): string {
  const window =
    p.validUntilWorkComplete
      ? "until the work is complete"
      : p.validFrom || p.validUntil
        ? `${fmtTime(p.validFrom)} – ${fmtTime(p.validUntil)}`
        : "—";
  return p.validDay ? `${p.validDay} · ${window}` : window;
}

function Fact({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="ln-fact-label">{label}</div>
      <div className={`ln-fact-value${mono ? " mono" : ""}`}>{value}</div>
    </div>
  );
}

function ColorChip({ color }: { color: string }) {
  return (
    <span className="wo-chip">
      <span className="wo-chip-swatch" style={{ background: permitColorVar(color) }} />
      {color || "—"}
    </span>
  );
}

function WorkStatusPill({ status }: { status: string }) {
  const cls = status === "Work complete" ? "done" : status === "Work incomplete" ? "processing" : "pending";
  return (
    <span className={`status-pill ${cls}`}>
      <span className="dot" />
      {status || "Open"}
    </span>
  );
}

function WorkPermitDrawer({ permit, onClose }: { permit: WorkPermitRecord; onClose: () => void }) {
  // Keyed by permit so a stale set of signatures is never shown for another.
  const [loaded, setLoaded] = useState<{ name: string; sigs: WorkPermitSignatures | null; error: string | null } | null>(
    null,
  );
  const sigs = loaded?.name === permit.name ? loaded.sigs : null;
  const error = loaded?.name === permit.name ? loaded.error : null;

  useEffect(() => {
    let cancelled = false;
    fetchWorkPermitSignatures(permit.name)
      .then((s) => {
        if (!cancelled) setLoaded({ name: permit.name, sigs: s, error: null });
      })
      .catch((err) => {
        if (!cancelled) {
          setLoaded({ name: permit.name, sigs: null, error: err instanceof Error ? err.message : "Failed to load" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [permit.name]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const p = permit;
  const summary = checkSummary(p.checks);
  const signatureSlots: { label: string; value: string | null | undefined }[] = [
    { label: "Production in-charge", value: sigs?.productionIncharge },
    { label: "Permit issuer", value: sigs?.permitIssuer },
    { label: "Maintenance in-charge", value: sigs?.maintenanceIncharge },
    { label: "Permit receiver", value: sigs?.permitReceiver },
    { label: "HSE in-charge", value: sigs?.hseIncharge },
    { label: "Permit receiver · close-out", value: sigs?.receiverCloseout },
    { label: "Permit issuer · close-out", value: sigs?.issuerCloseout },
  ];

  return (
    <>
      <div className="ln-drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="ln-drawer" role="dialog" aria-modal="true" aria-label={`Work permit ${p.name}`}>
        <div className="ln-drawer-head">
          <div>
            <h2>{p.name}</h2>
            <p className="chart-sub">
              {p.permitIssuedToName || "No receiver"} · {deptLabel(p.department)} → {deptLabel(p.receiverDepartment)}
            </p>
          </div>
          <div className="ec-drawer-pills">
            <ColorChip color={p.permitColor} />
            <WorkStatusPill status={p.workStatus} />
            <button type="button" className="ln-drawer-close" onClick={onClose} aria-label="Close">
              ×
            </button>
          </div>
        </div>

        <div className="ln-drawer-body">
          {p.possibleHazards && (
            <>
              <div className="wo-text-label">Possible hazards and their details</div>
              <p className="wo-text">{p.possibleHazards}</p>
            </>
          )}

          <div className="ln-facts">
            <Fact label="Permit no." value={p.permitNo || "—"} mono />
            <Fact label="Permit colour" value={p.permitColor || "—"} />
            <Fact label="Reference no." value={p.referenceNo || "—"} mono />
            <Fact label="Document" value={p.docstatus === 1 ? "Submitted" : p.docstatus === 2 ? "Cancelled" : "Draft"} />
            <Fact label="Department" value={deptLabel(p.department)} />
            <Fact label="Receiver's department" value={deptLabel(p.receiverDepartment)} />
            <Fact label="Valid" value={validity(p)} />
            <Fact label="Permit issued to" value={p.permitIssuedToName ? `${p.permitIssuedToName} (${p.permitIssuedTo})` : p.permitIssuedTo || "—"} />
            <Fact
              label="Site supervisor"
              value={
                p.siteSupervisorName
                  ? `${p.siteSupervisorName}${p.siteSupervisorDesignation ? ` · ${p.siteSupervisorDesignation}` : ""} (${p.siteSupervisor})`
                  : "—"
              }
            />
            <Fact label="Tag IT / FT / LT" value={[p.tagIt, p.tagFt, p.tagLt].map((t) => fmtTime(t)).join(" / ")} mono />
            <Fact label="Receiver close-out" value={p.receiverDate ? `${fmtDate(p.receiverDate)} · ${fmtTime(p.receiverTime)}` : "—"} mono />
            <Fact label="Issuer close-out" value={p.issuerDate ? `${fmtDate(p.issuerDate)} · ${fmtTime(p.issuerTime)}` : "—"} mono />
            <Fact
              label="Copies"
              value={
                [
                  p.copies.issuer && "Issuer",
                  p.copies.receiver && "Receiver",
                  p.copies.hse && "HSE department",
                  p.copies.record && "Record",
                ]
                  .filter(Boolean)
                  .join(", ") || "None marked"
              }
            />
            <Fact label="Created by" value={p.owner} mono />
            <Fact label="Created" value={fmtDateTime(p.created)} mono />
            <Fact label="Last modified" value={`${fmtDateTime(p.modified)} · ${p.modifiedBy}`} mono />
          </div>

          <div className="chart-card-head">
            <div>
              <div className="chart-title">Safety checklist</div>
              <p className="ln-sched-summary">
                <span>
                  <b>{summary.text}</b>
                </span>
              </p>
            </div>
          </div>
          <div className="wo-checks">
            {CHECKLIST.map((q, i) => {
              const a = p.checks[i] ?? "";
              return (
                <div key={q} className={`wo-check${a === "No" ? " no" : ""}`}>
                  <span>
                    {i + 1}. {q}
                    {i === 5 && (p.check6Details || p.check6Safety) && (
                      <span className="wo-list-sub" style={{ whiteSpace: "normal" }}>
                        {p.check6Details && <>Details: {p.check6Details}. </>}
                        {p.check6Safety && <>Safety arrangement: {p.check6Safety}.</>}
                      </span>
                    )}
                  </span>
                  <span className={`wo-check-answer ${answerClass(a)}`}>{a || "—"}</span>
                </div>
              );
            })}
          </div>

          <TextOrNothing label="Additional necessary safety arrangements" value={p.additionalSafety} />
          <TextOrNothing label="HSE remarks on safety arrangements" value={p.hseRemarks} />

          <div className="chart-card-head">
            <div className="chart-title">Signatures</div>
          </div>
          {error ? (
            <p className="chart-sub">Signatures could not be loaded: {error}</p>
          ) : !sigs ? (
            <p className="chart-sub">Loading the Work Permit document…</p>
          ) : (
            <div className="wo-sigs">
              {signatureSlots.map((s) => (
                <div className="wo-sig" key={s.label}>
                  <div className="wo-sig-label">{s.label}</div>
                  {s.value ? <img src={s.value} alt={`${s.label} signature`} /> : <span className="wo-sig-none">Not signed</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}

function TextOrNothing({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <>
      <div className="wo-text-label">{label}</div>
      <p className="wo-text">{value}</p>
    </>
  );
}

/** Every Work Permit, newest first; click one for its checklist and signatures. */
export function WorkPermitSection({ permits }: { permits: WorkPermitRecord[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const openPermit = open ? permits.find((p) => p.name === open) ?? null : null;

  if (permits.length === 0) {
    return (
      <div className="ln-card">
        <div className="chart-title">No work permits</div>
        <p className="chart-sub" style={{ marginTop: 6 }}>
          The Work Permit list is empty on this site.
        </p>
      </div>
    );
  }

  const complete = permits.filter((p) => p.workStatus === "Work complete").length;
  const incomplete = permits.filter((p) => p.workStatus === "Work incomplete").length;

  return (
    <div className="ln-card load-in">
      <div className="ln-card-head">
        <div>
          <div className="chart-title">Work permits</div>
          <p className="ln-sched-summary">
            <span>
              <b>{fmtInt(permits.length)}</b> permits
            </span>
            <span>
              <b>{fmtInt(complete)}</b> work complete
            </span>
            <span>
              <b>{fmtInt(incomplete)}</b> incomplete
            </span>
            <span>
              <b>{fmtInt(permits.length - complete - incomplete)}</b> still open
            </span>
          </p>
        </div>
      </div>
      <div className="ln-table-wrap">
        <table className="data-table ln-table wo-table wo-permit-table">
          <thead>
            <tr>
              <th>Permit</th>
              <th>Permit no.</th>
              <th>Colour</th>
              <th>Created</th>
              <th>Department</th>
              <th>Issued to</th>
              <th>Receiver dept</th>
              <th>Valid</th>
              <th>Hazards</th>
              <th>Checklist</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {permits.map((p) => {
              const summary = checkSummary(p.checks);
              return (
                <tr
                  key={p.name}
                  onClick={() => setOpen(p.name)}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setOpen(p.name);
                    }
                  }}
                  aria-label={`Open ${p.name}`}
                >
                  <td className="mono cell-mono">{p.name}</td>
                  <td className="cell-mono">{p.permitNo || "—"}</td>
                  <td>
                    <ColorChip color={p.permitColor} />
                  </td>
                  <td className="cell-mono">{fmtDate(p.created)}</td>
                  <td title={p.department}>{deptLabel(p.department)}</td>
                  <td className="name">
                    {p.permitIssuedToName || "—"}
                    {p.permitIssuedTo && <span className="ln-emp-status">{p.permitIssuedTo}</span>}
                  </td>
                  <td title={p.receiverDepartment}>{deptLabel(p.receiverDepartment)}</td>
                  <td className="cell-mono">{validity(p)}</td>
                  <td className="wo-hazard">
                    <span className="wo-clamp" title={p.possibleHazards}>
                      {p.possibleHazards || "—"}
                    </span>
                  </td>
                  <td className="cell-mono" style={summary.flagged ? { color: "var(--data-rust)" } : undefined}>
                    {summary.text}
                  </td>
                  <td>
                    <WorkStatusPill status={p.workStatus} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {openPermit && <WorkPermitDrawer permit={openPermit} onClose={() => setOpen(null)} />}
    </div>
  );
}
