"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { ApiError } from "@/infrastructure/http/api-error";
import { Badge, Button, ResponsiveModal } from "@/shared/components/ui";
import { changeTeamMember, fetchTeam, type Team, type TeamChange, type TeamMember } from "../services/team.service";

function teamError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Tu sesión terminó. Vuelve a iniciar sesión.";
    if (error.status === 403) return "Tu plan o tus permisos no permiten esta operación.";
    if (error.status === 404) return "Esta persona ya no pertenece a tu clínica.";
    if (error.status === 409) return error.message;
  }
  return "No se pudo completar la operación. Inténtalo nuevamente.";
}

function ChangeMemberDialog({ change, roles, onClose, onSaved }: {
  change: TeamChange;
  roles: Team["assignableRoles"];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { member, action } = change;
  const original = member.roles.filter((r) => !r.global).map((r) => r.id);
  const [selected, setSelected] = useState(original);
  const unchanged = selected.length === original.length && selected.every((id) => original.includes(id));
  const mutation = useMutation({
    mutationFn: () => changeTeamMember(change, selected),
    onSuccess: onSaved,
  });
  const title = { roles: "Cambiar roles", suspend: "Suspender acceso", reactivate: "Reactivar acceso" }[action];
  return (
    <ResponsiveModal
      open
      title={title}
      description={member.name}
      onClose={() => { if (!mutation.isPending) onClose(); }}
      maxWidth="max-w-lg"
      footer={
        <>
          <Button variant="outline" disabled={mutation.isPending} onClick={onClose}>Cancelar</Button>
          <Button
            variant={action === "suspend" ? "danger" : "primary"}
            disabled={mutation.isPending || (action === "roles" && unchanged)}
            loading={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {action === "roles" ? "Guardar roles" : title}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-foreground">
        {action === "roles" ? (
          <>
            <fieldset disabled={mutation.isPending} className="divide-y divide-border">
              <legend className="mb-2 font-medium">Roles de la clínica</legend>
              {roles.map((role) => (
                <label key={role.id} className="flex min-h-12 cursor-pointer items-center gap-3 py-2">
                  <input
                    className="size-5 shrink-0 accent-primary" type="checkbox"
                    checked={selected.includes(role.id)}
                    onChange={(e) => setSelected(e.target.checked ? [...selected, role.id] : selected.filter((id) => id !== role.id))}
                  />
                  <span className="break-all">{role.name}</span>
                </label>
              ))}
            </fieldset>
            {selected.length === 0 && <p>Esta persona quedará sin roles de la clínica.</p>}
            <p className="text-muted">Los roles globales se conservan. Si retiras un rol, la persona deberá volver a iniciar sesión.</p>
          </>
        ) : (
          <p>{action === "suspend"
            ? "Se cerrarán las sesiones de esta persona. Sus citas y datos se conservarán."
            : "Esta persona podrá volver a iniciar sesión con los roles que tiene asignados."}</p>
        )}
        {mutation.isError && <p role="alert" className="text-danger">{teamError(mutation.error)}</p>}
      </div>
    </ResponsiveModal>
  );
}

function MemberActions({ member, open, hasRoles }: {
  member: TeamMember;
  open: (change: TeamChange) => void;
  hasRoles: boolean;
}) {
  if (member.isSelf) return <span className="text-sm text-muted">Tu cuenta</span>;
  const canEdit = hasRoles && member.canChangeRoles;
  if (!canEdit && !member.canChangeStatus) return <span className="text-sm text-muted">Solo lectura</span>;
  const active = member.status === "ACTIVE";
  return (
    <div className="flex flex-wrap gap-2 md:justify-end">
      {canEdit && (
        <Button className="min-h-11" variant="outline" size="sm" aria-label={`Cambiar roles de ${member.name}`}
          onClick={() => open({ member, action: "roles" })}>Cambiar roles</Button>
      )}
      {member.canChangeStatus && (
        <Button className={`min-h-11 ${active ? "text-danger" : ""}`} size="sm" variant="outline"
          aria-label={`${active ? "Suspender" : "Reactivar"} a ${member.name}`}
          onClick={() => open({ member, action: active ? "suspend" : "reactivate" })}>
          {active ? "Suspender" : "Reactivar"}
        </Button>
      )}
    </div>
  );
}

export function ClinicTeam() {
  const { context } = useAuthenticatedSession();
  const client = useQueryClient();
  const queryKey = ["my-clinic", "team", context.organizationId, context.membershipId];
  const team = useQuery({ queryKey, queryFn: ({ signal }) => fetchTeam(signal), retry: false, gcTime: 0 });
  const [change, setChange] = useState<TeamChange | null>(null);
  const [notice, setNotice] = useState("");
  function open(next: TeamChange) {
    setNotice("");
    setChange(next);
  }
  if (team.isPending) return <p role="status" className="text-sm text-muted">Cargando equipo…</p>;
  if (team.isError) return (
    <div className="space-y-3 rounded-xl border border-border bg-surface p-5">
      <p role="alert">{teamError(team.error)}</p>
      <Button variant="outline" onClick={() => { void team.refetch(); }}>Reintentar</Button>
    </div>
  );
  const { members, assignableRoles } = team.data;
  const actions = (member: TeamMember) => <MemberActions member={member} open={open} hasRoles={assignableRoles.length > 0} />;
  const status = (member: TeamMember) => member.status === "ACTIVE"
    ? <Badge variant="success">Activo</Badge> : <Badge variant="suspended">Suspendido</Badge>;
  const roleNames = (member: TeamMember) => member.roles.map((r) => r.global ? `${r.name} (global)` : r.name).join(", ") || "Sin roles";

  return (
    <section className="space-y-3" aria-label="Equipo de la clínica">
      <h2 className="font-display text-lg font-semibold text-foreground">Equipo de la clínica</h2>
      {notice && <p role="status" className="text-sm text-foreground">{notice}</p>}
      {!members.length ? <p className="text-sm text-muted">No hay integrantes para mostrar.</p> : (
        <>
          <ul className="space-y-3 md:hidden">
            {members.map((member) => (
              <li key={member.userId} className="space-y-3 rounded-xl border border-border bg-surface p-4">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="min-w-0 font-semibold text-foreground [overflow-wrap:anywhere]">{member.name}</h3>
                  {status(member)}
                </div>
                <p className="text-sm text-muted [overflow-wrap:anywhere]">{roleNames(member)}</p>
                {actions(member)}
              </li>
            ))}
          </ul>
          <div className="hidden rounded-xl border border-border bg-surface md:block">
            <table className="w-full table-fixed text-left text-sm">
              <caption className="sr-only">Integrantes de la clínica, sus roles y estado</caption>
              <thead className="text-muted">
                <tr>
                  <th scope="col" className="p-4">Nombre</th>
                  <th scope="col" className="p-4">Roles</th>
                  <th scope="col" className="w-32 p-4">Estado</th>
                  <th scope="col" className="w-44 p-4 text-right xl:w-72">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {members.map((member) => (
                  <tr key={member.userId} className="border-t border-border">
                    <th scope="row" className="p-4 font-semibold [overflow-wrap:anywhere]">{member.name}</th>
                    <td className="p-4 text-muted [overflow-wrap:anywhere]">{roleNames(member)}</td>
                    <td className="p-4">{status(member)}</td>
                    <td className="p-4 text-right">{actions(member)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {change && (
        <ChangeMemberDialog
          change={change} roles={assignableRoles} onClose={() => setChange(null)}
          onSaved={async () => {
            await client.invalidateQueries({ queryKey });
            setNotice(`Se actualizó el acceso de ${change.member.name}.`);
            setChange(null);
          }}
        />
      )}
    </section>
  );
}
