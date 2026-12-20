import { useQuery } from "@tanstack/react-query";
import { ShieldCheck, ShieldAlert, Link2 } from "lucide-react";
import type { Grievance } from "@/types/grievance";
import { demo } from "@/hooks/useGrievances";
import { integrityApi } from "@/services/http";
import "@/styles/realworld.css";

/** "History verified": each entry carries the SHA-256 of the one before it. */
export function HistoryIntegrity({ g }: { g: Grievance }) {
  const chain = g.historyIntegrity;
  if (!chain) return null;
  return chain.ok ? (
    <p
      className="chain-badge ok"
      title={
        chain.head ? "Fingerprint of this history: " + chain.head : undefined
      }
    >
      <ShieldCheck size={16} aria-hidden />
      <span>
        <strong>History verified</strong> · all {chain.entries} entries are
        linked by a SHA-256 chain, so none can be changed or removed unnoticed
        {chain.head && (
          <>
            {" "}
            · fingerprint <code>{chain.head.slice(0, 12)}…</code>
          </>
        )}
      </span>
    </p>
  ) : (
    <p className="chain-badge broken" role="alert">
      <ShieldAlert size={16} aria-hidden />
      <span>
        <strong>History integrity check failed.</strong> An entry in this
        history was changed or removed after it was recorded. Administrators
        have the audit log.
      </span>
    </p>
  );
}

/** Command Center: every case history + the audit log, re-verified now. */
export function IntegritySummary() {
  const q = useQuery({
    queryKey: ["integrity"],
    queryFn: ({ signal }) => integrityApi.check(signal),
    enabled: !demo,
  });
  if (demo || q.isPending) return null;
  if (q.isError)
    return (
      <p className="chain-badge broken">Couldn't run the integrity check.</p>
    );
  const d = q.data;
  return (
    <div className={"chain-summary " + (d.ok ? "ok" : "broken")}>
      {d.ok ? (
        <ShieldCheck size={20} aria-hidden />
      ) : (
        <ShieldAlert size={20} aria-hidden />
      )}
      <div>
        <strong>
          {d.ok ? "Tamper-evident history: all verified" : "Tampering detected"}
        </strong>
        <p>
          <Link2 size={14} aria-hidden /> {d.cases.checked} case histories (
          {d.cases.entries} entries) and the audit log ({d.audit.entries}{" "}
          entries) were re-checked just now against their SHA-256 hash chains.
          {!d.ok &&
            (d.cases.broken.length
              ? " Broken: " + d.cases.broken.join(", ") + "."
              : "") + (d.audit.ok ? "" : " The audit log chain is broken.")}
        </p>
      </div>
    </div>
  );
}
