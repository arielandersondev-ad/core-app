import "server-only";

import type { NextRequest } from "next/server";
import { getAccessToken } from "@/infrastructure/auth/server-session";
import { serverEnv } from "@/infrastructure/config/server-env";
import { bffHeaders, clientIpFromHeaders } from "@/infrastructure/http/client-ip";

const MAX_BODY_BYTES = 64 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;
const UUID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";

type ProxyMethod = "GET" | "POST" | "PATCH" | "DELETE";
type QueryPolicy = {
  parameters: readonly string[];
  maxValueLength?: number;
  errorMessage: string;
};
type ProxyRule = {
  method: ProxyMethod;
  coreTeam?: true;
  pdf?: true;
  pattern: RegExp;
  query?: QueryPolicy;
  /**
   * 5xx que se conservan porque el cliente los distingue. Del cuerpo del backend solo pasa
   * `code` (constante en mayúsculas, p. ej. COMMANDS_BUSY); el mensaje se reemplaza.
   */
  serverStatuses?: readonly number[];
};

const ROUTES: readonly ProxyRule[] = [
  { method: "GET", pattern: new RegExp(`^quotations/${UUID}/pdf$`), pdf: true },
  { method: "GET", pattern: /^quotations$/ },
  { method: "POST", pattern: /^quotations$/ },
  { method: "GET", pattern: new RegExp(`^quotations/${UUID}$`) },
  { method: "PATCH", pattern: new RegExp(`^quotations/${UUID}$`) },
  { method: "POST", pattern: new RegExp(`^quotations/${UUID}/(issue|reject|cancel|convert)$`) },
  { method: "GET", pattern: /^services$/ },
  { method: "GET", pattern: new RegExp(`^services/${UUID}$`) },
  { method: "POST", pattern: /^services$/ },
  { method: "PATCH", pattern: new RegExp(`^services/${UUID}$`) },
  { method: "GET", pattern: /^team$/, coreTeam: true },
  { method: "PATCH", pattern: new RegExp(`^team/${UUID}/(roles|status)$`), coreTeam: true },
  { method: "GET", pattern: /^integrations\/google-calendar$/ },
  { method: "POST", pattern: /^integrations\/google-calendar\/(sync|disconnect)$/ },
  {
    method: "GET",
    pattern: /^appointments$/,
    query: {
      parameters: ["branchId", "patientId", "practitionerMembershipId", "date", "startDate", "endDate", "overlaps", "status"],
      maxValueLength: 100,
      errorMessage: "Filtro de citas inválido.",
    },
  },
  { method: "POST", pattern: /^appointments$/ },
  { method: "GET", pattern: new RegExp(`^appointments/${UUID}$`) },
  { method: "PATCH", pattern: new RegExp(`^appointments/${UUID}$`) },
  { method: "PATCH", pattern: new RegExp(`^appointments/${UUID}/status$`) },
  { method: "POST", pattern: new RegExp(`^appointments/${UUID}/cancel$`) },
  {
    method: "GET",
    pattern: /^patients$/,
    query: {
      parameters: ["search", "status", "page", "pageSize", "limit", "offset", "createdFrom", "createdTo"],
      errorMessage: "Filtro de pacientes inválido.",
    },
  },
  { method: "POST", pattern: /^patients$/ },
  { method: "GET", pattern: /^patients\/quota$/ },
  // HAG-147/HAG-150: identificar al paciente dictado en la paleta de comandos.
  {
    method: "GET",
    pattern: /^patients\/resolve$/,
    query: {
      parameters: ["name", "documentNumber"],
      maxValueLength: 100,
      errorMessage: "Criterio de búsqueda de pacientes inválido.",
    },
  },
  // HAG-148/HAG-150: interpretación de órdenes; 503 indica que los comandos no están disponibles.
  { method: "POST", pattern: /^commands\/interpret$/, serverStatuses: [503] },
  { method: "GET", pattern: new RegExp(`^patients/${UUID}$`) },
  { method: "PATCH", pattern: new RegExp(`^patients/${UUID}$`) },
  { method: "DELETE", pattern: new RegExp(`^patients/${UUID}$`) },
  { method: "GET", pattern: new RegExp(`^patients/${UUID}/odontogram/revisions$`) },
  { method: "GET", pattern: new RegExp(`^patients/${UUID}/odontogram/revisions/${UUID}$`) },
  { method: "POST", pattern: new RegExp(`^patients/${UUID}/odontogram/revisions$`) },
  // Atenciones clínicas y perfil de salud (docs/clinical-encounter-api-requirements.md §7).
  {
    method: "GET",
    pattern: new RegExp(`^patients/${UUID}/clinical-encounters$`),
    query: {
      parameters: ["status", "practitionerMembershipId", "appointmentId", "toothNumber", "search", "page", "pageSize"],
      maxValueLength: 100,
      errorMessage: "Filtro de atenciones inválido.",
    },
  },
  { method: "POST", pattern: new RegExp(`^patients/${UUID}/clinical-encounters$`) },
  { method: "GET", pattern: new RegExp(`^patients/${UUID}/clinical-encounters/reference-data$`) },
  { method: "POST", pattern: new RegExp(`^patients/${UUID}/clinical-encounters/quick$`) },
  { method: "GET", pattern: new RegExp(`^patients/${UUID}/clinical-encounters/${UUID}$`) },
  { method: "POST", pattern: new RegExp(`^patients/${UUID}/clinical-encounters/${UUID}/procedures$`) },
  { method: "POST", pattern: new RegExp(`^patients/${UUID}/clinical-encounters/${UUID}/complete$`) },
  { method: "POST", pattern: new RegExp(`^patients/${UUID}/clinical-encounters/${UUID}/void$`) },
  // Presupuesto, abonos y saldo (docs/plan-cobros-ortodoncia.md).
  {
    method: "GET",
    pattern: new RegExp(`^patients/${UUID}/treatments$`),
    query: {
      parameters: ["status", "page", "pageSize"],
      maxValueLength: 100,
      errorMessage: "Filtro de tratamientos inválido.",
    },
  },
  { method: "POST", pattern: new RegExp(`^patients/${UUID}/treatments$`) },
  { method: "GET", pattern: new RegExp(`^patients/${UUID}/treatments/${UUID}$`) },
  { method: "PATCH", pattern: new RegExp(`^patients/${UUID}/treatments/${UUID}$`) },
  { method: "GET", pattern: new RegExp(`^patients/${UUID}/treatments/${UUID}/procedures$`) },
  { method: "POST", pattern: new RegExp(`^patients/${UUID}/treatments/${UUID}/procedures$`) },
  { method: "POST", pattern: new RegExp(`^patients/${UUID}/treatments/${UUID}/procedures/${UUID}/cancel$`) },
  { method: "GET", pattern: new RegExp(`^patients/${UUID}/treatments/${UUID}/account$`) },
  { method: "POST", pattern: new RegExp(`^patients/${UUID}/treatments/${UUID}/payments$`) },
  {
    method: "GET",
    pattern: new RegExp(`^patients/${UUID}/payments$`),
    query: {
      parameters: ["treatmentId", "status", "page", "pageSize"],
      maxValueLength: 100,
      errorMessage: "Filtro de pagos inválido.",
    },
  },
  { method: "GET", pattern: new RegExp(`^patients/${UUID}/payments/${UUID}$`) },
  { method: "POST", pattern: new RegExp(`^patients/${UUID}/payments/${UUID}/void$`) },
  { method: "GET", pattern: new RegExp(`^patients/${UUID}/clinical-encounters/${UUID}/payment$`) },
  { method: "POST", pattern: new RegExp(`^patients/${UUID}/clinical-encounters/${UUID}/payment$`) },
  { method: "GET", pattern: new RegExp(`^patients/${UUID}/clinical-encounters/${UUID}/payment-proposal$`) },
  { method: "GET", pattern: new RegExp(`^patients/${UUID}/health-profile$`) },
  { method: "PATCH", pattern: new RegExp(`^patients/${UUID}/health-profile$`) },
  // Archivos clínicos: solo metadatos y enlaces firmados; el binario va directo al bucket.
  { method: "GET", pattern: /^clinical-files\/quota$/ },
  {
    method: "GET",
    pattern: new RegExp(`^patients/${UUID}/clinical-files$`),
    query: {
      parameters: ["clinicalEncounterId", "category", "page", "pageSize"],
      maxValueLength: 100,
      errorMessage: "Filtro de archivos inválido.",
    },
  },
  { method: "POST", pattern: new RegExp(`^patients/${UUID}/clinical-files/uploads$`) },
  { method: "POST", pattern: new RegExp(`^patients/${UUID}/clinical-files/${UUID}/complete$`) },
  {
    method: "GET",
    pattern: new RegExp(`^patients/${UUID}/clinical-files/${UUID}/access-url$`),
    query: {
      parameters: ["disposition"],
      maxValueLength: 20,
      errorMessage: "Parámetros de archivo inválidos.",
    },
  },
  { method: "PATCH", pattern: new RegExp(`^patients/${UUID}/clinical-files/${UUID}$`) },
  { method: "DELETE", pattern: new RegExp(`^patients/${UUID}/clinical-files/${UUID}$`) },
  {
    method: "GET",
    pattern: /^persons$/,
    query: {
      parameters: ["search", "onlyUnconverted"],
      errorMessage: "Filtro de personas inválido.",
    },
  },
  { method: "POST", pattern: /^persons$/ },
  { method: "GET", pattern: new RegExp(`^persons/${UUID}$`) },
  { method: "POST", pattern: new RegExp(`^persons/${UUID}/convert$`) },
  // HAG-103: sucursales asignadas para "Mi clínica". El cambio lo hace una Server Action contra Core.
  { method: "GET", pattern: /^branches$/ },
  {
    method: "GET",
    pattern: /^practitioners$/,
    query: {
      parameters: ["branchId"],
      maxValueLength: 100,
      errorMessage: "Filtro de profesionales inválido.",
    },
  },
];

