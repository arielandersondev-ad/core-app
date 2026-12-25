import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  unlinkSync,
  rmdirSync,
} from 'node:fs';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isolatedPostgres } from './support/isolated-postgres.mjs';

// Imports of Nest providers validate configuration, but must never use QA's .env.
const keyDirectory = mkdtempSync(join(tmpdir(), 'backend-schema-keys-'));
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const privatePath = join(keyDirectory, 'private.pem'),
  publicPath = join(keyDirectory, 'public.pem');
writeFileSync(privatePath, privateKey.export({ type: 'pkcs8', format: 'pem' }));
writeFileSync(publicPath, publicKey.export({ type: 'spki', format: 'pem' }));
after(() => {
  unlinkSync(privatePath);
  unlinkSync(publicPath);
  rmdirSync(keyDirectory);
});
Object.assign(process.env, {
  NODE_ENV: 'test',
  TZ: 'America/La_Paz',
  DATABASE_URL: 'postgresql://isolated:isolated@127.0.0.1:1/never_connect',
  FRONTEND_URL: 'http://127.0.0.1:3000',
  JWT_ISSUER: 'schema-tests',
  JWT_KEY_ID: 'schema-tests',
  JWT_EXPIRES_IN_SECONDS: '900',
  JWT_PRIVATE_KEY_PATH: privatePath,
  JWT_PUBLIC_KEY_PATH: publicPath,
  JWT_CORE_AUDIENCE: 'core-api',
  JWT_DENTISTRY_AUDIENCE: 'dentistry-api',
  CORE_ADMIN_ORGANIZATION_ID: '00000000-0000-7000-8000-000000000001',
  PORT: '3002',
});

const coreRequire = createRequire(
  new URL('../../../core/backend/package.json', import.meta.url),
);
const dentistryRequire = createRequire(
  new URL('../../../dentistry/backend/package.json', import.meta.url),
);
const { types } = coreRequire('pg');
const { default: postgres } = await import(
  pathToFileURL(coreRequire.resolve('@prisma/orm-postgres/runtime')).href
);
const contract = JSON.parse(
  readFileSync(
    new URL('../src/prisma/generated/contract.json', import.meta.url),
    'utf8',
  ),
);
const { PrismaUserRepository } = await import(
  '../../../core/backend/dist/modules/user/infrastructure/prisma-user.repository.js'
);
const { PrismaPlanRepository } = await import(
  '../../../core/backend/dist/modules/plan/infrastructure/prisma-plan.repository.js'
);
const { PrismaRoleWriter } = await import(
  '../../../core/backend/dist/modules/role/infrastructure/prisma-role.writer.js'
);
const { PrismaPatientRepository } = await import(
  '../../../dentistry/backend/dist/modules/patient/infrastructure/prisma-patient.repository.js'
);
const { PrismaPlanEntitlementsReader } = await import(
  '../../../dentistry/backend/dist/modules/auth/infrastructure/prisma-plan-entitlements.reader.js'
);
const { isModuleEnabled } = await import(
  '../../../dentistry/backend/dist/modules/auth/application/contracts/plan-entitlements.js'
);
const { CreatePatientUseCase } = await import(
  '../../../dentistry/backend/dist/modules/patient/application/use-case/create-patient.use-case.js'
);
const { PrismaAppointmentRepository } = await import(
  '../../../dentistry/backend/dist/modules/appointment/infrastructure/prisma-appointment.repository.js'
);
const { Appointment } = await import(
  '../../../dentistry/backend/dist/modules/appointment/domain/entities/appointment.entity.js'
);
const { PatientResponseDto } = await import(
  '../../../dentistry/backend/dist/modules/patient/presentation/dto/patient.response.dto.js'
);
const { writeAuditLog } = await import(
  '../../../dentistry/backend/dist/common/infrastructure/prisma-audit.writer.js'
);
const { PrismaVerticalAccessPolicy } = await import(
  '../../../core/backend/dist/modules/auth/infrastructure/security/prisma-vertical-access-policy.js'
);
const { applyPilot, previewPilot, readUnoDent, UNODENT_ORGANIZATION_ID } = await import(
  '../../../core/backend/scripts/production-pilot.mjs'
);

