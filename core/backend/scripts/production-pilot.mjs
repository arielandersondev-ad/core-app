import { isDeepStrictEqual } from 'node:util';
import { BcryptPasswordHasher } from '../dist/modules/user/infrastructure/bcrypt-password-hasher.js';
import { passwordPolicyViolations } from '../dist/modules/user/domain/password-policy.js';

export const UNODENT_ORGANIZATION_ID = '01a1ffa8-cf66-713e-8850-b3e99b150c10';
export const PILOT_ADMIN_ORGANIZATION_ID = '01a1ffa8-cf66-713e-8850-b3e99b150c11';
const IMPORT_ACTION = 'PRODUCTION_PILOT_UNODENT_IMPORTED';
const ADMIN_ROLE = 'PLATFORM_ADMIN';
const ADMIN_PERMISSIONS = [
  'branches:create', 'branches:read', 'branches:update',
  'organizations:create', 'organizations:read', 'organizations:update',
  'plans:assign', 'plans:create', 'plans:read', 'plans:update',
  'roles:create', 'roles:read', 'roles:update',
  'users:create', 'users:password:reset', 'users:read', 'users:update',
];
const CLINICAL_MODELS = [
  'Patient', 'Person', 'PatientBranchAssignment', 'PatientHealthProfile', 'PatientPractitionerAssignment',
  'BranchSchedulingPolicy', 'DentalService', 'DentalServiceSupply', 'Treatment', 'TreatmentProcedure',
  'Appointment', 'AppointmentService', 'ClinicalEncounter', 'ClinicalEncounterProcedure', 'Payment',
  'ClinicalFile', 'Radiograph',
];
const scope = { organizationId: UNODENT_ORGANIZATION_ID };
const byId = (rows) => new Set(rows.map(({ id }) => id));
const counts = (tables) => Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, rows.length]));

export class PilotError extends Error {}

