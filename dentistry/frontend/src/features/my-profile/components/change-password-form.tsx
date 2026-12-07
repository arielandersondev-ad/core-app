"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Button, Input } from "@/shared/components/ui";
import { changePasswordAction } from "@/features/my-profile/actions/change-password-action";
import { validatePasswordChange, type PasswordFormErrors } from "@/features/my-profile/utils/password-policy";

export const PASSWORD_CHANGED_MESSAGE = "Contraseña actualizada. Se cerraron tus otras sesiones.";

export function ChangePasswordForm() {
  const [values, setValues] = useState({ current: "", next: "", confirm: "" });
  const [errors, setErrors] = useState<PasswordFormErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isPending, startTransition] = useTransition();

  const update = (field: keyof typeof values) => (event: FormEvent<HTMLInputElement>) => {
    // Leer el valor antes: React anula currentTarget al terminar el evento y el updater
    // de setValues corre después.
    const { value } = event.currentTarget;
    setValues((previous) => ({ ...previous, [field]: value }));
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSuccess(false);
    const found = validatePasswordChange(values);
    setErrors(found);
    if (Object.keys(found).length) return;
    startTransition(async () => {
      const result = await changePasswordAction(values.current, values.next);
      if (result.ok) {
        setValues({ current: "", next: "", confirm: "" });
        setSuccess(true);
      } else {
        setError(result.message);
      }
    });
  };

  return (
    <form onSubmit={submit} noValidate className="flex max-w-md flex-col gap-4" aria-label="Cambiar contraseña">
      <Input
        id="current-password"
        type="password"
        label="Contraseña actual"
        autoComplete="current-password"
        value={values.current}
        onChange={update("current")}
        error={errors.current}
        disabled={isPending}
      />
      <Input
        id="new-password"
        type="password"
        label="Contraseña nueva"
        autoComplete="new-password"
        hint="Mínimo 8 caracteres, con al menos una mayúscula y un número."
        value={values.next}
        onChange={update("next")}
        error={errors.next}
        disabled={isPending}
      />
      <Input
        id="confirm-password"
        type="password"
        label="Confirmar contraseña nueva"
        autoComplete="new-password"
        value={values.confirm}
        onChange={update("confirm")}
        error={errors.confirm}
        disabled={isPending}
      />
      {error && (
        <p role="alert" className="rounded-lg bg-[var(--danger-subtle)] p-3 text-sm text-[var(--danger)]">
          {error}
        </p>
      )}
      {success && (
        <p role="status" className="rounded-lg bg-[var(--success-subtle,transparent)] p-3 text-sm text-foreground">
          {PASSWORD_CHANGED_MESSAGE}
        </p>
      )}
      <div>
        <Button type="submit" loading={isPending}>
          Cambiar contraseña
        </Button>
      </div>
    </form>
  );
}
