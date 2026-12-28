import type { SymbolName } from "@app/ui/icons";
import { canRegisterPayments } from "@/features/billing/utils/payment-prefill";
import { isModuleEnabled, type DentistryModule, type SessionPlan } from "@/shared/plan/plan-access";
import type { CommandActionIntent } from "./types/command";
import { normalizeForMatch } from "./utils/command-matching";

export const HELP_LABEL = "¿Qué puedes hacer?";
const helpPhrases = new Set(
  [
    HELP_LABEL,
    "Qué sabes hacer",
    "Cómo funcionas",
    "Ayuda",
    "Comandos",
    "Mostrar comandos",
    "Qué opciones tengo",
    "Cómo puedo utilizarte",
    "/help",
    "Ver comandos",
    "Lista de comandos",
    "Qué comandos tienes",
    "En qué puedes ayudarme",
    "Cómo puedes ayudarme",
    "Qué puedes hacer por mí",
  ].map(normalizeForMatch),
);

export const GROUPS = [
  "Agenda y citas",
  "Pacientes",
  "Atención clínica",
  "Tratamientos",
  "Odontograma",
  "Pagos y cuentas",
  "Servicios y cotizaciones",
  "Mi cuenta",
] as const;

type LocalPage = "patients.list" | "services.list" | "quotation.new" | "profile.open";
type CommandId = CommandActionIntent | LocalPage;
type CommandInfo = {
  group: (typeof GROUPS)[number];
  title: string;
  description: string;
  icon: SymbolName;
  example: string;
  modules: DentistryModule[];
  permissions: string[];
  aliases?: string[];
  href?: string;
};