export async function readUnoDent({ core, dentistry }) {
  const organization = await core.Organization.first({ id: UNODENT_ORGANIZATION_ID });
  if (organization?.name.trim().toLowerCase() !== 'unodent' || organization.deletedAt) {
    throw new PilotError('El origen no contiene la organización UnoDent esperada.');
  }
  const [memberships, branches, roles, assignments, trials, audit, permissions] = await Promise.all([
    core.OrganizationMembership.where(scope).all(), core.Branch.where(scope).all(),
    core.Role.where(scope).all(), core.OrganizationPlanAssignment.where(scope).all(),
    core.OrganizationFeatureTrial.where(scope).all(), core.AuditLog.where(scope).all(),
    core.Permission.all(),
  ]);
  if (!memberships.length || !branches.length || !assignments.length) {
    throw new PilotError('UnoDent debe tener usuarios, sucursales y una asignación comercial.');
  }
  const membershipIds = [...byId(memberships)];
  const [users, membershipRoles, membershipBranches, plans, clinicalEntries] = await Promise.all([
    core.User.where((u) => u.id.in([...new Set(memberships.map((m) => m.userId))])).all(),
    core.OrganizationMembershipRole.where((r) => r.membershipId.in(membershipIds)).all(),
    core.OrganizationMembershipBranch.where((b) => b.membershipId.in(membershipIds)).all(),
    core.Plan.where((p) => p.id.in([...new Set([
      ...assignments.map((a) => a.planId), ...trials.map((t) => t.sourcePlanId),
    ])])).all(),
    Promise.all(CLINICAL_MODELS.map(async (name) => [name, await dentistry[name].where(scope).all()])),
  ]);
  const localRoles = byId(roles);
  const externalRoles = [...new Set(membershipRoles.map((r) => r.roleId))].filter((id) => !localRoles.has(id));
  if (externalRoles.length) {
    const globalRoles = await core.Role.where({ organizationId: null }).where((r) => r.id.in(externalRoles)).all();
    if (globalRoles.length !== externalRoles.length) throw new PilotError('UnoDent tiene roles vinculados a otra organización.');
    roles.unshift(...globalRoles);
  }
  const rolePermissions = await core.RolePermission.where((r) => r.roleId.in([...byId(roles)])).all();
  const tables = {
    Organization: [organization], Branch: branches, User: users, OrganizationMembership: memberships,
    Role: roles, RolePermission: rolePermissions, OrganizationMembershipRole: membershipRoles,
    OrganizationMembershipBranch: membershipBranches, Plan: plans, OrganizationPlanAssignment: assignments,
    OrganizationFeatureTrial: trials, AuditLog: audit,
  };
  const clinical = Object.fromEntries(clinicalEntries);
  const references = {
    userId: byId(users), activatedByUserId: byId(users), membershipId: byId(memberships),
    branchId: byId(branches), roleId: byId(roles), permissionId: byId(permissions),
    planId: byId(plans), sourcePlanId: byId(plans), patientId: byId(clinical.Patient),
    convertedToPatientId: byId(clinical.Patient), personId: byId(clinical.Person),
    serviceId: byId(clinical.DentalService), treatmentId: byId(clinical.Treatment),
    treatmentProcedureId: byId(clinical.TreatmentProcedure), appointmentId: byId(clinical.Appointment),
    clinicalEncounterId: byId(clinical.ClinicalEncounter), clinicalFileId: byId(clinical.ClinicalFile),
  };
  const membershipsSet = byId(memberships);
  for (const [name, rows] of Object.entries({ ...tables, ...clinical })) {
    if (name === 'AuditLog') continue;
    for (const row of rows) {
      for (const [key, value] of Object.entries(row)) {
        const allowed = key.endsWith('MembershipId') ? membershipsSet : references[key];
        if (allowed && value !== null && value !== undefined && !allowed.has(value)) {
          throw new PilotError(`Referencia fuera del alcance de UnoDent en ${name}.${key}.`);
        }
      }
    }
  }
  // Los actores de plataforma de la auditoría histórica pueden pertenecer a otra clínica.
  // Conserva su identificador de origen sin incorporar una segunda membresía ni romper la FK.
  let auditWithExternalReferences = 0;
  tables.AuditLog = audit.map((log) => {
    const external = Object.fromEntries([
      ['userId', references.userId], ['actorMembershipId', membershipsSet], ['branchId', references.branchId],
    ].filter(([key, ids]) => log[key] && !ids.has(log[key])).map(([key]) => [key, log[key]]));
    if (!Object.keys(external).length) return log;
    auditWithExternalReferences++;
    return {
      ...log,
      ...Object.fromEntries(Object.keys(external).map((key) => [key, null])),
      metadata: { sourceMetadata: log.metadata, sourceAuditReferences: external },
    };
  });
  const excluded = Object.fromEntries(await Promise.all(['GoogleCalendarConnection', 'ClinicalFile'].map(async (name) => [
    name,
    Number((await dentistry[name].where(scope).aggregate((a) => ({ total: a.count() }))).total),
  ])));
  if (excluded.ClinicalFile || clinical.Radiograph.length) {
    throw new PilotError('Se encontraron archivos clínicos. Confirma la copia y verificación de los objetos del bucket antes de importar.');
  }
  return { tables, clinical, permissions, auditWithExternalReferences, excluded };
}

