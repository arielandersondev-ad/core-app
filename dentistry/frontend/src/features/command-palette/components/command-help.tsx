import { useState } from "react";
import { Icon } from "@app/ui/icons";
import { filterCommands, GROUPS, type CatalogEntry } from "../command-catalog";

export function CommandHelp({
  commands,
  onExample,
  onBack,
}: {
  commands: CatalogEntry[];
  onExample: (example: string) => void;
  onBack: () => void;
}) {
  const [search, setSearch] = useState("");
  const results = filterCommands(commands, search);
  const groups = GROUPS.filter((group) => results.some((entry) => entry.group === group));
  const [expanded, setExpanded] = useState(() => new Set(groups.slice(0, 1)));

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="flex min-h-10 items-center gap-2 rounded-xl text-sm font-medium text-primary"
      >
        <Icon name="back" /> Volver al asistente
      </button>
      <div>
        <h2 className="font-display text-2xl font-medium">¿Qué puedes hacer?</h2>
        <p className="mt-2 text-sm text-muted">
          Puedo ayudarte a gestionar tu clínica. Elige un ejemplo para editarlo antes de enviarlo.
        </p>
      </div>
      <label className="ui-field flex h-12 items-center gap-3 rounded-full px-4 text-muted">
        <Icon name="search" />
        <input
          type="search"
          autoFocus
          aria-label="Buscar un comando"
          placeholder="Buscar un comando…"
          className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      <p role="status" className="text-xs font-medium text-muted">
        {results.length === 0
          ? "Sin coincidencias. Prueba con otra palabra."
          : results.length === 1
            ? "1 comando disponible"
            : results.length + " comandos disponibles"}
      </p>
      <div className="space-y-2">
        {groups.map((group) => {
          const items = results.filter((entry) => entry.group === group);
          const open = !!search.trim() || expanded.has(group);
          return (
            <div key={group} className="ui-surface overflow-hidden">
              <button
                type="button"
                aria-expanded={open}
                disabled={!!search.trim()}
                className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm font-semibold focus-visible:-outline-offset-4"
                onClick={() => {
                  const next = new Set(expanded);
                  if (open) next.delete(group);
                  else next.add(group);
                  setExpanded(next);
                }}
              >
                <span className="text-primary">
                  <Icon name={items[0].icon} size={20} />
                </span>
                {group}
                <span className="ml-auto rounded-full bg-[var(--soft-fill)] px-2 py-1 text-xs text-muted">
                  {items.length}
                </span>
                {!search.trim() && (
                  <span className={open ? "rotate-90" : ""}>
                    <Icon name="right" size={16} />
                  </span>
                )}
              </button>
              {open &&
                items.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onExample(entry.example)}
                    className="flex w-full items-center gap-3 border-t border-border p-4 text-left text-sm hover:bg-[var(--soft-fill)] focus-visible:-outline-offset-4"
                  >
                    <span className="hidden text-muted sm:block">
                      <Icon name={entry.icon} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{entry.title}</span>
                      <span className="mt-1 block text-xs text-muted">{entry.description}</span>
                      <span className="mt-2 block text-primary">«{entry.example}»</span>
                    </span>
                    <Icon name="forward" size={16} />
                  </button>
                ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
