"use client";

import { useId } from "react";
import type { Practitioner } from "@/modules/clinic/api/practitioners";
import type { HourRange } from "./agenda-layout";

export interface AgendaToolbar {
  practitioners: Practitioner[];
  /** Profesional filtrado; null = Todos. */
  practitionerId: string | null;
  onPractitionerChange: (membershipId: string | null) => void;
  /** Rango elegido por el usuario. */
  preferredRange: HourRange;
  onRangeChange: (range: HourRange) => void;
  /** Rango realmente mostrado (ampliado si hay citas fuera del preferido). */
  effectiveRange: HourRange;
}

const hourOptions = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);
const label = (hour: number) => `${String(hour).padStart(2, "0")}:00`;
const selectClass =
  "h-8 min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-[var(--foreground)]";

/** Filtro por profesional (siempre) y rango horario de la grilla (solo con la grilla visible). */
export function AgendaFilters({ toolbar, showHourRange }: { toolbar: AgendaToolbar; showHourRange: boolean }) {
  const id = useId();
  const { preferredRange: range, effectiveRange } = toolbar;
  const expanded = effectiveRange.startHour !== range.startHour || effectiveRange.endHour !== range.endHour;

  return (
    <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 text-xs">
      <label className="flex items-center gap-2 min-w-0" htmlFor={`${id}-pro`}>
        <span className="text-[var(--muted)] shrink-0">Profesional</span>
        <select
          id={`${id}-pro`}
          value={toolbar.practitionerId ?? ""}
          onChange={(event) => toolbar.onPractitionerChange(event.target.value || null)}
          className={`${selectClass} flex-1 sm:flex-none sm:max-w-56`}
        >
          <option value="">Todos</option>
          {toolbar.practitioners.map((practitioner) => (
            <option key={practitioner.membershipId} value={practitioner.membershipId}>
              {practitioner.displayName}
            </option>
          ))}
        </select>
      </label>

      {showHourRange && (
        <div className="flex items-center gap-2 flex-wrap">
          <label className="flex items-center gap-1.5" htmlFor={`${id}-from`}>
            <span className="text-[var(--muted)]">Desde</span>
            <select
              id={`${id}-from`}
              value={range.startHour}
              onChange={(event) => {
                const startHour = Number(event.target.value);
                toolbar.onRangeChange({ startHour, endHour: Math.max(range.endHour, startHour + 1) });
              }}
              className={selectClass}
            >
              {hourOptions(0, 23).map((hour) => <option key={hour} value={hour}>{label(hour)}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1.5" htmlFor={`${id}-to`}>
            <span className="text-[var(--muted)]">Hasta</span>
            <select
              id={`${id}-to`}
              value={range.endHour}
              onChange={(event) => toolbar.onRangeChange({ startHour: range.startHour, endHour: Number(event.target.value) })}
              className={selectClass}
            >
              {hourOptions(range.startHour + 1, 24).map((hour) => <option key={hour} value={hour}>{label(hour)}</option>)}
            </select>
          </label>
          {expanded && (
            <span className="text-[11px] text-[var(--muted)]" role="status">
              Ampliado a {label(effectiveRange.startHour)}–{label(effectiveRange.endHour)} por citas fuera del rango.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
