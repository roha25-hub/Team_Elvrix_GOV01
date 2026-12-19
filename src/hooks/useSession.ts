import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { authApi, type SessionUser } from "@/services/http";
import { demo } from "@/hooks/useGrievances";

export type Role = SessionUser["role"];
const rank: Record<Role, number> = {
  citizen: 0,
  officer: 1,
  approver: 2,
  admin: 3,
};
export const atLeast = (user: SessionUser | null | undefined, role: Role) =>
  !!user && rank[user.role] >= rank[role];

/** Where each role lands after signing in. */
export function homeFor(user: SessionUser) {
  if (user.role === "admin") return "/admin";
  if (user.role === "citizen") return "/citizen";
  return "/officer";
}

export const roleLabel: Record<Role, string> = {
  citizen: "Citizen",
  officer: "Department officer",
  approver: "Approving official",
  admin: "Administrator",
};

/** The signed-in user (null when signed out). Demo mode has no accounts. */
export function useSession() {
  return useQuery({
    queryKey: ["session"],
    queryFn: ({ signal }) => authApi.me(signal),
    enabled: !demo,
    staleTime: 60_000,
    retry: false,
  });
}

export function useLogout() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: authApi.logout,
    onSettled: () => {
      client.setQueryData(["session"], null);
      client.removeQueries({ queryKey: ["grievances"] });
    },
  });
}
