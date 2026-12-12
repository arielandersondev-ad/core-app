import 'server-only';

import type { NextRequest } from 'next/server';
import { env } from '@/infrastructure/config/env';
import { getSessionToken } from '@/infrastructure/auth/server-session';
import { bffHeaders, clientIpFromHeaders } from '@/infrastructure/http/client-ip';

const MAX_BODY_BYTES = 1024 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };
const UUID_SEGMENT = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

type ProxyMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

type ProxyRule = {
  methods: readonly ProxyMethod[];
  pattern: RegExp;
  backendPath: (match: RegExpExecArray) => string;
  /** false: la query string no se reenvía al backend. */
  forwardQuery?: false;
};

const proxyRules: readonly ProxyRule[] = [
  // Planes y suscripciones. Cada ruta queda enumerada para que el BFF no sea un proxy abierto.
  {
    methods: ['GET', 'POST'],
    pattern: /^plans$/,
    backendPath: () => '/plans',
  },
  {
    methods: ['GET'],
    pattern: /^plans\/assignments$/,
    backendPath: () => '/plans/assignments',
  },
  {
    methods: ['GET', 'PATCH', 'DELETE'],
    pattern: new RegExp(`^plans/(${UUID_SEGMENT})$`),
    backendPath: (match) => `/plans/${match[1]}`,
  },
  {
    methods: ['GET'],
    pattern: new RegExp(`^organizations/(${UUID_SEGMENT})/plans$`),
    backendPath: (match) => `/organizations/${match[1]}/plans`,
  },
  {
    methods: ['PUT'],
    pattern: new RegExp(`^organizations/(${UUID_SEGMENT})/plans/([A-Z][A-Z0-9_]*)$`),
    backendPath: (match) => `/organizations/${match[1]}/plans/${match[2]}`,
  },
  {
    methods: ['PATCH'],
    pattern: new RegExp(`^organizations/(${UUID_SEGMENT})/plans/([A-Z][A-Z0-9_]*)/status$`),
    backendPath: (match) => `/organizations/${match[1]}/plans/${match[2]}/status`,
  },
  {
    methods: ['PATCH'],
    pattern: new RegExp(`^organizations/(${UUID_SEGMENT})/plans/DENTISTRY/google-calendar$`),
    backendPath: (match) => `/organizations/${match[1]}/plans/DENTISTRY/google-calendar`,
    forwardQuery: false,
  },

  //organizasiones
  {
    methods: ['GET', 'POST'],
    pattern: /^organizations$/,
    backendPath: () => '/organizations',
  },
  {
    // Una organización (HAG-143). Sin parámetros de consulta.
    methods: ['GET'],
    pattern: new RegExp(`^organizations/(${UUID_SEGMENT})$`),
    backendPath: (match) => `/organizations/${match[1]}`,
    forwardQuery: false,
  },
  {
    // Totales de sucursales para el panel (HAG-143). Sin parámetros de consulta.
    methods: ['GET'],
    pattern: /^branches\/summary$/,
    backendPath: () => '/branches/summary',
    forwardQuery: false,
  },
  {
    methods: ['GET'],
    pattern: new RegExp(`^organizations/(${UUID_SEGMENT})/branches$`),
    backendPath: (match) => `/organizations/${match[1]}/branches`,
  },
  {
    methods: ['GET'],
    pattern: new RegExp(`^organizations/(${UUID_SEGMENT})/users$`),
    backendPath: (match) => `/organizations/${match[1]}/users`,
  },
  {
    // Roles de la membresía de un usuario (HAG-106). Core puede editar cualquier organización;
    // el propietario solo la suya: lo decide el backend.
    methods: ['GET', 'PUT'],
    pattern: new RegExp(`^organizations/(${UUID_SEGMENT})/users/(${UUID_SEGMENT})/roles$`),
    backendPath: (match) => `/organizations/${match[1]}/users/${match[2]}/roles`,
  },
  {
    methods: ['POST'],
    pattern: /^organizations\/setup$/,
    backendPath: () => '/organizations/setup',
  },
  {
    // Alta de una sucursal en una organización existente (HAG-128). Sin parámetros de consulta.
    methods: ['POST'],
    pattern: /^branches\/create$/,
    backendPath: () => '/branches/create',
    forwardQuery: false,
  },
  {
    // Desactivar y reactivar una sucursal (HAG-142). Sin parámetros de consulta.
    methods: ['POST'],
    pattern: new RegExp(`^branches/(${UUID_SEGMENT})/(deactivate|reactivate)$`),
    backendPath: (match) => `/branches/${match[1]}/${match[2]}`,
    forwardQuery: false,
  },

  //USers
  {
    methods: ['GET'],
    pattern: /^users$/,
    backendPath: () => '/users',
  },
  {
    // Un usuario con la forma de la lista (HAG-141). Sin parámetros de consulta.
    methods: ['GET'],
    pattern: new RegExp(`^users/(${UUID_SEGMENT})$`),
    backendPath: (match) => `/users/${match[1]}`,
    forwardQuery: false,
  },
  {
    methods: ['POST'],
    pattern: /^users\/create$/,
    backendPath: () => '/users/create',
  },
  {
    // Restablecer la contraseña de otra persona (HAG-122). Sin parámetros de consulta.
    methods: ['POST'],
    pattern: new RegExp(`^users/(${UUID_SEGMENT})/password-reset$`),
    backendPath: (match) => `/users/${match[1]}/password-reset`,
    forwardQuery: false,
  },
  {
    // Suspender, reactivar y dar de baja una membresía (HAG-130). Sin parámetros de consulta.
    methods: ['POST'],
    pattern: new RegExp(`^users/(${UUID_SEGMENT})/memberships/(${UUID_SEGMENT})/(suspend|reactivate|remove)$`),
    backendPath: (match) => `/users/${match[1]}/memberships/${match[2]}/${match[3]}`,
    forwardQuery: false,
  },
  {
    // Sucursales asignadas a la membresía de un usuario (HAG-144). Sin parámetros de consulta.
    methods: ['PUT'],
    pattern: new RegExp(`^users/(${UUID_SEGMENT})/memberships/(${UUID_SEGMENT})/branches$`),
    backendPath: (match) => `/users/${match[1]}/memberships/${match[2]}/branches`,
    forwardQuery: false,
  },
  //ROles
  {
    methods: ['GET'],
    pattern: /^roles$/,
    backendPath: () => '/role/get-list-org',
  },
  {
    methods: ['POST'],
    pattern: /^roles$/,
    backendPath: () => '/role/create',
  },
  {
    methods: ['GET', 'POST'],
    pattern: /^roles\/permissions$/,
    backendPath: () => '/role/permissions',
  },
  {
    methods: ['GET'],
    pattern: new RegExp(`^roles/(${UUID_SEGMENT})/permissions$`),
    backendPath: (match) => `/role/permissions/${match[1]}`,
  },
  {
    methods: ['PUT'],
    pattern: new RegExp(`^roles/(${UUID_SEGMENT})/permissions$`),
    backendPath: (match) => `/role/${match[1]}/permissions`,
  },
] as const;

