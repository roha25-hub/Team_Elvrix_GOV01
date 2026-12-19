import type { Grievance } from "@/types/grievance";
export const categories: Record<Grievance["category"], [string, string]> = {
  road: ["Road damage", "Roads & Transport"],
  water: ["Water supply", "Water Supply"],
  light: ["Street lighting", "Electrical Services"],
  waste: ["Waste collection", "Solid Waste Management"],
  park: ["Parks and gardens", "Parks & Gardens"],
};
export const canDispute = (g: Grievance) =>
  g.status === "Closed" || g.status === "Awaiting approval";
export function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}
