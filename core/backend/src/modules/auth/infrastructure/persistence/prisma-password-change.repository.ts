import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../common/infrastructure/prisma.service.js';
import { writeAuditLog } from '../../../../common/infrastructure/prisma-audit.writer.js';
import {
  PasswordChangeRepository,
  type PasswordChange,
  type PasswordChangeResult,
} from '../../application/ports/password-change.repository.js';

/** Versión del payload `metadata` de PASSWORD_CHANGED y PASSWORD_RESET. */
const PASSWORD_AUDIT_SCHEMA_VERSION = 1;

@Injectable()
export class PrismaPasswordChangeRepository extends PasswordChangeRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async replacePassword(change: PasswordChange): Promise<PasswordChangeResult | null> {
    const { userId, changedAt } = change;
    return await this.prisma.transaction(async (tx) => {
      const credential = await tx.orm.core.UserCredential.where({ userId, deletedAt: null }).first();
      if (!credential) return null;

      const updated = await tx.orm.core.UserCredential.where({
        id: credential.id,
        passwordHash: change.expectedPasswordHash ?? credential.passwordHash,
      }).updateAndCount({
        passwordHash: change.passwordHash,
        passwordChangedAt: changedAt,
        failedAttempts: 0,
        lockedUntil: null,
      });
      if (updated !== 1) return null;

      const revokedSessions = await tx.orm.core.AuthSession.where({ userId, revokedAt: null }).updateAndCount({
        revokedAt: changedAt,
      });

      // createdAt explícito e igual a passwordChangedAt: el refresh rechaza las sesiones con
      // createdAt < passwordChangedAt, y el now() de la base podría ir por detrás del reloj
      // de la aplicación.
      const session = change.newSession
        ? await tx.orm.core.AuthSession.create({
            userId: change.newSession.userId,
            refreshTokenHash: change.newSession.refreshTokenHash,
            ipAddress: change.newSession.ipAddress,
            userAgent: change.newSession.userAgent,
            expiresAt: change.newSession.expiresAt,
            lastUsedAt: null,
            revokedAt: null,
            createdAt: changedAt,
          })
        : null;

      const { audit } = change;
      await writeAuditLog(tx, {
        organizationId: audit.organizationId ?? undefined,
        branchId: audit.branchId ?? undefined,
        userId: audit.userId,
        actorMembershipId: audit.actorMembershipId ?? undefined,
        action: audit.action,
        resource: 'UserCredential',
        resourceId: String(credential.id),
        ipAddress: audit.client.ipAddress ?? undefined,
        userAgent: audit.client.userAgent ?? undefined,
        metadata: {
          schemaVersion: PASSWORD_AUDIT_SCHEMA_VERSION,
          ...audit.metadata,
          revokedSessions,
        },
      });

      return {
        revokedSessions,
        session: session
          ? {
              id: String(session.id),
              userId: String(session.userId),
              refreshTokenHash: session.refreshTokenHash,
              expiresAt: session.expiresAt,
              lastUsedAt: session.lastUsedAt,
              revokedAt: session.revokedAt,
              createdAt: session.createdAt,
            }
          : null,
      };
    });
  }
}
