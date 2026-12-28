interface Props {
  currentPage: number;
  totalPages: number;
  onChange: (page: number) => void;
}

export function DataTablePagination({ currentPage, totalPages, onChange }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <button type="button"
        onClick={() => onChange(currentPage - 1)}
        disabled={currentPage === 1}
        className="ui-button ui-button--outline min-h-11 border border-border px-3 py-1 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-surface-elevated transition-colors"
      >
        Anterior
      </button>
      <span className="tabular-nums" aria-live="polite">{currentPage} de {totalPages}</span>

      <button type="button"
        onClick={() => onChange(currentPage + 1)}
        disabled={currentPage === totalPages}
        className="ui-button ui-button--outline min-h-11 border border-border px-3 py-1 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-surface-elevated transition-colors"
      >
        Siguiente
      </button>
    </div>
  );
}
