import {
  Check,
  Globe,
  Loader2,
  Map,
  FileText,
  Sparkles,
  Phone,
  Save,
} from "lucide-react";
import type { City } from "@/services/http";
import "@/styles/realworld.css";

const STEPS = [
  ["website", "Find official website", "Olostep answer", Globe],
  ["map", "Map the website", "Olostep map", Map],
  ["read", "Read site map", "Olostep scrape", FileText],
  ["match", "Match departments", "Gemini", Sparkles],
  ["contacts", "Read contacts", "Olostep scrape", Phone],
  ["save", "Save & route cases", "CivicResolve", Save],
] as const;

const time = new Intl.DateTimeFormat("en-IN", {
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "Asia/Kolkata",
});

/** Live view of an Olostep department import: stepper + what Olostep did. */
export function ImportProgress({
  city,
  compact = false,
}: {
  city: City;
  compact?: boolean;
}) {
  const running = city.status === "running" || city.status === "pending";
  const current = running
    ? STEPS.findIndex(([key]) => key === (city.stage ?? "website"))
    : -1;
  return (
    <div className="olostep-import" data-running={running}>
      <div className="olostep-head">
        <span className="olostep-logo" aria-hidden>
          O
        </span>
        <strong>
          {running
            ? `Olostep is reading ${city.city}'s official website…`
            : city.status === "ready"
              ? `Imported with Olostep from ${city.website ? new URL(city.website).hostname : "the official website"}`
              : city.status === "failed"
                ? "Import stopped"
                : "Not imported yet"}
        </strong>
      </div>
      {(running || !compact) && (
        <ol className="olostep-steps">
          {STEPS.map(([key, label, tool, Icon], i) => {
            const state =
              city.status === "ready"
                ? "done"
                : running
                  ? i < current
                    ? "done"
                    : i === current
                      ? "active"
                      : "todo"
                  : "todo";
            return (
              <li key={key} data-state={state}>
                <span className="olostep-dot" aria-hidden>
                  {state === "done" ? (
                    <Check size={14} />
                  ) : state === "active" ? (
                    <Loader2 size={14} className="spin" />
                  ) : (
                    <Icon size={14} />
                  )}
                </span>
                <span>
                  {label}
                  <small>{tool}</small>
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {city.log.length > 0 &&
        (running || !compact ? (
          <Log entries={city.log.slice(-6)} live />
        ) : (
          <details>
            <summary>What Olostep did in the last import</summary>
            <Log entries={city.log} />
          </details>
        ))}
    </div>
  );
}

function Log({
  entries,
  live = false,
}: {
  entries: City["log"];
  live?: boolean;
}) {
  return (
    <ul className="olostep-log" aria-live={live ? "polite" : undefined}>
      {entries.map((entry, i) => (
        <li key={entry.at + i}>
          <time>{time.format(new Date(entry.at))}</time> {entry.message}
        </li>
      ))}
    </ul>
  );
}
