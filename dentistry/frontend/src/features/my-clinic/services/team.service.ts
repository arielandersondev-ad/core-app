import { requestJson } from "@/infrastructure/http/request-json";

type Role = { id: string; name: string };

export type TeamMember = {
  userId: string;
  name: string;
  isSelf: boolean;
  status: "ACTIVE" | "SUSPENDED";
  canChangeStatus: boolean;
  canChangeRoles: boolean;
  roles: (Role & { global: boolean })[];
};

export type Team = { members: TeamMember[]; assignableRoles: Role[] };
export type TeamChange = { member: TeamMember; action: "roles" | "suspend" | "reactivate" };

const endpoint = "/api/dentistry/team";

export function fetchTeam(signal: AbortSignal) {
  return requestJson<Team>(endpoint, { signal });
}

export function changeTeamMember({ member, action }: TeamChange, roleIds: string[]) {
  const operation = action === "roles" ? "roles" : "status";
  return requestJson<{ changed: boolean }>(`${endpoint}/${member.userId}/${operation}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(action === "roles" ? { roleIds } : { action }),
  });
}
