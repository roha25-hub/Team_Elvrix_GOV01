import type { Grievance } from "@/types/grievance";
/** [label, typical department]. Same keys as the backend's app/core/categories.py. */
export const categories: Record<Grievance["category"], [string, string]> = {
  road: ["Roads & footpaths", "Roads & Transport"],
  highway: ["Highways", "Highways (NHAI / State PWD)"],
  water: ["Water supply", "Water Supply"],
  drainage: ["Drainage & sewage", "Drainage & Sewerage"],
  light: ["Street lights", "Electrical Services"],
  electricity: ["Power supply", "Power Supply (MSEDCL)"],
  traffic: ["Traffic & signals", "Traffic Police"],
  waste: ["Garbage & waste", "Solid Waste Management"],
  park: ["Parks & trees", "Parks & Gardens"],
  sanitation: ["Sanitation & toilets", "Health Department"],
  health: ["Public health", "Health Department"],
  encroachment: ["Encroachment", "Encroachment Removal"],
  animals: ["Stray animals", "Veterinary Services"],
  other: ["Other civic issue", "General Administration"],
};
/** Short help shown under the category picker. */
export const categoryHelp: Record<Grievance["category"], string> = {
  road: "Potholes, damaged city roads or footpaths, road cave-ins",
  highway: "Potholes or damage on a national/state highway or expressway, missing highway signs",
  water: "No water, low pressure, leaking pipes, dirty tap water",
  drainage: "Blocked drains, sewage overflow, open manholes, waterlogging",
  light: "Street lights not working, damaged street-light poles",
  electricity: "Power cuts, low voltage, sparking transformers, hanging power lines",
  traffic: "Broken traffic signals, missing road signs, dangerous junctions",
  waste: "Garbage not collected, overflowing bins, illegal dumping",
  park: "Parks and gardens, fallen or dangerous trees",
  sanitation: "Dirty or broken public toilets, unclean public places",
  health: "Mosquito breeding, disease outbreaks, dead animals, unsafe food stalls",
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
