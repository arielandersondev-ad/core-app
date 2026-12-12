import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server.js";
import { createBffLoader, createSourceLoader } from "./support/load-source.mjs";

// HAG-103: una sola sucursal activa, "Mi clínica" y cambio de sucursal.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CENTRAL = "01a043d0-05e1-77ce-b3fe-aeccb845bbf0";
const NORTE = "01a0441d-b517-7629-acb3-e9cd1bbca7d1";
const ANA = "01a043d1-5ed9-73f9-a9fb-bc9cfb502c43";
const BETO = "01a043d1-5ed9-73f9-a9fb-bc9cfb502c44";

/** Access token sin firma real: el BFF solo lo decodifica para UX, nunca para autorizar. */
function fakeAccessToken(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "none" })}.${encode(payload)}.firma`;
}

const tokensFor = (branchIds) => ({
  access_token: fakeAccessToken({ sub: ANA, exp: Math.floor(Date.now() / 1000) + 600, branchIds }),
  token_type: "Bearer",
  expires_in: 1800,
  refresh_token: "refresh-rotado",
  refresh_expires_in: 43200,
});

test("las cookies de sesión guardan la sucursal activa del token como última usada", () => {
  const session = createSourceLoader()("src/infrastructure/auth/session.ts");
  const tokens = session.parseSessionTokens(tokensFor([NORTE]));
  assert.equal(session.accessTokenBranchId(tokens.accessToken), NORTE);
  const cookies = session.sessionCookies(tokens);
  const branch = cookies.find((cookie) => cookie.name === session.DENTISTRY_BRANCH_COOKIE);
  // HAG-116: la cookie recuerda también quién usó la sucursal.
  assert.equal(branch.value, `${ANA}.${NORTE}`);
  assert.deepEqual(session.parseLastUsedBranch(branch.value), { userId: ANA, branchId: NORTE });
  // Un valor antiguo (solo la sucursal) o manipulado no sirve como preferencia.
  for (const value of [NORTE, `${ANA}.no-uuid`, `${ANA}.${NORTE}.${NORTE}`, "", undefined]) {
    assert.equal(session.parseLastUsedBranch(value), null, String(value));
  }
  assert.equal(branch.options.httpOnly, true);
  assert.equal(branch.options.maxAge, session.BRANCH_COOKIE_MAX_AGE_SECONDS);

  // Sin sucursal (o con un valor que no es UUID) no se escribe la cookie.
  for (const branchIds of [[], ["no-uuid"], undefined]) {
    const none = session.sessionCookies(session.parseSessionTokens(tokensFor(branchIds)));
    assert.equal(none.some((cookie) => cookie.name === session.DENTISTRY_BRANCH_COOKIE), false);
  }
  assert.equal(session.accessTokenBranchId("basura"), null);
});

test("el refresh y el login mandan la última sucursal usada como preferencia", async (t) => {
  process.env.AUTH_API_URL = "http://core.test:3002";
  const { requestSessionRefresh } = createSourceLoader()("src/infrastructure/auth/session-refresh.ts");
  const bodies = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return Response.json(tokensFor([NORTE]));
  });
  assert.equal((await requestSessionRefresh("refresh", { userId: ANA, branchId: NORTE })).kind, "renewed");
  assert.equal((await requestSessionRefresh("refresh", null)).kind, "renewed");
  assert.equal((await requestSessionRefresh("refresh")).kind, "renewed");
  assert.deepEqual(bodies, [
    { refresh_token: "refresh", preferredBranchId: NORTE, preferredBranchUserId: ANA },
    { refresh_token: "refresh" },
    { refresh_token: "refresh" },
  ]);

  const posts = [];
  const { login } = createSourceLoader({
    "server-only": {},
    axios: {
      default: { post: async (url, body) => { posts.push({ url, body }); return { data: tokensFor([CENTRAL]) }; } },
      isAxiosError: () => false,
    },
    "@/infrastructure/config/server-env": { serverEnv: { authApiUrl: new URL("http://core.test:3002") } },
    "@/infrastructure/http/request-client-ip": { requestBffHeaders: async () => ({}) },
  })("src/features/auth/services/auth.service.ts");
  // Core decide si la preferencia es de quien entra: el BFF siempre la manda con su usuario.
  await login("beto@clinica.test", "secreto", { userId: BETO, branchId: NORTE });
  await login("ana@clinica.test", "secreto");
  assert.deepEqual(posts.map((post) => post.body), [
    { email: "beto@clinica.test", password: "secreto", preferredBranchId: NORTE, preferredBranchUserId: BETO },
    { email: "ana@clinica.test", password: "secreto" },
  ]);
  assert.equal(posts[0].url, "http://core.test:3002/auth/dentistry/login");
});

test("el cambio de sucursal traduce las respuestas de Core", async (t) => {
  process.env.AUTH_API_URL = "http://core.test:3002";
  const { requestBranchSwitch } = createSourceLoader()("src/infrastructure/auth/session-refresh.ts");
  const replies = [
    Response.json(tokensFor([NORTE])),
    Response.json({ code: "BRANCH_SWITCH_FORBIDDEN" }, { status: 403 }),
    Response.json({ code: "BRANCH_NOT_ASSIGNED" }, { status: 403 }),
    Response.json({ statusCode: 400, message: ["refresh_token must be shorter"] }, { status: 400 }),
    new Response(null, { status: 401 }),
    new Response(null, { status: 409 }),
    Response.json({ statusCode: 429, code: "TOO_MANY_REQUESTS" }, { status: 429 }),
  ];
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    return replies.shift();
  });
  const switched = await requestBranchSwitch("refresh", NORTE);
  assert.equal(switched.kind, "switched");
  assert.equal(switched.tokens.refreshToken, "refresh-rotado");
  assert.deepEqual(calls[0], {
    url: "http://core.test:3002/auth/dentistry/switch-branch",
    body: { refresh_token: "refresh", branchId: NORTE },
  });
  assert.deepEqual(await requestBranchSwitch("refresh", NORTE), { kind: "forbidden", code: "BRANCH_SWITCH_FORBIDDEN" });
  assert.deepEqual(await requestBranchSwitch("refresh", NORTE), { kind: "forbidden", code: "BRANCH_NOT_ASSIGNED" });
  // HAG-118: un 400 no es una sesión vencida.
  assert.deepEqual(await requestBranchSwitch("refresh", NORTE), { kind: "bad_request" });
  assert.deepEqual(await requestBranchSwitch("refresh", NORTE), { kind: "invalid" });
  assert.deepEqual(await requestBranchSwitch("refresh", NORTE), { kind: "busy" });
  assert.deepEqual(await requestBranchSwitch("refresh", NORTE), { kind: "rate_limited" });
  // Un id inválido ni siquiera llega a Core.
  assert.deepEqual(await requestBranchSwitch("refresh", "no-uuid"), { kind: "unavailable" });
  assert.equal(calls.length, 7);
});

function loadSwitchAction({ refreshToken = "refresh", outcome }) {
  const saved = [];
  const revalidated = [];
  const switches = [];
  const action = createSourceLoader({
    "server-only": {},
    "next/cache": { revalidatePath: (...args) => revalidated.push(args) },
    "@/infrastructure/auth/server-session": {
      getRefreshToken: async () => refreshToken,
      setSession: async (tokens) => saved.push(tokens),
    },
    "@/infrastructure/auth/session-refresh": {
      requestBranchSwitch: async (...args) => { switches.push(args); return outcome; },
    },
    "@/infrastructure/http/request-client-ip": { requestClientIp: async () => "203.0.113.7" },
  })("src/features/my-clinic/actions/switch-branch-action.ts");
  return { ...action, saved, revalidated, switches };
}

test("la acción de cambio reemite las cookies y refresca el layout solo si Core aceptó", async () => {
  const tokens = { accessToken: "a", accessExpiresIn: 1800, refreshToken: "r", refreshExpiresIn: 100 };
  const ok = loadSwitchAction({ outcome: { kind: "switched", tokens } });
  assert.deepEqual(await ok.switchBranchAction(NORTE), { ok: true });
  assert.deepEqual(ok.switches, [["refresh", NORTE, "203.0.113.7"]]);
  assert.deepEqual(ok.saved, [tokens]);
  assert.deepEqual(ok.revalidated, [["/", "layout"]]);

  const forbidden = loadSwitchAction({ outcome: { kind: "forbidden", code: "BRANCH_SWITCH_FORBIDDEN" } });
  assert.deepEqual(await forbidden.switchBranchAction(NORTE), { ok: false, message: "No tienes permiso para cambiar de sucursal." });
  assert.equal(forbidden.saved.length, 0);
  assert.equal(forbidden.revalidated.length, 0);

  const persona = loadSwitchAction({ refreshToken: null, outcome: { kind: "switched", tokens } });
  const result = await persona.switchBranchAction(NORTE);
  assert.equal(result.ok, false);
  assert.match(result.message, /iniciar sesión/);
  assert.equal(persona.switches.length, 0);

  assert.deepEqual(await ok.switchBranchAction("no-uuid"), { ok: false, message: "Sucursal inválida." });
});

test("Mi clínica aparece en el menú solo con el permiso y no depende del plan", () => {
  const { navItemsForPlan, SECTION_TITLES } = createSourceLoader()("src/shared/components/layout/navigation.ts");
  const plan = { modules: ["patients"], limits: { patients: null, members: null, branches: null } };
  const hrefs = (permissions) => navItemsForPlan(plan, permissions).map((item) => item.href);
  assert.equal(hrefs([]).includes("/my-clinic"), false);
  assert.equal(hrefs(["dentistry:patients:read"]).includes("/my-clinic"), false);
  assert.equal(hrefs(["dentistry:branches:switch"]).includes("/my-clinic"), true);
  assert.equal(SECTION_TITLES["mi-clinica"], "Mi clínica");

  const { moduleForPath } = createSourceLoader()("src/shared/plan/plan-access.ts");
  assert.equal(moduleForPath("/my-clinic"), null);
});

test("Mi clínica tiene su ruta delgada, renovación de sesión en el proxy y la lista blanca del BFF", async (t) => {
  const page = fs.readFileSync(path.join(root, "src/app/(platform)/my-clinic/page.tsx"), "utf8");
  assert.match(page, /features\/my-clinic\/views\/my-clinic-page/);
  const proxy = fs.readFileSync(path.join(root, "src/proxy.ts"), "utf8");
  assert.match(proxy, /"\/my-clinic\/:path\*"/);
  assert.match(proxy, /DENTISTRY_BRANCH_COOKIE/);

  const { proxyToDentistry } = createBffLoader()("src/infrastructure/http/dentistry-proxy.ts");
  t.mock.method(globalThis, "fetch", async () => Response.json({ activeBranchId: null, branches: [] }));
  const get = (target) =>
    proxyToDentistry(new NextRequest(`https://clinic.test/api/dentistry/${target}`), target.split("/"));
  assert.equal((await get("branches")).status, 200);
  assert.equal((await get(`branches/${NORTE}`)).status, 404);
});

