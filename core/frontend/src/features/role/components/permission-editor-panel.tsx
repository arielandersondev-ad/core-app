'use client';

import { Icon } from "@app/ui/icons";
import { useId, useState } from 'react';
import { Badge, Button, EmptyState, Icons, Input } from '@/shared/components/ui';
import { normalizePermissionSearch, type PermissionSection } from '../data/permission-group-presentation';

type PermissionEditorPanelProps = {
  roleName?: string;
  roleCode?: string;
  readOnly?: boolean;
  isEditing: boolean;
  permissionSections: readonly PermissionSection[];
  selectedPermissionIds: ReadonlySet<string>;
  totalPermissions: number;
  hasChanges: boolean;
  isSaving: boolean;
  saveError?: string | null;
  onToggle: (permissionId: string) => void;
  onStartEditing: () => void;
  onDiscard: () => void;
  onSave: () => void;
  onEditRole: () => void;
  onCreatePermission: () => void;
  onEditPermission: (code: string, name: string) => void;
};

export function PermissionEditorPanel({
  roleName,
  roleCode,
  readOnly = false,
  isEditing,
  permissionSections,
  selectedPermissionIds,
  totalPermissions,
  hasChanges,
  isSaving,
  saveError,
  onToggle,
  onStartEditing,
  onDiscard,
  onSave,
  onEditRole,
  onCreatePermission,
  onEditPermission,
}: PermissionEditorPanelProps) {
  const accordionId = useId();
  const [sectionKey, setSectionKey] = useState<PermissionSection['key']>('core');
  const [expandedModule, setExpandedModule] = useState<string | null | undefined>();
  const [search, setSearch] = useState('');
  const [assignedOnly, setAssignedOnly] = useState(false);

  const section = permissionSections.find((item) => item.key === sectionKey && item.modules.length)
    ?? permissionSections.find((item) => item.modules.length);
  const query = normalizePermissionSearch(search);
  const visibleModules = (section?.modules ?? []).map((module) => ({
    ...module,
    visiblePermissions: module.permissions.filter((permission) =>
      (!assignedOnly || selectedPermissionIds.has(permission.id))
      && (!query || normalizePermissionSearch(
        [module.label, permission.name, permission.description, permission.code].join(' '),
      ).includes(query)),
    ),
  })).filter((module) => module.visiblePermissions.length > 0);

  const openModule = expandedModule === undefined && query ? visibleModules[0]?.key : expandedModule;

  if (!roleName) {
    return (
      <section className="flex min-h-80 ui-surface border-dashed overflow-hidden">
        <EmptyState
          message="Selecciona un rol"
          description="Elige un rol del listado para revisar y administrar sus permisos."
          icon={<span className="[&>svg]:size-5">{Icons.shield}</span>}
        />
      </section>
    );
  }

  return (
    <section className="overflow-clip ui-surface">
      <header className="border-b border-border px-4 py-5 sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-bold">{roleName}</h2>
              {readOnly && <Badge variant="warning">Rol global</Badge>}
            </div>
            <p className="mt-1 font-mono text-xs text-muted">{roleCode}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="mr-1 flex items-center gap-1 text-sm text-muted">
              <span className="font-semibold text-foreground">{selectedPermissionIds.size}</span>
              de {totalPermissions} permisos asignados
            </div>
            {!readOnly && (
              <>
                <Button variant="outline" size="sm" onClick={onEditRole}>Editar rol</Button>
                {!isEditing && (
                  <Button variant="outline" size="sm" onClick={onStartEditing}>Editar permisos</Button>
                )}
              </>
            )}
            <Button size="sm" onClick={onCreatePermission}>
              <span aria-hidden="true" className="[&>svg]:size-4">{Icons.plus}</span>
              Nuevo permiso
            </Button>
          </div>
        </div>

        {readOnly ? (
          <div className="mt-4 flex gap-3 rounded-md border border-warning/30 bg-warning-subtle px-3 py-3 text-sm text-warning">
            <span className="mt-0.5 shrink-0" aria-hidden="true">{Icons.lock}</span>
            <p>Este rol es global. Puedes revisar sus permisos, pero su edición está protegida.</p>
          </div>
        ) : (
          <p className="mt-4 max-w-2xl text-sm text-muted">
            {isEditing
              ? 'Selecciona las acciones que necesita este rol y guarda los cambios cuando termines.'
              : 'Los permisos están en modo de consulta. Presiona Editar permisos para modificarlos.'}
          </p>
        )}
      </header>

      <div className="space-y-4 px-4 py-4 sm:px-6">
        <div role="group" aria-label="Aplicación" className="flex flex-wrap gap-2">
          {permissionSections.map((item) => {
            const permissions = item.modules.flatMap((module) => module.permissions);
            const assigned = permissions.filter(({ id }) => selectedPermissionIds.has(id)).length;
            return (
              <Button
                key={item.key}
                size="sm"
                variant={item.key === section?.key ? 'primary' : 'outline'}
                aria-pressed={item.key === section?.key}
                disabled={!permissions.length}
                onClick={() => {
                  setSectionKey(item.key);
                  setExpandedModule(undefined);
                }}
              >
                <Icon name={item.key === "dentistry" ? "dentistry" : "shield"} /> {item.label}
                <span className="tabular-nums">{assigned}/{permissions.length}</span>
              </Button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1 basis-56">
            <Input
              type="search"
              aria-label="Buscar permisos"
              placeholder="Buscar por nombre, descripción o código"
              leftIcon={Icons.search}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setExpandedModule(undefined);
              }}
            />
          </div>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={assignedOnly}
              onChange={(event) => {
                setAssignedOnly(event.target.checked);
                setExpandedModule(undefined);
              }}
              className="size-4 accent-primary"
            />
            Solo asignados
          </label>
        </div>
      </div>

      <div className="divide-y divide-border border-t border-border">
        {visibleModules.length === 0 && (
          <EmptyState
            message="No se encontraron permisos"
            description={section ? 'Prueba otra búsqueda o cambia el filtro de asignados.' : undefined}
          />
        )}
        {visibleModules.map((module) => {
          const expanded = openModule === module.key;
          const panelId = `${accordionId}-${section?.key}-${module.key}`;
          const assigned = module.permissions.filter(({ id }) => selectedPermissionIds.has(id)).length;
          return (
            <section key={module.key}>
              <h3>
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={panelId}
                  onClick={() => setExpandedModule(expanded ? null : module.key)}
                  className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:px-6"
                >
                  <Icon name={moduleIcons[module.key] ?? "settings"} />
                  <span className="min-w-0 flex-1 text-sm font-semibold">{module.label}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted" aria-label={`${assigned} de ${module.permissions.length} asignados`}>
                    {assigned}/{module.permissions.length}
                  </span>
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={`size-4 shrink-0 text-muted ${expanded ? 'rotate-180' : ''}`}>
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
              </h3>
              <fieldset id={panelId} hidden={!expanded} disabled={readOnly || !isEditing || isSaving} className="min-w-0">
                <legend className="sr-only">Permisos de {module.label}</legend>
                {expanded && (
                  <ul className="divide-y divide-border border-t border-border bg-surface-subtle/65">
                    {module.visiblePermissions.map((permission) => (
                      <li key={permission.id} className="flex items-center gap-2 px-4 sm:px-6">
                        <label className="flex min-w-0 flex-1 items-start gap-3 py-3 has-[:enabled]:cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedPermissionIds.has(permission.id)}
                            onChange={() => onToggle(permission.id)}
                            aria-label={`Asignar ${permission.name}`}
                            className="mt-0.5 size-4 shrink-0 accent-primary"
                          />
                          <span className="min-w-0 wrap-anywhere">
                            <span className="block text-sm font-medium">{permission.name}</span>
                            {permission.description && permission.description !== permission.name && (
                              <span className="block text-xs leading-5 text-muted">{permission.description}</span>
                            )}
                            <span className="block font-mono text-[11px] leading-5 text-muted">{permission.code}</span>
                          </span>
                        </label>
                        {!readOnly && isEditing && (
                          <button
                            type="button"
                            onClick={() => onEditPermission(permission.code, permission.name)}
                            aria-label={`Editar permiso ${permission.name}`}
                            className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-surface hover:text-foreground"
                          >
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4">
                              <path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" />
                            </svg>
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </fieldset>
            </section>
          );
        })}
      </div>

      {!readOnly && isEditing && (
        <footer className="sticky bottom-0 z-10 border-t border-border bg-surface/95 px-4 py-4 backdrop-blur sm:px-6">
          {saveError && (
            <p role="alert" className="mb-3 rounded-md border border-danger/30 bg-danger-subtle p-3 text-sm text-danger">
              {saveError}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
            <Button variant="ghost" onClick={onDiscard} disabled={isSaving}>Cancelar</Button>
            <Button onClick={onSave} disabled={!hasChanges || isSaving}>
              <span aria-hidden="true">{Icons.check}</span>
              {isSaving ? 'Guardando…' : 'Guardar cambios'}
            </Button>
          </div>
        </footer>
      )}
    </section>
  );
}

const moduleIcons: Record<string, import("@app/ui/icons").SymbolName> = {
  users: "users", organizations: "building", branches: "pin", roles: "shield", plans: "receipt",
  appointment: "calendar", appointments: "calendar", patients: "user", encounters: "notes",
  files: "folder", services: "dental", quotations: "quote", treatments: "molar", payments: "wallet", team: "users",
};
