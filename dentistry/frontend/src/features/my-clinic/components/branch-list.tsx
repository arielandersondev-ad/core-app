"use client";

import { Icon } from "@app/ui/icons";
import { Badge, Button } from "@/shared/components/ui";
import type { MyBranchDto } from "@/features/my-clinic/types/branch";

type BranchListProps = {
  branches: MyBranchDto[];
  pendingBranchId: string | null;
  disabled: boolean;
  onSwitch: (branchId: string) => void;
};

export function BranchList({ branches, pendingBranchId, disabled, onSwitch }: BranchListProps) {
  return (
    <ul aria-label="Sucursales asignadas" className="grid gap-3 sm:grid-cols-2">
      {branches.map((branch) => (
        <li
          key={branch.id}
          aria-current={branch.isActive ? "true" : undefined}
          className={`flex items-center justify-between gap-4 ui-surface p-4 ${
            branch.isActive ? "border-primary/60" : "border-border"
          }`}
        >
          <div className="min-w-0">
            <p className="truncate workspace-heading">{branch.name}</p>
            <p className="truncate text-xs text-muted">Zona horaria: {branch.timeZone}</p>
          </div>
          {branch.isActive ? (
            <Badge variant="success">Sucursal activa</Badge>
          ) : (
            <Button
              variant="outline"
              size="sm"
              loading={pendingBranchId === branch.id}
              disabled={disabled}
              onClick={() => onSwitch(branch.id)}
              aria-label={`Cambiar a ${branch.name}`}
            >
              <Icon name="switch" /> Cambiar
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
