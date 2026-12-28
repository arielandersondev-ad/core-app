'use client';

import { useToasts } from "@app/ui/notifications";
import { CreateUserForm, type CreateUserAssignment } from '@/features/user/components/forms/create-user-form';
import { Modal } from '@/shared/components/ui/Modal';

type CreateUserDialogProps = {
  open: boolean;
  onClose: () => void;
  /** Organización (y sucursales) preseleccionadas al abrir desde su detalle (HAG-129). */
  initialAssignment?: CreateUserAssignment;
};

export function CreateUserDialog({
  open,
  onClose,
  initialAssignment,
}: CreateUserDialogProps) {
  const { pushToast } = useToasts();
  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="Gestión de usuarios"
      title="Crear usuario"
      description="Registra sus datos y asigna los accesos correspondientes."
    >
      {open && (
        <CreateUserForm
          onCancel={onClose}
          onCreated={() => { onClose(); pushToast("Usuario creado."); }}
          initialAssignment={initialAssignment}
        />
      )}
    </Modal>
  );
}