test("el alcance de la caché y la verificación de formularios incluyen la sucursal activa", () => {
  const layout = fs.readFileSync(path.join(root, "src/app/(platform)/layout.tsx"), "utf8");
  assert.match(layout, /branchIds\[0\]/);

  const { assertSameSessionContext, SessionContextChangedError } = createSourceLoader()(
    "src/infrastructure/auth/session-context.ts",
  );
  const session = (branchId) => ({
    user: { id: "u" },
    context: { organizationId: "o", membershipId: "m", branchIds: [branchId] },
  });
  assert.doesNotThrow(() => assertSameSessionContext(session(CENTRAL), session(CENTRAL)));
  assert.throws(() => assertSameSessionContext(session(CENTRAL), session(NORTE)), SessionContextChangedError);
});

test("la barra superior muestra la sucursal activa", () => {
  const { activeBranchLabel } = createSourceLoader()("src/shared/session/display-names.ts");
  assert.equal(activeBranchLabel({ context: { branchIds: [CENTRAL], activeBranch: { id: CENTRAL, name: " Central " } } }), "Central");
  assert.equal(activeBranchLabel({ context: { branchIds: [CENTRAL], activeBranch: { id: CENTRAL, name: null } } }), "Sucursal");
  assert.equal(activeBranchLabel({ context: { branchIds: [], activeBranch: null } }), null);
});