async function inspectDestination({ core }, source, adminEmail) {
  const [existingClinic, mark, adminOrganization, adminUser, targetPermissions] = await Promise.all([
    core.Organization.first({ id: UNODENT_ORGANIZATION_ID }),
    core.AuditLog.first({ ...scope, action: IMPORT_ACTION }),
    core.Organization.first({ id: PILOT_ADMIN_ORGANIZATION_ID }),
    core.User.first({ email: adminEmail }),
    core.Permission.all(),
  ]);
  if (Boolean(existingClinic) !== Boolean(mark) || (existingClinic && existingClinic.name.trim().toLowerCase() !== 'unodent')) {
    throw new PilotError('Hay una organización o una marca de UnoDent sin una importación verificable en el destino.');
  }
  if (adminOrganization && (adminOrganization.name !== 'Administración del piloto' || adminOrganization.deletedAt || adminOrganization.status !== 'ACTIVE')) {
    throw new PilotError('La organización administradora del piloto entra en conflicto con el destino.');
  }
  if (adminUser && (adminUser.deletedAt || adminUser.status !== 'ACTIVE' || !adminOrganization || !await core.OrganizationMembership.first({
    organizationId: PILOT_ADMIN_ORGANIZATION_ID, userId: adminUser.id, deletedAt: null, status: 'ACTIVE',
  }))) throw new PilotError('El usuario administrador ya existe con otro acceso.');
  if (source.tables.User.some(({ email }) => email.toLowerCase() === adminEmail)) {
    throw new PilotError('Usa una cuenta de administración distinta a las cuentas de UnoDent.');
  }
  if (!mark) {
    for (const user of source.tables.User) {
      if (await core.User.first({ id: user.id }) || await core.User.first({ email: user.email })) {
        throw new PilotError('Hay un usuario de UnoDent que ya existe en el destino.');
      }
    }
    for (const plan of source.tables.Plan) {
      const byCode = await core.Plan.first({ code: plan.code });
      const existing = await core.Plan.first({ id: plan.id });
      if ((byCode && byCode.id !== plan.id) || (existing && !isDeepStrictEqual(existing, plan))) {
        throw new PilotError(`El plan ${plan.code} entra en conflicto con el catálogo de destino.`);
      }
    }
  }
  const catalog = new Map(source.permissions.map(({ code, name, description }) => [code, { code, name, description }]));
  for (const code of [...ADMIN_PERMISSIONS, 'plans:delete']) {
    if (!catalog.has(code)) catalog.set(code, { code, name: code === 'plans:delete' ? 'Retirar planes' : code });
  }
  const existingPermissions = new Map(targetPermissions.map((p) => [p.code, p.id]));
  return { mark, adminOrganization, adminUser, catalog, existingPermissions };
}

function validAdminEmail(email) {
  const normalized = email?.trim().toLowerCase();
  if (!normalized || normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new PilotError('Configura PILOT_ADMIN_EMAIL con un correo válido.');
  }
  return normalized;
}

export async function previewPilot({ orm }, source, adminEmail) {
  const plan = await inspectDestination(orm, source, validAdminEmail(adminEmail));
  return {
    organizationId: UNODENT_ORGANIZATION_ID,
    coreAdminOrganizationId: PILOT_ADMIN_ORGANIZATION_ID,
    action: plan.mark ? 'already_imported' : 'import',
    createAdmin: !plan.adminUser,
    existingPermissions: plan.existingPermissions.size,
    permissionsToCreate: [...plan.catalog.keys()].filter((code) => !plan.existingPermissions.has(code)).sort(),
    core: counts(source.tables), dentistry: counts(source.clinical),
    auditWithExternalReferences: source.auditWithExternalReferences,
    calendarConnectionsExcluded: source.excluded.GoogleCalendarConnection,
  };
}

async function hashPassword(value, email, setting) {
  const problems = passwordPolicyViolations(value ?? '', { email });
  if (problems.length) throw new PilotError(`${setting} no cumple la política de contraseñas (${problems.join(', ')}).`);
  return new BcryptPasswordHasher().hash(value);
}

async function seedAdmin(core, plan, adminEmail, adminHash) {
  if (!plan.adminOrganization) {
    await core.Organization.create({
      id: PILOT_ADMIN_ORGANIZATION_ID, name: 'Administración del piloto', country: 'BO', timezone: 'America/La_Paz',
    });
  }
  const organizationId = PILOT_ADMIN_ORGANIZATION_ID;
  const role = await core.Role.first({ organizationId, code: ADMIN_ROLE, deletedAt: null })
    ?? await core.Role.create({ organizationId, code: ADMIN_ROLE, name: 'Administración de la plataforma' });
  const grants = await core.RolePermission.where({ roleId: role.id }).all();
  const granted = new Set(grants.map(({ permissionId }) => permissionId));
  for (const code of ADMIN_PERMISSIONS) {
    const permissionId = plan.existingPermissions.get(code);
    if (!granted.has(permissionId)) await core.RolePermission.create({ roleId: role.id, permissionId });
  }
  if (plan.adminUser) return;
  const admin = await core.User.create({ email: adminEmail, firstName: 'Administración', lastName: 'Piloto' });
  await core.UserCredential.create({ userId: admin.id, passwordHash: adminHash, passwordChangedAt: new Date() });
  const membership = await core.OrganizationMembership.create({ organizationId, userId: admin.id, status: 'ACTIVE', joinedAt: new Date() });
  await core.OrganizationMembershipRole.create({ membershipId: membership.id, roleId: role.id });
}

