'use client';

import { useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Button, Card, Icons, Input } from '@/shared/components/ui';
import { useUsers } from '@/features/user/hooks/use-users';

// El cambio real (política en backend, revocación de sesiones y auditoría) está
// planificado en docs/plan-cambio-contrasena.md (HAG-97). Hasta entonces esta
// pantalla no simula un éxito: informa y deja el envío deshabilitado.
export default function ChangePassword() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const userId = params.id;

  const { data: users = [], isLoading } = useUsers();
  const rawUser = useMemo(() => users.find((u) => u.id === userId), [users, userId]);

  const user = useMemo(() => {
    if (!rawUser) return null;
    return {
      id: rawUser.id,
      name: `${rawUser.firstName || ''} ${rawUser.lastName || ''}`.trim() || rawUser.email,
    };
  }, [rawUser]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <p className="text-sm font-mono text-muted-foreground">Cargando usuario...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <p className="text-muted-foreground">Usuario no encontrado</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-y-auto p-4 md:p-8 max-w-2xl mx-auto w-full gap-5">
      <p className="text-sm text-muted-foreground">
        Contraseña de acceso de <strong className="text-foreground">{user.name}</strong>.
      </p>

      <div
        role="status"
        className="p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-(--radius) flex gap-2.5"
      >
        <span className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5">{Icons.alertTriangle}</span>
        <div>
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">Disponible próximamente</p>
          <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
            El cambio de contraseña todavía no está conectado al servidor. Por ahora no se puede
            cambiar desde aquí y la contraseña actual sigue vigente.
          </p>
        </div>
      </div>

      <Card className="p-4 flex flex-col gap-4">
        <Input label="Contraseña actual" type="password" placeholder="Tu contraseña actual" disabled />
        <Input label="Nueva contraseña" type="password" placeholder="Mínimo 8 caracteres" disabled />
        <Input
          label="Confirmar nueva contraseña"
          type="password"
          placeholder="Repite la nueva contraseña"
          disabled
        />
      </Card>

      <div className="flex flex-col gap-2">
        <Button fullWidth size="lg" disabled>
          Actualizar contraseña
        </Button>
        <Button variant="ghost" fullWidth onClick={() => router.push(`/users/${userId}`)}>
          Volver al perfil
        </Button>
      </div>
    </div>
  );
}
