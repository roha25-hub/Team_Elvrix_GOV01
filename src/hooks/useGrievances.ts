import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import type {
  Workspace,
  GrievanceService,
  CitizenAction,
  OfficerAction,
} from "@/types/grievance";
import { apiBase, httpService } from "@/services/http";
export const demo =
  import.meta.env.DEV && import.meta.env.VITE_USE_MOCKS !== "false";
const service: GrievanceService = demo
  ? {
      async decide(action) {
        return (await import("@/services/mock")).mockService.decide(action);
      },
      async submit(action) {
        return (await import("@/services/mock")).mockService.submit(action);
      },
      async list(...args) {
        return (await import("@/services/mock")).mockService.list(...args);
      },
    }
  : httpService(apiBase);
export function useGrievances(workspace: Workspace) {
  return useQuery({
    queryKey: ["grievances", workspace],
    queryFn: ({ signal }) => service.list(workspace, signal),
    retry: false,
    staleTime: 30000,
    // The citizen's live tracker refreshes itself every minute.
    ...(!demo && workspace === "citizen" ? { refetchInterval: 60000 } : {}),
    ...(!demo && workspace === "officer"
      ? { gcTime: 0, refetchOnMount: "always" as const }
      : {}),
  });
}

export function useCitizenAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (action: CitizenAction) => {
      if (!service.submit) throw new Error("Online submission is unavailable.");
      return service.submit(action);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["grievances"] }),
  });
}

export function useOfficerAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (action: OfficerAction) => {
      if (!service.decide)
        throw new Error("No authorized decision service is connected.");
      return service.decide(action);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["grievances"] }),
  });
}

export function useOperations() {
  return useQuery({
    queryKey: ["grievances", "operations"],
    queryFn: async ({ signal }) => {
      const records = await service.list("officer", signal);
      if (!demo) return records;
      const { demoOperations } = await import("@/services/demoOperations");
      return records.map(demoOperations);
    },
    retry: false,
    gcTime: 0,
  });
}
