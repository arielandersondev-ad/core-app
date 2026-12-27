'use client';

import { Icon } from "@app/ui/icons";
import { AnthillSettings } from "@app/ui/anthill";
import type { ReactNode } from 'react';
import Link from 'next/link';
import {
  Card,
  Separator,
  SectionHeader,
  Icons,
  THEME_DESCRIPTIONS,
  THEME_LABELS,
  THEME_OPTIONS,
  themeHasEffects,
  useThemeEffects,
  useThemePreference,
  type ThemePreference,
} from '@/shared/components/ui';
import { logoutAction } from '@/features/auth/actions/logout-action';
import { ProfileCard, type SettingsProfile } from '@/features/settings/components/profile-card';

const THEME_ICONS: Record<ThemePreference, ReactNode> = {
  light: Icons.sun,
  sky: Icons.cloud,
  dark: Icons.moon,
  winter: Icons.snowflake,
  'christmas-light': Icons.gift,
  christmas: Icons.tree,
  system: Icons.monitor,
};

type SettingsProps = {
  /** Usuario de la sesión (GET /auth/me); null si no se pudo leer. */
  profile: SettingsProfile | null;
  /** Versión del frontend, leída de su package.json. */
  version: string;
};

/** Solo pantallas que existen; el backend decide si la sesión puede usarlas. */
const ADMIN_LINKS = [
  { href: '/roles', icon: Icons.shield, label: 'Roles y permisos', desc: 'Roles de cada organización y sus permisos' },
  { href: '/users', icon: Icons.users, label: 'Usuarios', desc: 'Cuentas, membresías y accesos' },
] as const;

export default function Settings({ profile, version }: SettingsProps) {
  const { preference, setPreference } = useThemePreference();
  const { paused, togglePaused } = useThemeEffects();

  return (
    <div className="flex flex-col h-full overflow-y-auto p-4 md:p-8 gap-3 max-w-3xl mx-auto w-full">
      <h1 className="ui-title">Configuración</h1>

      <ProfileCard profile={profile} />

      {/* ── Apariencia ── */}
      <SectionHeader><Icon name="settings" size={16} /> Apariencia</SectionHeader>
      <Card className="shrink-0 overflow-hidden">
        <fieldset className="px-4 py-4">
          <legend className="sr-only">Tema de la interfaz</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {THEME_OPTIONS.map((option) => (
              <label
                key={option}
                className="flex cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-3 transition-colors hover:bg-muted/5 has-[:checked]:border-primary has-[:checked]:bg-primary-subtle has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/40"
              >
                <input
                  type="radio"
                  name="theme"
                  value={option}
                  checked={preference === option}
                  onChange={() => setPreference(option)}
                  className="sr-only"
                />
                <span aria-hidden="true" className="text-muted-foreground">{THEME_ICONS[option]}</span>
                <span className="min-w-0">
                  <span className="block text-sm font-display font-semibold text-foreground">
                    {THEME_LABELS[option]}
                  </span>
                  <span className="block text-[11px] text-muted-foreground">
                    {THEME_DESCRIPTIONS[option]}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <Separator />
        <div className="p-4"><AnthillSettings /></div>
        {themeHasEffects(preference) && (
          <>
            <Separator />
            <div className="flex items-center justify-between gap-3 px-4 py-4">
              <div>
                <p className="text-sm font-display font-semibold text-foreground">Animaciones del tema</p>
                <p className="text-[11px] text-muted-foreground">
                  {paused ? 'Luces fijas y sin nieve' : 'Luces que titilan y nieve ligera'}
                </p>
              </div>
              <button
                type="button"
                onClick={togglePaused}
                className="h-9 shrink-0 rounded-full border border-border px-4 text-sm font-semibold text-muted transition-colors hover:bg-muted/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                {paused ? 'Reanudar animaciones' : 'Pausar animaciones'}
              </button>
            </div>
          </>
        )}
      </Card>

      {/* ── Administración ── */}
      <SectionHeader><Icon name="shield" size={16} /> Administración</SectionHeader>
      <Card className="shrink-0 overflow-hidden">
        {ADMIN_LINKS.map((item, i, arr) => (
          <div key={item.href}>
            <Link
              href={item.href}
              className="w-full flex items-center gap-3 px-4 py-4 active:bg-muted/20 text-left hover:bg-muted/5 transition-colors"
            >
              <span className="text-muted-foreground">{item.icon}</span>
              <div className="flex-1">
                <p className="text-sm font-display font-semibold text-foreground">{item.label}</p>
                <p className="text-[11px] text-muted-foreground">{item.desc}</p>
              </div>
              <span className="text-muted-foreground">{Icons.chevronRight}</span>
            </Link>
            {i < arr.length - 1 && <Separator />}
          </div>
        ))}
      </Card>

      {/* ── Información del sistema ── */}
      <SectionHeader><Icon name="monitor" size={16} /> Información del sistema</SectionHeader>
      <Card className="shrink-0 overflow-hidden">
        <div className="px-4 py-3">
          <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Versión</p>
          <p className="text-sm font-mono text-foreground mt-0.5">{version}</p>
        </div>
      </Card>

      {/* ── Sesión ── */}
      <SectionHeader><Icon name="lock" size={16} /> Sesión</SectionHeader>
      <Card className="shrink-0 overflow-hidden mb-8">
        <form action={logoutAction}>
          <button
            type="submit"
            className="w-full flex items-center gap-3 px-4 py-4 active:opacity-70 text-left hover:bg-muted/5 transition-colors"
          >
            <span className="text-danger">{Icons.logout}</span>
            <span className="text-sm font-display font-semibold text-danger">Cerrar sesión</span>
          </button>
        </form>
      </Card>
    </div>
  );
}
