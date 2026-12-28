"use client";

import { Icon } from "@app/ui/icons";
import { AnthillSettings } from "@app/ui/anthill";
import { PageContainer, PageHeader } from "@/shared/components/layout";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { activeBranchLabel, organizationDisplayName } from "@/shared/session/display-names";
import { ChangePasswordForm } from "@/features/my-profile/components/change-password-form";
import { GoogleCalendarCard } from "@/features/my-profile/components/google-calendar-card";

/** "Mi perfil" (HAG-123): datos de la cuenta de solo lectura y cambio de contraseña. */
export function MyProfilePage({ calendarResult }: { calendarResult?: string }) {
  const session = useAuthenticatedSession();
  const name = [session.user.firstName, session.user.lastName].map((part) => part?.trim()).filter(Boolean).join(" ");
  const details = [
    { label: "Nombre", value: name || "—" },
    { label: "Organización", value: organizationDisplayName(session) },
    { label: "Sucursal activa", value: activeBranchLabel(session) ?? "—" },
  ];

  return (
    <PageContainer>
      <PageHeader title="Mi perfil" description="Datos de tu cuenta y seguridad de acceso." />
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="account-heading" className="ui-surface p-4 sm:p-6">
          <h2 id="account-heading" className="mb-4 workspace-heading"><Icon name="user" /> Tu cuenta</h2>
          <dl className="grid gap-3">
            {details.map(({ label, value }) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-muted">{label}</dt>
                <dd className="truncate text-sm text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section aria-labelledby="password-heading" className="ui-surface p-4 sm:p-6">
          <h2 id="password-heading" className="mb-1 workspace-heading"><Icon name="key" /> Cambiar contraseña</h2>
          <p className="mb-4 text-xs text-muted">Al cambiarla se cierran tus otras sesiones abiertas.</p>
          <ChangePasswordForm />
        </section>
        <GoogleCalendarCard
          result={calendarResult}
          membershipId={session.context.membershipId}
          organizationId={session.context.organizationId}
        />
        <div className="ui-surface p-4 sm:p-6"><AnthillSettings /></div>
      </div>
    </PageContainer>
  );
}
