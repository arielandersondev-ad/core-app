import { Module } from '@nestjs/common';
import { env } from '../../config/env.js';
import { DentistryAuthModule } from '../auth/dentistry-auth.module.js';
import { CommandInterpreter } from './application/ports/command-interpreter.js';
import { InterpretCommandUseCase } from './application/use-case/interpret-command.use-case.js';
import { CoreAiClient } from './infrastructure/core-ai.client.js';
import { CommandController } from './presentation/http/command.controller.js';

@Module({
  imports: [DentistryAuthModule],
  controllers: [CommandController],
  providers: [
    { provide: CommandInterpreter, useFactory: () => new CoreAiClient(env.coreInternal) },
    InterpretCommandUseCase,
  ],
})
export class CommandModule {}
