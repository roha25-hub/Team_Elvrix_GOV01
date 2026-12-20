import {
  grievance,
  type CitizenAction,
  type Grievance,
  type GrievanceService,
  type OfficerAction,
} from "@/types/grievance";
import { z } from "zod";

export class WorkspaceAccessError extends Error {
  constructor(status: 401 | 403) {
    super(
      status === 401
        ? "Sign in with an authorized account to access this workspace."
        : "Access denied. Your account does not have permission to view this workspace.",
    );
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export const apiBase = (import.meta.env.VITE_API_BASE_URL || "/api/v1").replace(
  /\/$/,
  "",
);

/** The session cookie is HttpOnly and same-origin (Vite proxy / host rewrite). */
const init: RequestInit = { credentials: "same-origin" };

async function failure(response: Response): Promise<ApiError> {
  let message = "Request failed (" + response.status + ")";
  try {
    const body = await response.json();
    if (typeof body?.detail === "string") message = body.detail;
    else if (Array.isArray(body?.detail) && body.detail[0]?.msg)
      message = "Check the form: " + body.detail[0].msg;
  } catch {
    /* Not JSON: keep the generic message. */
  }
  return new ApiError(message, response.status);
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(apiBase + path, {
    ...init,
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw await failure(response);
  return (await response.json()) as T;
}

async function patch<T>(path: string, body: unknown): Promise<T> {
  return post<T>(apiBase, path, body, "PATCH");
}

async function post<T>(
  base: string,
  path: string,
  body: unknown,
  method: "POST" | "PATCH" = "POST",
): Promise<T> {
  const response = await fetch(base + path, {
    ...init,
    method,
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  if (!response.ok) throw await failure(response);
  return (await response.json()) as T;
}

export const snapDraft = z.object({
  category: z.string(),
  categoryLabel: z.string(),
  title: z.string(),
  description: z.string(),
  photoShows: z.string(),
  location: z.string(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  locationSource: z.enum(["photo", "device", "none"]),
  takenAt: z.string().nullable(),
  warnings: z.array(z.string()),
  photo: z.string(),
  token: z.string(),
});
export type SnapDraft = z.infer<typeof snapDraft>;

/** AI Snap: sends the ORIGINAL photo (camera time + GPS intact); nothing is saved yet. */
export async function analyseSnap(
  photo: Blob,
  device?: [number, number],
): Promise<SnapDraft> {
  const query = device
    ? "?lat=" + device[0].toFixed(6) + "&lng=" + device[1].toFixed(6)
    : "";
  const response = await fetch(apiBase + "/reports/snap" + query, {
    ...init,
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": photo.type || "image/jpeg",
    },
    body: photo,
  });
  if (!response.ok) throw await failure(response);
  return snapDraft.parse(await response.json());
}

const photoChecked = z.object({
  photo: z.string(),
  token: z.string(),
  takenAt: z.string().nullable(),
});
export type PhotoChecked = z.infer<typeof photoChecked>;

/** Report form: the photo authenticity gate (AI labels, cropping, size). Nothing is saved. */
export async function checkPhoto(photo: Blob): Promise<PhotoChecked> {
  const response = await fetch(apiBase + "/reports/photo-check", {
    ...init,
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": photo.type || "image/jpeg",
    },
    body: photo,
  });
  if (!response.ok) throw await failure(response);
  return photoChecked.parse(await response.json());
}

export function httpService(base: string): Required<GrievanceService> {
  const root = base.replace(/\/$/, "");
  return {
    async list(workspace, signal) {
      const response = await fetch(
        root + "/grievances?workspace=" + workspace,
        {
          ...init,
          signal,
          headers: { Accept: "application/json" },
        },
      );
      if (response.status === 401 || response.status === 403)
        throw new WorkspaceAccessError(response.status);
      if (!response.ok) throw await failure(response);
      return grievance.array().parse(await response.json());
    },
    async submit(action: CitizenAction): Promise<Grievance> {
      if (action.type === "report")
        return grievance.parse(await post(root, "/reports", action.input));
      if (action.type === "dispute")
        return grievance.parse(
          await post(
            root,
            "/cases/" + encodeURIComponent(action.id) + "/dispute",
            action.input,
          ),
        );
      throw new ApiError("Simulation is only available in demo mode.", 400);
    },
    async decide(action: OfficerAction): Promise<Grievance> {
      return grievance.parse(
        await post(
          root,
          "/cases/" + encodeURIComponent(action.id) + "/actions",
          action,
        ),
      );
    },
  };
}

/* ------------------------------------------------------------------ auth */

export const sessionUser = z.object({
  id: z.string(),
  name: z.string().nullable(),
  phone: z.string(),
  aadhaar: z.string().nullable(),
  role: z.enum(["citizen", "officer", "approver", "admin"]),
  department: z.string().nullable(),
  email: z.string().nullable().optional(),
});
export type SessionUser = z.infer<typeof sessionUser>;

const challenge = z.object({
  challengeId: z.string(),
  phone: z.string(),
  expiresInSeconds: z.number(),
  /** Where the code was sent: the account's email (masked) or phone. */
  channel: z.enum(["email", "sms"]).optional(),
  sentTo: z.string().optional(),
  devCode: z.string().optional(),
  devNote: z.string().optional(),
});
export type OtpChallenge = z.infer<typeof challenge>;

export type OtpRequest =
  | { purpose: "login"; phone: string }
  | {
      purpose: "register";
      phone: string;
      name: string;
      aadhaar: string;
      email: string;
      consent: boolean;
    };

export const authApi = {
  async me(signal?: AbortSignal): Promise<SessionUser | null> {
    const response = await fetch(apiBase + "/auth/me", {
      ...init,
      signal,
      headers: { Accept: "application/json" },
    });
    if (response.status === 401) return null;
    if (!response.ok) throw await failure(response);
    const { user } = (await response.json()) as { user: unknown };
    return user == null ? null : sessionUser.parse(user);
  },
  async requestOtp(input: OtpRequest): Promise<OtpChallenge> {
    return challenge.parse(await post(apiBase, "/auth/otp/request", input));
  },
  async verifyOtp(challengeId: string, code: string): Promise<SessionUser> {
    const body = await post<{ user: unknown }>(apiBase, "/auth/otp/verify", {
      challengeId,
      code,
    });
    return sessionUser.parse(body.user);
  },
  async logout(): Promise<void> {
    await post(apiBase, "/auth/logout", {});
  },
  async departments(caseId: string): Promise<string[]> {
    const response = await fetch(
      apiBase + "/departments?case=" + encodeURIComponent(caseId),
      { ...init, headers: { Accept: "application/json" } },
    );
    if (!response.ok) throw await failure(response);
    return z
      .array(z.object({ name: z.string() }))
      .parse(await response.json())
      .map((d) => d.name);
  },
};

/* ------------------------------------------------------------------ notifications */

const notificationList = z.object({
  unread: z.number(),
  items: z.array(
    z.object({
      id: z.number(),
      title: z.string(),
      body: z.string(),
      caseId: z.string().nullable(),
      at: z.string(),
      read: z.boolean(),
    }),
  ),
});
export type NotificationList = z.infer<typeof notificationList>;

export const notificationsApi = {
  async list(signal?: AbortSignal): Promise<NotificationList> {
    return notificationList.parse(await get("/notifications", signal));
  },
  async read(ids?: number[]): Promise<void> {
    await post(apiBase, "/notifications/read", ids ? { ids } : {});
  },
};

/* ------------------------------------------------------------------ account (DPDP Act) */

export const accountApi = {
  async export(): Promise<unknown> {
    return get("/account/export");
  },
  async remove(): Promise<void> {
    await post(apiBase, "/account/delete", { confirm: "DELETE" });
  },
};

/* ------------------------------------------------------------------ admin console */

const category = grievance.shape.category;
const city = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  state: z.string(),
  website: z.string().nullable(),
  status: z.enum(["pending", "running", "ready", "failed", "manual"]),
  error: z.string().nullable(),
  importedAt: z.string().nullable(),
  credits: z.number().nullable(),
  helpline: z.string().nullable(),
  grievanceUrl: z.string().nullable(),
  zones: z.array(z.object({ name: z.string(), url: z.string() })),
  departments: z.number(),
  openCases: z.number(),
  unrouted: z.number(),
  stage: z
    .enum(["website", "map", "read", "match", "contacts", "save"])
    .nullable(),
  log: z.array(
    z.object({
      stage: z.string().nullable(),
      message: z.string(),
      at: z.string(),
    }),
  ),
});
const overview = z.object({
  totals: z.object({
    open_cases: z.number(),
    overdue: z.number(),
    awaiting_approval: z.number(),
    citizens: z.number(),
    staff: z.number(),
    ai_calls_today: z.number(),
    olostep_credits: z.number(),
    aiDailyLimit: z.number(),
  }),
  cities: z.array(city),
});
const department = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  categories: z.array(category),
  responsibilities: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  slaHours: z.number().nullable(),
  source: z.string().nullable(),
  origin: z.enum(["olostep", "manual"]),
  active: z.boolean(),
  staff: z.number(),
  openCases: z.number(),
});
const staffMember = z.object({
  id: z.string(),
  name: z.string().nullable(),
  phone: z.string().nullable(),
  role: z.enum(["officer", "approver", "admin"]),
  active: z.boolean(),
  departmentId: z.string().nullable(),
  department: z.string().nullable(),
  city: z.string().nullable(),
  email: z.string().nullable().optional(),
  lastLogin: z.string().nullable(),
});
export type City = z.infer<typeof city>;
export type Department = z.infer<typeof department>;
export type StaffMember = z.infer<typeof staffMember>;
export type Overview = z.infer<typeof overview>;
export type StaffRole = StaffMember["role"];

const watchdogFinding = z.object({
  id: z.number(),
  kind: z.enum(["sla_risk", "overdue", "ping_pong"]),
  detail: z.string(),
  brief: z
    .object({
      headline: z.string(),
      situation: z.string(),
      blockers: z.string(),
      action: z.string(),
      urgency: z.enum(["high", "medium", "low"]),
      notices: z.array(
        z.object({ type: z.string(), summary: z.string(), source: z.string() }),
      ),
      noticesChecked: z.boolean(),
    })
    .nullable(),
  at: z.string(),
  ref: z.string(),
  title: z.string(),
  status: z.string(),
  department: z.string().nullable(),
  recommended: z.string().nullable(),
  recommendedSource: z.string().nullable(),
});
const watchdogOverview = z.object({
  everyMinutes: z.number(),
  runs: z.array(
    z.object({
      id: z.string(),
      startedAt: z.string(),
      finishedAt: z.string().nullable(),
      trigger: z.enum(["scheduled", "manual"]),
      by: z.string().nullable(),
      scanned: z.number(),
      flagged: z.number(),
      briefs: z.number(),
      credits: z.number(),
    }),
  ),
  findings: z.array(watchdogFinding),
});
const watchdogRun = watchdogOverview.extend({
  result: z.object({
    scanned: z.number(),
    newFindings: z.number(),
    briefs: z.number(),
    credits: z.number(),
    citiesChecked: z.array(z.string()),
  }),
});
export type WatchdogOverview = z.infer<typeof watchdogOverview>;
export type WatchdogFinding = z.infer<typeof watchdogFinding>;
export type WatchdogRun = z.infer<typeof watchdogRun>;

const resolveResult = z.object({
  result: z.object({
    ref: z.string(),
    report: z.string(),
    photoShows: z.string(),
    covered: z.array(z.string()),
    samePlace: z.string(),
    locationSource: z.string(),
  }),
});
export type ResolveResult = z.infer<typeof resolveResult>["result"];

/** Officer "Snap the fix": the ORIGINAL repair photo; the agent writes and submits the report. */
export async function resolveWithPhoto(
  ref: string,
  photo: Blob,
  device?: [number, number],
): Promise<ResolveResult> {
  const query = device
    ? "?lat=" + device[0].toFixed(6) + "&lng=" + device[1].toFixed(6)
    : "";
  const response = await fetch(
    apiBase + "/cases/" + encodeURIComponent(ref) + "/resolve-snap" + query,
    {
      ...init,
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": photo.type || "image/jpeg",
      },
      body: photo,
    },
  );
  if (!response.ok) throw await failure(response);
  return resolveResult.parse(await response.json()).result;
}