test('el piloto importa UnoDent con sus IDs y el snapshot original, y admite repetición', { timeout: 30_000 }, async (t) => {
  const fixture = await Promise.all([isolatedPostgres(contract, types), isolatedPostgres(contract, types)]);
  t.after(() => Promise.all(fixture.map((database) => database.close())));
  const [source, dest] = fixture.map(({ client }) => postgres({
    contractJson: contract, binding: { kind: 'pgClient', client }, verifyMarker: false,
  }));
  const { core, dentistry } = source.orm;
  const scope = { organizationId: UNODENT_ORGANIZATION_ID };
  const oldDate = new Date('2025-03-01T15:12:00.000Z');
  await core.Organization.create({ id: scope.organizationId, name: 'UnoDent', country: 'BO', timezone: 'America/La_Paz' });
  const owner = await core.User.create({ email: 'owner@unodent.example', firstName: 'Uno', lastName: 'Dent' });
  const member = await core.OrganizationMembership.create({ ...scope, userId: owner.id, status: 'ACTIVE' });
  const branch = await core.Branch.create({ ...scope, name: 'Central', country: 'BO', timezone: 'America/La_Paz' });
  await core.OrganizationMembershipBranch.create({ membershipId: member.id, branchId: branch.id });
  const role = await core.Role.create({ ...scope, code: 'OWNER', name: 'Propietario' });
  const permission = await core.Permission.create({ code: 'dentistry:appointments:read', name: 'Leer citas' });
  await core.RolePermission.create({ roleId: role.id, permissionId: permission.id });
  await core.OrganizationMembershipRole.create({ membershipId: member.id, roleId: role.id });
  const planRepo = new PrismaPlanRepository(source);
  const entitlements = { features: { appointments: true }, limits: { patients: 300, members: 2, branches: 1 } };
  const plan = await planRepo.create({
    code: 'CANINO', name: 'Canino', vertical: 'DENTISTRY', type: 'PUBLIC', durationDays: 90,
    isActive: true, entitlements,
  });
  const assignment = await planRepo.assign({ ...scope, planId: plan.id, vertical: 'DENTISTRY', status: 'ACTIVE', startsAt: oldDate });
  await planRepo.update(plan.id, { entitlements: { ...entitlements, limits: { ...entitlements.limits, branches: 2 } } });
  const patient = await dentistry.Patient.create({
    ...scope, firstName: 'Paciente', lastName: 'Piloto', birthDate: new Date('1995-08-23T00:00:00Z'),
    createdAt: oldDate, updatedAt: oldDate, createdByMembershipId: member.id,
  });
  await dentistry.PatientBranchAssignment.create({ ...scope, patientId: patient.id, branchId: branch.id, createdByMembershipId: member.id });
  const outsideActor = await core.User.create({ email: 'other@outside.example', firstName: 'Otro', lastName: 'Usuario' });
  const audit = await core.AuditLog.create({
    ...scope, userId: outsideActor.id, action: 'ASSIGNMENT_REVIEWED', resource: 'Organization', metadata: { reason: 'fixture' },
  });
  const existingPermission = await dest.orm.core.Permission.create({ code: permission.code, name: permission.name });
  const data = await readUnoDent(source.orm);
  const settings = {
    adminEmail: 'platform@example.test', adminPassword: 'Pilot-Safe-2026', clinicPassword: 'Clinica-Activa-2026',
  };
  assert.equal((await previewPilot(dest, data, settings.adminEmail)).action, 'import');
  assert.equal(await dest.orm.core.Organization.first({ id: scope.organizationId }), null);
  assert.equal((await applyPilot(dest, data, settings)).status, 'imported');
  assert.deepEqual(await dest.orm.dentistry.Patient.first({ id: patient.id }), patient);
  assert.deepEqual((await dest.orm.core.OrganizationPlanAssignment.first(scope)).entitlementsSnapshot, assignment.entitlementsSnapshot);
  assert.equal((await dest.orm.core.RolePermission.first({ roleId: role.id })).permissionId, existingPermission.id);
  assert.equal(await dest.orm.core.User.first({ id: outsideActor.id }), null);
  const importedAudit = await dest.orm.core.AuditLog.first({ id: audit.id });
  assert.equal(importedAudit.userId, null);
  assert.equal(importedAudit.metadata.sourceAuditReferences.userId, outsideActor.id);
  const credential = await dest.orm.core.UserCredential.first({ userId: owner.id });
  assert.ok(credential.passwordHash.startsWith('$2'));
  assert.equal((await applyPilot(dest, data, { adminEmail: settings.adminEmail })).status, 'already_imported');
  assert.deepEqual(await dest.orm.core.UserCredential.first({ userId: owner.id }), credential);
});