async function copyRows(models, tables, source, plan) {
  for (const [name, rows] of Object.entries(tables)) {
    const table = models[name];
    for (const row of rows) {
      if (name === 'Plan' && await table.first({ id: row.id })) continue;
      const data = name === 'RolePermission' ? { ...row, permissionId: plan.existingPermissions.get(source.permissionById.get(row.permissionId)) } : row;
      const saved = await table.create(data);
      if (!isDeepStrictEqual(saved, data)) throw new PilotError(`El contrato no conservó todos los valores de ${name}.`);
    }
  }
}

export async function applyPilot(destination, source, { adminEmail: providedEmail, adminPassword, clinicPassword }) {
  const adminEmail = validAdminEmail(providedEmail);
  const preview = await previewPilot(destination, source, adminEmail);
  const adminHash = preview.createAdmin ? await hashPassword(adminPassword, adminEmail, 'PILOT_ADMIN_PASSWORD') : undefined;
  const clinicalMembers = new Set(source.tables.OrganizationMembership.filter((m) => !m.deletedAt && m.status === 'ACTIVE').map((m) => m.userId));
  const clinicalUsers = source.tables.User.filter((u) => !u.deletedAt && u.status === 'ACTIVE' && clinicalMembers.has(u.id));
  if (preview.action === 'import' && clinicalUsers.length !== 1) {
    throw new PilotError('El piloto requiere una contraseña individual por cuenta. Se esperaba un único usuario activo de UnoDent.');
  }
  if (preview.action === 'import' && preview.createAdmin && adminPassword === clinicPassword) {
    throw new PilotError('La cuenta de plataforma y la de UnoDent requieren contraseñas distintas.');
  }
  const clinicHash = preview.action === 'import'
    ? await hashPassword(clinicPassword, clinicalUsers[0].email, 'UNODENT_INITIAL_PASSWORD') : undefined;

  return destination.transaction(async (tx) => {
    const { core, dentistry } = tx.orm;
    const plan = await inspectDestination(tx.orm, source, adminEmail);
    if ((!plan.adminUser && !adminHash) || (!plan.mark && !clinicHash)) {
      throw new PilotError('Cambió el estado del destino desde la previsualización. Ejecuta de nuevo.');
    }
    for (const [code, permission] of plan.catalog) {
      if (!plan.existingPermissions.has(code)) {
        plan.existingPermissions.set(code, (await core.Permission.create(permission)).id);
      }
    }
    await seedAdmin(core, plan, adminEmail, adminHash);
    if (plan.mark) return { status: 'already_imported', coreAdminOrganizationId: PILOT_ADMIN_ORGANIZATION_ID };

    const rows = { ...source, permissionById: new Map(source.permissions.map(({ id, code }) => [id, code])) };
    await copyRows(core, source.tables, rows, plan);
    await core.UserCredential.create({ userId: clinicalUsers[0].id, passwordHash: clinicHash, passwordChangedAt: new Date() });
    await copyRows(dentistry, source.clinical, rows, plan);
    await core.AuditLog.create({
      ...scope, action: IMPORT_ACTION, resource: 'Organization', resourceId: UNODENT_ORGANIZATION_ID,
      metadata: { core: counts(source.tables), dentistry: counts(source.clinical) },
    });
    return { status: 'imported', ...preview };
  });
}