test("las personas de desarrollo llevan una sola sucursal y solo la propietaria puede cambiarla", () => {
  const { DEV_PERSONAS } = createSourceLoader()("src/features/dev-auth/types/personas.ts");
  for (const persona of Object.values(DEV_PERSONAS)) {
    assert.equal(persona.branchIds.length, 1, persona.id);
    assert.equal(persona.permissions.includes("dentistry:branches:switch"), persona.id === "owner", persona.id);
  }
});

test("HAG-118: cada resultado fallido del cambio de sucursal tiene su propio mensaje", () => {
  const { switchBranchFailureMessage } = createSourceLoader()("src/features/my-clinic/utils/switch-branch-messages.ts");
  assert.match(switchBranchFailureMessage({ kind: "bad_request" }), /Recarga la página/);
  assert.doesNotMatch(switchBranchFailureMessage({ kind: "bad_request" }), /venció/);
  assert.match(switchBranchFailureMessage({ kind: "invalid" }), /Tu sesión venció/);
  assert.match(switchBranchFailureMessage({ kind: "busy" }), /renovando/);
  assert.match(switchBranchFailureMessage({ kind: "forbidden", code: "BRANCH_SWITCH_FORBIDDEN" }), /permiso/);
});

test("Equipo requiere plan explícito y lectura. Sucursales sigue siendo independiente", () => {
  const { navItemsForPlan } = createSourceLoader()("src/shared/components/layout/navigation.ts");
  const visible = (modules, permissions) => navItemsForPlan({ modules }, permissions).some((item) => item.href === "/my-clinic");
  const read = ["dentistry:team:read"];
  assert.equal(visible(null, read), false);
  assert.equal(visible([], read), false);
  assert.equal(visible(["teamManagement"], []), false);
  assert.equal(visible(["teamManagement"], read), true);
  assert.equal(visible([], ["dentistry:branches:switch"]), true);
});

