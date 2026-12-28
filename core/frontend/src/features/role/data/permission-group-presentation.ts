import type { PermissionGroup, PermissionItem } from '../types/role';

const coreGroups = [
  ['users', 'Usuarios'],
  ['organizations', 'Organizaciones'],
  ['branches', 'Sucursales'],
  ['roles', 'Roles y permisos'],
  ['plans', 'Planes'],
  ['appointment', 'Citas (Core)'],
] as const;

const dentistryGroups = [
  ['appointments', 'Agenda y citas'],
  ['patients', 'Pacientes'],
  ['encounters', 'Atenciones clínicas'],
  ['files', 'Archivos clínicos'],
  ['services', 'Servicios'],
  ['quotations', 'Cotizaciones'],
  ['treatments', 'Tratamientos'],
  ['payments', 'Pagos'],
  ['branches', 'Sucursales de la clínica'],
  ['team', 'Equipo de la clínica'],
] as const;

export type PermissionModule = PermissionGroup & { label: string };
export type PermissionSection = {
  key: 'core' | 'dentistry';
  label: string;
  modules: PermissionModule[];
};

export function groupPermissions(permissions: readonly PermissionItem[]): PermissionSection[] {
  const sections = [
    { key: 'core', label: 'Core', resources: coreGroups },
    { key: 'dentistry', label: 'Dentistry', resources: dentistryGroups },
  ] as const;

  return sections.map(({ key, label, resources }) => {
    const modules = new Map<string, PermissionModule>(
      [...resources, ['other', 'Otros'] as const].map(([resource, name]) => [
        resource, { key: resource, label: name, permissions: [] },
      ]),
    );

    for (const permission of permissions) {
      const [namespace, resource, action] = permission.code.toLowerCase().split(':');
      const isDentistry = namespace === 'dentistry';
      if (isDentistry !== (key === 'dentistry')) continue;
      const moduleKey = isDentistry ? (action ? resource : 'other') : (resource ? namespace : 'other');
      const group = modules.get(moduleKey) ?? modules.get('other');
      group?.permissions.push(permission);
    }

    return {
      key,
      label,
      modules: [...modules.values()].filter((module) => module.permissions.length > 0).map((module) => ({
        ...module,
        permissions: module.permissions.sort((a, b) => a.name.localeCompare(b.name, 'es') || a.code.localeCompare(b.code)),
      })),
    };
  });
}

export function normalizePermissionSearch(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es').trim();
}