test(
  'backends contra el schema objetivo en PostgreSQL aislado',
  { timeout: 120_000 },
  async (t) => {
    const isolated = await isolatedPostgres(contract, types);
    // Marker verification is disabled ONLY for this fresh fixture without a migration graph.
    const db = postgres({
      contractJson: contract,
      binding: { kind: 'pgClient', client: isolated.client },
      verifyMarker: false,
    });
    const { default: dentistryPostgres } = await import(
      pathToFileURL(dentistryRequire.resolve('@prisma/orm-postgres/runtime'))
        .href
    );
    const dentistryDb = dentistryPostgres({
      contractJson: contract,
      binding: { kind: 'pgClient', client: isolated.client },
      verifyMarker: false,
    });
    try {
      const core = db.orm.core;
      const organization = await core.Organization.create({
        name: 'Clínica de prueba',
        country: 'BO',
        timezone: 'America/La_Paz',
      });
      const branch = await core.Branch.create({
        organizationId: organization.id,
        name: 'Principal',
        country: 'BO',
        timezone: 'America/La_Paz',
      });
      const users = new PrismaUserRepository(db, {
        hash: async () => 'test-only-password-hash',
      });
      let account;
      await t.test(
        'crea usuario, credencial y membresía UUIDv7; login excluye credenciales retiradas',
        async () => {
          account = await users.createUserWithMembership({
            email: 'owner@example.test',
            firstName: 'Ana',
            lastName: 'Pérez',
            password: 'test-only',
            organizationId: organization.id,
            branchIds: [branch.id],
            roleIds: [],
          });
          assert.match(account.user.id, /^[0-9a-f-]{14}7/);
          const record = await users.findAuthRecord(account.user.email);
          assert.equal(record.membershipId, account.membership.id);
          assert.deepEqual(record.branchIds, [branch.id]);
          await core.UserCredential.where({ userId: account.user.id }).update({
            deletedAt: new Date(),
          });
          assert.equal(await users.findAuthRecord(account.user.email), null);
          await core.UserCredential.where({ userId: account.user.id }).update({
            deletedAt: null,
          });
        },
      );
      const actor = account.membership.id;
      await t.test(
        'los conflictos de rol usan las constraints nuevas y conservan el borrado lógico',
        async () => {
          const writer = new PrismaRoleWriter(db);
          const input = {
            organizationId: organization.id,
            name: 'Odontólogo',
            code: 'DENTIST',
            description: null,
          };
          const role = await writer.create(input);
          assert.equal(role.deleted, false);
          await assert.rejects(
            writer.create(input),
            (error) => error.name === 'RoleCodeAlreadyExistsError',
          );
        },
      );
      const plans = new PrismaPlanRepository(db);
      await t.test('Google Calendar se aplica a una sola asignación sin cambiar vigencia ni cupos', async () => {
        const clinic = (name) => core.Organization.create({ name, country: 'BO', timezone: 'America/La_Paz' });
        const first = await clinic('Piloto Calendar A');
        const second = await clinic('Piloto Calendar B');
        const entitlements = {
          features: { appointments: true, clinicalHistory: true, voiceCommands: true },
          limits: { patients: 200, branches: 2, members: 5 },
        };
        const plan = await plans.create({
          code: 'CALENDAR_PILOT', name: 'Piloto', vertical: 'DENTISTRY', type: 'PUBLIC',
          durationDays: 30, description: null, priceMinor: null, currency: null, isActive: true, entitlements,
        });
        const assign = (org) => plans.assign({
          organizationId: org.id, vertical: 'DENTISTRY', planId: plan.id, status: 'ACTIVE',
          startsAt: new Date(Date.now() - 60_000),
        });
        const assignment = await assign(first);
        await assign(second);
        const lastRenewedAt = new Date(Date.now() - 120_000);
        await core.OrganizationPlanAssignment.where({ id: assignment.id }).update({
          renewalCount: 2, renewalPreference: 'WANTS_RENEWAL', lastRenewedAt,
        });
        await plans.update(plan.id, {
          entitlements: { ...entitlements, features: { ...entitlements.features, googleCalendar: true } },
        });
        const reader = new PrismaPlanEntitlementsReader(dentistryDb);
        const enabledFor = async (org) => isModuleEnabled(await reader.read(org.id), 'googleCalendar');
        assert.equal(await enabledFor(first), false);
        const input = {
          organizationId: first.id, planId: plan.id, enabled: true,
          actorUserId: account.user.id, actorMembershipId: actor,
        };
        await assert.rejects(plans.applyGoogleCalendar({ ...input, enabled: false }), { status: 409 });
        const enabled = await plans.applyGoogleCalendar(input);
        assert.deepEqual(enabled.entitlementsSnapshot, {
          schemaVersion: 1, ...entitlements, features: { ...entitlements.features, googleCalendar: true },
        });
        assert.deepEqual(enabled.startsAt, assignment.startsAt);
        assert.deepEqual(enabled.endsAt, assignment.endsAt);
        assert.equal(enabled.renewalCount, 2);
        assert.equal(enabled.renewalPreference, 'WANTS_RENEWAL');
        assert.deepEqual(enabled.lastRenewedAt, lastRenewedAt);
        assert.equal(await enabledFor(first), true);
        assert.equal(await enabledFor(second), false);
        await plans.applyGoogleCalendar(input);
        const notes = await core.AuditLog.where({
          organizationId: first.id, action: 'ORGANIZATION_PLAN_GOOGLE_CALENDAR_APPLIED',
        }).all();
        assert.equal(notes.length, 1);
        assert.equal(notes[0].actorMembershipId, actor);
        assert.equal(notes[0].userId, account.user.id);
        await plans.update(plan.id, { entitlements });
        await plans.applyGoogleCalendar({ ...input, enabled: false });
        assert.equal(await enabledFor(first), false);
        assert.equal(isModuleEnabled(await reader.read(first.id), 'appointments'), true);
      });
      await t.test(
        'crea plan, captura snapshot y conserva acceso tras retirar el catálogo',
        async () => {
          const plan = await plans.create({
            code: 'BASE',
            name: 'Base',
            type: 'PUBLIC',
            description: null,
            vertical: 'DENTISTRY',
            durationDays: 30,
            entitlements: {
              features: { appointments: true, clinicalHistory: true },
              limits: { patients: 300, members: 10, branches: 3 },
            },
            priceMinor: null,
            currency: null,
            isActive: true,
          });
          const grant = await plans.assign({
            organizationId: organization.id,
            planId: plan.id,
            vertical: 'DENTISTRY',
            startsAt: new Date(),
            status: 'ACTIVE',
          });
          assert.equal(grant.entitlementsSnapshot.schemaVersion, 1);
          await plans.update(plan.id, {
            entitlements: {
              features: { appointments: true, clinicalHistory: true },
              limits: { patients: 900, members: 10, branches: 3 },
            },
            isActive: false,
          });
          assert.equal(
            (await plans.listAssignments(organization.id))[0]
              .entitlementsSnapshot.limits.patients,
            300,
          );
          assert.equal(
            await new PrismaVerticalAccessPolicy(db).canAccessDentistry(
              organization.id,
              new Date(),
            ),
            true,
          );
        },
      );
      const patients = new PrismaPatientRepository(dentistryDb);
      // Real reader against the fixture: the patient quota comes from the assigned plan snapshot.
      const createPatient = new CreatePatientUseCase(
        patients,
        new PrismaPlanEntitlementsReader(dentistryDb),
      );
      let patient;
      await t.test(
        'paciente conserva DATE en TZ America/La_Paz y usa solo deletedAt',
        async () => {
          patient = await createPatient.execute({
            organizationId: organization.id,
            firstName: 'Paciente',
            lastName: 'Uno',
            createdByMembershipId: actor,
            birthDate: new Date('2000-02-29T00:00:00Z'),
            documentType: 'CI',
            documentNumber: '123',
          });
          assert.equal(
            PatientResponseDto.fromEntity(patient).birthDate,
            '2000-02-29',
          );
          await assert.rejects(
            createPatient.execute({
              organizationId: organization.id,
              firstName: 'Duplicado',
              lastName: 'Uno',
              createdByMembershipId: actor,
              documentType: 'CI',
              documentNumber: '123',
            }),
            (error) => error.getStatus?.() === 409,
          );
          assert.equal(
            (await patients.findByFilters({ organizationId: organization.id }))
              .items.length,
            1,
          );
          const other = await createPatient.execute({
            organizationId: organization.id,
            firstName: 'Paciente',
            lastName: 'Retirado',
            createdByMembershipId: actor,
          });
          await patients.update({
            ...other,
            deletedAt: new Date(),
            updatedByMembershipId: actor,
          });
          assert.equal(
            await patients.findById(other.id, organization.id),
            null,
          );
          assert.equal(
            (await patients.findByFilters({ organizationId: organization.id }))
              .items.length,
            1,
          );
        },
      );
      await t.test(
        'pacientes aplica los mismos filtros SQL a los datos y su conteo',
        async () => {
          const organizationId = randomUUID();
          const create = (data) =>
            createPatient.execute({
              organizationId,
              createdByMembershipId: actor,
              firstName: 'Luis',
              lastName: 'Paredes',
              ...data,
            });
          const ana = await create({
            firstName: 'Ana',
            lastName: 'Torres',
            phone: '+591-71234567',
            email: 'ana@example.test',
            documentType: 'CI',
            documentNumber: 'DOC-100',
          });
          const luis = await create({});
          const inactive = await create({
            firstName: 'ANA',
            lastName: 'Inactiva',
            status: 'INACTIVE',
          });
          const literal = await create({
            firstName: 'Literal%_\\',
            lastName: 'Prueba',
          });
          const deleted = await create({
            firstName: 'Ana',
            lastName: 'Eliminada',
          });
          await patients.update({
            ...deleted,
            deletedAt: new Date(),
            updatedByMembershipId: actor,
          });
          await create({
            organizationId: randomUUID(),
            firstName: 'Ana',
            lastName: 'Ajena',
          });
          const ids = async (filters) =>
            (
              await patients.findByFilters({ organizationId, ...filters })
            ).items.map((row) => row.id);
          const all = new Set([ana.id, luis.id, inactive.id, literal.id]);
          assert.deepEqual(new Set(await ids({})), all);
          assert.deepEqual(new Set(await ids({ search: '   ' })), all);
          assert.deepEqual(
            new Set(await ids({ search: 'aNa' })),
            new Set([ana.id, inactive.id]),
          );
          assert.deepEqual(await ids({ status: 'INACTIVE' }), [inactive.id]);
          for (const search of ['TORR', '7123', 'EXAMPLE.TEST', 'DOC-1']) {
            assert.deepEqual(await ids({ search }), [ana.id]);
          }
          for (const search of ['%', '_', '\\']) {
            assert.deepEqual(await ids({ search }), [literal.id]);
          }
          assert.deepEqual(await ids({ search: 'Ana Torres' }), []);
          assert.deepEqual(await ids({ search: "' OR 1=1 --" }), []);
          for (const organizationId of [undefined, '', '   ']) {
            await assert.rejects(
              patients.findByFilters({ organizationId }),
              /organizationId es obligatorio/,
            );
          }

          const statements = [];
          const originalQuery = isolated.client.query;
          isolated.client.query = function (config, values) {
            const text = typeof config === 'string' ? config : config.text;
            if (/^\s*SELECT\b/i.test(text)) statements.push(text);
            return originalQuery.call(this, config, values);
          };
          try {
            assert.deepEqual(await ids({ status: 'ACTIVE', search: ' aNa ' }), [
              ana.id,
            ]);
          } finally {
            isolated.client.query = originalQuery;
          }
          assert.equal(statements.length, 2);
          for (const statement of statements) assert.match(statement, /ILIKE/i);
          assert.match(statements[0], /COUNT\(/i);
          assert.match(statements[1], /ORDER BY/i);
          assert.match(statements[1], /LIMIT/i);
        },
      );

      await t.test(
        'pacientes ordena por modificación y creación recientes, luego apellido, nombre e id',
        async () => {
          const organizationId = randomUUID();
          const records = [];
          const fixtures = [
            ['Zoe', 'Zulu', '2026-10-25', '2026-10-24'],
            ['Zoe', 'Zulu', '2026-10-24', '2026-10-24'],
            ['Zoe', 'Zulu', '2026-10-24', '2026-10-23'],
            ['Zoe', 'Alfa', '2026-10-24', '2026-10-23'],
            ['Ana', 'Alfa', '2026-10-24', '2026-10-23'],
            ['Ana', 'Alfa', '2026-10-24', '2026-10-23'],
          ];
          for (const [firstName, lastName, updatedAt, createdAt] of fixtures) {
            const row = await createPatient.execute({
              organizationId,
              createdByMembershipId: actor,
              firstName,
              lastName,
            });
            await isolated.database.query(
              'UPDATE dentistry."Patient" SET "updatedAt" = $1, "createdAt" = $2 WHERE "id" = $3',
              [updatedAt + 'T00:00:00Z', createdAt + 'T00:00:00Z', row.id],
            );
            records.push(row);
          }
          const tiedIds = [records[4].id, records[5].id].sort();
          const result = await patients.findByFilters({ organizationId });
          assert.deepEqual(
            result.items.map((row) => row.id),
            [
              records[0].id,
              records[1].id,
              ...tiedIds,
              records[3].id,
              records[2].id,
            ],
          );
        },
      );

      await t.test(
        'pacientes pagina en SQL, cuenta solo coincidencias y conserva totales en páginas vacías',
        async () => {
          const organizationId = randomUUID();
          const create = (data) =>
            createPatient.execute({
              organizationId,
              createdByMembershipId: actor,
              firstName: 'Paginado',
              lastName: 'Prueba',
              ...data,
            });
          for (let index = 0; index < 45; index++) {
            await create({
              lastName: String(index).padStart(3, '0'),
              status: index < 7 ? 'INACTIVE' : 'ACTIVE',
            });
          }
          await create({ firstName: 'No coincide' });
          const deleted = await create({});
          await patients.update({
            ...deleted,
            deletedAt: new Date(),
            updatedByMembershipId: actor,
          });
          await create({ organizationId: randomUUID() });
          const criteria = { organizationId, search: 'Paginado' };
          const first = await patients.findByFilters(criteria);
          const second = await patients.findByFilters({ ...criteria, page: 2 });
          const third = await patients.findByFilters({ ...criteria, page: 3 });
          assert.equal(first.items.length, 20);
          assert.equal(second.items.length, 20);
          assert.equal(third.items.length, 5);
          assert.deepEqual(first.pagination, {
            page: 1,
            pageSize: 20,
            limit: 20,
            totalItems: 45,
            total: 45,
            totalPages: 3,
            hasMore: true,
          });
          assert.deepEqual(third.pagination, {
            page: 3,
            pageSize: 20,
            limit: 20,
            totalItems: 45,
            total: 45,
            totalPages: 3,
            hasMore: false,
          });
          const all = await patients.findByFilters({
            ...criteria,
            pageSize: 100,
          });
          assert.deepEqual(
            [...first.items, ...second.items, ...third.items].map(
              (row) => row.id,
            ),
            all.items.map((row) => row.id),
          );
          const outside = await patients.findByFilters({
            ...criteria,
            page: 4,
          });
          assert.deepEqual(outside.items, []);
          assert.deepEqual(outside.pagination, {
            page: 4,
            pageSize: 20,
            limit: 20,
            totalItems: 45,
            total: 45,
            totalPages: 3,
            hasMore: false,
          });
          const filtered = await patients.findByFilters({
            ...criteria,
            status: 'INACTIVE',
            page: 2,
            pageSize: 3,
          });
          assert.equal(filtered.items.length, 3);
          assert.ok(filtered.items.every((row) => row.status === 'INACTIVE'));
          assert.deepEqual(filtered.pagination, {
            page: 2,
            pageSize: 3,
            limit: 3,
            totalItems: 7,
            total: 7,
            totalPages: 3,
            hasMore: true,
          });
          const empty = await patients.findByFilters({
            organizationId,
            search: 'Inexistente',
          });
          assert.deepEqual(empty, {
            items: [],
            total: 0,
            page: 1,
            limit: 20,
            hasMore: false,
            pagination: {
              page: 1,
              pageSize: 20,
              limit: 20,
              totalItems: 0,
              total: 0,
              totalPages: 0,
              hasMore: false,
            },
          });
        },
      );

      const appointments = new PrismaAppointmentRepository(dentistryDb);
      const appointmentInput = {
        organizationId: organization.id,
        branchId: branch.id,
        patientId: patient.id,
        practitionerMembershipId: actor,
        createdByMembershipId: actor,
        scheduledStartAt: new Date('2026-10-22T14:00:00Z'),
        scheduledEndAt: new Date('2026-10-22T15:00:00Z'),
      };
      let appointment;
      await t.test(
        'citas persisten sin servicios: la API ya no escribe AppointmentService (HAG-95)',
        async () => {
          appointment = await appointments.create(
            new Appointment(appointmentInput),
          );
          const stored = await appointments.findById(
            appointment.id,
            organization.id,
          );
          assert.equal(stored.patientId, patient.id);
          assert.equal('serviceIds' in stored.toJSON(), false);
          assert.equal(
            await appointments.referencesBelongToOrganization({
              organizationId: organization.id,
              patientId: patient.id,
            }),
            true,
          );
          // La tabla sigue en el contrato (sin migración), pero queda sin escrituras.
          assert.equal(
            (await dentistryDb.orm.dentistry.AppointmentService.all()).length,
            0,
          );
        },
      );
      await t.test(
        'una edición concurrente no sobrescribe la cancelación ni pierde autor',
        async () => {
          const stale = await appointments.findById(
            appointment.id,
            organization.id,
          );
          appointment.cancel(actor, 'Reprogramar');
          appointment.updatedByMembershipId = actor;
          const updated = await appointments.update(
            appointment,
            organization.id,
          );
          assert.equal(updated.rowVersion, 2);
          assert.equal(updated.updatedByMembershipId, actor);
          stale.confirm();
          await assert.rejects(
            appointments.update(stale, organization.id),
            (error) => error.getStatus?.() === 409,
          );
          assert.equal(
            (await appointments.findById(appointment.id, organization.id))
              .status,
            'CANCELED',
          );
        },
      );
      await t.test(
        'auditoría Dentistry conserva metadata y actorMembershipId',
        async () => {
          await dentistryDb.transaction((tx) =>
            writeAuditLog(tx, {
              organizationId: organization.id,
              userId: account.user.id,
              actorMembershipId: actor,
              action: 'TEST',
              resource: 'Patient',
              resourceId: patient.id,
              metadata: { fields: ['phone'] },
            }),
          );
          const audit = await core.AuditLog.first({ action: 'TEST' });
          assert.equal(audit.actorMembershipId, actor);
          assert.deepEqual(audit.metadata, { fields: ['phone'] });
        },
      );
    } finally {
      await dentistryDb.close();
      await db.close();
      await isolated.close();
    }
  },
);

test('Equipo de Dentistry valida el plan, las membresías y los roles en la transacción de Core', { timeout: 60_000 }, async (t) => {
  const { readClinicTeam } = await import('../../../core/backend/dist/modules/user/infrastructure/clinic-team.js');
  const { PrismaMembershipRoleRepository } = await import('../../../core/backend/dist/modules/user/infrastructure/prisma-membership-role.repository.js');
  const { PrismaMembershipStatusRepository } = await import('../../../core/backend/dist/modules/user/infrastructure/prisma-membership-status.repository.js');
  const { DentistrySessionReader } = await import('../../../dentistry/backend/dist/modules/auth/infrastructure/dentistry-session.reader.js');
  const database = await isolatedPostgres(contract, types);
  t.after(() => database.close());
  const db = postgres({ contractJson: contract, binding: { kind: 'pgClient', client: database.client }, verifyMarker: false });
  const core = db.orm.core;
  const clinic = (name) => core.Organization.create({ name, country: 'BO', timezone: 'America/La_Paz' });
  const { id: organizationId } = await clinic('Centro');
  const other = await clinic('Otra');
  const member = async (name, org = organizationId) => {
    const user = await core.User.create({ email: name + '@example.test', firstName: name, lastName: 'Test' });
    return core.OrganizationMembership.create({ userId: user.id, organizationId: org, status: 'ACTIVE' });
  };
  const owner = await member('Ana');
  const target = await member('Luis');
  const foreign = await member('Leo', other.id);
  const session = (userId) => core.AuthSession.create({
    userId, refreshTokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000),
  });
  const actor = { membershipId: owner.id, userId: owner.userId, organizationId, scope: 'organization' };
  const team = {
    organizationId, membershipId: owner.id, sub: owner.userId, sessionId: (await session(owner.userId)).id,
    permissions: ['dentistry:team:read', 'dentistry:team:roles', 'dentistry:team:status'],
  };
  const role = (code, org = organizationId) => core.Role.create({ code, name: code, organizationId: org });
  const admin = await role('ADMIN');
  const dentist = await role('DENTIST');
  const global = await role('GLOBAL', null);
  const reception = await role('RECEPTION');
  const elevated = await role('ELEVATED');
  const outsider = await role('OTHER', other.id);
  const link = (membershipId, roleId) => core.OrganizationMembershipRole.create({ membershipId, roleId });
  await link(owner.id, admin.id);
  await link(target.id, dentist.id);
  await link(target.id, global.id);
  const grant = async (roleId, code) => {
    const permission = await core.Permission.create({ code, name: code });
    return core.RolePermission.create({ roleId, permissionId: permission.id });
  };
  await grant(elevated.id, 'dentistry:payments:read');
  for (const permission of team.permissions) await grant(admin.id, permission);
  const roles = new PrismaMembershipRoleRepository(db);
  const status = new PrismaMembershipStatusRepository(db);
  const changeRoles = (userId, roleIds) => roles.replaceMembershipRoles({ actor, team, userId, organizationId, roleIds });
  const changeStatus = (action, targetUserId = target.userId) => status.changeMembershipStatus({
    actor, team, targetUserId, organizationId, action, now: new Date(), reason: null, client: {},
  });
  const forbidden = (error) => error.getStatus?.() === 403;
  await assert.rejects(changeStatus('suspend'), forbidden);
  const plans = new PrismaPlanRepository(db);
  const plan = await plans.create({
    code: 'TEAM', name: 'Equipo', type: 'PUBLIC', vertical: 'DENTISTRY', isActive: true, durationDays: 30,
    entitlements: { features: { teamManagement: true }, limits: { members: 5, branches: 2, patients: 30 } },
  });
  await plans.assign({ organizationId, planId: plan.id, vertical: 'DENTISTRY', status: 'ACTIVE', startsAt: new Date(Date.now() - 10000) });
  const view = await readClinicTeam(db.orm, team);
  assert.deepEqual(view.members.map((m) => m.userId), [owner.userId, target.userId]);
  assert.equal(view.members[0].canChangeRoles, false);
  assert.equal(view.members[1].canChangeStatus, true);
  await assert.rejects(changeRoles(owner.userId, []), forbidden);
  await assert.rejects(changeStatus('suspend', owner.userId), forbidden);
  await assert.rejects(changeStatus('remove'), forbidden);
  await assert.rejects(changeStatus('suspend', foreign.userId), (error) => error.getStatus?.() === 404);
  for (const invalid of [global, elevated, outsider]) {
    await assert.rejects(changeRoles(target.userId, [invalid.id]), forbidden);
  }

  const sessions = new DentistrySessionReader(db);
  const principal = { sub: target.userId, membershipId: target.id, organizationId };
  const before = await session(target.userId);
  assert.equal(await sessions.isActive(before.id, principal), true);
  const changed = await changeRoles(target.userId, [reception.id]);
  assert.deepEqual(changed.roles.map((r) => r.id).sort(), [global.id, reception.id].sort());
  assert.equal(await sessions.isActive(before.id, principal), false);
  const renewed = await session(target.userId);
  await changeStatus('suspend');
  assert.equal(await sessions.isActive(renewed.id, principal), false);
  await changeStatus('reactivate');
  assert.equal(await sessions.isActive(renewed.id, principal), false);
  assert.equal((await core.AuditLog.where({ resourceId: target.id }).all()).length, 3);
  const readOnly = await role('READONLY');
  const permission = await core.Permission.first({ code: 'dentistry:team:read' });
  await core.RolePermission.create({ roleId: readOnly.id, permissionId: permission.id });
  await link(owner.id, readOnly.id);
  await core.OrganizationMembershipRole.where({ membershipId: owner.id, roleId: admin.id }).update({ deletedAt: new Date() });
  // El JWT todavía afirma que puede gestionar ambos, pero la base de datos tiene prioridad.
  await assert.rejects(changeStatus('suspend'), forbidden);
  await assert.rejects(changeRoles(target.userId, []), forbidden);
  await core.AuthSession.where({ id: team.sessionId }).update({ revokedAt: new Date() });
  await assert.rejects(readClinicTeam(db.orm, team), (error) => error.getStatus?.() === 401);
});

