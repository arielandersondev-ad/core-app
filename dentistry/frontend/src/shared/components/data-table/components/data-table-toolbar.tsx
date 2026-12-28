import { Icon } from "@app/ui/icons";
import { useRef, type ReactNode } from "react";
import type { SortConfig } from "../hooks/use-table-sort";

interface Props {
  filters?: ReactNode;
  searchTerm: string;
  onSearch: (value: string) => void;
  columns: { key: string; label: string; sortable: boolean }[];
  visibleColumns: string[];
  onToggleColumn: (key: string) => void;
  activeCount: number;
  onClear: () => void;
  sort: SortConfig | null;
  onSort: (sort: SortConfig | null) => void;
}

export function DataTableToolbar({
  searchTerm, onSearch, filters, columns, visibleColumns, onToggleColumn,
  activeCount, onClear, sort, onSort,
}: Props) {
  const search = useRef<HTMLInputElement>(null);
  const sortable = columns.filter(c => c.sortable && visibleColumns.includes(c.key));
  const sortOptions = sortable.flatMap(({ key, label }) =>
    (["asc", "desc"] as const).map(direction => ({
      value: { key, direction },
      label: label + (direction === "asc" ? " ↑" : " ↓"),
    }))
  );
  return (
    <div className="border-b border-[var(--panel-line)] p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
        {filters}
        <div className="relative flex min-w-0 items-center lg:ml-auto lg:w-72">
          <span className="absolute left-4 text-muted pointer-events-none"><Icon name="search" /></span>
          <input ref={search} value={searchTerm} onChange={event => onSearch(event.target.value)}
            aria-label="Buscar en la tabla" placeholder="Buscar…"
            className="ui-field h-11 w-full rounded-full border border-border-strong px-11 text-sm" />
          {searchTerm && (
            <button type="button" aria-label="Borrar búsqueda" className="absolute right-0 size-11 grid place-items-center"
              onClick={() => { onSearch(""); search.current?.focus(); }}>
              <Icon name="close" />
            </button>
          )}
        </div>
        {sortable.length > 0 && (
          <select aria-label="Ordenar por" className="ui-field h-11 rounded-full px-3 text-sm md:hidden"
            value={sortOptions.findIndex(({ value }) => value.key === sort?.key && value.direction === sort.direction)}
            onChange={event => onSort(sortOptions[Number(event.target.value)]?.value ?? null)}>
            <option value={-1}>Ordenar por…</option>
            {sortOptions.map(({ value, label }, index) => (
              <option key={value.direction + value.key} value={index}>{label}</option>
            ))}
          </select>
        )}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-2 text-sm">
        {activeCount > 0 && (
          <button type="button" className="mt-2 flex min-h-10 items-center gap-2 text-primary" onClick={onClear}>
            <Icon name="filter" size={16} /> Limpiar ({activeCount})
          </button>
        )}
        {columns.length > 1 && (
          <details className="mt-2 ml-auto hidden md:block" onKeyDown={event => {
            if (event.key === "Escape" && event.currentTarget.open) {
              event.preventDefault();
              event.currentTarget.open = false;
              event.currentTarget.querySelector("summary")?.focus();
            }
          }}>
            <summary className="ml-auto flex min-h-10 w-fit cursor-pointer items-center gap-2 text-muted">
              <Icon name="grid" size={16} /> Columnas ({visibleColumns.length})
            </summary>
            <div className="flex flex-wrap justify-end gap-x-4">
              {columns.map(({ key, label }, index) => (
                <label key={key} className="flex items-center gap-2 min-h-10">
                  <input type="checkbox" className="accent-primary" checked={visibleColumns.includes(key)}
                    disabled={index === 0 || (visibleColumns.length === 1 && visibleColumns.includes(key))}
                    onChange={() => onToggleColumn(key)} />
                  <span className="sr-only">Mostrar columna </span>{label}
                </label>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
