import type { Grievance } from "@/types/grievance";
/** [label, typical department]. Same keys as the backend's app/core/categories.py. */
export const categories: Record<Grievance["category"], [string, string]> = {
  road: ["Roads & footpaths", "Roads & Transport"],
  water: ["Water supply", "Water Supply"],
  drainage: ["Drainage & sewage", "Drainage & Sewerage"],
  light: ["Street lights", "Electrical Services"],
  waste: ["Garbage & waste", "Solid Waste Management"],
  park: ["Parks & trees", "Parks & Gardens"],
  sanitation: ["Public health & toilets", "Health Department"],
  encroachment: ["Encroachment", "Encroachment Removal"],
  animals: ["Stray animals", "Veterinary Services"],
  other: ["Other civic issue", "General Administration"],
};
/** Short help shown under the category picker. */
export const categoryHelp: Record<Grievance["category"], string> = {
  road: "Potholes, damaged roads or footpaths, road cave-ins",
  water: "No water, low pressure, leaking pipes, dirty tap water",
  drainage: "Blocked drains, sewage overflow, open manholes, waterlogging",
  light: "Street lights not working, damaged poles, exposed wires",
  waste: "Garbage not collected, overflowing bins, illegal dumping",
  park: "Parks and gardens, fallen or dangerous trees",
  sanitation: "Public toilets, mosquito breeding, dead animals",
  encroachment: "Footpath encroachment, illegal hoardings or construction",
  animals: "Stray dogs, stray cattle on roads, animal bites",
  other: "Any other problem the municipality handles",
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
