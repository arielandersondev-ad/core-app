import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInThisContext } from "node:vm";
import ts from "typescript";

// HAG-125: cabeceras de seguridad de ambos frontends (next.config.ts).

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

function loadNextConfig(frontend) {
  const filename = path.join(repo, frontend, "next.config.ts");
  const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const loaded = { exports: {} };
  runInThisContext(`(function(require, module, exports, __dirname) {\n${outputText}\n})`, { filename })(
    createRequire(filename),
    loaded,
    loaded.exports,
    path.dirname(filename),
  );
  return loaded.exports.default;
}

for (const frontend of ["dentistry/frontend", "core/frontend"]) {
  test(`${frontend}: cabeceras de seguridad en todas las rutas y sin X-Powered-By`, async () => {
    const config = loadNextConfig(frontend);
    assert.equal(config.poweredByHeader, false);
    const rules = await config.headers();
    const global = rules.find((rule) => rule.source === "/:path*");
    assert.ok(global, "falta la regla global");
    const headers = Object.fromEntries(global.headers.map(({ key, value }) => [key.toLowerCase(), value]));
    assert.match(headers["strict-transport-security"], /^max-age=(\d+); includeSubDomains$/);
    assert.ok(Number(/max-age=(\d+)/.exec(headers["strict-transport-security"])[1]) >= 31_536_000);
    assert.doesNotMatch(headers["strict-transport-security"], /preload/);
    assert.equal(headers["x-content-type-options"], "nosniff");
    assert.equal(headers["referrer-policy"], "strict-origin-when-cross-origin");
    assert.equal(headers["x-frame-options"], "DENY");
    assert.match(headers["content-security-policy"], /frame-ancestors 'none'/);
    // La CSP no restringe scripts, estilos, imágenes ni conexiones (Next usa inline; archivos en S3).
    assert.doesNotMatch(headers["content-security-policy"], /(default|script|style|img|connect)-src/);
    for (const feature of ["camera=()", "microphone=()", "geolocation=()"]) {
      assert.ok(headers["permissions-policy"].includes(feature), feature);
    }
    // El portapapeles se usa para copiar mensajes de WhatsApp: no se bloquea.
    assert.doesNotMatch(headers["permissions-policy"], /clipboard/);
  });
}
