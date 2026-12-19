import { grievance, type GrievanceService } from "@/types/grievance";
export class WorkspaceAccessError extends Error {
  constructor(status: 401 | 403) {
    super(
      status === 401
        ? "Sign in with an authorized account to access this workspace."
        : "Access denied. Your account does not have permission to view this workspace.",
    );
  }
}
export function httpService(base: string): GrievanceService {
  return {
    async list(workspace, signal) {
      const response = await fetch(
        base.replace(/\/$/, "") + "/grievances?workspace=" + workspace,
        { signal, headers: { Accept: "application/json" } },
      );
      if (response.status === 401 || response.status === 403)
        throw new WorkspaceAccessError(response.status);
      if (!response.ok)
        throw new Error("Request failed (" + response.status + ")");
      return grievance.array().parse(await response.json());
    },
  };
}
