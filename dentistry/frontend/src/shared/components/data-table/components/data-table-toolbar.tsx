import type { ReactNode } from "react";

interface Props {
  filters?: ReactNode;
  searchTerm: string;

  onSearch: (value: string) => void;

  columns?: {
    key: string;
    label: string;
  }[];

  visibleColumns?: string[];

  onToggleColumn?: (
    key: string
  ) => void;
}

export function DataTableToolbar({ searchTerm, onSearch, filters }: Props) {
  return (
    <div
      className="
        border-b border-[var(--panel-line)]
        p-4
      "
    >
      <div
        className="
          flex
          flex-col
          gap-3
          lg:flex-row
          lg:items-end
          lg:justify-between
        "
      >
        {filters}

        <div className="relative w-full lg:max-w-xs lg:ml-auto flex items-center gap-2">
          <input
            value={searchTerm}
            onChange={(e) =>
              onSearch(e.target.value)
            }
            aria-label="Buscar en la tabla"
            placeholder="Buscar…"
            className="
              w-full
              ui-field h-11 rounded-full text-sm
              border
              border-border-strong
              px-4
              py-2
            "
          />
          {/* TODO: Re-enable column visibility toggle when dropdown-menu component is available */}
          {/* <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                Columnas
              </Button>
            </DropdownMenuTrigger>

            <DropdownMenuContent align="end">
              {columns?.map((column) => (
                <DropdownMenuCheckboxItem
                  key={column.key}
                  checked={visibleColumns?.includes(
                    column.key
                  )}
                  onCheckedChange={() =>
                    onToggleColumn?.(
                      column.key
                    )
                  }
                >
                  {column.label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu> */}
        </div>
      </div>
    </div>
  );
}