function resolveBackendPath(method: ProxyMethod, path: string) {
  for (const rule of proxyRules) {
    const match = rule.pattern.exec(path);
    if (match && rule.methods.includes(method)) {
      return { path: rule.backendPath(match), forwardQuery: rule.forwardQuery !== false };
    }
  }

  return null;
}

function isMutation(method: ProxyMethod) {
  return method !== 'GET';
}

function hasValidOrigin(request: NextRequest) {
  const origin = request.headers.get('origin');
  return origin !== null && origin === request.nextUrl.origin;
}

function createBackendHeaders(request: NextRequest, token: string) {
  const headers = new Headers({
    Authorization: `Bearer ${token}`,
    // IP del navegador para los límites y auditorías de Core (HAG-124).
    ...bffHeaders(clientIpFromHeaders(request.headers)),
  });

  for (const name of ['accept', 'content-type', 'if-match']) {
    const value = request.headers.get(name);
    if (value) {
      headers.set(name, value);
    }
  }

  return headers;
}

function createBrowserHeaders(response: Response) {
  const headers = new Headers(NO_STORE_HEADERS);

  for (const name of ['content-type', 'content-disposition', 'etag', 'retry-after']) {
    const value = response.headers.get(name);
    if (value) {
      headers.set(name, value);
    }
  }

  return headers;
}

async function readRequestBody(request: NextRequest) {
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > MAX_BODY_BYTES) {
    return null;
  }

  const body = await request.arrayBuffer();
  return body.byteLength <= MAX_BODY_BYTES ? body : null;
}

export async function proxyToBackend(request: NextRequest, pathSegments: string[]) {
  const method = request.method as ProxyMethod;
  const path = pathSegments.join('/');
  const backendPath = resolveBackendPath(method, path);

  if (!backendPath) {
    return Response.json(
      { message: 'Ruta o método no permitido por el BFF.' },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  if (isMutation(method) && !hasValidOrigin(request)) {
    return Response.json(
      { message: 'Origen de la petición no permitido.' },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  const token = await getSessionToken();
  if (!token) {
    return Response.json(
      { message: 'Sesión requerida.' },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  let body: ArrayBuffer | undefined;
  if (isMutation(method)) {
    const requestBody = await readRequestBody(request);
    if (requestBody === null) {
      return Response.json(
        { message: 'El cuerpo de la petición supera el límite permitido.' },
        { status: 413, headers: NO_STORE_HEADERS },
      );
    }
    body = requestBody;
  }

  const backendUrl = new URL(backendPath.path, env.apiUrl);
  if (backendPath.forwardQuery) backendUrl.search = request.nextUrl.search;

  try {
    const response = await fetch(backendUrl, {
      method,
      headers: createBackendHeaders(request, token),
      body,
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    return new Response(response.body, {
      status: response.status,
      headers: createBrowserHeaders(response),
    });
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
    return Response.json(
      { message: timedOut ? 'El backend tardó demasiado en responder.' : 'No se pudo conectar con el backend.' },
      { status: timedOut ? 504 : 502, headers: NO_STORE_HEADERS },
    );
  }
}
