import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createSourceLoader } from "./support/load-source.mjs";

// HAG-123: "Mi perfil" y cambio de contraseña.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NORTE = "01a0441d-b517-7629-acb3-e9cd1bbca7d1";
const ANA = "01a043d1-5ed9-73f9-a9fb-bc9cfb502c43";

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const tokens = {
  access_token: `${encode({ alg: "none" })}.${encode({ sub: ANA, exp: Math.floor(Date.now() / 1000) + 600, branchIds: [NORTE] })}.firma`,
  token_type: "Bearer",
  expires_in: 1800,
  refresh_token: "refresh-nuevo",
  refresh_expires_in: 43200,
};

test("el cliente HTTP manda el cuerpo del contrato y mapea cada respuesta de Core", async (t) => {
  process.env.AUTH_API_URL = "http://core.test:3002";
  const { requestPasswordChange } = createSourceLoader()("src/infrastructure/auth/session-refresh.ts");
  const responses = [
    () => Response.json(tokens),
    () => Response.json(tokens),
    () => Response.json({ code: "PASSWORD_POLICY", rules: ["MIN_LENGTH", "DIGIT", "INVENTADA"] }, { status: 400 }),
    () => Response.json({ code: "PASSWORD_POLICY", rules: [] }, { status: 400 }),
    () => Response.json({ message: "x" }, { status: 400 }),
    () => Response.json({ code: "INVALID_CURRENT_PASSWORD" }, { status: 401 }),
    () => Response.json({ code: "INVALID_SESSION" }, { status: 401 }),
    () => new Response(null, { status: 401 }),
    () => Response.json({ code: "ACCOUNT_LOCKED" }, { status: 423 }),
    () => Response.json({ statusCode: 429, code: "TOO_MANY_REQUESTS" }, { status: 429, headers: { "Retry-After": "60" } }),
    () => Response.json({}, { status: 409 }),
    () => Response.json({}, { status: 403 }),
    () => Response.json({}, { status: 500 }),
    () => Response.json({ basura: true }),
    () => { throw new Error("red"); },
  ];
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body), method: init.method });
    return responses[calls.length - 1]();
  });
  const run = (lastUsed) => requestPasswordChange("refresh", "Actual1", "Nueva123", lastUsed);

  const withBranch = await run({ userId: ANA, branchId: NORTE });
  assert.equal(withBranch.kind, "changed");
  assert.equal(withBranch.tokens.refreshToken, "refresh-nuevo");
  assert.equal((await run(null)).kind, "changed");
  assert.deepEqual(await run(), { kind: "policy", rules: ["MIN_LENGTH", "DIGIT"] });
  assert.deepEqual(await run(), { kind: "bad_request" });
  assert.deepEqual(await run(), { kind: "bad_request" });
  assert.deepEqual(await run(), { kind: "wrong_password" });
  assert.deepEqual(await run(), { kind: "invalid" });
  assert.deepEqual(await run(), { kind: "invalid" });
  assert.deepEqual(await run(), { kind: "locked" });
  assert.deepEqual(await run(), { kind: "rate_limited" });
  assert.deepEqual(await run(), { kind: "busy" });
  assert.deepEqual(await run(), { kind: "forbidden" });
  assert.deepEqual(await run(), { kind: "unavailable" });
  assert.deepEqual(await run(), { kind: "unavailable" });
  assert.deepEqual(await run(), { kind: "unavailable" });

  assert.equal(calls[0].url, "http://core.test:3002/auth/dentistry/password");
  assert.equal(calls[0].method, "POST");
  assert.deepEqual(calls[0].body, {
    refresh_token: "refresh",
    currentPassword: "Actual1",
    newPassword: "Nueva123",
    preferredBranchId: NORTE,
    preferredBranchUserId: ANA,
  });
  assert.deepEqual(calls[1].body, { refresh_token: "refresh", currentPassword: "Actual1", newPassword: "Nueva123" });
});

test("sin AUTH_API_URL el cambio no sale a la red", async (t) => {
  const previous = process.env.AUTH_API_URL;
  delete process.env.AUTH_API_URL;
  t.after(() => { process.env.AUTH_API_URL = previous; });
  const { requestPasswordChange } = createSourceLoader()("src/infrastructure/auth/session-refresh.ts");
  assert.deepEqual(await requestPasswordChange("r", "a", "b"), { kind: "unavailable" });
});

