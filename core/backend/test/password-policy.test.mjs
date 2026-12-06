import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { passwordPolicyViolations } from '../dist/modules/user/domain/password-policy.js';
import { assertPasswordPolicy } from '../dist/modules/user/application/password-policy.js';
import { CreateUserUseCase } from '../dist/modules/user/application/use-case/create-user.use-case.js';
import { CreateUserDto } from '../dist/modules/user/presentation/dto/create-user.dto.js';

// HAG-120: una sola política de contraseña en el backend.

const hasher = {
  async hash(value) { return `hash:${value}`; },
  async verify(plain, hashed) { return hashed === `hash:${plain}`; },
};

async function policyError(promise) {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof BadRequestException);
    return error.getResponse();
  }
  assert.fail('se esperaba PASSWORD_POLICY');
}

test('acepta una contraseña que cumple todas las reglas', () => {
  assert.deepEqual(passwordPolicyViolations('Segura123', { email: 'ana@example.com' }), []);
});

test('informa cada regla incumplida con un código estable', () => {
  assert.deepEqual(passwordPolicyViolations('abc'), ['MIN_LENGTH', 'UPPERCASE', 'DIGIT']);
  assert.deepEqual(passwordPolicyViolations('sinmayuscula1'), ['UPPERCASE']);
  assert.deepEqual(passwordPolicyViolations('SinNumeroAqui'), ['DIGIT']);
  // Ocho caracteres multibyte cuentan como ocho, no como dieciséis bytes.
  assert.deepEqual(passwordPolicyViolations('Ñandú12á'), []);
});

test('limita a 72 bytes UTF-8 y no a 72 caracteres', () => {
  assert.deepEqual(passwordPolicyViolations(`A1${'a'.repeat(70)}`), []);
  assert.deepEqual(passwordPolicyViolations(`A1${'a'.repeat(71)}`), ['MAX_BYTES']);
  // 40 caracteres, 75 bytes: el antiguo @MaxLength(72) lo aceptaba y bcrypt lo truncaba.
  const multibyte = `A1${'ñ'.repeat(38)}`;
  assert.equal(multibyte.length, 40);
  assert.deepEqual(passwordPolicyViolations(multibyte), ['MAX_BYTES']);
});

test('rechaza el correo completo o su parte local sin distinguir mayúsculas', () => {
  const email = 'Ana.Perez@Example.com';
  assert.deepEqual(passwordPolicyViolations('X1ana.perez@example.COM', { email }), ['CONTAINS_EMAIL']);
  assert.deepEqual(passwordPolicyViolations('ANA.PEREZ2024', { email }), ['CONTAINS_EMAIL']);
  assert.deepEqual(passwordPolicyViolations('Segura123', { email }), []);
  // Sin correo conocido no se aplica la regla.
  assert.deepEqual(passwordPolicyViolations('Ana.perez1'), []);
  // Una parte local muy corta no bloquea cualquier contraseña que contenga esas letras.
  assert.deepEqual(passwordPolicyViolations('Bebida123', { email: 'b@example.com' }), []);
});

test('SAME_AS_CURRENT solo se comprueba con el hash actual y nunca devuelve la contraseña', async () => {
  await assertPasswordPolicy('Segura123', { email: 'ana@example.com' });
  const body = await policyError(
    assertPasswordPolicy('Segura123', { current: { passwordHash: 'hash:Segura123', hasher } }),
  );
  assert.deepEqual(body, {
    statusCode: 400,
    code: 'PASSWORD_POLICY',
    rules: ['SAME_AS_CURRENT'],
    message: 'La contraseña no cumple la política de seguridad.',
  });
  assert.ok(!JSON.stringify(body).includes('Segura123'));
  await assertPasswordPolicy('Distinta123', { current: { passwordHash: 'hash:Segura123', hasher } });
});

test('la creación de usuarios aplica la política antes de tocar la persistencia', async () => {
  const calls = [];
  const repo = {
    async emailExists(email) { calls.push(['emailExists', email]); return false; },
    async createUserWithMembership(input) {
      calls.push(['create', input.email]);
      return { user: { id: 'u1' }, membership: { id: 'm1', status: 'ACTIVE' } };
    },
  };
  const useCase = new CreateUserUseCase(repo);
  const base = {
    email: 'ana@example.com',
    firstName: 'Ana',
    lastName: 'Pérez',
    organizationId: '00000000-0000-4000-8000-000000000001',
    branchIds: ['00000000-0000-4000-8000-000000000002'],
    roleIds: ['00000000-0000-4000-8000-000000000003'],
  };

  const body = await policyError(useCase.execute({ ...base, password: `A1${'ñ'.repeat(38)}` }));
  assert.deepEqual(body.rules, ['MAX_BYTES']);
  const withEmail = await policyError(useCase.execute({ ...base, password: 'Ana12345' }));
  assert.deepEqual(withEmail.rules, ['CONTAINS_EMAIL']);
  assert.equal(calls.length, 0);

  await useCase.execute({ ...base, password: 'Segura123' });
  assert.deepEqual(calls.map(([name]) => name), ['emailExists', 'create']);
});

test('el DTO de creación ya no limita la contraseña por caracteres', async () => {
  const dto = plainToInstance(CreateUserDto, {
    email: 'ana@example.com',
    firstName: 'Ana',
    lastName: 'Pérez',
    password: 'x',
    organizationId: '00000000-0000-4000-8000-000000000001',
    branchIds: ['00000000-0000-4000-8000-000000000002'],
    roleIds: ['00000000-0000-4000-8000-000000000003'],
  });
  assert.deepEqual(await validate(dto), []);
  const notString = plainToInstance(CreateUserDto, { ...dto, password: 42 });
  assert.ok((await validate(notString)).some((error) => error.property === 'password'));
});
