'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { isAxiosError } from 'axios';
import { Button, Card, Icons, Input } from '@/shared/components/ui';
import { useResetUserPassword, useUser } from '@/features/user/hooks/use-users';
import {
  CLIENT_PASSWORD_RULES,
  PASSWORD_RULE_LABELS,
  passwordPolicyMessage,
  passwordPolicyViolations,
} from '@/features/user/chemas/password-policy';
import { TOO_MANY_REQUESTS_MESSAGE } from '@/infrastructure/http/rate-limit';

type ResetPasswordProps = {
  /** Usuario de la sesión; null si no se pudo leer. */
  currentUserId: string | null;
  /** La sesión tiene `users:password:reset` (ayuda visual: el backend decide). */
  canResetPassword: boolean;
};

const ERROR_MESSAGES: Record<string, string> = {
  PASSWORD_RESET_SELF: 'No puedes restablecer tu propia contraseña desde aquí.',
  PASSWORD_RESET_FORBIDDEN:
    'Para restablecer la contraseña de un administrador de Core necesitas además permiso para editar roles.',
  USER_NOT_FOUND: 'El usuario ya no existe o fue eliminado.',
};

function resetErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const data = error.response?.data as { code?: unknown; rules?: unknown } | undefined;
    if (data?.code === 'PASSWORD_POLICY') return passwordPolicyMessage(data.rules);
    if (typeof data?.code === 'string' && ERROR_MESSAGES[data.code]) return ERROR_MESSAGES[data.code];
    const status = error.response?.status;
    if (status === 403) return 'No tienes permiso para restablecer contraseñas.';
    if (status === 404) return ERROR_MESSAGES.USER_NOT_FOUND;
    if (status === 401) return 'Tu sesión expiró. Vuelve a iniciar sesión.';
    if (status === 429) return TOO_MANY_REQUESTS_MESSAGE;
  }
  return 'No se pudo restablecer la contraseña. Inténtalo de nuevo.';
}

function Notice({ tone, title, children }: { tone: 'amber' | 'emerald'; title: string; children: React.ReactNode }) {
  const styles =
    tone === 'amber'
      ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
      : 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200';
  return (
    <div role="status" className={`p-3 border rounded-(--radius) flex gap-2.5 ${styles}`}>
      <span className="shrink-0 mt-0.5">{tone === 'amber' ? Icons.alertTriangle : Icons.check}</span>
      <div>
        <p className="text-sm font-semibold">{title}</p>
        <div className="text-[11px] mt-0.5 opacity-90">{children}</div>
      </div>
    </div>
  );
}

/**
 * Restablecer la contraseña de otra persona desde Core (HAG-122). No pide la actual: es la
 * vía de recuperación cuando alguien la olvida. Cierra todas las sesiones del afectado.
 */
export default function ResetPassword({ currentUserId, canResetPassword }: ResetPasswordProps) {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const userId = params.id;

  const { data: rawUser, isLoading, isError, refetch } = useUser(userId);
  const mutation = useResetUserPassword();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const violations = useMemo(
    () => passwordPolicyViolations(newPassword, rawUser?.email),
    [newPassword, rawUser?.email],
  );
  const mismatch = confirmPassword.length > 0 && confirmPassword !== newPassword;
  const canSubmit =
    newPassword.length > 0 && violations.length === 0 && confirmPassword === newPassword && confirmed;

  const backToProfile = (
    <Button variant="ghost" fullWidth onClick={() => router.push(`/users/${userId}`)}>
      Volver al perfil
    </Button>
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <p className="text-sm font-mono text-muted-foreground">Cargando usuario...</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8 gap-3">
        <p className="text-muted-foreground">No se pudo cargar el usuario.</p>
        <Button variant="outline" onClick={() => refetch()}>Reintentar</Button>
      </div>
    );
  }

  if (!rawUser) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <p className="text-muted-foreground">Usuario no encontrado</p>
      </div>
    );
  }

  const name = `${rawUser.firstName || ''} ${rawUser.lastName || ''}`.trim() || rawUser.email;
  const isSelf = currentUserId !== null && currentUserId.toLowerCase() === rawUser.id.toLowerCase();

  if (isSelf || !canResetPassword) {
    return (
      <div className="flex flex-col h-full overflow-y-auto p-4 md:p-8 max-w-2xl mx-auto w-full gap-5">
        <Notice tone="amber" title={isSelf ? 'Es tu propia cuenta' : 'Sin permiso'}>
          {isSelf
            ? 'No puedes restablecer tu propia contraseña desde aquí. El cambio de la contraseña propia todavía no está disponible en Core.'
            : 'Tu cuenta no tiene permiso para restablecer contraseñas.'}
        </Notice>
        {backToProfile}
      </div>
    );
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit || mutation.isPending) return;
    mutation.mutate(
      { userId: rawUser.id, newPassword },
      {
        onSuccess: () => {
          setSubmitted(true);
          setNewPassword('');
          setConfirmPassword('');
          setConfirmed(false);
        },
      },
    );
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto p-4 md:p-8 max-w-2xl mx-auto w-full gap-5">
      <p className="text-sm text-muted-foreground">
        Restablecer la contraseña de <strong className="text-foreground">{name}</strong>. Pon una
        contraseña temporal y comunícasela por un canal seguro.
      </p>

      {submitted && (
        <Notice tone="emerald" title="Contraseña restablecida">
          Se cerraron todas las sesiones de {name}. Ya puede entrar con la contraseña nueva.
        </Notice>
      )}

      <form noValidate onSubmit={submit} className="flex flex-col gap-5">
        <Card className="p-4 flex flex-col gap-4">
          <Input
            id="reset-password-new"
            label="Nueva contraseña"
            type="password"
            autoComplete="new-password"
            placeholder="Mínimo 8 caracteres"
            value={newPassword}
            disabled={mutation.isPending}
            onChange={(event) => {
              setNewPassword(event.target.value);
              setSubmitted(false);
              mutation.reset();
            }}
          />
          <Input
            id="reset-password-confirm"
            label="Confirmar nueva contraseña"
            type="password"
            autoComplete="new-password"
            placeholder="Repite la nueva contraseña"
            value={confirmPassword}
            disabled={mutation.isPending}
            error={mismatch ? 'Las contraseñas no coinciden' : undefined}
            onChange={(event) => setConfirmPassword(event.target.value)}
          />

          {newPassword.length > 0 && (
            <ul aria-label="Requisitos de la contraseña" className="flex flex-col gap-1">
              {CLIENT_PASSWORD_RULES.map((rule) => {
                const ok = !violations.includes(rule);
                return (
                  <li key={rule} className={`text-xs ${ok ? 'text-success' : 'text-muted'}`}>
                    {ok ? '✓' : '·'} {PASSWORD_RULE_LABELS[rule]}
                  </li>
                );
              })}
            </ul>
          )}

          <label className="flex items-start gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              className="mt-1"
              checked={confirmed}
              disabled={mutation.isPending}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            <span>
              Se cerrarán todas las sesiones de esta persona, en Core y en Dentistry. Entiendo que
              deberá entrar de nuevo con la contraseña nueva.
            </span>
          </label>
        </Card>

        {mutation.isError && (
          <p role="alert" className="text-sm text-danger">
            {resetErrorMessage(mutation.error)}
          </p>
        )}

        <div className="flex flex-col gap-2">
          <Button type="submit" fullWidth size="lg" disabled={!canSubmit || mutation.isPending}>
            {mutation.isPending ? 'Restableciendo…' : 'Restablecer contraseña'}
          </Button>
          {backToProfile}
        </div>
      </form>
    </div>
  );
}
