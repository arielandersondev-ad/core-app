'use client';

import { useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { Badge, Button, Card, type BadgeVariant } from '@/shared/components/ui';
import { Modal } from '@/shared/components/ui/Modal';
import { useChangeMembershipStatus } from '@/features/user/hooks/use-users';
import type { UserListItem } from '@/features/user/types/user-list';
import type { MembershipStatusAction } from '@/features/user/types/user';
import { TOO_MANY_REQUESTS_MESSAGE } from '@/infrastructure/http/rate-limit';

type Membership = UserListItem['memberships'][number];

const STATUS_LABELS: Record<string, { label: string; variant: BadgeVariant }> = {
  ACTIVE: { label: 'Activa', variant: 'active' },
  SUSPENDED: { label: 'Suspendida', variant: 'suspended' },
  INVITED: { label: 'Invitada', variant: 'neutral' },
  LEFT: { label: 'Retirada', variant: 'inactive' },
};

const ACTIONS: Record<
  MembershipStatusAction,
  { label: string; title: string; confirm: string; explanation: string; danger: boolean }
> = {
  suspend: {
    label: 'Suspender',
    title: 'Suspender membresía',
    confirm: 'Suspender',
    explanation:
      'No podrá iniciar sesión con esta organización y se cerrarán todas sus sesiones abiertas. Conserva sus roles y sucursales para poder reactivarla.',
    danger: true,
  },
  reactivate: {
    label: 'Reactivar',
    title: 'Reactivar membresía',
    confirm: 'Reactivar',
    explanation: 'Recupera el acceso a la organización con los mismos roles y sucursales.',
    danger: false,
  },
  remove: {
    label: 'Dar de baja',
    title: 'Dar de baja de la organización',
    confirm: 'Dar de baja',
    explanation:
      'Deja de pertenecer a la organización: se retiran sus roles y sucursales y se cierran todas sus sesiones. La cuenta y su historial se conservan, pero la baja no se puede deshacer desde aquí.',
    danger: true,
  },
};

const ERROR_MESSAGES: Record<string, string> = {
  MEMBERSHIP_CHANGE_SELF: 'No puedes cambiar el estado de tu propia membresía.',
  MEMBERSHIP_CHANGE_FORBIDDEN:
    'Para cambiar el acceso de un administrador de Core necesitas además permiso para editar roles.',
  MEMBERSHIP_NOT_FOUND: 'El usuario ya no pertenece a esta organización.',
  LAST_ORGANIZATION_OWNER:
    'Es el último propietario activo de la organización. Asigna antes ese rol a otra persona.',
  MEMBERSHIP_STATUS_CONFLICT: 'La membresía no está en un estado que permita este cambio.',
  USER_HAS_ACTIVE_MEMBERSHIP:
    'El usuario ya tiene una membresía activa en otra organización; suspéndela o dala de baja antes.',
};

function changeErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const data = error.response?.data as { code?: unknown } | undefined;
    if (typeof data?.code === 'string' && ERROR_MESSAGES[data.code]) return ERROR_MESSAGES[data.code];
    const status = error.response?.status;
    if (status === 400) return 'Revisa el motivo: admite hasta 500 caracteres.';
    if (status === 401) return 'Tu sesión expiró. Vuelve a iniciar sesión.';
    if (status === 403) return 'No tienes permiso para cambiar el acceso de los usuarios.';
    if (status === 404) return ERROR_MESSAGES.MEMBERSHIP_NOT_FOUND;
    if (status === 429) return TOO_MANY_REQUESTS_MESSAGE;
  }
  return 'No se pudo completar el cambio. Inténtalo de nuevo.';
}

function availableActions(status: string): MembershipStatusAction[] {
  if (status === 'ACTIVE') return ['suspend', 'remove'];
  if (status === 'SUSPENDED') return ['reactivate', 'remove'];
  return ['remove'];
}

type Pending = { membership: Membership; action: MembershipStatusAction };

type MembershipStatusPanelProps = {
  userId: string;
  userName: string;
  memberships: Membership[];
  /** La sesión tiene `users:update` (ayuda visual: el backend decide). */
  canManage: boolean;
  /** Es la cuenta de la sesión: nadie cambia su propia membresía. */
  isSelf: boolean;
};

