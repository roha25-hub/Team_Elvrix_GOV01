import { ImageOff, ScanEye } from "lucide-react";
import type { Grievance } from "@/types/grievance";

/** Warning under the citizen's photo when the agent found it does not show the problem. */
export function PhotoCheckNote({ g }: { g: Grievance }) {
  const check = g.photoCheck;
  if (!check || check.status === "matches") return null;
  const Icon = check.status === "mismatch" ? ImageOff : ScanEye;
  return (
    <p className="photo-check" data-status={check.status} role="note">
      <Icon size={15} aria-hidden />
      <span>
        <strong>
          {check.status === "mismatch"
            ? "Photo does not match the complaint"
            : "Photo is unclear"}
        </strong>
        {check.note ? " " + check.note : ""}
        {check.status === "mismatch" &&
          " It is not used as evidence when the repair is checked."}
      </span>
    </p>
  );
}