test("mensajes por desenlace y por regla", () => {
  const { passwordChangeFailureMessage, PASSWORD_RULE_MESSAGES } = createSourceLoader()(
    "src/features/my-profile/utils/password-messages.ts",
  );
  for (const rule of ["MIN_LENGTH", "MAX_BYTES", "UPPERCASE", "DIGIT", "CONTAINS_EMAIL", "SAME_AS_CURRENT"]) {
    assert.ok(PASSWORD_RULE_MESSAGES[rule], rule);
    assert.ok(passwordChangeFailureMessage({ kind: "policy", rules: [rule] }).includes(PASSWORD_RULE_MESSAGES[rule]));
  }
  assert.equal(passwordChangeFailureMessage({ kind: "wrong_password" }), "La contraseña actual no es correcta.");
  assert.match(passwordChangeFailureMessage({ kind: "busy" }), /se está renovando/);
  assert.match(passwordChangeFailureMessage({ kind: "bad_request" }), /no son válidos/);
  assert.match(passwordChangeFailureMessage({ kind: "forbidden" }), /acceso a Dentistry/);
  assert.equal(
    passwordChangeFailureMessage({ kind: "rate_limited" }),
    "Demasiados intentos. Espera un momento e inténtalo de nuevo.",
  );
  assert.equal(
    passwordChangeFailureMessage({ kind: "unavailable" }),
    "No se pudo cambiar la contraseña. Inténtalo nuevamente.",
  );
});

test("la política visual valida longitud, bytes UTF-8, mayúscula, número, igualdad y confirmación", () => {
  const { validatePasswordChange, passwordByteLength } = createSourceLoader()(
    "src/features/my-profile/utils/password-policy.ts",
  );
  const check = (current, next, confirm = next) => validatePasswordChange({ current, next, confirm });
  assert.deepEqual(check("Actual1", "Nueva1234"), {});
  assert.ok(check("", "Nueva1234").current);
  assert.ok(check("Actual1", "").next);
  assert.match(check("Actual1", "Ab1").next, /8 caracteres/);
  assert.match(check("Actual1", "nueva1234").next, /mayúscula/);
  assert.match(check("Actual1", "NuevaClave").next, /número/);
  assert.match(check("Actual12", "Actual12").next, /distinta/);
  assert.ok(check("Actual1", "Nueva1234", "Otra1234").confirm);

  // 72 bytes exactos pasan; 73 no. Caracteres multibyte: "ñ" ocupa 2 bytes.
  const exact = `A1${"a".repeat(70)}`;
  assert.equal(passwordByteLength(exact), 72);
  assert.deepEqual(check("x", exact), {});
  assert.match(check("x", `${exact}a`).next, /72 bytes/);
  const multibyte = `A1${"ñ".repeat(36)}`; // 38 caracteres, 74 bytes
  assert.equal([...multibyte].length, 38);
  assert.equal(passwordByteLength(multibyte), 74);
  assert.match(check("x", multibyte).next, /72 bytes/);
});

function loadAction({ refreshToken = "refresh", outcome, lastUsed = { userId: ANA, branchId: NORTE } }) {
  const saved = [];
  const requests = [];
  const events = [];
  const action = createSourceLoader({
    "server-only": {},
    "next/navigation": { redirect: (to) => { events.push(["redirect", to]); throw new Error(`NEXT_REDIRECT:${to}`); } },
    "@/infrastructure/auth/server-session": {
      getRefreshToken: async () => refreshToken,
      getLastUsedBranch: async () => lastUsed,
      setSession: async (value) => { saved.push(value); },
      clearAccessToken: async () => { events.push(["clear"]); },
    },
    "@/infrastructure/auth/session-refresh": {
      requestPasswordChange: async (...args) => { requests.push(args); return outcome; },
    },
    "@/infrastructure/http/request-client-ip": { requestClientIp: async () => "203.0.113.7" },
  })("src/features/my-profile/actions/change-password-action.ts");
  return { ...action, saved, requests, events };
}

