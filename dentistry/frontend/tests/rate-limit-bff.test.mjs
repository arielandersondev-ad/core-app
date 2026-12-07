import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server.js";
import { createBffLoader, createSourceLoader } from "./support/load-source.mjs";

// HAG-124: el BFF reenvía la IP del navegador con el secreto compartido y traduce el 429.

const SECRET = "secreto-bff-de-pruebas-0123456789abcdef";
const TOO_MANY = "Demasiados intentos. Espera un momento e inténtalo de nuevo.";
const NORTE = "01a0441d-b517-7629-acb3-e9cd1bbca7d1";
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const accessToken = (secondsLeft) =>
  `${encode({ alg: "none" })}.${encode({ sub: "u", exp: Math.floor(Date.now() / 1000) + secondsLeft })}.firma`;
const tooMany = () =>
  Response.json(
    { statusCode: 429, code: "TOO_MANY_REQUESTS", message: TOO_MANY },
    { status: 429, headers: { "Retry-After": "42" } },
  );

function withEnv(t, values) {
  const previous = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

test("la IP del cliente sale de x-real-ip o del primer x-forwarded-for y solo viaja con el secreto", (t) => {
  const { clientIpFromHeaders, bffHeaders } = createSourceLoader()("src/infrastructure/http/client-ip.ts");
  assert.equal(clientIpFromHeaders(new Headers({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1" })), "203.0.113.7");
  assert.equal(clientIpFromHeaders(new Headers({ "x-forwarded-for": " 2001:db8::1 , 10.0.0.1" })), "2001:db8::1");
  assert.equal(clientIpFromHeaders(new Headers({ "x-real-ip": "<script>", "x-forwarded-for": "198.51.100.1" })), "198.51.100.1");
  assert.equal(clientIpFromHeaders(new Headers()), null);

  withEnv(t, { BFF_SHARED_SECRET: undefined });
  assert.deepEqual(bffHeaders("203.0.113.7"), {});
  process.env.BFF_SHARED_SECRET = SECRET;
  assert.deepEqual(bffHeaders("203.0.113.7"), { "x-bff-secret": SECRET, "x-client-ip": "203.0.113.7" });
  assert.deepEqual(bffHeaders(null), { "x-bff-secret": SECRET });
});

test("las llamadas a Core de sesión reenvían la IP y el refresh trata el 429 como no disponible", async (t) => {
  withEnv(t, { AUTH_API_URL: "http://core.test:3002", BFF_SHARED_SECRET: SECRET });
  const { requestSessionRefresh, requestBranchSwitch, requestPasswordChange, requestSessionRevocation } =
    createSourceLoader()("src/infrastructure/auth/session-refresh.ts");
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    seen.push({ path: new URL(url).pathname, headers: new Headers(init.headers) });
    return tooMany();
  });

  assert.deepEqual(await requestSessionRefresh("refresh", null, "203.0.113.7"), { kind: "unavailable" });
  assert.deepEqual(await requestBranchSwitch("refresh", NORTE, "203.0.113.7"), { kind: "rate_limited" });
  assert.deepEqual(await requestPasswordChange("refresh", "a", "b", null, "203.0.113.7"), { kind: "rate_limited" });
  await requestSessionRevocation("refresh", "203.0.113.7");

  assert.deepEqual(seen.map((call) => call.path), [
    "/auth/dentistry/refresh",
    "/auth/dentistry/switch-branch",
    "/auth/dentistry/password",
    "/auth/logout",
  ]);
  for (const { headers } of seen) {
    assert.equal(headers.get("x-bff-secret"), SECRET);
    assert.equal(headers.get("x-client-ip"), "203.0.113.7");
  }
});

test("el proxy no cierra la sesión si Core limita la renovación (429) y reenvía la IP", async (t) => {
  withEnv(t, { AUTH_API_URL: "http://core.test:3002", BFF_SHARED_SECRET: SECRET });
  const { proxy } = createSourceLoader()("src/proxy.ts");
  const seen = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    seen.push(new Headers(init.headers));
    return tooMany();
  });
  const request = (path, access) =>
    new NextRequest(`https://clinic.test${path}`, {
      headers: {
        cookie: `crowant_dentistry_access=${access}; crowant_dentistry_refresh=refresh`,
        "x-real-ip": "203.0.113.7",
      },
    });

  // Access a punto de vencer: el proxy intenta renovar, recibe 429 y deja pasar la petición.
  const page = await proxy(request("/agenda", accessToken(30)));
  assert.equal(page.headers.get("location"), null);
  assert.equal(page.headers.get("x-middleware-next"), "1");
  assert.doesNotMatch(page.headers.get("set-cookie") ?? "", /crowant_dentistry_refresh=;/);
  // Ya vencido: una página va al login pero sin borrar las cookies (la sesión sigue en Core).
  const expired = await proxy(request("/agenda", accessToken(-10)));
  assert.match(expired.headers.get("location") ?? "", /\/login/);
  assert.equal(expired.headers.get("set-cookie"), null);
  assert.equal(seen[0].get("x-client-ip"), "203.0.113.7");
});

test("el login traduce el 429 y manda la IP de la petición en curso", async (t) => {
  withEnv(t, { BFF_SHARED_SECRET: SECRET });
  const posts = [];
  let reply = () => { throw Object.assign(new Error("429"), { isAxios: true, response: { status: 429 } }); };
  const { login, AuthenticationError } = createSourceLoader({
    "server-only": {},
    "next/headers": { headers: async () => new Headers({ "x-forwarded-for": "198.51.100.9, 10.0.0.1" }) },
    axios: {
      default: { post: async (url, body, config) => { posts.push({ url, body, config }); return reply(); } },
      isAxiosError: (error) => Boolean(error?.isAxios),
    },
    "@/infrastructure/config/server-env": { serverEnv: { authApiUrl: new URL("http://core.test:3002") } },
  })("src/features/auth/services/auth.service.ts");

  await assert.rejects(login("ana@clinica.test", "x"), (error) => error instanceof AuthenticationError && error.message === TOO_MANY);
  assert.deepEqual(posts[0].config.headers, {
    Accept: "application/json",
    "x-bff-secret": SECRET,
    "x-client-ip": "198.51.100.9",
  });
  reply = () => { throw Object.assign(new Error("401"), { isAxios: true, response: { status: 401 } }); };
  await assert.rejects(login("ana@clinica.test", "x"), /Correo o contraseña incorrectos/);
});

test("el cambio de sucursal muestra el mensaje del límite", () => {
  const { switchBranchFailureMessage } = createSourceLoader()("src/features/my-clinic/utils/switch-branch-messages.ts");
  assert.equal(switchBranchFailureMessage({ kind: "rate_limited" }), TOO_MANY);
});

test("el BFF clínico reenvía la IP al backend y conserva el 429 con Retry-After", async (t) => {
  withEnv(t, { BFF_SHARED_SECRET: SECRET });
  const { proxyToDentistry } = createBffLoader()("src/infrastructure/http/dentistry-proxy.ts");
  const seen = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    seen.push(new Headers(init.headers));
    return tooMany();
  });
  const response = await proxyToDentistry(
    new NextRequest("https://clinic.test/api/dentistry/patients", { headers: { "x-real-ip": "203.0.113.8" } }),
    ["patients"],
  );
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "42");
  assert.equal((await response.json()).message, TOO_MANY);
  assert.equal(seen[0].get("x-bff-secret"), SECRET);
  assert.equal(seen[0].get("x-client-ip"), "203.0.113.8");
});
