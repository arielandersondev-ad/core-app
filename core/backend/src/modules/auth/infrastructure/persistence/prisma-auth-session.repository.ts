import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../common/infrastructure/prisma.service.js';
import { writeAuditLog } from '../../../../common/infrastructure/prisma-audit.writer.js';
import type { AuthAuditEvent } from '../../application/ports/auth-audit.log.js';
import {
  AuthSessionRepository,
  type AuthSessionRecord,
  type NewAuthSession,
} from '../../application/ports/auth-session.repository.js';
import { toAuditLogEntry } from './auth-audit.mapper.js';

type AuthSessionRow = {
  id: string;
  userId: string;
  refreshTokenHash: string;
  expiresAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
};

function toRecord(row: AuthSessionRow): AuthSessionRecord {
  return {
    id: String(row.id),
    userId: String(row.userId),
    refreshTokenHash: row.refreshTokenHash,
    expiresAt: row.expiresAt,
    lastUsedAt: row.lastUsedAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
  };
}

@Injectable()
export class PrismaAuthSessionRepository extends AuthSessionRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(input: NewAuthSession): Promise<AuthSessionRecord> {
    const row = await this.prisma.orm.core.AuthSession.create({
      userId: input.userId,
      refreshTokenHash: input.refreshTokenHash,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      expiresAt: input.expiresAt,
      lastUsedAt: null,
      revokedAt: null,
    });
    return toRecord(row);
  }

  async findById(id: string): Promise<AuthSessionRecord | null> {
    const row = await this.prisma.orm.core.AuthSession.first({ id });
    return row ? toRecord(row) : null;
  }

  async rotate(
    id: string,
    expectedHash: string,
    nextHash: string,
    usedAt: Date,
    audit?: AuthAuditEvent,
  ): Promise<boolean> {
    if (!audit) {
      const updated = await this.prisma.orm.core.AuthSession.where({
        id,
        refreshTokenHash: expectedHash,
        revokedAt: null,
      }).updateAndCount({ refreshTokenHash: nextHash, lastUsedAt: usedAt });
      return updated === 1;
    }
    return await this.prisma.transaction(async (tx) => {
      const updated = await tx.orm.core.AuthSession.where({
        id,
        refreshTokenHash: expectedHash,
        revokedAt: null,
      }).updateAndCount({ refreshTokenHash: nextHash, lastUsedAt: usedAt });
      if (updated !== 1) return false;
      await writeAuditLog(tx, toAuditLogEntry(audit));
      return true;
    });
  }

  async revoke(id: string, revokedAt: Date, audit?: AuthAuditEvent): Promise<void> {
    if (!audit) {
      await this.prisma.orm.core.AuthSession.where({ id, revokedAt: null }).updateAndCount({ revokedAt });
      return;
    }
    await this.prisma.transaction(async (tx) => {
      const updated = await tx.orm.core.AuthSession.where({ id, revokedAt: null }).updateAndCount({ revokedAt });
      // Un logout repetido o concurrente no deja un segundo evento.
      if (updated === 1) await writeAuditLog(tx, toAuditLogEntry(audit));
    });
  }

  async revokeAllForUser(userId: string, revokedAt: Date, audit?: AuthAuditEvent): Promise<number> {
    if (!audit) {
      return await this.prisma.orm.core.AuthSession.where({ userId, revokedAt: null }).updateAndCount({ revokedAt });
    }
    return await this.prisma.transaction(async (tx) => {
      const revokedSessions = await tx.orm.core.AuthSession.where({ userId, revokedAt: null }).updateAndCount({
        revokedAt,
      });
      await writeAuditLog(tx, toAuditLogEntry(audit, { revokedSessions }));
      return revokedSessions;
    });
  }
}