export const CATALOG: Record<CommandId, CommandInfo> = {
  "agenda.show": {
    group: "Agenda y citas",
    title: "Ver agenda",
    icon: "calendar",
    description: "Consulta las citas de un día o de un profesional.",
    example: "Muéstrame la agenda del viernes",
    modules: ["appointments", "agenda"],
    permissions: ["dentistry:appointments:read"],
    aliases: ["Ver agenda", "Abrir agenda", "Agenda", "Ver la agenda", "Abrir la agenda", "Agenda de hoy"],
  },
  "agenda.availability": {
    group: "Agenda y citas",
    title: "Horarios libres",
    icon: "clock",
    description: "Estima huecos en tu agenda o la de un profesional.",
    example: "¿Qué horarios tengo libres mañana?",
    modules: ["appointments", "agenda"],
    permissions: ["dentistry:appointments:read"],
  },
  "agenda.next": {
    group: "Agenda y citas",
    title: "Siguiente paciente",
    icon: "user",
    description: "Busca tu próxima cita programada.",
    example: "¿Cuál es mi siguiente paciente?",
    modules: ["appointments", "agenda"],
    permissions: ["dentistry:appointments:read"],
  },
  "agenda.summary": {
    group: "Agenda y citas",
    title: "Resumen del día",
    icon: "calendar",
    description: "Cuenta las citas por estado en tu agenda.",
    example: "¿Cuántas citas tengo hoy?",
    modules: ["appointments", "agenda"],
    permissions: ["dentistry:appointments:read"],
  },
  "appointment.cancel": {
    group: "Agenda y citas",
    title: "Cancelar cita",
    icon: "close",
    description: "Selecciona una cita y confirma el motivo.",
    example: "Cancelar la cita de Pedro",
    modules: ["appointments", "agenda", "patients"],
    permissions: ["dentistry:appointments:cancel", "dentistry:appointments:read", "dentistry:patients:read"],
  },
  "appointment.find": {
    group: "Agenda y citas",
    title: "Buscar cita",
    icon: "calendar",
    description: "Localiza las citas de un paciente.",
    example: "¿Cuándo es la cita de Juan?",
    modules: ["appointments", "agenda", "patients"],
    permissions: ["dentistry:appointments:read", "dentistry:patients:read"],
  },
  "appointment.reschedule": {
    group: "Agenda y citas",
    title: "Reprogramar cita",
    icon: "edit",
    description: "Cambia el día o la hora de una cita.",
    example: "Mover la cita de Ana al viernes",
    modules: ["appointments", "agenda", "patients"],
    permissions: ["dentistry:appointments:manage", "dentistry:appointments:read", "dentistry:patients:read"],
  },
  "appointment.create": {
    group: "Agenda y citas",
    title: "Nueva cita",
    icon: "addDate",
    description: "Prepara una cita con paciente, fecha y hora.",
    example: "Cita para María mañana a las 10",
    modules: ["appointments", "agenda"],
    permissions: ["dentistry:appointments:create"],
    aliases: ["Nueva cita", "Agendar cita", "Crear cita", "Agendar una cita"],
  },
  "patients.list": {
    group: "Pacientes",
    title: "Buscar pacientes",
    icon: "users",
    description: "Abre el listado de pacientes.",
    example: "Abrir pacientes",
    modules: ["patients"],
    permissions: ["dentistry:patients:read"],
    aliases: ["Abrir pacientes", "Pacientes", "Buscar paciente", "Buscar pacientes", "Ver pacientes"],
    href: "/patients",
  },
  "patient.open": {
    group: "Pacientes",
    title: "Abrir ficha",
    icon: "user",
    description: "Busca un paciente por nombre o CI.",
    example: "Abrir ficha de Carlos Pérez",
    modules: ["patients"],
    permissions: ["dentistry:patients:read"],
  },
  "patient.create": {
    group: "Pacientes",
    title: "Nuevo paciente",
    icon: "addUser",
    description: "Prepara el registro de un paciente.",
    example: "Registrar paciente Ana Rojas",
    modules: ["patients"],
    permissions: ["dentistry:patients:create"],
    aliases: ["Nuevo paciente", "Registrar paciente", "Crear paciente"],
  },
  "patient.encounters": {
    group: "Atención clínica",
    title: "Ver atenciones",
    icon: "notes",
    description: "Consulta las atenciones anteriores del paciente.",
    example: "Atenciones de Ana",
    modules: ["patients"],
    permissions: ["dentistry:encounters:read", "dentistry:patients:read"],
  },
  "patient.health-profile": {
    group: "Atención clínica",
    title: "Consultar antecedentes",
    icon: "shield",
    description: "Revisa la historia clínica del paciente.",
    example: "Historia clínica de Ana",
    modules: ["patients"],
    permissions: ["dentistry:encounters:read", "dentistry:patients:read"],
  },
  "encounter.create": {
    group: "Atención clínica",
    title: "Nueva atención",
    icon: "dental",
    description: "Abre el registro de una atención clínica.",
    example: "Nueva atención para Carlos",
    modules: ["patients"],
    permissions: ["dentistry:encounters:create", "dentistry:patients:read"],
  },
  "patient.account": {
    group: "Pagos y cuentas",
    title: "Consultar cuenta",
    icon: "wallet",
    description: "Revisa el saldo y los pagos del paciente.",
    example: "Cuenta de María López",
    modules: ["payments", "patients"],
    permissions: ["dentistry:payments:read", "dentistry:patients:read"],
  },
  "payment.register": {
    group: "Pagos y cuentas",
    title: "Registrar pago",
    icon: "receipt",
    description: "Prepara un abono con importe y forma de pago.",
    example: "Abono de 200 bolivianos para Ana en efectivo",
    modules: ["payments", "patients"],
    permissions: ["dentistry:payments:create", "dentistry:patients:read"],
  },
  "services.list": {
    group: "Servicios y cotizaciones",
    title: "Ver servicios",
    icon: "molar",
    description: "Consulta el catálogo de servicios y sus precios.",
    example: "Abrir servicios",
    modules: ["services"],
    permissions: ["dentistry:services:read"],
    aliases: ["Abrir servicios", "Ver servicios", "Servicios", "Abrir catálogo", "Ver catálogo de servicios"],
    href: "/services",
  },
  "quotation.new": {
    group: "Servicios y cotizaciones",
    title: "Nueva cotización",
    icon: "quote",
    description: "Abre una cotización vacía para elegir servicios.",
    example: "Nueva cotización",
    modules: ["services"],
    permissions: ["dentistry:services:read", "dentistry:quotations:read", "dentistry:quotations:create"],
    aliases: ["Nueva cotización", "Crear cotización", "Crear una cotización", "Cotizar"],
    href: "/services?newQuotation=1",
  },
  "service.find": {
    group: "Servicios y cotizaciones",
    title: "Consultar precio",
    description: "Busca un servicio por nombre o código y revisa su precio.",
    example: "¿Cuánto cuesta una limpieza dental?",
    icon: "search",
    modules: ["services"],
    permissions: ["dentistry:services:read"],
  },
  "service.create": {
    group: "Servicios y cotizaciones",
    title: "Nuevo servicio",
    description: "Prepara un servicio con un precio en bolivianos.",
    example: "Registrar blanqueamiento dental por 500 Bs como servicio",
    icon: "plus",
    modules: ["services"],
    permissions: ["dentistry:services:create", "dentistry:services:read"],
    aliases: ["Nuevo servicio", "Crear servicio"],
  },
  "service.edit": {
    group: "Servicios y cotizaciones",
    title: "Editar servicio",
    description: "Revisa el precio actual antes de guardar un cambio.",
    example: "Cambiar el precio de limpieza dental a 180 Bs",
    icon: "edit",
    modules: ["services"],
    permissions: ["dentistry:services:update", "dentistry:services:read"],
  },
  "quotation.prepare": {
    group: "Servicios y cotizaciones",
    title: "Cotizar servicios",
    description: "Prepara una propuesta con los precios del catálogo.",
    example: "Cotizar dos limpiezas y una restauración para María",
    icon: "quote",
    modules: ["services"],
    permissions: ["dentistry:quotations:create", "dentistry:services:read", "dentistry:quotations:read"],
  },
  "quotation.find": {
    group: "Servicios y cotizaciones",
    title: "Buscar cotizaciones",
    description: "Consulta el historial por nombre de paciente o número.",
    example: "Buscar cotizaciones de María",
    icon: "list",
    modules: ["services"],
    permissions: ["dentistry:quotations:read", "dentistry:services:read"],
    aliases: ["Ver cotizaciones", "Historial de cotizaciones", "Mis cotizaciones", "Cotizaciones"],
  },
  "quotation.pdf": {
    group: "Servicios y cotizaciones",
    title: "Descargar PDF",
    description: "Localiza una cotización emitida para descargarla.",
    example: "Abrir PDF de la cotización 25",
    icon: "download",
    modules: ["services"],
    permissions: ["dentistry:quotations:read", "dentistry:services:read"],
  },
  "quotation.convert": {
    group: "Servicios y cotizaciones",
    title: "Crear tratamiento",
    description: "Revisa y confirma la conversión de una cotización emitida.",
    example: "Convertir cotización 25 en tratamiento",
    icon: "notes",
    modules: ["services", "patients", "treatments"],
    permissions: [
      "dentistry:quotations:convert",
      "dentistry:services:read",
      "dentistry:quotations:read",
      "dentistry:patients:read",
      "dentistry:treatments:create",
    ],
  },
  "treatment.list": {
    group: "Tratamientos",
    title: "Ver tratamientos",
    description: "Consulta los tratamientos del paciente y su estado.",
    example: "Tratamientos de Juan",
    icon: "notes",
    modules: ["treatments", "patients"],
    permissions: ["dentistry:treatments:read", "dentistry:patients:read"],
  },
  "treatment.create": {
    group: "Tratamientos",
    title: "Nuevo tratamiento",
    description: "Prepara el nombre y el presupuesto en bolivianos.",
    example: "Crear tratamiento de ortodoncia para María por 3000 Bs",
    icon: "plus",
    modules: ["treatments", "patients"],
    permissions: ["dentistry:treatments:create", "dentistry:patients:read"],
  },
  "treatment.progress": {
    group: "Tratamientos",
    title: "Consultar avance",
    description: "Consulta los pasos completados de un tratamiento.",
    example: "¿Cómo va el tratamiento de Pedro?",
    icon: "list",
    modules: ["treatments", "patients"],
    permissions: ["dentistry:treatments:read", "dentistry:patients:read"],
  },
  "treatment.pending": {
    group: "Tratamientos",
    title: "Pasos pendientes",
    description: "Revisa los pasos pendientes y en curso.",
    example: "¿Qué le falta a Ana de su tratamiento?",
    icon: "clock",
    modules: ["treatments", "patients"],
    permissions: ["dentistry:treatments:read", "dentistry:patients:read"],
  },
  "treatment.budget": {
    group: "Tratamientos",
    title: "Consultar presupuesto",
    description: "Consulta el importe acordado por tratamiento.",
    example: "Presupuesto del tratamiento de Carlos",
    icon: "receipt",
    modules: ["treatments", "patients"],
    permissions: ["dentistry:treatments:read", "dentistry:patients:read"],
  },
  "treatment.balance": {
    group: "Tratamientos",
    title: "Consultar saldo",
    description: "Revisa el saldo de cada tratamiento.",
    example: "¿Cuánto debe Juan de su tratamiento?",
    icon: "wallet",
    modules: ["treatments", "patients", "payments"],
    permissions: ["dentistry:treatments:read", "dentistry:patients:read", "dentistry:payments:read"],
  },
  "odontogram.open": {
    group: "Odontograma",
    title: "Abrir odontograma",
    description: "Consulta el odontograma actual.",
    example: "Odontograma de Juan",
    icon: "molar",
    modules: ["patients"],
    permissions: ["dentistry:encounters:read", "dentistry:patients:read"],
  },
  "odontogram.tooth": {
    group: "Odontograma",
    title: "Consultar pieza",
    description: "Abre una pieza por su número FDI.",
    example: "Ver pieza 16 de María",
    icon: "dental",
    modules: ["patients"],
    permissions: ["dentistry:encounters:read", "dentistry:patients:read"],
  },
  "odontogram.history": {
    group: "Odontograma",
    title: "Ver historial dental",
    description: "Consulta las revisiones del odontograma.",
    example: "Historial dental de Ana",
    icon: "notes",
    modules: ["patients"],
    permissions: ["dentistry:encounters:read", "dentistry:patients:read"],
  },
  "odontogram.finding": {
    group: "Odontograma",
    title: "Registrar hallazgo",
    description: "Abre la pieza para elegir la superficie y registrar el hallazgo.",
    example: "Registrar caries en la pieza 24 de Pedro",
    icon: "edit",
    modules: ["odontogram", "patients"],
    permissions: ["dentistry:encounters:update", "dentistry:patients:read", "dentistry:encounters:read"],
  },
  "profile.open": {
    group: "Mi cuenta",
    title: "Mi perfil",
    icon: "user",
    description: "Consulta los datos de tu cuenta.",
    example: "Mi perfil",
    modules: [],
    permissions: [],
    aliases: ["Mi perfil", "Abrir mi perfil", "Ver mi perfil"],
    href: "/my-profile",
  },
};