test("el BFF solo dirige a Core la lectura y los dos PATCH de Equipo", async (t) => {
  const { proxyToDentistry } = createBffLoader()("src/infrastructure/http/dentistry-proxy.ts");
  const targets = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    targets.push(url.href);
    return Response.json({});
  });
  const send = (target, method, origin = "https://clinic.test") => proxyToDentistry(
    new NextRequest(`https://clinic.test/api/dentistry/${target}`, {
      method, headers: { origin, "content-type": "application/json" }, body: method === "GET" ? undefined : "{}",
    }), target.split("?")[0].split("/"),
  );
  assert.equal((await send("team", "GET")).status, 200);
  for (const operation of ["roles", "status"]) {
    assert.equal((await send(`team/${ANA}/${operation}`, "PATCH")).status, 200);
  }
  assert.equal((await send(`team/${ANA}/remove`, "PATCH")).status, 404);
  assert.equal((await send(`team/${ANA}/status`, "PATCH", "https://otro.test")).status, 403);
  assert.equal((await send(`team?organizationId=${NORTE}`, "GET")).status, 400);
  assert.deepEqual(targets, ["team", `team/${ANA}/roles`, `team/${ANA}/status`].map((path) => `http://core.test:3002/dentistry/${path}`));
});

test("los perfiles de desarrollo usan la sesión de Core y muestran errores del canje", async (t) => {
  const mode = process.env.NODE_ENV;
  t.after(() => { if (mode === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = mode; });
  process.env.NODE_ENV = "development";
  class DevExchangeError extends Error {}
  const sessions = [];
  let configured = false;
  const { switchPersonaAction } = createSourceLoader({
    "next/cache": { revalidatePath() {} },
    "next/navigation": { redirect() { throw new Error("redirect"); } },
    "@/infrastructure/auth/server-session": { setSession: (session) => sessions.push(session) },
    "../services/dev-exchange.service": {
      DevExchangeError,
      exchangeDevUser: async (sub, branch) => {
        if (!configured) throw new DevExchangeError("Falta el secreto");
        return { sub, branch, refreshToken: "refresh" };
      },
    },
  })("src/features/dev-auth/actions/switch-persona.action.ts");
  assert.deepEqual(await switchPersonaAction("owner"), { error: "Falta el secreto" });
  assert.equal(sessions.length, 0);
  configured = true;
  await assert.rejects(switchPersonaAction("owner"), /redirect/);
  const { DEV_PERSONAS } = createSourceLoader()("src/features/dev-auth/types/personas.ts");
  assert.deepEqual(sessions, [{ sub: DEV_PERSONAS.owner.sub, branch: DEV_PERSONAS.owner.branchIds[0], refreshToken: "refresh" }]);
});