export const watchdogApi = {
  async status(signal?: AbortSignal): Promise<WatchdogOverview> {
    return watchdogOverview.parse(await get("/watchdog", signal));
  },
  async run(): Promise<WatchdogRun> {
    return watchdogRun.parse(await post(apiBase, "/watchdog/run", {}));
  },
};

const integrity = z.object({
  ok: z.boolean(),
  cases: z.object({
    checked: z.number(),
    entries: z.number(),
    broken: z.array(z.string()),
  }),
  audit: z.object({ ok: z.boolean(), entries: z.number() }),
});
export const integrityApi = {
  async check(signal?: AbortSignal) {
    return integrity.parse(await get("/integrity", signal));
  },
};

export const adminApi = {
  async overview(signal?: AbortSignal): Promise<Overview> {
    return overview.parse(await get("/admin/overview", signal));
  },
  async addCity(input: { city: string; state: string; website?: string }) {
    return post(apiBase, "/admin/cities", input);
  },
  async reimport(id: string) {
    return post(
      apiBase,
      "/admin/cities/" + encodeURIComponent(id) + "/import",
      {},
    );
  },
  async departments(
    cityId: string,
    signal?: AbortSignal,
  ): Promise<Department[]> {
    return z
      .array(department)
      .parse(
        await get(
          "/admin/cities/" + encodeURIComponent(cityId) + "/departments",
          signal,
        ),
      );
  },
  async addDepartment(input: {
    jurisdictionId: string;
    name: string;
    categories: Grievance["category"][];
    slaHours?: number;
  }) {
    return post(apiBase, "/admin/departments", input);
  },
  async updateDepartment(
    id: string,
    changes: Partial<{
      categories: Grievance["category"][];
      slaHours: number;
      phone: string;
      email: string;
      active: boolean;
    }>,
  ) {
    return patch("/admin/departments/" + encodeURIComponent(id), changes);
  },
  async staff(signal?: AbortSignal): Promise<StaffMember[]> {
    return z.array(staffMember).parse(await get("/admin/staff", signal));
  },
  async addStaff(input: {
    name: string;
    phone: string;
    role: StaffRole;
    email?: string;
    departmentId?: string;
  }) {
    return post(apiBase, "/admin/staff", input);
  },
  async updateStaff(
    id: string,
    changes: Partial<{
      role: StaffRole;
      email: string;
      departmentId: string;
      active: boolean;
    }>,
  ) {
    return patch("/admin/staff/" + encodeURIComponent(id), changes);
  },
};
