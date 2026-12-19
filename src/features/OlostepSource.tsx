import { BadgeCheck, ExternalLink } from "lucide-react";
import type { Grievance } from "@/types/grievance";
import "@/styles/realworld.css";

const day = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});

/** "Department verified on nmcnagpur.gov.in · read by Olostep" */
export function OlostepSource({ g }: { g: Grievance }) {
  const source = g.departmentSource;
  if (!source) return null;
  return (
    <a
      className="olostep-source"
      href={source.url}
      target="_blank"
      rel="noreferrer noopener"
      title="Open the official page this department was read from"
    >
      <BadgeCheck size={14} aria-hidden />
      <span>
        Verified on <strong>{source.site}</strong>
        {" · read by "}
        <span className="olostep-word">Olostep</span>
        {source.readAt ? " on " + day.format(new Date(source.readAt)) : ""}
      </span>
      <ExternalLink size={12} aria-hidden />
    </a>
  );
}
