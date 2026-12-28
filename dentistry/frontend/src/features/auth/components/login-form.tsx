"use client";

import { Icon } from "@app/ui/icons";
import { useActionState, useState } from "react";
import { loginAction } from "@/features/auth/actions/login-action";
import type { LoginFormState } from "@/features/auth/types/auth.types";

const initialState: LoginFormState = {};

export function LoginForm({ returnTo, notice }: { returnTo?: string; notice?: string | null }) {
  const [showPassword, setShowPassword] = useState(false);
  const [state, action, pending] = useActionState(loginAction, initialState);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="returnTo" value={returnTo ?? "/dashboard"} />
      <div>
        <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-foreground">Correo electrónico</label>
        <input id="email" name="email" type="email" autoComplete="email" required
          aria-invalid={Boolean(state.errors?.email)} aria-describedby={state.errors?.email ? "email-error" : undefined}
          className="h-12 w-full ui-field border border-border-strong px-3.5 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-ring/50" />
        {state.errors?.email && <p id="email-error" className="text-xs text-danger mt-1">{state.errors.email}</p>}
      </div>
      <div>
        <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-foreground">Contraseña</label>
        <div className="relative">
        <input id="password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required
          aria-invalid={Boolean(state.errors?.password)} aria-describedby={state.errors?.password ? "password-error" : undefined}
          className="pr-12 h-12 w-full ui-field border border-border-strong px-3.5 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-ring/50" />
        <button type="button" aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
          className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-xl text-muted hover:text-foreground"
          onClick={() => setShowPassword(visible => !visible)}>
          <Icon name={showPassword ? "eyeOff" : "eye"} />
        </button>
        </div>
        {state.errors?.password && <p id="password-error" className="text-xs text-danger mt-1">{state.errors.password}</p>}
      </div>
      {notice && !state.message && <p role="status" className="text-xs text-[var(--muted)]">{notice}</p>}
      {state.message && <p role="alert" className="text-xs text-danger">{state.message}</p>}
      <button type="submit" disabled={pending} className="mt-2 min-h-12 w-full ui-button ui-button--primary bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring disabled:opacity-60">
        {pending ? "Verificando acceso…" : <>Entrar a la consulta <Icon name="forward" /></>}
      </button>
    </form>
  );
}
