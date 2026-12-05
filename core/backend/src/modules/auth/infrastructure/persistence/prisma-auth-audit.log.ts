import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../common/infrastructure/prisma.service.js';
import { writeAuditLog } from '../../../../common/infrastructure/prisma-audit.writer.js';
import { AuthAuditLog, type AuthAuditEvent } from '../../application/ports/auth-audit.log.js';
import { toAuditLogEntry } from './auth-audit.mapper.js';

@Injectable()
export class PrismaAuthAuditLog extends AuthAuditLog {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async record(event: AuthAuditEvent): Promise<void> {
    await this.prisma.transaction((tx) => writeAuditLog(tx, toAuditLogEntry(event)));
  }
}
