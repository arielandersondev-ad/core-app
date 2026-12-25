import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// HAG-95: el catálogo de servicios se retiró de la API. Las tablas siguen en la
// base (DentalService, DentalServiceSupply, AppointmentService, Treatment.serviceId)
// ODONTOGRAMA-11 habilita únicamente la lectura de servicios activos para
// clasificar procedimientos. El catálogo de gestión sigue retirado.

const root = new URL('..', import.meta.url).pathname;

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith('.ts') ? [path] : [];
  });
}

nodeTest('el módulo de servicios no existe ni se registra', () => {
  assert.equal(existsSync(join(root, 'src/modules/service')), false);
  assert.equal(existsSync(join(root, 'dist/modules/service')), false, 'dist sin restos del módulo');
  const appModule = readFileSync(join(root, 'src/app.module.ts'), 'utf8');
  assert.doesNotMatch(appModule, /DentalService/);
});

nodeTest('solo las referencias clínicas pueden leer servicios activos de la organización', () => {
  const clinical = join(root, 'src/modules/clinical-encounter/infrastructure/prisma-clinical-encounter.repository.ts');
  const source = readFileSync(clinical, 'utf8');
  assert.match(source, /DentalService\.where\(\{ organizationId, isActive: true \}\)/);
  assert.match(source, /isModuleEnabled\(plan, 'services'\)/);
  const offenders = sourceFiles(join(root, 'src')).filter((file) =>
    /AppointmentService\b|dentistry:services:|@Controller\('services'\)/.test(readFileSync(file, 'utf8')) ||
    (file !== clinical && /DentalService/.test(readFileSync(file, 'utf8'))),
  );
  assert.equal(source.match(/DentalService/g)?.length, 1);
  assert.deepEqual(offenders, []);
});
