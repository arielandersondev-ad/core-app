#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/2071c7b7e112e5303eaaf33dc1d6214360568e1d7128652470eb99d749ea9fd8/contract';
import endContract from '../../snapshots/2071c7b7e112e5303eaaf33dc1d6214360568e1d7128652470eb99d749ea9fd8/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/f31890d6c39515af4baf14fbf3ded29f19e7aa218e7fb98e0893678994174c6a/contract';
import startContract from '../../snapshots/f31890d6c39515af4baf14fbf3ded29f19e7aa218e7fb98e0893678994174c6a/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'dentistry',
        table: 'GoogleCalendarConnection',
        columns: [
          col('calendarReference', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamptz@1' },
          }),
          col('googleAccountEmail', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('googleAccountSubject', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('lastErrorCode', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('lastSyncedAt', 'timestamptz', { codecRef: { codecId: 'pg/timestamptz@1' } }),
          col('leaseExpiresAt', 'timestamptz', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz@1' },
          }),
          col('leaseId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('nextSyncAt', 'timestamptz', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz@1' },
          }),
          col('organizationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('practitionerMembershipId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('refreshTokenCiphertext', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('removeUpcomingEvents', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('ACTIVE'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updatedAt', 'timestamptz', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz@1' },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'google_calendar_connection_status_2dd61d41',
            "\"status\" IN ('ACTIVE', 'RECONNECT_REQUIRED', 'DISCONNECTING')",
          ),
        ],
      }),
      this.createIndex({
        schema: 'dentistry',
        table: 'GoogleCalendarConnection',
        index: 'google_calendar_connection_due_idx_9acb3fa6',
        columns: ['nextSyncAt'],
      }),
      this.createIndex({
        schema: 'dentistry',
        table: 'GoogleCalendarConnection',
        index: 'google_calendar_owner_uidx_18dfabaf',
        columns: ['organizationId', 'practitionerMembershipId'],
        extras: { unique: true },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
