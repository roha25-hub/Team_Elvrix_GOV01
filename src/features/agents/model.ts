import type { Grievance } from "@/types/grievance";
import { formatDate } from "@/utils/categories";
export function displayTime(at?: string) {
  return !at
    ? "Time unavailable"
    : at.length === 10
      ? formatDate(at)
      : new Date(at).toLocaleString("en-GB", {
          dateStyle: "medium",
          timeStyle: "short",
        });
}
export function coordinates(g: Grievance): [number, number] | undefined {
  if (g.coordinates) return g.coordinates;
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(
    g.location,
  );
  if (!match) return;
  const lat = Number(match[1]),
    lng = Number(match[2]);
  if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return [lat, lng];
}
export const totals = (cases: Grievance[]) => ({
  approvals: cases.filter((g) => g.status === "Awaiting approval").length,
  unconfirmed: cases.filter((g) => !g.confirmed).length,
  tasks: cases.reduce((n, g) => n + g.outstanding.length, 0),
  closed: cases.filter((g) => g.status === "Closed").length,
});
export function counts(values: string[]) {
  const map = new Map<string, number>();
  for (const v of values) map.set(v, (map.get(v) ?? 0) + 1);
  return [...map].sort((a, b) => b[1] - a[1]);
}
