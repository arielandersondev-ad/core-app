import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// HAG-95: el catálogo de servicios se retiró de la API. Las tablas siguen en la
// base (DentalService, DentalServiceSupply, AppointmentService, Treatment.serviceId)
// porque retirar columnas exige su propia migración; aquí solo se comprueba que
// ningún endpoint ni consulta vuelva a depender de ellas.

const root = new URL('..', import.meta.url).pathname;

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith('.ts') ? [path] : [];
  });
}

test('el módulo de servicios no existe ni se registra', () => {
  assert.equal(existsSync(join(root, 'src/modules/service')), false);
  assert.equal(existsSync(join(root, 'dist/modules/service')), false, 'dist sin restos del módulo');
  const appModule = readFileSync(join(root, 'src/app.module.ts'), 'utf8');
  assert.doesNotMatch(appModule, /DentalService/);
});

test('ningún código de la API consulta servicios ni declara sus permisos', () => {
  const offenders = sourceFiles(join(root, 'src')).filter((file) =>
    /DentalService|AppointmentService\b|dentistry:services:|@Controller\('services'\)/.test(
      readFileSync(file, 'utf8'),
    ),
  );
  assert.deepEqual(offenders, []);
});
