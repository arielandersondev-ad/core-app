#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/d3401a081e31ab8263de8167565fcd474e4c6f432b6c58e8c2b6c69bc6f51317/contract';
import endContract from '../../snapshots/d3401a081e31ab8263de8167565fcd474e4c6f432b6c58e8c2b6c69bc6f51317/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/d815e5f600b8067700eea77e581e770c498f3dd4d7cf52cc47c3bb87625bdd92/contract';
import startContract from '../../snapshots/d815e5f600b8067700eea77e581e770c498f3dd4d7cf52cc47c3bb87625bdd92/contract.json' with { type: 'json' };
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
        table: 'Quotation',
        columns: [
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamptz@1' },
          }),
          col('createdByMembershipId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('currency', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('issuedAt', 'timestamptz', { codecRef: { codecId: 'pg/timestamptz@1' } }),
          col('notes', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('number', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('organizationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('patientId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('patientName', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('rowVersion', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('DRAFT'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('totalMinor', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('updatedAt', 'timestamptz', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz@1' },
          }),
          col('updatedByMembershipId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('validUntilDate', 'date', { codecRef: { codecId: 'pg/date@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'quotation_status_36afec04',
            '"status" IN (\'DRAFT\',\'ISSUED\',\'REJECTED\',\'CANCELED\') AND (("number" IS NULL AND "issuedAt" IS NULL AND "status" IN (\'DRAFT\',\'CANCELED\')) OR ("number" IS NOT NULL AND "number" > 0 AND "issuedAt" IS NOT NULL AND "status" <> \'DRAFT\'))',
          ),
          checkExpression(
            'quotation_values_ef89e36e',
            '"totalMinor" >= 0 AND "currency" ~ \'^[A-Z]{3}$\' AND length(btrim("title")) > 0 AND "rowVersion" > 0',
          ),
        ],
      }),
      this.createTable({
        schema: 'dentistry',
        table: 'QuotationItem',
        columns: [
          col('basePriceMinor', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamptz@1' },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('organizationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('position', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('quantity', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('quotationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('serviceCode', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('serviceId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('serviceName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('unitPriceMinor', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('updatedAt', 'timestamptz', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz@1' },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'quotation_item_values_64c5009a',
            '"basePriceMinor" >= 0 AND "unitPriceMinor" >= 0 AND "quantity" > 0 AND "position" >= 0',
          ),
        ],
      }),
      this.addUnique({
        schema: 'dentistry',
        table: 'Quotation',
        constraint: 'Quotation_organizationId_id_key',
        columns: ['organizationId', 'id'],
      }),
      this.createIndex({
        schema: 'dentistry',
        table: 'Quotation',
        index: 'Quotation_organizationId_patientId_idx_7c150195',
        columns: ['organizationId', 'patientId'],
      }),
      this.createIndex({
        schema: 'dentistry',
        table: 'Quotation',
        index: 'quotation_created_idx_c52d1cc3',
        columns: ['organizationId', 'createdAt'],
      }),
      this.createIndex({
        schema: 'dentistry',
        table: 'Quotation',
        index: 'quotation_number_uidx_7925fbc5',
        columns: ['organizationId', 'number'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'dentistry',
        table: 'QuotationItem',
        index: 'QuotationItem_organizationId_quotationId_idx_d1620550',
        columns: ['organizationId', 'quotationId'],
      }),
      this.createIndex({
        schema: 'dentistry',
        table: 'QuotationItem',
        index: 'QuotationItem_organizationId_serviceId_idx_8c10b794',
        columns: ['organizationId', 'serviceId'],
      }),
      this.createIndex({
        schema: 'dentistry',
        table: 'QuotationItem',
        index: 'quotation_item_position_uidx_fb2bd578',
        columns: ['quotationId', 'position'],
        extras: { unique: true },
      }),
      this.addForeignKey({
        schema: 'dentistry',
        table: 'Quotation',
        foreignKey: {
          name: 'Quotation_organizationId_patientId_fkey',
          columns: ['organizationId', 'patientId'],
          references: { schema: 'dentistry', table: 'Patient', columns: ['organizationId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'dentistry',
        table: 'QuotationItem',
        foreignKey: {
          name: 'QuotationItem_organizationId_quotationId_fkey',
          columns: ['organizationId', 'quotationId'],
          references: {
            schema: 'dentistry',
            table: 'Quotation',
            columns: ['organizationId', 'id'],
          },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'dentistry',
        table: 'QuotationItem',
        foreignKey: {
          name: 'QuotationItem_organizationId_serviceId_fkey',
          columns: ['organizationId', 'serviceId'],
          references: {
            schema: 'dentistry',
            table: 'DentalService',
            columns: ['organizationId', 'id'],
          },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
