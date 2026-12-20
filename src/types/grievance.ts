import { execution, auditEvent } from "./operations";
import { z } from "zod";
const photo = z.string().regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/);
const event = z.object({
  date: z.iso.date(),
  actor: z.enum(["Citizen", "Agent", "Department", "Official"]),
  message: z.string().min(1),
});
export const grievance = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    description: z.string().optional(),
    photo: photo.optional(),
    dispute: z
      .object({ reason: z.string().trim().min(1), photo: photo.optional() })
      .optional(),
    history: z.array(event).optional(),
    /** Live case tracker built by the server from recorded steps (no AI). */
    tracker: z
      .object({
        stages: z.array(
          z.object({
            key: z.enum([
              "reported",
              "checked",
              "routed",
              "accepted",
              "work",
              "proof",
              "closed",
            ]),
            label: z.string(),
            state: z.enum(["done", "current", "todo", "problem"]),
            detail: z.string().nullable().optional(),
            at: z.iso.datetime({ offset: true }).nullable().optional(),
          }),
        ),
        current: z.string().nullable().optional(),
        holder: z
          .object({
            who: z.string(),
            waitingFor: z.string(),
            since: z.iso.datetime({ offset: true }),
          })
          .nullable()
          .optional(),
        work: z.array(
          z.object({
            item: z.string(),
            status: z.enum(["open", "submitted", "done"]),
          }),
        ),
        transfers: z.array(
          z.object({
            from: z.string(),
            to: z.string(),
            at: z.iso.datetime({ offset: true }),
          }),
        ),
        flags: z.array(
          z.object({
            kind: z.enum([
              "overdue",
              "sla_risk",
              "ping_pong",
              "reopened",
              "proof_rejected",
            ]),
            message: z.string(),
          }),
        ),
        dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
        updatedAt: z.iso.datetime({ offset: true }),
      })
      .optional(),
    historyIntegrity: z
      .object({
        ok: z.boolean(),
        entries: z.number(),
        head: z.string().nullable().optional(),
      })
      .optional(),
    priority: z.enum(["High", "Medium", "Low"]).optional(),
    assignee: z.string().nullable().optional(),
    reportedAt: z.iso.datetime({ offset: true }).optional(),
    resolution: z
      .object({
        location: z.string().min(1),
        submittedAt: z.iso.datetime({ offset: true }),
        photo: photo.optional(),
      })
      .optional(),
    agent: z
      .object({
        state: z.enum(["Completed", "Uncertain", "Failed", "Pending"]),
        summary: z.string(),
        recommendation: z.string().optional(),
      })
      .optional(),
    reopeningRequested: z.boolean().optional(),
    coordinates: z
      .tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])
      .optional(),
    execution: execution.optional(),
    /** Response deadline; overdue cases are escalated automatically. */
    dueAt: z.iso.datetime({ offset: true }).optional(),
    overdue: z.boolean().optional(),
    escalation: z.number().int().min(0).max(3).optional(),
    /** Department phone, or the city helpline. */
    contact: z.string().optional(),
    /** Official web page the department was read from with Olostep. */
    departmentSource: z
      .object({
        url: z.string(),
        site: z.string(),
        readAt: z.iso.datetime({ offset: true }).nullable().optional(),
      })
      .optional(),
    /** The agent's check: does the citizen's photo show the reported problem? */
    photoCheck: z
      .object({
        status: z.enum(["matches", "mismatch", "unclear"]),
        note: z.string().nullable().optional(),
      })
      .optional(),
    auditEvents: z.array(auditEvent).optional(),
    location: z.string().min(1),
    category: z.enum([
      "road",
      "highway",
      "water",
      "drainage",
      "light",
      "electricity",
      "traffic",
      "waste",
      "park",
      "sanitation",
      "health",
      "encroachment",
      "animals",
      "other",
    ]),
    department: z.string().min(1),
    confirmed: z.boolean(),
    status: z.enum([
      "In progress",
      "Under review",
      "Awaiting approval",
      "Closed",
      "Reopened",
    ]),
    updated: z.iso.date(),
    outstanding: z.array(z.string()),
    evidence: z.string().nullable(),
    approvedBy: z.string().nullable(),
  })
  .refine(
    (g) =>
      g.status !== "Closed" ||
      (g.confirmed &&
        g.evidence?.trim() &&
        g.approvedBy?.trim() &&
        !g.outstanding.length),
    "Incomplete closure record",
  );
export type Grievance = z.infer<typeof grievance>;
export type Workspace = "citizen" | "officer";
export type CitizenAction =
  | {
      type: "report";
      input: Pick<Grievance, "title" | "location" | "category" | "photo"> & {
        description: string;
        /** AI Snap: exact coordinates and the server-signed photo facts. */
        lat?: number;
        lng?: number;
        snapToken?: string;
        /** The citizen's phone position: typed place names are searched near it. */
        nearLat?: number;
        nearLng?: number;
      };
    }
  | { type: "dispute"; id: string; input: NonNullable<Grievance["dispute"]> }
  | { type: "simulate"; id: string };
export type OfficerAction = {
  id: string;
  revision: number;
  type:
    | "claim"
    | "accept"
    | "transfer"
    | "request"
    | "propose"
    | "approve"
    | "reject"
    | "review"
    | "recommend";
  note: string;
  department?: string;
  photo?: string;
  verified?: boolean;
  /** Officer's phone GPS when submitting a resolution. */
  latitude?: number;
  longitude?: number;
};
export interface GrievanceService {
  decide?(action: OfficerAction): Promise<Grievance>;
  submit?(action: CitizenAction): Promise<Grievance>;
  list(workspace: Workspace, signal?: AbortSignal): Promise<Grievance[]>;
}
