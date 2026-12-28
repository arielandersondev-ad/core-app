'use client';

import { Skeleton } from "@app/ui/skeleton";
import { useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Input, Button, Card, Icons } from '@/shared/components/ui';
import { useUser } from '@/features/user/hooks/use-users';
import { apiErrorMessage } from '@/infrastructure/http/api-error';

export default function ChangeEmail() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const userId = params.id;

  const { data: rawUser, isLoading, isError, error: userError, refetch } = useUser(userId);

  const user = useMemo(() => {
    if (!rawUser) return null;
    return {
      id: rawUser.id,
      name: `${rawUser.firstName || ''} ${rawUser.lastName || ''}`.trim() || rawUser.email,
      email: rawUser.email,
    };
  }, [rawUser]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <Skeleton layout="form" message="Cargando usuario..." />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8 gap-3">
        <p className="text-muted-foreground">{apiErrorMessage(userError, 'No se pudo cargar el usuario.')}</p>
        <Button variant="outline" onClick={() => refetch()}>Reintentar</Button>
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
        Cambio de correo electrónico de <strong className="text-foreground">{user.name}</strong>.
      </p>

      <div
        role="status"
        className="p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-(--radius) flex gap-2.5"
      >
        <span className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5">{Icons.alertTriangle}</span>
        <div>
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">Disponible próximamente</p>
          <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
            El cambio de correo todavía no está conectado al servidor. Por ahora no se puede cambiar
            desde aquí y el correo actual sigue vigente.
          </p>
        </div>
      </div>

      <Card className="p-4 flex flex-col gap-4">
        <div className="p-4 bg-muted rounded-(--radius) flex items-center gap-3">
          <span className="text-muted-foreground">{Icons.mail}</span>
          <div>
            <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Correo actual</p>
            <p className="text-sm font-semibold text-foreground mt-0.5">{user.email}</p>
          </div>
        </div>

        <Input
          label="Nuevo correo electrónico"
          type="email"
          placeholder="nuevo@empresa.com"
          disabled
        />
        <Input
          label="Confirmar nuevo correo"
          type="email"
          placeholder="Repite el correo"
          disabled
        />
      </Card>

      <div className="flex flex-col gap-2">
        <Button fullWidth size="lg" disabled>
          Enviar verificación
        </Button>
        <Button variant="ghost" fullWidth onClick={() => router.push(`/users/${userId}`)}>
          Volver al perfil
        </Button>
      </div>
    </div>
  );
}