export type CatalogEntry = CommandInfo & { id: CommandId };
const entries = (Object.keys(CATALOG) as CommandId[]).map((id) => ({ id, ...CATALOG[id] }));
const shortcuts = new Map(
  entries.flatMap((entry) => (entry.aliases ?? []).map((alias) => [normalizeForMatch(alias), entry.id] as const)),
);

export function availableCommands(plan: SessionPlan | null, permissions: readonly string[]) {
  if (!isModuleEnabled(plan, "commands")) return [];
  const enabled = (module: DentistryModule) => isModuleEnabled(plan, module);
  return entries.filter(
    (entry) =>
      entry.modules.every(enabled) &&
      entry.permissions.every((permission) => permissions.includes(permission)) &&
      (entry.id !== "payment.register" || canRegisterPayments(enabled, permissions)),
  );
}

// Solo frases completas. Una orden con paciente, fecha o importe conserva el flujo de interpretación.
export function localCommand(text: string, available: CatalogEntry[]) {
  const key = normalizeForMatch(text);
  if (helpPhrases.has(key)) return "help";
  const id = shortcuts.get(key);
  if (!id) return null;
  return available.find((entry) => entry.id === id) ?? "forbidden";
}

export function filterCommands(available: CatalogEntry[], search: string) {
  const terms = normalizeForMatch(search).split(" ");
  return available.filter((entry) => {
    const text = normalizeForMatch(
      [entry.group, entry.title, entry.description, entry.example, ...(entry.aliases ?? [])].join(" "),
    );
    return terms.every((term) => text.includes(term));
  });
}
