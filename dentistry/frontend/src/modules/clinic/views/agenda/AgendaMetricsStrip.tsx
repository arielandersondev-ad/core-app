"use client";

import { Icon, type SymbolName } from "@app/ui/icons";

interface AgendaMetricsStripProps {
  statusFilter: string;
  onStatusFilterChange: (status: string) => void;
  totalCount: number;
  waitingOrChair: number;
  confirmedCount: number;
  noShowCount: number;
}

export function AgendaMetricsStrip({
  statusFilter,
  onStatusFilterChange,
  totalCount,
  waitingOrChair,
  confirmedCount,
  noShowCount,
}: AgendaMetricsStripProps) {
  const filters: { id: string; label: string; icon: SymbolName; count?: number }[] = [
    { id: "all", label: "Todas", icon: "calendar", count: totalCount },
    { id: "activas", label: "En clínica", icon: "chair", count: waitingOrChair },
    { id: "confirmada", label: "Confirmadas", icon: "check", count: confirmedCount },
    { id: "programada", label: "Por confirmar", icon: "clock" },
    { id: "no_asistio", label: "No asistió", icon: "absent", count: noShowCount },
  ];
  return (
    <div role="group" aria-label="Filtrar citas por estado" className="flex gap-2 overflow-x-auto py-1 px-1">
      {filters.map(({ id, label, icon, count }) => {
        const selected = statusFilter === id;
        if (count === 0 && !selected && (id === "activas" || id === "no_asistio")) return null;
        return (
          <button key={id} type="button" aria-pressed={selected} onClick={() => onStatusFilterChange(id)}
            className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3 text-xs font-medium ${selected
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-surface text-foreground hover:bg-surface-elevated"}`}>
            <Icon name={icon} size={16} /> {label}
            {count !== undefined && <span className="font-semibold tabular-nums">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}
