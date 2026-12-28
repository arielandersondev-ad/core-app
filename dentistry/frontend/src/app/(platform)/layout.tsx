import { NotificationProvider } from "@app/ui/notifications";
import type { ReactNode } from "react";
import { AppShell } from "@/shared/components/layout/app-shell";
import { redirect } from "next/navigation";
import { getAccessToken } from "@/infrastructure/auth/server-session";
import { SessionUnavailable } from "@/infrastructure/auth/session-unavailable";
import { getCurrentSession } from "@/infrastructure/auth/current-session";
import { QueryProvider } from "@/infrastructure/query/query-provider";
import { AuthenticatedSessionProvider } from "@/infrastructure/auth/authenticated-session";
import { GlobalModalHost } from "@/features/global-modals/global-modal-host";
import { CommandPaletteProvider } from "@/features/command-palette/components/command-palette-provider";

export default async function PlatformLayout({ children }: { children: ReactNode }) {
  const token = await getAccessToken();
  if (!token) redirect("/login");
  const session = await getCurrentSession(token).catch(() => undefined);
  if (session === undefined) return <SessionUnavailable />;
  if (session === null) redirect("/login");
  // La sucursal activa forma parte del alcance: al cambiarla se descarta toda la caché de consultas.
  const sessionScope = `${session.user.id}:${session.context.organizationId}:${session.context.membershipId}:${session.context.branchIds[0] ?? "none"}`;
  return (
    <AuthenticatedSessionProvider session={session}>
      <QueryProvider key={sessionScope}>
        <NotificationProvider>
          {/* Altas de cita y paciente abribles con datos desde cualquier pantalla; la paleta (Ctrl+K) las usa. */}
          <GlobalModalHost>
            <CommandPaletteProvider><AppShell>{children}</AppShell></CommandPaletteProvider>
          </GlobalModalHost>
        </NotificationProvider>
      </QueryProvider>
    </AuthenticatedSessionProvider>
  );
}
