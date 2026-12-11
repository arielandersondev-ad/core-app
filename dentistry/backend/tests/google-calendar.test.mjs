import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import postgres from '@prisma/orm-postgres/runtime';
import { isolatedPostgres } from '../../../packages/db/tests/support/isolated-postgres.mjs';
import { parseGoogleCalendarConfig } from '../dist/config/google-calendar-env.js';
import { GoogleCalendarError } from '../dist/modules/google-calendar/google-calendar-client.js';
import {
  CALENDAR_SCOPE, calendarAuthorization, oauthVerifier, openGoogleValue, sealGoogleValue,
} from '../dist/modules/google-calendar/google-calendar-oauth.js';
import {
  calendarProjection, reconcileCalendar,
} from '../dist/modules/google-calendar/google-calendar-reconciliation.js';
import { GoogleCalendarStore } from '../dist/modules/google-calendar/google-calendar-store.js';
import { TimeZoneResolver } from '../dist/common/infrastructure/time-zone.resolver.js';
import { PrismaPractitionerDirectory } from '../dist/modules/practitioner/infrastructure/prisma-practitioner.directory.js';

const require = createRequire(import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL('../../../packages/db/' + name, import.meta.url), 'utf8'));
const contract = read('src/prisma/generated/contract.json');
const migration = 'migrations/app/20261211T1552_google_calendar_connection/';
const now = new Date(Date.now() + 60_000);
const start = new Date(now.getTime() + 60_000);
const end = new Date(start.getTime() + 60_000);

test('OAuth vincula PKCE y la credencial cifrada a la organización y al profesional', () => {
  const config = parseGoogleCalendarConfig({
    FRONTEND_URL: 'http://localhost:3001',
    GOOGLE_CALENDAR_CLIENT_ID: 'client.apps.googleusercontent.com',
    GOOGLE_CALENDAR_CLIENT_SECRET: 'testing',
    GOOGLE_CALENDAR_REDIRECT_URI: 'http://localhost:3001/api/integrations/google-calendar/callback',
    GOOGLE_CALENDAR_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
  });
  const ana = { organizationId: randomUUID(), practitionerMembershipId: randomUUID() };
  const luis = { ...ana, practitionerMembershipId: randomUUID() };
  const instant = Date.now();
  const { authorizationUrl, state } = calendarAuthorization(config, ana, instant);
  const { origin, searchParams } = new URL(authorizationUrl);
  assert.equal(origin, 'https://accounts.google.com');
  assert.equal(searchParams.get('state'), state);
  assert.equal(searchParams.get('access_type'), 'offline');
  assert.deepEqual(searchParams.get('scope').split(' '), ['openid', 'email', CALENDAR_SCOPE]);
  const verifier = oauthVerifier(config, ana, state, instant);
  assert.equal(searchParams.get('code_challenge'), createHash('sha256').update(verifier).digest('base64url'));
  assert.throws(() => oauthVerifier(config, luis, state, instant));
  assert.throws(() => oauthVerifier(config, ana, state, instant + 600_000));
  const ciphertext = sealGoogleValue(config, ana, 'refresh', 'refresh secreto');
  assert.ok(!ciphertext.includes('refresh secreto'));
  assert.equal(openGoogleValue(config, ana, 'refresh', ciphertext), 'refresh secreto');
  assert.throws(() => openGoogleValue(config, luis, 'refresh', ciphertext));
  assert.throws(() => openGoogleValue(config, ana, 'oauth', ciphertext));
});

