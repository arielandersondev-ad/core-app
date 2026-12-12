import { Injectable } from '@nestjs/common';
import { AuthSessionRepository } from '../../../../auth/application/ports/auth-session.repository.js';
import { ClinicTeamTokenVerifier } from '../../../../auth/infrastructure/security/jwt/jose-access-token-verifier.js';
import { JwtAuthGuard } from '../../../../auth/presentation/http/guards/jwt-auth.guard.js';

@Injectable()
export class ClinicTeamGuard extends JwtAuthGuard {
  constructor(verifier: ClinicTeamTokenVerifier, sessions: AuthSessionRepository) {
    super(verifier, sessions);
  }
}
