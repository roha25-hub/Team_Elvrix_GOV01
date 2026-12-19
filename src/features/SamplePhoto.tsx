import { demo } from "@/hooks/useGrievances";
import lights from "@/assets/demo-lights.webp";
import type { Grievance } from "@/types/grievance";
export function hasSamplePhoto(g: Grievance, after: boolean) {
  return (
    demo &&
    g.id === "CR-1036" &&
    (after
      ? !g.resolution?.photo &&
        g.resolution?.submittedAt === "2026-12-16T19:45:00+05:30"
      : !g.photo)
  );
}
export function SamplePhoto({ after }: { after: boolean }) {
  return (
    <div className="ops-example">
      <img
        src={lights}
        alt={after ? "Illustrative lit pathway" : "Illustrative dark pathway"}
        style={{ transform: after ? "translateX(-50%)" : "none" }}
      />
    </div>
  );
}
