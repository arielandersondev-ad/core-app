"use client";

import { Skeleton } from "@app/ui/skeleton";
import { Icon } from "@app/ui/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Component, type ReactNode, useEffect, useRef, useState } from "react";
import { ProcedureTags } from "@/features/clinical-encounter/components/procedure-classification";
import { clinicalEncounterQueryKeys } from "@/features/clinical-encounter/api/query-options";
import { getClinicalEncounterDataSource } from "@/features/clinical-encounter/services/clinical-encounter.service";
import { formatDateTimeShort } from "@/features/clinical-encounter/utils/dates";
import { useTimeZoneResolver } from "@/shared/time/use-time-zone";
import { encounterMarks, toothTimeline } from "./tooth-timeline";
import { patientDetailOptions } from "@/features/patient/api/query-options";
import { PatientTabs } from "@/features/patient/components/patient-tabs";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { fetchCurrentSession } from "@/infrastructure/auth/client-session";
import { ApiError } from "@/infrastructure/http/api-error";
import { assertSameSessionContext } from "@/infrastructure/auth/session-context";
import { PageContainer, PageHeader } from "@/shared/components/layout";
import { isModuleEnabled } from "@/shared/plan/plan-access";
import { findings, interventions } from "./classification";
import { ToothProcedures } from "./tooth-procedures";
import catalog from "./catalog.json";
import type { Mark, Revision, RevisionDetail, Selection } from "./types";

const Viewer = dynamic(() => import("./odontogram-viewer"), {
  ssr: false,
  loading: () => <Skeleton layout="odontogram" message="Cargando visor 3D…" />,
});
const teeth: Record<string, { dentition: string; name: string; surfaces: Record<string, string> }> = catalog.teeth;
const surfaces: Record<string, string> = { M: "Mesial", D: "Distal", V: "Vestibular", L: "Lingual", P: "Palatina", I: "Incisal", O: "Oclusal" };
const EMPTY_STATE: Record<string, Mark> = {};
const EMPTY_MARK: Mark = { finding: "", intervention: "" };
const control = "min-h-11 rounded-lg border border-border bg-background px-3 py-2";
const facePositions: Record<string, string> = {
  V: "col-start-2 row-start-1", M: "col-start-1 row-start-2", D: "col-start-3 row-start-2",
  I: "col-start-2 row-start-2", O: "col-start-2 row-start-2", P: "col-start-2 row-start-3", L: "col-start-2 row-start-3",
};
type Dentition = "permanent" | "primary" | "mixed";
type SaveRevision = {
  clinicalDate: string; operationId: string; expectedRevision: number; state: Record<string, Mark>;
  clinicalEncounterId?: string; correctionOfRevisionId?: string; correctionReason?: string;
};
type Draft = { revision: number; changes: Record<string, Mark> };

function DentitionIcon({ dentition }: { dentition: Dentition }) {
  const permanentTooth = "M3 7c0-2.5 3-3 5-1.5 2-1.5 5-1 5 1.5 0 2.7-1.3 4.2-1.8 7.5L10.5 18c-.3 1-1.4.9-1.6-.1l-.5-3.2c-.1-.5-.7-.5-.8 0l-.5 3.2c-.2 1-1.3 1.1-1.6.1l-.7-3.5C4.3 11.2 3 9.7 3 7Z";
  const primaryTooth = "M3 9c0-2.2 2.5-3 5-1.4 2.5-1.6 5-.8 5 1.4 0 1.7-1 3.3-1.5 5l-.7 2.3c-.3.8-1.2.7-1.4-.1l-.6-2.1a.8.8 0 0 0-1.6 0l-.6 2.1c-.2.8-1.1.9-1.4.1L4.5 14C4 12.3 3 10.7 3 9Z";
  return <svg aria-hidden="true" className="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
    {dentition !== "primary" && <path d={permanentTooth} transform={dentition === "mixed" ? "translate(-1 0)" : "translate(4 0)"} />}
    {dentition !== "permanent" && <path d={primaryTooth} transform={dentition === "mixed" ? "translate(12 4) scale(.85)" : "translate(4 0)"} />}
  </svg>;
}

function quadrant(n: number, count: number, right: boolean) {
  return Array.from({ length: count }, (_, i) => String(n * 10 + (right ? count - i : i + 1)));
}

