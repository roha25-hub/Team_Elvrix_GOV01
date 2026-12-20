import { useEffect, useState } from "react";
import {
  Check,
  Loader2,
  FileSearch,
  ScanEye,
  MapPin,
  Copy,
  Landmark,
  FolderPlus,
} from "lucide-react";
import "@/styles/realworld.css";

/**
 * Shown while the intake agent processes a report (one request, usually 3-10 s).
 * The steps are the real ones the backend runs, in order; their timing here is approximate.
 */
type Step = readonly [string, string, typeof Check];

export function AgentWorking({
  photo,
  title = "The CivicResolve agent is working on your report…",
  steps: custom,
}: {
  photo?: boolean;
  title?: string;
  steps?: readonly Step[];
}) {
  const steps: readonly Step[] = custom ?? [
    ["Reading your report", "Gemini", FileSearch],
    ...(photo
      ? ([
          ["Checking your photo matches the problem", "Gemini vision", ScanEye],
        ] as const)
      : []),
    ["Placing the location on the map", "OpenStreetMap", MapPin],
    ["Looking for the same problem nearby", "PostGIS + Gemini", Copy],
    [
      "Finding the responsible department",
      "official directory read by Olostep",
      Landmark,
    ],
    ["Opening your case", "CivicResolve", FolderPlus],
  ];
  const [current, setCurrent] = useState(0);
  useEffect(() => {
    const timer = setInterval(
      () => setCurrent((c) => Math.min(c + 1, steps.length - 1)),
      1300,
    );
    return () => clearInterval(timer);
  }, [steps.length]);
  return (
    <div className="agent-working" role="status" aria-live="polite">
      <strong>{title}</strong>
      <ol>
        {steps.map(([label, tool, Icon], i) => {
          const state =
            i < current ? "done" : i === current ? "active" : "todo";
          return (
            <li key={label} data-state={state}>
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
    </div>
  );
}