test('odontograma: acceso por asignación, revisiones inmutables, reintento, conflicto y adenda', async (t) => {
  const { OdontogramController } = await import(
    '../../../dentistry/backend/dist/modules/odontogram/odontogram.controller.js'
  );
  const migrations = new URL('../migrations/app/', import.meta.url);
  const folder = readdirSync(migrations).find((name) => name.endsWith('_odontogram_revision'));
  const read = (relative) => JSON.parse(readFileSync(new URL(relative, migrations), 'utf8'));
  const metadata = read(`${folder}/migration.json`);
  const previousContract = read(`../snapshots/${metadata.from}/contract.json`);
  const fixture = await isolatedPostgres(previousContract, types);
  t.after(() => fixture.close());
  const procedures = readdirSync(migrations).find((name) => name.endsWith('_odontogram_procedures'));
  assert.equal(read(`${procedures}/migration.json`).from, metadata.to);
  for (const operation of [...read(`${folder}/ops.json`), ...read(`${procedures}/ops.json`)]) {
    assert.equal(operation.operationClass, 'additive');
    for (const statement of operation.precheck) {
      assert.equal((await fixture.database.query(statement.sql, statement.params)).rows[0].result, true);
    }
    for (const statement of operation.execute) {
      await fixture.database.query(statement.sql, statement.params);
    }
    for (const statement of operation.postcheck) {
      assert.equal((await fixture.database.query(statement.sql, statement.params)).rows[0].result, true);
    }
  }
  const runtime = postgres({
    contractJson: contract,
    binding: { kind: 'pgClient', client: fixture.client },
    verifyMarker: false,
  });
  const { core, dentistry } = runtime.orm;
  const organization = await core.Organization.create({ name: 'Odontograma', country: 'BO', timezone: 'America/La_Paz' });
  const user = await core.User.create({ email: 'odontogram@test.example', firstName: 'Ana', lastName: 'Clínica' });
  const membership = await core.OrganizationMembership.create({
    organizationId: organization.id, userId: user.id, status: 'ACTIVE',
  });
  const principal = { organizationId: organization.id, sub: user.id, membershipId: membership.id, branchIds: [], permissions: [] };
  const patient = await dentistry.Patient.create({
    organizationId: organization.id, firstName: 'Paciente', lastName: 'Prueba', createdByMembershipId: membership.id,
  });
  const controller = new OdontogramController({ orm: runtime.orm, transaction: (work) => runtime.transaction(work) });
  await assert.rejects(controller.list(principal, patient.id), { status: 404 });
  await dentistry.PatientPractitionerAssignment.create({
    organizationId: organization.id, patientId: patient.id, practitionerMembershipId: membership.id,
    assignedAt: new Date(), assignedByMembershipId: membership.id,
  });
  const firstInput = {
    operationId: randomUUID(), expectedRevision: 0, clinicalDate: '2026-02-02',
    state: { '36/O': { finding: 'CARIES', intervention: '' } },
  };
  await assert.rejects(controller.save(principal, patient.id, {
    ...firstInput, state: { '36/I': firstInput.state['36/O'] },
  }), { status: 400 });
  const first = await controller.save(principal, patient.id, firstInput);
  assert.equal((await controller.save(principal, patient.id, firstInput)).id, first.id);
  await assert.rejects(controller.save(principal, patient.id, { ...firstInput, operationId: randomUUID() }), { status: 409 });
  const second = await controller.save(principal, patient.id, {
    operationId: randomUUID(), expectedRevision: 1, clinicalDate: '2026-03-02',
    correctionOfRevisionId: first.id, correctionReason: 'Seguimiento registrado',
    state: { '36/O': { finding: 'FOLLOW_UP', intervention: 'SEALANT' } },
  });
  assert.equal(second.revisionNumber, 2);
  assert.equal(second.correctionOfRevisionId, first.id);
  const original = await controller.get(principal, patient.id, first.id);
  assert.equal(original.state['36/O'].finding, 'CARIES');
  assert.deepEqual((await controller.list(principal, patient.id)).map((r) => r.revisionNumber), [2, 1]);
  await assert.rejects(controller.get({ ...principal, organizationId: randomUUID() }, patient.id, first.id), { status: 404 });
});
