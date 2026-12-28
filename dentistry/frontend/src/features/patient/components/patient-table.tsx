import { Icon } from "@app/ui/icons";
import { normalizePhoneNumber } from "@/shared/utils/whatsapp-generator";
import Link from "next/link";
import type { PatientDto } from "@/features/patient/types/patient";

function WhatsAppLink({ patient }: { patient: PatientDto }) {
  const number = normalizePhoneNumber(patient.phone ?? "");
  if (!number) return null;
  return (
    <a className="ui-icon-action" aria-label={"Abrir WhatsApp de " + patient.fullName} title="Abrir WhatsApp"
      href={`https://wa.me/${number}`} target="_blank" rel="noopener noreferrer">
      <Icon name="whatsapp" size={20} />
    </a>
  );
}

export function PatientTable({ patients }: { patients: PatientDto[] }) {
  return (
    <>
      {/* Vista Móvil: Tarjetas (< 768px / md) */}
      <div className="grid grid-cols-1 gap-3 md:hidden">
        {patients.map((patient) => (
          <article
            key={patient.id}
            className="ui-surface p-4 hover:border-primary/40 transition-colors"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  aria-hidden="true"
                  className="w-10 h-10 rounded-full bg-primary-subtle flex items-center justify-center text-primary text-xs font-display font-bold shrink-0"
                >
                  {`${patient.firstName[0] ?? ""}${patient.lastName[0] ?? ""}`.toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/patients/${encodeURIComponent(patient.id)}`}
                    className="text-sm font-display font-semibold text-primary hover:underline truncate block"
                  >
                    {patient.fullName}
                  </Link>
                  <p className="text-[11px] font-mono text-muted truncate">
                    {patient.email || "—"}
                  </p>
                </div>
              </div>
              <span
                className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium shrink-0 ${
                  patient.status === "ACTIVE"
                    ? "bg-success-subtle text-success"
                    : "bg-neutral-subtle text-muted"
                }`}
              >
                {patient.status === "ACTIVE" ? "Activo" : "Inactivo"}
              </span>
            </div>

            <div className="mt-3.5 grid grid-cols-2 gap-2.5 border-t border-border pt-3 text-xs">
              <div>
                <span className="ui-caption block mb-0.5">
                  <Icon name="phone" size={14} /> Teléfono
                </span>
                {patient.phone ? (
                  <a
                    href={`tel:${patient.phone}`}
                    className="font-mono text-primary font-medium hover:underline inline-block"
                  >
                    {patient.phone}
                  </a>
                ) : (
                  <span className="font-mono text-muted">—</span>
                )}
              </div>
              <div>
                <span className="ui-caption block mb-0.5">
                  <Icon name="receipt" size={14} /> Documento
                </span>
                <span className="text-foreground">
                  {patient.documentNumber
                    ? `${patient.documentType || "CI"} ${patient.documentNumber}`
                    : "—"}
                </span>
              </div>
              <div>
                <span className="ui-caption block mb-0.5">
                  <Icon name="calendar" size={14} /> F. Nacimiento
                </span>
                <span className="text-muted">
                  {patient.birthDate?.split("-").reverse().join("/") || "—"}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <WhatsAppLink patient={patient} />
                <Link
                  href={`/patients/${encodeURIComponent(patient.id)}`}
                  className="ui-icon-action" title="Expediente" aria-label={"Ver expediente de " + patient.fullName}
                >
                  <Icon name="notes" />
                </Link>
              </div>
            </div>
          </article>
        ))}
      </div>

      {/* Vista Desktop: Tabla tradicional (>= 768px / md) */}
      <div className="hidden md:block overflow-x-auto ui-surface">
        <table className="w-full text-left">
          <caption className="sr-only">Listado de pacientes</caption>
          <thead>
            <tr className="border-b border-border bg-[var(--soft-fill)]">
              {["Paciente", "Teléfono", "Documento", "Fecha de nacimiento", "Estado"].map((label) => (
                <th key={label} scope="col" className="px-4 py-3 ui-caption text-muted">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {patients.map((patient) => (
              <tr key={patient.id} className="hover:bg-background/60 transition-colors">
                <td className="px-4 py-3.5">
                  <div className="flex items-center gap-2.5">
                    <div aria-hidden="true" className="w-8 h-8 rounded-full bg-primary-subtle flex items-center justify-center text-primary text-xs font-display font-bold shrink-0">
                      {`${patient.firstName[0] ?? ""}${patient.lastName[0] ?? ""}`.toUpperCase()}
                    </div>
                    <div>
                      <Link href={`/patients/${encodeURIComponent(patient.id)}`} className="text-sm font-display font-semibold text-primary hover:underline">{patient.fullName}</Link>
                      <p className="text-[11px] font-mono text-muted">{patient.email || "—"}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3.5 text-sm font-mono text-foreground">
                  <div className="flex items-center gap-2">
                    <WhatsAppLink patient={patient} />
                    {patient.phone ? (
                      <a className="hover:underline" href={`tel:${patient.phone}`}>
                        <Icon name="phone" size={15} /> {patient.phone}
                      </a>
                    ) : "—"}
                  </div>
                </td>
                <td className="px-4 py-3.5 text-sm text-muted">{patient.documentNumber ? `${patient.documentType} ${patient.documentNumber}` : "—"}</td>
                <td className="px-4 py-3.5 text-sm text-muted">{patient.birthDate?.split("-").reverse().join("/") || "—"}</td>
                <td className="px-4 py-3.5">
                  <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${patient.status === "ACTIVE" ? "bg-success-subtle text-success" : "bg-neutral-subtle text-muted"}`}>
                    {patient.status === "ACTIVE" ? "Activo" : "Inactivo"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