const arcs = [
  { label: "Permanente superior", type: "permanent", sides: [quadrant(1, 8, true), quadrant(2, 8, false)] },
  { label: "Temporal superior", type: "primary", sides: [quadrant(5, 5, true), quadrant(6, 5, false)] },
  { label: "Temporal inferior", type: "primary", sides: [quadrant(8, 5, true), quadrant(7, 5, false)] },
  { label: "Permanente inferior", type: "permanent", sides: [quadrant(4, 8, true), quadrant(3, 8, false)] },
];
function describe(mark?: Mark) {
  return [mark?.finding && findings[mark.finding], mark?.intervention && interventions[mark.intervention]].filter(Boolean).join(" · ") || "Sin registro";
}
function civilDate(value: string) { return value.slice(0, 10); }

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, cache: "no-store", headers: { "Content-Type": "application/json" } });
  const body = await response.json();
  if (!response.ok) throw new ApiError(response.status, typeof body.message === "string" ? body.message : "No se pudo consultar el odontograma.");
  return body as T;
}

class ViewerErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <p role="alert">El modelo 3D no se pudo cargar. Cambia a 2D para continuar.</p> : this.props.children;
  }
}

export function OdontogramPage({ patientId, clinicalEncounterId, requestedTooth, mode }: {
  patientId: string;
  clinicalEncounterId?: string;
  requestedTooth?: string;
  mode?: "history" | "finding";
}) {
  const historyPanel = useRef<HTMLElement>(null);
  const initialTooth = requestedTooth && Object.hasOwn(teeth, requestedTooth) ? requestedTooth : null;
  const initialDentition = initialTooth && teeth[initialTooth].dentition === "primary" ? "primary" : "permanent";
  const [previousTarget, setPreviousTarget] = useState({ initialTooth, mode });
  const session = useAuthenticatedSession();
  const patient = useQuery({ ...patientDetailOptions(patientId), enabled: isModuleEnabled(session.plan, "patients") });
  const [dentition, setDentition] = useState<Dentition>(initialDentition);
  const [toothSearch, setToothSearch] = useState(initialTooth ?? "");
  const [searchError, setSearchError] = useState(false);
  const [is3d, setIs3d] = useState(false);
  const [tooth, setTooth] = useState<string | null>(initialTooth);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [visitId, setVisitId] = useState("");
  const [historical, setHistorical] = useState("");
  const [compare, setCompare] = useState("");
  const [date, setDate] = useState("");
  const [correction, setCorrection] = useState<{ id: string; reason: string } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [retryOperation, setRetryOperation] = useState<{ signature: string; id: string } | null>(null);
  const mayRead = session.permissions.includes("dentistry:encounters:read");
  const mayWrite = session.permissions.includes("dentistry:encounters:update") && isModuleEnabled(session.plan, "odontogram");
  const url = `/api/dentistry/patients/${encodeURIComponent(patientId)}/odontogram/revisions`;
  const client = useQueryClient();
  const rootKey = ["patients", patientId, "odontogram"] as const;
  const revisions = useQuery({
    queryKey: rootKey, enabled: mayRead,
    queryFn: ({ signal }) => request<Revision[]>(url, { signal }),
  });
  const latest = revisions.data?.[0];
  const timeZoneOf = useTimeZoneResolver();
  const canReadHistory = mayRead && isModuleEnabled(session.plan, "patients");
  const history = useQuery({
    queryKey: [...clinicalEncounterQueryKeys.lists(patientId), "tooth-timeline", tooth],
    enabled: canReadHistory && !!tooth,
    queryFn: async ({ signal }) => {
      const source = getClinicalEncounterDataSource();
      const filters = { toothNumber: tooth ?? undefined, pageSize: 100 };
      const first = await source.list(patientId, { ...filters, page: 1 });
      const encounters = [...first.items];
      for (let page = 2; page <= first.pagination.totalPages; page++) {
        signal.throwIfAborted();
        const next = await source.list(patientId, { ...filters, page });
        encounters.push(...next.items);
      }
      return encounters;
    },
  });
  const timeline = tooth && canReadHistory ? toothTimeline(history.data ?? [], tooth) : [];
  const visit = timeline.find((entry) => entry.id === visitId);
  const visitIndex = visit ? timeline.indexOf(visit) : -1;
  function viewVisit(id: string) {
    setVisitId(id);
    setHistorical("");
    setCompare("");
    setSelection(null);
  }
  const revisionId = historical || latest?.id || "";
  const item = useQuery({
    queryKey: [...rootKey, revisionId], enabled: mayRead && !!revisionId,
    queryFn: ({ signal }) => request<RevisionDetail>(`${url}/${encodeURIComponent(revisionId)}`, { signal }),
  });
  const baseline = useQuery({
    queryKey: [...rootKey, compare], enabled: mayRead && !!compare,
    queryFn: ({ signal }) => request<RevisionDetail>(`${url}/${encodeURIComponent(compare)}`, { signal }),
  });
  const mutation = useMutation({
    mutationFn: async (payload: SaveRevision) => {
      assertSameSessionContext(session, await fetchCurrentSession());
      return request<RevisionDetail>(url, { method: "POST", body: JSON.stringify(payload) });
    },
    onSuccess: async (updated) => {
      setDraft(null);
      setCorrection(null);
      setRetryOperation(null);
      client.setQueryData<Revision[]>(rootKey, (old) => [updated, ...(old ?? []).filter((r) => r.id !== updated.id)]);
      client.setQueryData([...rootKey, updated.id], updated);
      await client.invalidateQueries({ queryKey: rootKey });
    },
  });
  const state = item.data?.state ?? EMPTY_STATE;
  const expected = latest?.revisionNumber ?? 0;
  const snapshot = { ...state };
  if (!historical && draft?.revision === expected) {
    for (const [key, value] of Object.entries(draft.changes)) {
      if (value.finding || value.intervention) snapshot[key] = value;
      else delete snapshot[key];
    }
  }
  // Las marcas de consulta nunca se incluyen implícitamente al guardar una evolución manual.
  const visualState = visit ? encounterMarks([visit], timeZoneOf) : { ...snapshot };
  if (!visit && !historical && !correction) {
    const additions = encounterMarks(timeline, timeZoneOf, latest);
    for (const [key, addition] of Object.entries(additions)) {
      if (draft?.changes[key]) continue;
      visualState[key] = {
        finding: addition.finding || state[key]?.finding || "",
        intervention: addition.intervention || state[key]?.intervention || "",
      };
    }
  }
  const fieldKey = selection ? selection.tooth + "/" + selection.surface : "";
  const mark = visualState[fieldKey] ?? EMPTY_MARK;
  const compareState = baseline.data?.state ?? EMPTY_STATE;
  const differences = [...new Set([...Object.keys(state), ...Object.keys(compareState)])].filter((key) => describe(state[key]) !== describe(compareState[key]));
  const hasError = revisions.isError;
  const pending = revisions.isPending;
  const revisionPending = !!revisionId && item.isPending;
  const hasConflict = !!draft && draft.revision !== expected;
  const viewerDentition = dentition === "mixed" ? (tooth && teeth[tooth].dentition === "primary" ? "primary" : "permanent") : dentition;

  useEffect(() => {
    if (mode === "history" && !pending && mayRead) {
      historyPanel.current?.focus({ preventScroll: true });
      historyPanel.current?.scrollIntoView({ block: "start" });
    }
  }, [mode, pending, mayRead, initialTooth]);

  // Otra orden en la misma ficha cambia la selección sin desmontar el borrador.
  if (previousTarget.initialTooth !== initialTooth || previousTarget.mode !== mode) {
    setPreviousTarget({ initialTooth, mode });
    setTooth(initialTooth);
    setToothSearch(initialTooth ?? "");
    setDentition(initialDentition);
    setSelection(null);
    setVisitId("");
    setSearchError(false);
    if (!correction) setHistorical("");
  }

  function choose(next: string, surface?: string) {
    if (next !== tooth) setVisitId("");
    setTooth(next);
    setSelection(surface ? { tooth: next, surface } : null);
  }

  function edit(next: Mark) {
    setDraft({ revision: draft?.revision ?? expected, changes: { ...draft?.changes, [fieldKey]: next } });
  }

  function save() {
    if (visit || !draft || hasConflict || historical || !mayWrite || !date || pending || hasError || revisionPending || item.isError) return;
    const payload = {
      clinicalDate: date, expectedRevision: expected, state: snapshot, clinicalEncounterId: correction ? undefined : clinicalEncounterId,
      correctionOfRevisionId: correction?.id, correctionReason: correction?.reason.trim(),
    };
    const signature = JSON.stringify(payload);
    const operationId = retryOperation?.signature === signature ? retryOperation.id : crypto.randomUUID();
    setRetryOperation({ signature, id: operationId });
    mutation.mutate({ ...payload, operationId });
  }

  return <PageContainer>
    <PageHeader title={patient.data?.fullName ?? "Odontograma"} description={patient.data ? "Odontograma" : undefined} />
    <PatientTabs patientId={patientId} active="odontogram" />
    {!mayRead ? <p role="alert">No tienes permiso para consultar el odontograma.</p> : hasError ?
      <div role="alert" className="space-y-2">
        <p>{revisions.error instanceof ApiError && [403, 404].includes(revisions.error.status)
          ? "El paciente no está disponible para tu sesión."
          : "El servicio clínico no pudo cargar el historial del odontograma."}</p>
        <button type="button" className={control} onClick={() => void revisions.refetch()}>Reintentar</button>
      </div> : pending ?
        <Skeleton layout="odontogram" message="Cargando odontograma…" /> :
        <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
          <section className="ui-surface space-y-4 p-3 sm:p-5" aria-label="Piezas dentales">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 flex-wrap gap-2">
                {([["permanent", "Permanente"], ["primary", "Temporal"], ["mixed", "Mixta"]] as const).map(([value, label]) => (
                  <button key={value} type="button" aria-label={label} title={label}
                    className={control + " inline-flex items-center gap-1.5 aria-pressed:bg-primary/15"} aria-pressed={dentition === value} onClick={() => {
                    setDentition(value);
                    if (tooth && value !== "mixed" && teeth[tooth].dentition !== value) { setTooth(null); setVisitId(""); setSelection(null); }
                  }}><DentitionIcon dentition={value} />{label[0]}</button>
                ))}
              </div>
              <div role="group" aria-label="Vista del odontograma" className="flex shrink-0 gap-1">
                {[false, true].map((mode) => {
                  const label = mode ? "Ver en 3D" : "Ver en 2D";
                  return <button key={label} type="button" aria-label={label} title={label} aria-pressed={is3d === mode}
                    className="grid size-11 place-items-center rounded-lg border border-border aria-pressed:border-primary aria-pressed:bg-primary/15"
                    onClick={() => setIs3d(mode)}>
                    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
                      {mode ? <path d="M12 2.5 21 7.5v9l-9 5-9-5v-9l9-5ZM3 7.5l9 5 9-5m-9 5v9" /> :
                        <rect x="4" y="4" width="16" height="16" rx="1" />}
                    </svg>
                  </button>;
                })}
              </div>
            </div>
            {mayWrite && mode === "finding" && tooth && tooth === initialTooth && !selection && (
              <p role="status" className="rounded-xl bg-[var(--primary-subtle)] p-3 text-sm">
                Pieza {tooth}. Selecciona la superficie, revisa el hallazgo y la fecha antes de guardar la evolución.
              </p>
            )}
            <form className="flex min-w-0 flex-wrap items-end gap-2" onSubmit={(event) => {
              event.preventDefault();
              const number = toothSearch.trim();
              if (!Object.hasOwn(teeth, number)) { setSearchError(true); return; }
              setSearchError(false);
              if (dentition !== "mixed" && teeth[number].dentition !== dentition) {
                setDentition(teeth[number].dentition === "primary" ? "primary" : "permanent");
              }
              if (tooth !== number) choose(number);
            }}>
              <label className="grid min-w-0 flex-1 basis-36 gap-1">Buscar pieza por número
                <input className={control + " w-full min-w-0"} type="search" inputMode="numeric" placeholder="Ej. 36"
                  maxLength={2} value={toothSearch} onChange={(event) => {
                    setToothSearch(event.target.value.replace(/\D/g, "")); setSearchError(false);
                  }} />
              </label>
              <button type="submit" className={control} disabled={!toothSearch}>Buscar</button>
              {searchError && <p role="alert" className="w-full text-sm">No hay una pieza con ese número FDI.</p>}
            </form>
            <label className="grid min-w-0 gap-1 sm:hidden">Pieza dental
              <select className={control + " w-full min-w-0"} value={tooth ?? ""} onChange={(event) => {
                if (event.target.value) choose(event.target.value);
                else { setTooth(null); setVisitId(""); setSelection(null); }
              }}>
                <option value="">Selecciona una pieza</option>
                {arcs.filter((arc) => dentition === "mixed" || arc.type === dentition).map((arc) =>
                  <optgroup key={arc.label} label={arc.label}>
                    {arc.sides.flat().map((number) => <option key={number} value={number}>{number} · {teeth[number].name}</option>)}
                  </optgroup>)}
              </select>
            </label>
            <div className="hidden space-y-3 sm:block">
              <div className="flex justify-between gap-2 text-xs text-muted"><span>Derecha del paciente</span><span>Izquierda del paciente</span></div>
              {arcs.filter((arc) => dentition === "mixed" || arc.type === dentition).map((arc) =>
                <section key={arc.label} className="space-y-1">
                  <h2 className="text-sm font-medium">{arc.label}</h2>
                  <div className="grid grid-cols-2 gap-3">
                    {arc.sides.map((side) => <div key={side[0]} className="grid grid-cols-2 gap-1 sm:grid-cols-4 2xl:grid-cols-8">
                      {side.map((number) => <button key={number} type="button" aria-pressed={tooth === number}
                        className="min-h-11 rounded-lg border border-border aria-pressed:bg-primary/15"
                        aria-label={`${number} · ${teeth[number].name}`}
                        onClick={() => { if (tooth !== number) choose(number); }}>
                        {number}{Object.keys(visualState).some((key) => key.startsWith(number + "/")) ? <span aria-label="con registros"> •</span> : null}
                      </button>)}
                    </div>)}
                  </div>
                </section>)}
            </div>
            {tooth && !historical && !correction && timeline.length > 0 && (
              <section aria-label="Línea de tiempo" className="min-w-0 space-y-2 border-t border-border pt-3">
                <label className="grid min-w-0 gap-1 text-sm font-medium">Línea de tiempo · Pieza {tooth}
                  <select className={control + " w-full min-w-0"} value={visit?.id ?? ""} onChange={(event) => viewVisit(event.target.value)}>
                    <option value="">Vista actual</option>
                    {timeline.map((entry) => <option key={entry.id} value={entry.id}>
                      {formatDateTimeShort(entry.startedAt, timeZoneOf(entry.branchId))} · {entry.procedures[0].description}
                    </option>)}
                  </select>
                </label>
                <div className="flex items-center gap-2">
                  <button type="button" aria-label="Atención anterior" className={control + " disabled:opacity-40"}
                    disabled={visitIndex + 1 >= timeline.length} onClick={() => viewVisit(timeline[visitIndex + 1].id)} title="Atención anterior"><Icon name="left" /></button>
                  <input type="range" aria-label="Fecha de atención" className="min-w-0 flex-1 accent-primary"
                    min={0} max={timeline.length} value={timeline.length - visitIndex - 1}
                    aria-valuetext={visit ? formatDateTimeShort(visit.startedAt, timeZoneOf(visit.branchId)) : "Vista actual"}
                    onChange={(event) => viewVisit(timeline[timeline.length - 1 - Number(event.target.value)]?.id ?? "")} />
                  <button type="button" aria-label="Atención siguiente" className={control + " disabled:opacity-40"}
                    disabled={!visit} onClick={() => viewVisit(timeline[visitIndex - 1]?.id ?? "")} title="Atención siguiente"><Icon name="right" /></button>
                </div>
                {visit && <p role="status" className="text-sm">
                  Solo se muestran las marcas de esta atención.{" "}
                  <button type="button" className="text-primary underline" onClick={() => viewVisit("")}>Ver actual</button>
                </p>}
              </section>
            )}
            {is3d && <ViewerErrorBoundary key={viewerDentition}>
              <Viewer dentition={viewerDentition} selection={selection} activeTooth={tooth} state={visualState} onSelect={(hit) => choose(hit.tooth, hit.surface)} />
            </ViewerErrorBoundary>}
            {tooth && <div>
              <h2 className="workspace-heading mb-2">{tooth} · {teeth[tooth].name}</h2>
              <div className="grid max-w-sm grid-cols-3 gap-1" aria-label="Superficies de la pieza">
                {Object.keys(teeth[tooth].surfaces).map((surface) => {
                  const surfaceMark = visualState[tooth + "/" + surface];
                  const tint = surfaceMark?.finding && surfaceMark.intervention
                    ? "bg-linear-to-br from-sky-400/35 from-50% to-gray-700/35 to-50%"
                    : surfaceMark?.finding ? "bg-sky-400/35" : surfaceMark?.intervention ? "bg-gray-700/35" : "";
                  return <button type="button" key={surface}
                    className={`min-h-11 rounded-lg border border-border px-1 text-xs aria-pressed:border-[#10264f] aria-pressed:bg-[#10264f]/20 aria-pressed:ring-1 aria-pressed:ring-[#10264f] dark:aria-pressed:ring-[#547bb8] sm:text-sm ${tint} ${facePositions[surface]}`}
                    aria-pressed={selection?.surface === surface}
                    aria-label={surfaceMark ? surfaces[surface] + " · " + describe(surfaceMark) : surfaces[surface]}
                    onClick={() => choose(tooth, surface)}>{surfaces[surface]}{surfaceMark ? " •" : ""}</button>;
                })}
              </div>
              <div className="mt-2 flex flex-wrap gap-3 text-xs">
                <span><span className="inline-block size-3 rounded-sm bg-sky-400/35" /> Hallazgo</span>
                <span><span className="inline-block size-3 rounded-sm bg-gray-700/35" /> Procedimiento</span>
              </div>
            </div>}
            {tooth && isModuleEnabled(session.plan, "patients") && (
              <ToothProcedures
                key={patientId + "/" + tooth}
                patientId={patientId}
                toothNumber={tooth}
                history={history}
                selected={visit}
                onView={viewVisit}
                canRegister={!visit && !historical && !correction && session.permissions.includes("dentistry:encounters:create")
                  && isModuleEnabled(session.plan, "procedures")}
              />
            )}
            {is3d && dentition === "mixed" && <p className="text-xs text-muted">El visor muestra la dentición de la pieza seleccionada.</p>}
            {is3d && <a className="text-xs text-primary underline" href={`/odontogram/${catalog.version}/FUENTES.txt`}>Créditos y licencia de los modelos</a>}
          </section>
          <section ref={historyPanel} tabIndex={-1} className="ui-surface space-y-4 p-3 sm:p-5" aria-label="Historial odontológico">
            {mode === "history" && !revisions.data?.length && <p role="status">No hay revisiones registradas.</p>}
            {visit && <div className="space-y-2 text-sm">
              <h2 className="workspace-heading">Atención del {formatDateTimeShort(visit.startedAt, timeZoneOf(visit.branchId))}</h2>
              {visit.procedures.map((procedure) => <div key={procedure.id} className="[overflow-wrap:anywhere]">
                {procedure.description}
                <ProcedureTags value={procedure} />
                {!procedure.surfaces?.length && <p className="text-muted">Sin superficie registrada</p>}
              </div>)}
              <button type="button" className="text-primary underline" onClick={() => viewVisit("")}>Volver a la vista actual</button>
            </div>}
            {!visit && revisions.data?.length ? <>
            <label className="grid gap-1">Revisión
              <select className={control + " w-full min-w-0"} value={historical} onChange={(event) => { setVisitId(""); setHistorical(event.target.value); }}>
                <option value="">Actual{latest ? ` · ${civilDate(latest.clinicalDate)}` : " · Sin registros"}</option>
                {revisions.data?.map((r) => <option key={r.id} value={r.id}>{civilDate(r.clinicalDate)} · Revisión {r.revisionNumber}</option>)}
              </select>
            </label>
            {revisionPending && <p role="status">Cargando revisión…</p>}
            {item.isError && <p role="alert">No se pudo cargar la revisión.</p>}
            {item.data?.encounterVoided && <p role="alert">Atención anulada. Revisa las marcas y registra una adenda si corresponde.</p>}
            {item.data?.procedureIds?.length ? <p className="text-sm">Evolución generada al finalizar la atención · {item.data.procedureIds.length} registros</p> : null}
            {item.data?.correctionReason && <p>Adenda · {item.data.correctionReason}</p>}
            {item.data?.clinicalEncounterId && <Link className="text-primary underline" href={`/patients/${encodeURIComponent(patientId)}/clinical-encounters/${item.data.clinicalEncounterId}`}>Ver atención vinculada</Link>}
            {historical && item.data && mayWrite && <button type="button" className={control} onClick={() => {
              setCorrection({ id: historical, reason: "" }); setHistorical("");
            }}>Registrar adenda de esta revisión</button>}
            {item.data && <p className="text-sm text-muted">
              Revisión {item.data.revisionNumber} · {civilDate(item.data.clinicalDate)}
              {item.data.authorName ? ` · Registrada por ${item.data.authorName}` : ""}
            </p>}
            </> : null}
            {!visit && !latest && <p className="text-sm text-muted">
              {timeline.length ? "Vista basada en las atenciones completadas de esta pieza." : "Sin revisiones guardadas."}
            </p>}
            {!visit && tooth && !selection && Object.keys(teeth[tooth].surfaces).map((face) => {
              const value = visualState[tooth + "/" + face];
              return value && <button key={face} type="button" className="block text-left text-sm text-primary underline"
                onClick={() => choose(tooth, face)}>{surfaces[face]} · {describe(value)}</button>;
            })}
            <p role="status">{selection ? `${selection.tooth} · ${surfaces[selection.surface]} · ${describe(mark)}` : tooth ? "Selecciona una superficie." : "Selecciona una pieza y una superficie."}</p>
            {!visit && !historical && mayWrite && selection && !revisionPending && !item.isError && <form className="grid min-w-0 grid-cols-1 gap-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
              <label className="grid gap-1">Fecha clínica<input className={control + " w-full min-w-0"} required type="date" min={latest && civilDate(latest.clinicalDate)} value={date} onChange={(e) => setDate(e.target.value)} /></label>
              <label className="grid gap-1">Hallazgo<select className={control + " w-full min-w-0"} value={mark.finding} onChange={(e) => edit({ ...mark, finding: e.target.value as Mark["finding"] })}>
                {Object.entries({ "": "Sin registrar", ...findings }).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select></label>
              <label className="grid gap-1">Intervención<select className={control + " w-full min-w-0"} value={mark.intervention} onChange={(e) => edit({ ...mark, intervention: e.target.value as Mark["intervention"] })}>
                {Object.entries({ "": "Sin registrar", ...interventions }).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select></label>
              {clinicalEncounterId && !correction && <p className="text-sm text-muted">La evolución se vinculará a la atención de origen.</p>}
              {correction && <label className="grid gap-1">Motivo de la adenda<input className={control + " w-full min-w-0"} required maxLength={500} value={correction.reason} onChange={(e) => setCorrection({ ...correction, reason: e.target.value })} /></label>}
              <button type="submit" disabled={!draft || mutation.isPending || hasConflict} className={control + " border-primary bg-primary/15 disabled:opacity-50"}>Guardar evolución</button>
            </form>}
            {hasConflict && <p role="alert">Hay una revisión más reciente. El borrador sigue disponible.</p>}
            {!visit && draft && <button type="button" className={control} onClick={() => { setDraft(null); setCorrection(null); mutation.reset(); void revisions.refetch(); }}>Descartar borrador y actualizar</button>}
            {mutation.isError && <p role="alert">{mutation.error.message} <button type="button" onClick={() => void revisions.refetch()} className="underline"><Icon name="refresh" /> Actualizar historial</button></p>}
            {!historical && !mayWrite && <p className="text-sm text-muted">Consulta de solo lectura.</p>}
            {!visit && revisions.data?.length ? <>
            <label className="grid gap-1">Comparar con
              <select className={control + " w-full min-w-0"} value={compare} onChange={(event) => setCompare(event.target.value)}>
                <option value="">Selecciona una revisión</option>
                {revisions.data?.map((r) => <option key={r.id} value={r.id}>{civilDate(r.clinicalDate)} · Revisión {r.revisionNumber}</option>)}
              </select>
            </label>
            {compare && (baseline.isPending ? <p role="status">Cargando comparación…</p> : baseline.isError ? <p role="alert">No se pudo cargar la comparación.</p> :
              differences.length ? <ul className="list-disc space-y-1 pl-5">{differences.map((key) => {
                const [number, surface] = key.split("/");
                return <li key={key}>{number} · {surfaces[surface]} · {describe(compareState[key])} → {describe(state[key])}</li>;
              })}</ul> : <p>Las revisiones coinciden.</p>)}
            </> : null}
          </section>
        </div>}
  </PageContainer>;
}
