import { useId, useState } from "react";
import { hourlyTotals, type TodayAgendaRow } from "../utils/today-agenda";

export function AppointmentVolume({ rows }: { rows: readonly TodayAgendaRow[] }) {
  const gradient = useId();
  const [selectedHour, setSelectedHour] = useState<number>();
  const hours = hourlyTotals(rows);
  const last = hours.length - 1;
  const highlighted =
    selectedHour === undefined
      ? hours.findIndex((slot) => slot.total === hours[last].total)
      : Math.min(last, Math.max(0, selectedHour - hours[0].hour));
  if (!hours[last].total) return null;
  const current = hours[highlighted];
  const label = (index: number) => `${String(hours[index].hour + 1).padStart(2, "0")}:00`;
  const x = (index: number) => (index * 100) / last;
  const y = (count: number) => 100 - (count / hours[last].total) * 90;
  const points = (field: "total" | "completed") =>
    hours.map((slot, index) => `${x(index)},${y(slot[field])}`).join(" ");

  return (
    <figure className="min-w-0">
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <h2>Citas acumuladas</h2>
        <span className="rounded-full bg-[var(--soft-fill)] px-3 py-1 text-xs">
          Hasta las {label(highlighted)}
        </span>
      </figcaption>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-primary" />
          Total {current.total}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-secondary" />
          Completadas {current.completed}
        </span>
      </div>
      <div className="relative mx-4 mt-4 mb-6 h-28 @sm:h-40">
        <svg
          viewBox="0 0 100 100"
          className="h-full w-full overflow-visible"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="var(--primary)" stopOpacity=".5" />
              <stop offset="1" stopColor="var(--primary)" stopOpacity=".04" />
            </linearGradient>
          </defs>
          {[10, 40, 70, 100].map((level) => (
            <line
              key={level}
              x2="100"
              y1={level}
              y2={level}
              stroke="var(--panel-line)"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <polygon points={`0,100 ${points("total")} 100,100`} fill={`url(#${gradient})`} />
          <polyline
            points={points("total")}
            fill="none"
            stroke="var(--primary)"
            strokeWidth="2"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          {hours[last].completed > 0 && (
            <>
              <polygon
                points={`0,100 ${points("completed")} 100,100`}
                fill="var(--secondary)"
                fillOpacity=".28"
              />
              <polyline
                points={points("completed")}
                fill="none"
                stroke="var(--secondary)"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            </>
          )}
        </svg>
        <span
          className="absolute inset-y-0 border-l border-dashed border-foreground/40"
          style={{ left: x(highlighted) + "%" }}
        >
          <span
            className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-primary ring-4 ring-primary/20"
            style={{ top: y(current.total) + "%" }}
          />
        </span>
        <input
          type="range"
          aria-label="Hora de corte de las citas acumuladas"
          aria-valuetext={`Hasta las ${label(highlighted)}, ${current.total} citas, ${current.completed} completadas`}
          className="peer absolute inset-0 h-full w-full cursor-crosshair opacity-0"
          min={0}
          max={last}
          value={highlighted}
          onChange={(event) => setSelectedHour(hours[event.currentTarget.valueAsNumber].hour)}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-sm peer-focus-visible:ring-2 peer-focus-visible:ring-ring"
        />
        {[0, Math.floor(last / 2), last].map((index) => (
          <span
            key={index}
            className="absolute top-full mt-2 -translate-x-1/2 text-[11px] text-muted"
            style={{ left: x(index) + "%" }}
          >
            {label(index)}
          </span>
        ))}
      </div>
    </figure>
  );
}
