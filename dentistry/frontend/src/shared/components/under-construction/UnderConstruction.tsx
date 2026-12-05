"use client";

// El barrel de @app/ui reexporta componentes con hooks (Modal); importarlo desde un
// Server Component rompe `next build`, así que la pantalla se renderiza como cliente.
import Link from "next/link";
import { Badge } from "@app/ui";
import { PageContainer, PageHeader } from "@/shared/components/layout";
import styles from "./under-construction.module.css";

export type UnderConstructionProps = {
  /** Nombre visible del módulo, p.ej. "Servicios". */
  module: string;
  /** Una línea con lo que traerá el módulo. */
  description: string;
  /** Funciones previstas, en el orden en que se mostrarán. */
  upcoming?: readonly string[];
};

const BLOCK_W = 40;
const BLOCK_H = 24;
const TOWER_X = [430, 470, 510] as const;
/** Filas completas de la torre, de abajo arriba. */
const FULL_ROWS = [196, 172, 148, 124, 100] as const;
/** Fila superior a medio construir: el último hueco lo llena el cuervo. */
const TOP_ROW_Y = 76;
const SLOT_X = 510;

/** Ilustración: la hormiga trae bloques y el cuervo los sube a la torre. */
function ConstructionScene({ label }: { label: string }) {
  return (
    <svg viewBox="0 0 640 260" role="img" aria-label={label} className={styles.scene}>
      <rect x="0" y="0" width="640" height="260" rx="16" className={styles.sky} />
      <rect x="0" y="220" width="640" height="40" className={styles.ground} />
      <line x1="16" y1="220" x2="624" y2="220" className={styles.groundLine} />

      {/* Grúa de andamio junto a la torre */}
      <path d="M574 220 V52 H496 M574 72 L554 52 M574 92 L534 52" className={styles.crane} />

      {/* Torre a medio construir */}
      {FULL_ROWS.map((y, row) =>
        TOWER_X.map((x) => (
          <rect
            key={`${x}-${y}`}
            x={x}
            y={y}
            width={BLOCK_W}
            height={BLOCK_H}
            rx="3"
            className={row % 2 === 0 ? styles.block : styles.blockAlt}
          />
        )),
      )}
      {TOWER_X.filter((x) => x !== SLOT_X).map((x) => (
        <rect key={`top-${x}`} x={x} y={TOP_ROW_Y} width={BLOCK_W} height={BLOCK_H} rx="3" className={styles.block} />
      ))}
      <rect x={SLOT_X} y={TOP_ROW_Y} width={BLOCK_W} height={BLOCK_H} rx="3" className={styles.slot} />
      <rect
        x={SLOT_X}
        y={TOP_ROW_Y}
        width={BLOCK_W}
        height={BLOCK_H}
        rx="3"
        className={`${styles.block} ${styles.placedBlock}`}
      />

      {/* Pila de bloques que trae la hormiga */}
      <rect x="352" y="196" width={BLOCK_W} height={BLOCK_H} rx="3" className={styles.cargo} />
      <rect x="392" y="196" width={BLOCK_W - 8} height={BLOCK_H} rx="3" className={styles.cargo} />
      <rect x="370" y="172" width={BLOCK_W} height={BLOCK_H} rx="3" className={styles.cargo} />

      {/* Hormiga con un bloque en la espalda; camina hacia la pila */}
      <g transform="translate(170 0)">
        <g className={styles.antWalk}>
          <g className={styles.legsA}>
            <line x1="10" y1="209" x2="2" y2="219" className={styles.creatureLine} />
            <line x1="18" y1="209" x2="20" y2="219" className={styles.creatureLine} />
          </g>
          <g className={styles.legsB}>
            <line x1="14" y1="209" x2="10" y2="219" className={styles.creatureLine} />
            <line x1="20" y1="209" x2="28" y2="219" className={styles.creatureLine} />
          </g>
          <g className={styles.antBob}>
            <rect x="-6" y="181" width="24" height="17" rx="3" className={styles.cargo} transform="rotate(-6 6 190)" />
            <ellipse cx="2" cy="205" rx="10" ry="7" className={styles.creature} />
            <ellipse cx="15" cy="204" rx="6" ry="5" className={styles.creature} />
            <circle cx="26" cy="201" r="5.5" className={styles.creature} />
            <path d="M28 197 Q32 188 38 187 M26 196 Q28 188 33 185" className={styles.creatureLine} />
          </g>
        </g>
      </g>

      {/* Cuervo que sube un bloque desde la pila hasta el hueco de la torre */}
      <g transform="translate(372 150)">
        <g className={styles.crowFlight}>
          <g className={styles.crowCargo}>
            <rect x="0" y="0" width={BLOCK_W} height={BLOCK_H} rx="3" className={styles.block} />
          </g>
          <line x1="14" y1="-1" x2="16" y2="-12" className={styles.creatureLine} />
          <line x1="26" y1="-1" x2="24" y2="-12" className={styles.creatureLine} />
          <polygon points="4,-22 -12,-30 -10,-15" className={styles.creature} />
          <ellipse cx="20" cy="-22" rx="18" ry="11" className={styles.creature} />
          <circle cx="38" cy="-32" r="8" className={styles.creature} />
          <circle cx="40.5" cy="-34" r="1.8" className={styles.eye} />
          <polygon points="45,-34 56,-30 45,-27" className={styles.beak} />
          <path d="M6 -26 Q18 -52 34 -28 Z" className={`${styles.creature} ${styles.wing}`} />
        </g>
      </g>
    </svg>
  );
}

/** Pantalla de un módulo que todavía se está construyendo. No consulta la API. */
export function UnderConstruction({ module, description, upcoming = [] }: UnderConstructionProps) {
  return (
    <PageContainer maxWidth="max-w-4xl">
      <PageHeader
        title={`${module} — en construcción`}
        description={description}
        badge={<Badge variant="warning">Pronto</Badge>}
      />

      <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-xs">
        <ConstructionScene
          label={`Ilustración: una hormiga trae bloques en la espalda y un cuervo los sube a una torre a medio construir. ${module} está en construcción.`}
        />
        <div className="flex flex-col gap-3 border-t border-border p-4 sm:p-6">
          <p className="text-sm text-foreground">
            Estamos levantando este módulo bloque a bloque. Muy pronto estará disponible en tu clínica.
          </p>
          {upcoming.length > 0 && (
            <div>
              <h2 className="font-display text-sm font-semibold text-foreground">Lo que traerá</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
                {upcoming.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          <Link
            href="/dashboard"
            className="inline-flex w-fit rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            Volver al inicio
          </Link>
        </div>
      </section>
    </PageContainer>
  );
}
