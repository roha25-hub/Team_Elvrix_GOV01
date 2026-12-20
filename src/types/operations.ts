import { z } from "zod";
export const stages = [
  "intake",
  "classification",
  "duplicate",
  "routing",
  "ownership",
  "evidence",
  "approval",
  "watchdog",
] as const;
export const labels: Record<Stage, string> = {
  intake: "Grievance intake",
  classification: "Classification",
  duplicate: "Duplicate review",
  routing: "Department routing",
  ownership: "Ownership confirmation",
  evidence: "Evidence verification",
  approval: "Human approval",
  watchdog: "Watchdog check",
};
export type Stage = (typeof stages)[number];
const state = z.enum([
  "Completed",
  "Pending",
  "Uncertain",
  "Failed",
  "Running",
  "Blocked",
]);
const when = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);
const stepEvent = z.object({
  step: z.enum(stages),
  at: when.optional(),
  state,
  summary: z.string().min(1),
  tool: z.string().optional(),
  evidence: z.string().optional(),
  retry: z.string().optional(),
});
export type StepEvent = z.infer<typeof stepEvent>;
export const execution = z.object({
  state,
  activeStep: z.enum(stages).nullable(),
  events: z.array(stepEvent),
});
export const auditEvent = z.object({
  at: when,
  kind: z.enum([
    "Authorization denied",
    "Invalid input",
    "Transition rejected",
    "Execution failed",
  ]),
  summary: z.string().min(1),
});
