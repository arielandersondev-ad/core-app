import assert from "node:assert/strict";
import test from "node:test";
import { createSourceLoader } from "./support/load-source.mjs";

test("la agenda distingue una caída del servicio de una denegación de acceso", async () => {
  const api = {};
  const load = createSourceLoader({ "@/infrastructure/http/api": { api } });
  const { ApiError } = load("src/infrastructure/http/api-error.ts");
  const { fetchAppointments, fetchAppointmentById } = load("src/modules/clinic/api/appointments.ts");
  const { createQueryClient } = load("src/infrastructure/query/query-client.ts");
  const client = createQueryClient();
  const { queries, mutations } = client.getDefaultOptions();
  assert.equal(mutations.retry, false);
  for (const status of [0, 408, 502, 503, 401, 403, 404]) {
    api.get = async () => { throw new ApiError(status, "Prueba"); };
    const recoverable = [0, 408, 502, 503].includes(status);
    for (const request of [fetchAppointments(), fetchAppointmentById("id")]) {
      await assert.rejects(request, (error) => {
        assert.equal(error.status, status);
        assert.equal(queries.retry(0, error), recoverable);
        assert.equal(queries.retry(1, error), false);
        const query = { state: { error }, options: {} };
        assert.equal(queries.refetchOnWindowFocus(query), recoverable);
        assert.equal(queries.refetchOnReconnect(query), recoverable);
        return true;
      });
    }
  }
});

for (const app of ["core", "dentistry"]) {
  test(app + ": la lectura de sesión se recupera una vez y respeta 401/403", async (t) => {
    const { readSession } = createSourceLoader()("../../" + app + "/frontend/src/infrastructure/http/read-session.ts");
    const url = new URL("https://example.test/auth/me");
    const fetch = t.mock.method(globalThis, "fetch");
    for (const status of [401, 403, 429, 502, 503, 0]) {
      let attempts = 0;
      fetch.mock.mockImplementation(async (_, options) => {
        assert.equal(options.method, "GET");
        if (++attempts > 1) return new Response(null, { status: 200 });
        if (!status) throw new TypeError("fetch failed");
        return new Response(null, { status });
      });
      const response = await readSession(url, {}, 3000);
      const transient = !status || status >= 500;
      assert.equal(attempts, transient ? 2 : 1);
      assert.equal(response.status, transient ? 200 : status);
    }
    fetch.mock.mockImplementation(async () => new Response(null, { status: 503 }));
    fetch.mock.resetCalls();
    assert.equal((await readSession(url, {}, 3000)).status, 503);
    assert.equal(fetch.mock.callCount(), 2);
  });
}