function jsonError(message: string, status: number, code?: string): Response {
  return Response.json(code ? { message, code } : { message }, { status, headers: { "Cache-Control": "no-store" } });
}

/** Solo un código de error constante (`A_Z_`), nunca el resto del cuerpo del backend. */
async function safeErrorCode(response: Response): Promise<string | undefined> {
  const body: unknown = await response.json().catch(() => null);
  const code = body && typeof body === "object" && "code" in body ? (body as { code: unknown }).code : undefined;
  return typeof code === "string" && /^[A-Z][A-Z_]{0,39}$/.test(code) ? code : undefined;
}

async function limitedBody(request: NextRequest): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (!Number.isFinite(declared) || declared > MAX_BODY_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array(new ArrayBuffer(0));
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const result = new Uint8Array(new ArrayBuffer(size));
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}

export async function proxyToDentistry(request: NextRequest, segments: string[]): Promise<Response> {
  const path = segments.join("/");
  const method = request.method;
  const route = ROUTES.find((candidate) => candidate.method === method && candidate.pattern.test(path));
  if (!route) {
    return jsonError("Ruta o método no permitido.", 404);
  }
  if (method !== "GET") {
    const origin = request.headers.get("origin");
    if (!origin || origin !== request.nextUrl.origin) return jsonError("Origen no permitido.", 403);
  }
  if (method === "POST" || method === "PATCH") {
    const mediaType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (mediaType !== "application/json") {
      return jsonError("Se requiere JSON.", 415);
    }
  }
  const token = await getAccessToken();
  if (!token) return jsonError("Sesión requerida.", 401);

  let body: Uint8Array<ArrayBuffer> | undefined;
  if (method === "POST" || method === "PATCH") {
    const limited = await limitedBody(request);
    if (limited === null) return jsonError("La petición supera 64 KiB.", 413);
    body = limited;
  }

  const backendUrl = route.coreTeam
    ? new URL(`/dentistry/${path}`, serverEnv.authApiUrl)
    : new URL(`/${path}`, serverEnv.dentistryApiUrl);
  const seen = new Set<string>();
  for (const [key, value] of request.nextUrl.searchParams) {
    if (!route.query) return jsonError("Parámetros no permitidos.", 400);
    if (
      !route.query.parameters.includes(key) ||
      seen.has(key) ||
      (route.query.maxValueLength !== undefined && value.length > route.query.maxValueLength)
    ) {
      return jsonError(route.query.errorMessage, 400);
    }
    seen.add(key);
    backendUrl.searchParams.append(key, value);
  }

  try {
    const response = await fetch(backendUrl, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: route.pdf ? "application/pdf" : "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
        // IP del navegador para el límite global de Dentistry (HAG-124).
        ...bffHeaders(clientIpFromHeaders(request.headers)),
      },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status >= 500) {
      if (route.serverStatuses?.includes(response.status)) {
        return jsonError("Servicio no disponible por ahora.", response.status, await safeErrorCode(response));
      }
      return jsonError("Error del servicio clínico.", 502);
    }
    if (response.status === 204) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    const contentType = response.headers.get("content-type") ?? "";
    const mediaType = contentType.split(";")[0].trim().toLowerCase();
    if (route.pdf && response.ok) {
      if (mediaType !== "application/pdf") return jsonError("Documento inválido.", 502);
      const disposition = response.headers.get("content-disposition") ?? "";
      return new Response(response.body, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": /^attachment; filename="COT-\d+\.pdf"$/.test(disposition)
            ? disposition
            : 'attachment; filename="cotizacion.pdf"',
          "Cache-Control": "private, no-store",
        },
      });
    }
    if (mediaType !== "application/json") return jsonError("Respuesta clínica inválida.", 502);
    const retryAfter = response.status === 429 ? response.headers.get("retry-after") : null;
    return new Response(response.body, {
      status: response.status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        ...(retryAfter ? { "Retry-After": retryAfter } : {}),
      },
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      return jsonError("El servicio clínico tardó demasiado en responder.", 504);
    }
    return jsonError("No se pudo conectar con el servicio clínico.", 502);
  }
}
