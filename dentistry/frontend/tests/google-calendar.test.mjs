import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server.js";
import { createBffLoader, createSourceLoader } from "./support/load-source.mjs";

test("el callback exige la cookie del mismo navegador y limpia el código de la URL", async () => {
  const posted = [];
  const load = createSourceLoader({
    "@/features/my-profile/google-calendar-server": {
      CALENDAR_STATE_COOKIE: "calendar_test_state",
      calendarCookieOptions: { httpOnly: true, path: "/api/integrations/google-calendar/callback" },
      sendCalendarOAuth: async (...args) => {
        posted.push(args);
        return new Response(null, { status: 204 });
      },
    },
  });
  const { GET } = load("src/app/api/integrations/google-calendar/callback/route.ts");
  const base = "https://dentistry.example.test/api/integrations/google-calendar/callback";
  const call = (query, cookie) => GET(new NextRequest(base + "?" + query, {
    headers: cookie ? { cookie: "calendar_test_state=" + cookie } : undefined,
  }));
  const forged = await call("state=otro-estado&code=falso", "estado");
  assert.equal(new URL(forged.headers.get("location")).searchParams.get("calendar"), "error");
  assert.equal(posted.length, 0);
  const accepted = await call("state=estado&code=uno", "estado");
  assert.equal(accepted.status, 303);
  assert.equal(accepted.headers.get("location"), "https://dentistry.example.test/my-profile?calendar=connected");
  assert.equal(accepted.headers.get("referrer-policy"), "no-referrer");
  assert.match(accepted.headers.get("set-cookie"), /calendar_test_state=;.*Max-Age=0/);
  assert.deepEqual(posted, [["callback", { code: "uno", state: "estado" }]]);
});

test("el proxy genérico no admite el callback OAuth ni cambios desde otro origen", async () => {
  const { proxyToDentistry } = createBffLoader()("src/infrastructure/http/dentistry-proxy.ts");
  const prefix = "https://dentistry.example.test/api/dentistry/integrations/google-calendar/";
  const request = (action, origin) => new NextRequest(prefix + action, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: "{}",
  });
  assert.equal((await proxyToDentistry(request("callback", "https://dentistry.example.test"), [
    "integrations", "google-calendar", "callback",
  ])).status, 404);
  assert.equal((await proxyToDentistry(request("disconnect", "https://otro.example.test"), [
    "integrations", "google-calendar", "disconnect",
  ])).status, 403);
});
