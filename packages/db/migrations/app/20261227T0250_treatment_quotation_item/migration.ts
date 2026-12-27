#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/9ed4b3d8fa4b188b0662088ab44ee0e5bf0a67ac5eb1003958a554c2d209df5b/contract';
import endContract from '../../snapshots/9ed4b3d8fa4b188b0662088ab44ee0e5bf0a67ac5eb1003958a554c2d209df5b/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/d4ab8362c31defc090bf32ec968a3a27e9736249d984c6d4dc150a28e5357a42/contract';
import startContract from '../../snapshots/d4ab8362c31defc090bf32ec968a3a27e9736249d984c6d4dc150a28e5357a42/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'dentistry',
        table: 'TreatmentProcedure',
        column: col('quotationItemId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addUnique({
        schema: 'dentistry',
        table: 'QuotationItem',
        constraint: 'QuotationItem_organizationId_id_key',
        columns: ['organizationId', 'id'],
      }),
      this.createIndex({
        schema: 'dentistry',
        table: 'TreatmentProcedure',
        index: 'TreatmentProcedure_organizationId_quotationItemId_idx_e17bd799',
        columns: ['organizationId', 'quotationItemId'],
      }),
      this.createIndex({
        schema: 'dentistry',
        table: 'TreatmentProcedure',
        index: 'treatment_procedure_quotation_item_idx_508dab1c',
        columns: ['treatmentId', 'quotationItemId'],
      }),
      this.addForeignKey({
        schema: 'dentistry',
        table: 'TreatmentProcedure',
        foreignKey: {
          name: 'treatment_procedure_quotation_item_fk',
          columns: ['organizationId', 'quotationItemId'],
          references: {
            schema: 'dentistry',
            table: 'QuotationItem',
            columns: ['organizationId', 'id'],
          },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
