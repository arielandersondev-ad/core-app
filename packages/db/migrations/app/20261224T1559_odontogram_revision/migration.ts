#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/2071c7b7e112e5303eaaf33dc1d6214360568e1d7128652470eb99d749ea9fd8/contract';
import startContract from '../../snapshots/2071c7b7e112e5303eaaf33dc1d6214360568e1d7128652470eb99d749ea9fd8/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/c6bec0d9a4966263c025b594af6c6b42d87cd59487c4ea720acb352a33c6bcc7/contract';
import endContract from '../../snapshots/c6bec0d9a4966263c025b594af6c6b42d87cd59487c4ea720acb352a33c6bcc7/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'dentistry',
        table: 'OdontogramRevision',
        columns: [
          col('authorMembershipId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('clinicalDate', 'date', { notNull: true, codecRef: { codecId: 'pg/date@1' } }),
          col('clinicalEncounterId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('correctionOfRevisionId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('correctionReason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('operationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('organizationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('patientId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('recordedAt', 'timestamptz', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamptz@1' },
          }),
          col('revisionNumber', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('state', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('templateVersion', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'dentistry',
        table: 'OdontogramRevision',
        constraint: 'OdontogramRevision_organizationId_patientId_id_key',
        columns: ['organizationId', 'patientId', 'id'],
      }),
      this.addUnique({
        schema: 'dentistry',
        table: 'OdontogramRevision',
        constraint: 'OdontogramRevision_organizationId_patientId_revisionNumber_key',
        columns: ['organizationId', 'patientId', 'revisionNumber'],
      }),
      this.addUnique({
        schema: 'dentistry',
        table: 'OdontogramRevision',
        constraint: 'OdontogramRevision_organizationId_patientId_operationId_key',
        columns: ['organizationId', 'patientId', 'operationId'],
      }),
      this.createIndex({
        schema: 'dentistry',
        table: 'OdontogramRevision',
        index: 'OdontogramRevision_organizationId_patientId_clinicalEn_165e4cfa',
        columns: ['organizationId', 'patientId', 'clinicalEncounterId'],
      }),
      this.createIndex({
        schema: 'dentistry',
        table: 'OdontogramRevision',
        index: 'OdontogramRevision_organizationId_patientId_correction_55e3624b',
        columns: ['organizationId', 'patientId', 'correctionOfRevisionId'],
      }),
      this.createIndex({
        schema: 'dentistry',
        table: 'OdontogramRevision',
        index: 'OdontogramRevision_organizationId_patientId_idx_7c150195',
        columns: ['organizationId', 'patientId'],
      }),
      this.addForeignKey({
        schema: 'dentistry',
        table: 'OdontogramRevision',
        foreignKey: {
          name: 'OdontogramRevision_organizationId_patientId_fkey',
          columns: ['organizationId', 'patientId'],
          references: { schema: 'dentistry', table: 'Patient', columns: ['organizationId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'dentistry',
        table: 'OdontogramRevision',
        foreignKey: {
          name: 'odontogram_revision_encounter_fk',
          columns: ['organizationId', 'patientId', 'clinicalEncounterId'],
          references: {
            schema: 'dentistry',
            table: 'ClinicalEncounter',
            columns: ['organizationId', 'patientId', 'id'],
          },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'dentistry',
        table: 'OdontogramRevision',
        foreignKey: {
          name: 'odontogram_revision_correction_fk',
          columns: ['organizationId', 'patientId', 'correctionOfRevisionId'],
          references: {
            schema: 'dentistry',
            table: 'OdontogramRevision',
            columns: ['organizationId', 'patientId', 'id'],
          },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
