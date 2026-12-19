import {
  Construction,
  Droplets,
  Waves,
  Lightbulb,
  Trash2,
  Trees,
  Stethoscope,
  Ban,
  PawPrint,
  CircleEllipsis,
  type LucideIcon,
} from "lucide-react";
import type { Grievance } from "@/types/grievance";

export const categoryIcons: Record<Grievance["category"], LucideIcon> = {
  road: Construction,
  water: Droplets,
  drainage: Waves,
  light: Lightbulb,
  waste: Trash2,
  park: Trees,
  sanitation: Stethoscope,
  encroachment: Ban,
  animals: PawPrint,
  other: CircleEllipsis,
};
