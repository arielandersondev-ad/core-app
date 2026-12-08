import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { TimeZoneResolver } from '../../../../common/infrastructure/time-zone.resolver.js';
import { CodedHttpException } from '../../../../common/presentation/http/coded-http-exception.js';
import { civilDateIn } from '../../../../common/time/zoned-time.js';
import type { DentistryPrincipal } from '../../../auth/application/contracts/dentistry-principal.js';
import { PlanEntitlementsReader } from '../../../auth/application/ports/plan-entitlements.reader.js';
import { allowedIntents } from '../../domain/command-catalog.js';
import {
  normalizeCommand,
  summarizeCommand,
  UNKNOWN_COMMAND_SUMMARY,
  type InterpretedCommand,
} from '../command-normalization.js';
import { passesCommandPrefilter } from '../command-prefilter.js';
import { buildCommandInstructions, buildCommandSchema } from '../command-prompt.js';
import {
  CommandInterpreter,
  CommandInterpreterError,
} from '../ports/command-interpreter.js';

export type InterpretCommandResult = InterpretedCommand & { summary: string };

const FAILURES = {
  unavailable: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    code: 'COMMANDS_UNAVAILABLE',
    message: 'Los comandos por texto o voz no están disponibles en este momento.',
  },
  rate_limited: {
    status: HttpStatus.TOO_MANY_REQUESTS,
    code: 'COMMAND_RATE_LIMITED',
    message: 'Demasiados comandos seguidos. Espera un momento e inténtalo de nuevo.',
  },
  busy: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    code: 'COMMANDS_BUSY',
    message: 'El servicio de IA está saturado. Inténtalo en unos segundos.',
  },
  failed: {
    status: HttpStatus.BAD_GATEWAY,
    code: 'COMMAND_INTERPRETATION_FAILED',
    message: 'No se pudo interpretar el comando. Inténtalo de nuevo.',
  },
} as const;

/**
 * Convierte el texto de la paleta en `{ intent, slots, summary }`. Solo ofrece
 * al modelo las acciones que el usuario puede realizar y valida su salida con
 * reglas deterministas. No guarda nada.
 */
@Injectable()
export class InterpretCommandUseCase {
  private readonly logger = new Logger('InterpretCommand');

  constructor(
    private readonly entitlements: PlanEntitlementsReader,
    private readonly timeZones: TimeZoneResolver,
    private readonly interpreter: CommandInterpreter,
  ) {}

  async execute(
    principal: DentistryPrincipal,
    text: string,
    now: Date = new Date(),
  ): Promise<InterpretCommandResult> {
    const plan = await this.entitlements.read(principal.organizationId, now);
    const allowed = allowedIntents(principal.permissions, plan);
    if (allowed.length === 0) {
      throw new CodedHttpException(
        HttpStatus.FORBIDDEN,
        'COMMANDS_NOT_ALLOWED',
        'Tu rol o tu plan no permiten ninguna acción de la paleta de comandos.',
      );
    }

    // Filtro previo (HAG-152): charla evidente → unknown sin llamar a Core.
    // El log nunca incluye el texto.
    if (!passesCommandPrefilter(text, allowed)) {
      this.logger.log(`command.prefiltered allowedIntents=${allowed.length}`);
      return { intent: 'unknown', slots: {}, summary: UNKNOWN_COMMAND_SUMMARY };
    }

    // Sucursal activa: la primera del token, como en GET /auth/session.
    const activeBranchId = principal.branchIds[0];
    const timeZone = activeBranchId
      ? await this.timeZones.forBranch(principal.organizationId, activeBranchId)
      : await this.timeZones.forOrganization(principal.organizationId);
    const today = civilDateIn(now, timeZone);

    let raw: unknown;
    try {
      raw = await this.interpreter.interpret({
        organizationId: principal.organizationId,
        membershipId: principal.membershipId,
        instructions: buildCommandInstructions(allowed, today, timeZone),
        text,
        jsonSchema: buildCommandSchema(allowed),
      });
    } catch (error) {
      const failure = FAILURES[error instanceof CommandInterpreterError ? error.reason : 'failed'];
      throw new CodedHttpException(failure.status, failure.code, failure.message);
    }

    const command = normalizeCommand(raw, allowed, today);
    return { ...command, summary: summarizeCommand(command) };
  }
}
