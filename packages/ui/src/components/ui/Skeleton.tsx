type Layout = "table" | "card" | "dashboard" | "form" | "agenda" | "patient" | "odontogram";

export function Skeleton({ layout, message }: { layout: Layout; message: string }) {
  const rows = { table: 5, card: 1, dashboard: 3, form: 3, agenda: 4, patient: 2, odontogram: 2 };
  return (
    <div role="status" className="ui-skeleton" data-layout={layout}>
      <span className="sr-only">{message}</span>
      <div aria-hidden="true" className="ui-skeleton-body">
        {Array.from({ length: rows[layout] }, (_, index) => (
          <div className="ui-skeleton-row" key={index}>
            <span />
            <span />
            <span />
          </div>
        ))}
      </div>
    </div>
  );
}
