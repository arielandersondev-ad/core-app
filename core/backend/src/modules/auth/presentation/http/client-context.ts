import type { AuthClientContext } from '../../application/ports/auth-audit.log.js';

const MAX_IP_LENGTH = 64;
const MAX_USER_AGENT_LENGTH = 512;

/** IP y user-agent acotados para la auditoría y las sesiones. */
export function clientContext(ip: string | null | undefined, userAgent: string | undefined): AuthClientContext {
  return {
    ipAddress: ip?.trim() ? ip.trim().slice(0, MAX_IP_LENGTH) : null,
    userAgent: userAgent?.trim() ? userAgent.trim().slice(0, MAX_USER_AGENT_LENGTH) : null,
  };
}