test('migración y repositorio aislados limitan la exportación al profesional y recuperan el turno', async (t) => {
  const { types } = require('pg');
  const edge = read(migration + 'migration.json');
  const baseline = read('migrations/snapshots/' + edge.from + '/contract.json');
  const isolated = await isolatedPostgres(baseline, types);
  t.after(() => isolated.close());
  for (const operation of read(migration + 'ops.json')) {
    assert.equal(operation.operationClass, 'additive');
    for (const check of operation.precheck) {
      assert.equal((await isolated.database.query(check.sql, check.params)).rows[0].result, true);
    }
    for (const step of operation.execute) await isolated.database.query(step.sql, step.params);
    for (const check of operation.postcheck) {
      assert.equal((await isolated.database.query(check.sql, check.params)).rows[0].result, true);
    }
  }

  const db = postgres({ contractJson: contract, binding: { kind: 'pgClient', client: isolated.client }, verifyMarker: false });
  const core = db.orm.core;
  const organization = await core.Organization.create({ name: 'Clínica', country: 'BO', timezone: 'America/La_Paz' });
  const branch = await core.Branch.create({ organizationId: organization.id, name: 'Sede', country: 'PE', timezone: 'America/Lima' });
  const role = await core.Role.create({ organizationId: organization.id, name: 'Odontólogo', code: 'DENTIST' });
  for (const code of ['dentistry:appointments:read', 'dentistry:encounters:create']) {
    const permission = await core.Permission.create({ code, name: code });
    await core.RolePermission.create({ roleId: role.id, permissionId: permission.id });
  }
  async function member(name) {
    const user = await core.User.create({ firstName: name, lastName: 'Prueba', email: name + '@example.test' });
    const membership = await core.OrganizationMembership.create({ userId: user.id, organizationId: organization.id, status: 'ACTIVE' });
    await core.OrganizationMembershipBranch.create({ membershipId: membership.id, branchId: branch.id });
    await core.OrganizationMembershipRole.create({ membershipId: membership.id, roleId: role.id });
    return { organizationId: organization.id, practitionerMembershipId: membership.id };
  }
  const [ana, luis] = [await member('Ana'), await member('Luis')];
  const { Patient, Appointment } = db.orm.dentistry;
  const patient = await Patient.create({
    organizationId: organization.id, firstName: 'Dato sensible', lastName: 'Reservado',
    createdByMembershipId: ana.practitionerMembershipId,
  });
  const book = (professional) => Appointment.create({
    organizationId: organization.id,
    branchId: branch.id,
    patientId: patient.id,
    practitionerMembershipId: professional,
    createdByMembershipId: randomUUID(),
    scheduledStartAt: start,
    scheduledEndAt: end,
    reason: 'motivo privado',
  });
  const anaAppointment = await book(ana.practitionerMembershipId);
  await book(luis.practitionerMembershipId);
  await book(null);

  const store = new GoogleCalendarStore(db, new PrismaPractitionerDirectory(db), {
    read: async () => ({ modules: ['appointments'] }),
  }, new TimeZoneResolver(db));
  const branches = await store.branches(ana);
  assert.deepEqual(branches, [branch.id]);
  const confirmed = await store.upcoming(ana, branches, now);
  assert.deepEqual(confirmed.appointments.map(({ id }) => id), [anaAppointment.id]);
  assert.equal(confirmed.branchZones.get(branch.id), 'America/Lima');
  assert.ok(!Object.hasOwn(confirmed.appointments[0], 'reason'));
  assert.deepEqual((await store.upcoming({ ...ana, organizationId: randomUUID() }, branches, now)).appointments, []);
  await Appointment.where({ id: anaAppointment.id }).update({ practitionerMembershipId: luis.practitionerMembershipId });
  assert.equal((await store.upcoming(ana, branches, now)).appointments.length, 0);
  assert.equal((await store.upcoming(luis, branches, now)).appointments.length, 2);

  assert.equal(await store.save(ana, { subject: 'ana', email: 'ana@example.test', ciphertext: 'ciphertext' }), 'saved');
  assert.equal(await store.save(ana, { subject: 'other', email: 'other@example.test', ciphertext: 'ciphertext' }), 'different-account');
  const lease = await store.claim(now);
  assert.equal(lease.practitionerMembershipId, ana.practitionerMembershipId);
  assert.equal(await store.claim(now), null);
  await store.requestDisconnect(ana, true);
  await store.finish(lease, new Date(now.getTime() + 120_000), { lastErrorCode: null });
  const cleanup = await store.claim(now);
  assert.equal(cleanup.status, 'DISCONNECTING');
  await store.remove(cleanup);
  assert.equal(await store.connection(ana), null);
});

test('el espejo retira la cita reasignada, repara un borrado y reconoce una respuesta perdida', async () => {
  const ana = { id: randomUUID(), organizationId: randomUUID(), practitionerMembershipId: randomUUID() };
  const luis = { ...ana, id: randomUUID(), practitionerMembershipId: randomUUID() };
  const branchId = randomUUID();
  const appointment = {
    id: randomUUID(), organizationId: ana.organizationId, branchId, status: 'CONFIRMED',
    practitionerMembershipId: ana.practitionerMembershipId, scheduledStartAt: start, scheduledEndAt: end,
    patientName: 'dato privado', reason: 'motivo privado',
  };
  const byBranch = new Map([[branchId, 'America/La_Paz']]);
  const events = calendarProjection(ana, [appointment], byBranch, now);
  assert.equal(events.size, 1);
  assert.equal(calendarProjection(luis, [appointment], byBranch, now).size, 0);
  const [prefix, body] = [...events.entries()][0];
  assert.equal(body.summary, 'Cita odontológica');
  assert.equal(body.start.timeZone, 'America/La_Paz');
  assert.doesNotMatch(JSON.stringify(body), /dato privado|motivo privado/);
  const remote = { id: prefix + '00', ...body };
  const unrelated = { id: 'otro-evento', start: remote.start };
  const calls = [];
  const port = {
    async insertEvent(_token, _calendar, id) {
      calls.push(['insert', id]);
      if (id === remote.id) throw new GoogleCalendarError(409);
    },
    async getEvent() { return remote; },
    async updateEvent(_token, _calendar, id) { calls.push(['update', id]); },
    async deleteEvent(_token, _calendar, id) { calls.push(['delete', id]); },
  };
  const run = (known, desired) =>
    reconcileCalendar(port, 'token', 'calendar', ana.id, known, desired, now, new AbortController().signal);

  await run([], events);
  assert.deepEqual(calls.splice(0), [['insert', remote.id]]);
  port.getEvent = async () => ({ id: remote.id, status: 'cancelled' });
  await run([], events);
  assert.deepEqual(calls.splice(0), [['insert', remote.id], ['insert', prefix + '01']]);
  await run([{ ...remote, summary: 'Editado en Google' }], events);
  assert.deepEqual(calls.splice(0), [['update', remote.id]]);
  const movedToPast = { ...remote, start: { ...remote.start, dateTime: '2020-01-01T00:00:00Z' } };
  await run([movedToPast, unrelated], calendarProjection(ana, [
    { ...appointment, practitionerMembershipId: luis.practitionerMembershipId },
  ], byBranch, now));
  assert.deepEqual(calls.splice(0), [['delete', remote.id]]);
});