test("la acción reemite la sesión nueva al éxito y no llama a Core sin refresh token", async () => {
  const fresh = { accessToken: "a", accessExpiresIn: 1800, refreshToken: "r", refreshExpiresIn: 100 };
  const ok = loadAction({ outcome: { kind: "changed", tokens: fresh } });
  assert.deepEqual(await ok.changePasswordAction("Actual1", "Nueva1234"), { ok: true });
  assert.deepEqual(ok.saved, [fresh]);
  // HAG-124: la IP del navegador viaja a Core para el límite y la auditoría.
  assert.deepEqual(ok.requests, [["refresh", "Actual1", "Nueva1234", { userId: ANA, branchId: NORTE }, "203.0.113.7"]]);

  const persona = loadAction({ refreshToken: null, outcome: { kind: "changed", tokens: fresh } });
  const result = await persona.changePasswordAction("Actual1", "Nueva1234");
  assert.equal(result.ok, false);
  assert.match(result.message, /no permite cambiar la contraseña/);
  assert.equal(persona.requests.length, 0);
  assert.equal(persona.saved.length, 0);
});

test("la acción devuelve mensajes sin tocar la sesión cuando la contraseña se rechaza", async () => {
  const wrong = loadAction({ outcome: { kind: "wrong_password" } });
  assert.deepEqual(await wrong.changePasswordAction("x", "Nueva1234"), {
    ok: false,
    message: "La contraseña actual no es correcta.",
  });
  assert.equal(wrong.saved.length, 0);
  assert.equal(wrong.events.length, 0);

  const policy = loadAction({ outcome: { kind: "policy", rules: ["DIGIT"] } });
  const result = await policy.changePasswordAction("Actual1", "NuevaClave");
  assert.match(result.message, /al menos un número/);
});

test("INVALID_SESSION y ACCOUNT_LOCKED borran las cookies y mandan al login", async () => {
  const invalid = loadAction({ outcome: { kind: "invalid" } });
  await assert.rejects(invalid.changePasswordAction("Actual1", "Nueva1234"), /NEXT_REDIRECT:\/login\?reason=session-ended/);
  assert.deepEqual(invalid.events, [["clear"], ["redirect", "/login?reason=session-ended"]]);
  assert.equal(invalid.saved.length, 0);

  const locked = loadAction({ outcome: { kind: "locked" } });
  await assert.rejects(locked.changePasswordAction("Actual1", "Nueva1234"), /account-locked/);
  assert.deepEqual(locked.events, [["clear"], ["redirect", "/login?reason=account-locked"]]);

  const { loginNotice } = createSourceLoader()("src/features/auth/utils/login-notice.ts");
  assert.match(loginNotice("account-locked"), /Por seguridad se cerró tu sesión/);
  assert.ok(loginNotice("session-ended"));
  assert.equal(loginNotice("constructor"), null);
  assert.equal(loginNotice(undefined), null);
});

test("Mi perfil está en la navegación para cualquier usuario, sin plan ni permiso", () => {
  const { navItemsForPlan, SECTION_TITLES } = createSourceLoader()("src/shared/components/layout/navigation.ts");
  const plan = { modules: ["patients"], limits: { patients: null, members: null, branches: null } };
  for (const permissions of [[], ["dentistry:patients:read"]]) {
    assert.ok(navItemsForPlan(plan, permissions).some((item) => item.href === "/my-profile"));
  }
  assert.ok(navItemsForPlan(null, []).some((item) => item.href === "/my-profile"));
  assert.equal(SECTION_TITLES["mi-perfil"], "Mi perfil");

  const page = fs.readFileSync(path.join(root, "src/app/(platform)/my-profile/page.tsx"), "utf8");
  assert.match(page, /features\/my-profile\/views\/my-profile-page/);
  assert.match(fs.readFileSync(path.join(root, "src/proxy.ts"), "utf8"), /"\/my-profile\/:path\*"/);
  const { moduleForPath } = createSourceLoader()("src/shared/plan/plan-access.ts");
  assert.equal(moduleForPath("/my-profile"), null);
});

test("el formulario lee el valor del input antes del updater de estado (currentTarget se anula)", () => {
  const source = fs.readFileSync(path.resolve(root, "src/features/my-profile/components/change-password-form.tsx"), "utf8");
  assert.doesNotMatch(source, /setValues\(\(previous\)[^;]*currentTarget/);
});