/**
 * Membresías del usuario con su estado y, con permiso, suspender, reactivar o dar de baja
 * cada una (HAG-130).
 */
export function MembershipStatusPanel({
  userId,
  userName,
  memberships,
  canManage,
  isSelf,
}: MembershipStatusPanelProps) {
  const mutation = useChangeMembershipStatus();
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const close = () => {
    if (mutation.isPending) return;
    setPending(null);
    setReason('');
    mutation.reset();
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!pending || mutation.isPending) return;
    const { membership, action } = pending;
    mutation.mutate(
      { userId, organizationId: membership.organizationId, action, reason: reason.trim() || undefined },
      {
        onSuccess: (result) => {
          const sessions =
            result.revokedSessions > 0 ? ` Se cerraron ${result.revokedSessions} sesiones.` : '';
          const done =
            action === 'suspend'
              ? 'Membresía suspendida.'
              : action === 'reactivate'
                ? 'Membresía reactivada.'
                : 'Usuario dado de baja de la organización.';
          setNotice(`${membership.organizationName}: ${result.changed ? done : 'no había nada que cambiar.'}${sessions}`);
          setPending(null);
          setReason('');
        },
      },
    );
  };

  const showActions = canManage && !isSelf;

  return (
    <Card className="p-5">
      <p className="text-[10px] font-mono uppercase tracking-widest text-muted mb-3">Membresías</p>

      {notice && (
        <p role="status" className="mb-3 rounded-sm border border-border bg-background px-3 py-2 text-xs text-foreground">
          {notice}
        </p>
      )}

      {memberships.length === 0 ? (
        <p className="text-sm text-muted-foreground">No pertenece a ninguna organización.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {memberships.map((membership) => {
            const status = STATUS_LABELS[membership.status] ?? {
              label: membership.status,
              variant: 'neutral' as BadgeVariant,
            };
            return (
              <li key={membership.membershipId} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-display font-semibold text-foreground">
                    {membership.organizationName}
                  </p>
                  <Badge variant={status.variant}>{status.label}</Badge>
                </div>
                <p className="text-[11px] font-mono text-muted">
                  {membership.roleNames.join(', ') || 'Sin roles'} ·{' '}
                  {membership.branchNames.join(', ') || 'Sin sucursales'}
                </p>
                {showActions && (
                  <div className="flex flex-wrap gap-2">
                    {availableActions(membership.status).map((action) => (
                      <Button
                        key={action}
                        type="button"
                        size="sm"
                        variant={ACTIONS[action].danger ? 'outline' : 'secondary'}
                        className={ACTIONS[action].danger ? 'hover:border-danger hover:text-danger' : ''}
                        onClick={() => {
                          mutation.reset();
                          setNotice(null);
                          setPending({ membership, action });
                        }}
                      >
                        {ACTIONS[action].label}
                      </Button>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canManage && isSelf && (
        <p className="mt-3 text-[11px] text-muted-foreground">No puedes cambiar el estado de tu propia membresía.</p>
      )}

      {pending && (
        <Modal
          open
          onClose={close}
          maxWidth="max-w-md"
          eyebrow={pending.membership.organizationName}
          title={ACTIONS[pending.action].title}
          description={userName}
        >
          <form onSubmit={submit} className="flex flex-col gap-4 px-6 py-5">
            <p className="text-sm text-muted-foreground">{ACTIONS[pending.action].explanation}</p>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-foreground">Motivo (opcional)</span>
              <textarea
                value={reason}
                maxLength={500}
                rows={3}
                onChange={(event) => setReason(event.target.value)}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                placeholder="Queda registrado en la auditoría"
              />
            </label>
            {mutation.error && (
              <p role="alert" className="rounded-sm bg-danger-subtle px-3 py-2 text-sm text-danger">
                {changeErrorMessage(mutation.error)}
              </p>
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" disabled={mutation.isPending} onClick={close}>
                Cancelar
              </Button>
              <Button
                type="submit"
                variant={ACTIONS[pending.action].danger ? 'danger' : 'primary'}
                disabled={mutation.isPending}
              >
                {mutation.isPending ? 'Aplicando…' : ACTIONS[pending.action].confirm}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </Card>
  );
}
