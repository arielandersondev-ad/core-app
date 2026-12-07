import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import type { DentistryPrincipal } from '../../../auth/application/contracts/dentistry-principal.js';
import { CurrentPrincipal } from '../../../auth/presentation/http/decorators/current-principal.decorator.js';
import { DentistryJwtGuard } from '../../../auth/presentation/http/guards/dentistry-jwt.guard.js';
import {
  InterpretCommandUseCase,
  type InterpretCommandResult,
} from '../../application/use-case/interpret-command.use-case.js';
import { InterpretCommandDto } from '../dto/interpret-command.dto.js';

/**
 * Paleta de comandos (HAG-148). No exige un permiso propio: las acciones que
 * se ofrecen al modelo dependen de los permisos y el plan del usuario.
 */
@Controller('commands')
@UseGuards(DentistryJwtGuard)
export class CommandController {
  constructor(private readonly interpretCommandUseCase: InterpretCommandUseCase) {}

  @Post('interpret')
  @HttpCode(HttpStatus.OK)
  interpret(
    @CurrentPrincipal() principal: DentistryPrincipal,
    @Body() dto: InterpretCommandDto,
  ): Promise<InterpretCommandResult> {
    return this.interpretCommandUseCase.execute(principal, dto.text);
  }
}
