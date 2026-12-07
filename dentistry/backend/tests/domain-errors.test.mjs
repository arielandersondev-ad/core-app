import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Body,
  Controller,
  ConsoleLogger,
  Get,
  HttpStatus,
  Module,
  NotFoundException,
  Post,
} from '@nestjs/common';
import { APP_FILTER, NestFactory } from '@nestjs/core';

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://isolated:isolated@127.0.0.1:1/never_connect',
});
const { DomainRuleError } = await import('../dist/common/domain/domain-rule.error.js');
const { DomainExceptionFilter } = await import(
  '../dist/common/presentation/http/domain-exception.filter.js'
);
const { CodedHttpException } = await import(
  '../dist/common/presentation/http/coded-http-exception.js'
);
const { Appointment } = await import('../dist/modules/appointment/domain/entities/appointment.entity.js');
const { Person } = await import('../dist/modules/person/domain/entities/person.entity.js');

const SECRET_NOTE = 'Paciente con diagnóstico sensible';

test('las reglas de negocio de entidades lanzan DomainRuleError con code estable', () => {
  const base = {
    organizationId: 'org',
    branchId: 'branch',
    patientId: 'patient',
    createdByMembershipId: 'actor',
    scheduledStartAt: new Date('2026-11-07T10:00:00Z'),
    scheduledEndAt: new Date('2026-11-07T10:30:00Z'),
  };
  const expectRule = (fn, code, kind) =>
    assert.throws(fn, (error) => {
      assert.ok(error instanceof DomainRuleError);
      assert.equal(error.code, code);
      assert.equal(error.kind, kind);
      return true;
    });
  expectRule(
    () => new Appointment({ ...base, scheduledEndAt: base.scheduledStartAt }),
    'APPOINTMENT_INVALID_TIME_RANGE',
    'invalid',
  );
  expectRule(() => new Appointment({ ...base, patientId: undefined }), 'APPOINTMENT_CONTACT_REQUIRED', 'invalid');
  const canceled = new Appointment({ ...base, status: 'CANCELED' });
  expectRule(() => canceled.confirm(), 'APPOINTMENT_INVALID_STATUS_TRANSITION', 'conflict');
  expectRule(() => canceled.complete(), 'APPOINTMENT_INVALID_STATUS_TRANSITION', 'conflict');
  expectRule(() => new Appointment(base).cancel('actor', '  '), 'APPOINTMENT_CANCELLATION_REASON_REQUIRED', 'invalid');

  expectRule(() => new Person({ organizationId: 'org', createdByMembershipId: 'a' }), 'PERSON_NAME_REQUIRED', 'invalid');
  const person = new Person({ organizationId: 'org', createdByMembershipId: 'a', nombreCompleto: 'Ana Pérez' });
  person.markAsConverted('patient', 'a');
  expectRule(() => person.markAsConverted('patient', 'a'), 'PERSON_ALREADY_CONVERTED', 'conflict');
});

test('el filtro global traduce errores de dominio y oculta los no controlados', async (t) => {
  class ProbeController {
    invalid() {
      throw new DomainRuleError('SOME_RULE', 'Dato inválido.');
    }
    conflict() {
      new Appointment({
        organizationId: 'org',
        branchId: 'b',
        patientId: 'p',
        createdByMembershipId: 'a',
        scheduledStartAt: new Date('2026-11-07T10:00:00Z'),
        scheduledEndAt: new Date('2026-11-07T10:30:00Z'),
        status: 'COMPLETED',
      }).cancel('a', 'motivo');
    }
    coded() {
      throw new CodedHttpException(HttpStatus.CONFLICT, 'EXISTING_CODE', 'Conflicto previo.');
    }
    notFound() {
      throw new NotFoundException('No existe.');
    }
    crash(_body) {
      throw new Error(`fallo interno con ${SECRET_NOTE}`);
    }
  }
  Controller('probe')(ProbeController);
  const route = (decorator, name, path) =>
    decorator(path)(
      ProbeController.prototype,
      name,
      Object.getOwnPropertyDescriptor(ProbeController.prototype, name),
    );
  route(Get, 'invalid', 'invalid');
  route(Get, 'conflict', 'conflict');
  route(Get, 'coded', 'coded');
  route(Get, 'notFound', 'not-found');
  route(Post, 'crash', 'crash/:patientId');
  Body()(ProbeController.prototype, 'crash', 0);

  class ProbeModule {}
  Module({
    controllers: [ProbeController],
    providers: [{ provide: APP_FILTER, useClass: DomainExceptionFilter }],
  })(ProbeModule);

  const logs = [];
  class CapturingLogger extends ConsoleLogger {
    error(...args) {
      logs.push(args.map(String).join(' '));
    }
    log() {}
  }
  const app = await NestFactory.create(ProbeModule, { logger: new CapturingLogger() });
  t.after(() => app.close());
  await app.listen(0, '127.0.0.1');
  const baseUrl = await app.getUrl();
  const call = async (path, init) => {
    const response = await fetch(`${baseUrl}/probe/${path}`, init);
    return { status: response.status, body: await response.json() };
  };

  assert.deepEqual(await call('invalid'), {
    status: 400,
    body: { statusCode: 400, code: 'SOME_RULE', message: 'Dato inválido.', error: 'Bad Request' },
  });
  const conflict = await call('conflict');
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.code, 'APPOINTMENT_INVALID_STATUS_TRANSITION');
  assert.equal(conflict.body.message, 'No se puede cancelar una cita completada.');

  // Las HttpException existentes no cambian.
  assert.deepEqual(await call('coded'), {
    status: 409,
    body: { statusCode: 409, message: 'Conflicto previo.', error: 'Conflict', code: 'EXISTING_CODE' },
  });
  assert.deepEqual(await call('not-found'), {
    status: 404,
    body: { statusCode: 404, message: 'No existe.', error: 'Not Found' },
  });

  const crash = await call('crash/11111111-1111-4111-8111-111111111111', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notes: 'cuerpo clínico confidencial' }),
  });
  assert.equal(crash.status, 500);
  assert.deepEqual(crash.body, {
    statusCode: 500,
    code: 'INTERNAL_ERROR',
    message: 'Error interno del servidor.',
    error: 'Internal Server Error',
  });
  const logged = logs.join('\n');
  assert.match(logged, /POST \/probe\/crash\/:patientId: Error/);
  assert.doesNotMatch(logged, /cuerpo clínico confidencial/, 'nunca se registra el cuerpo');
  assert.doesNotMatch(logged, /11111111-1111/, 'ni los valores de la ruta');
  assert.doesNotMatch(logged, new RegExp(SECRET_NOTE), 'ni el mensaje del error');
  assert.match(logged, /at /, 'sí los marcos de la traza');
});
