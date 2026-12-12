import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type { GoogleCalendarConfig } from '../../config/google-calendar-env.js';

export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
export const GOOGLE_ACCOUNT_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const STATE_TTL_MS = 10 * 60_000;

export type CalendarOwner = { organizationId: string; practitionerMembershipId: string };

function additionalData(owner: CalendarOwner, purpose: 'oauth' | 'refresh') {
  return Buffer.from([purpose, owner.organizationId, owner.practitionerMembershipId].join(':'));
}

export function sealGoogleValue(
  config: GoogleCalendarConfig, owner: CalendarOwner, purpose: 'oauth' | 'refresh', value: string,
): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', config.encryptionKey, iv);
  cipher.setAAD(additionalData(owner, purpose));
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url');
}

export function openGoogleValue(
  config: GoogleCalendarConfig, owner: CalendarOwner, purpose: 'oauth' | 'refresh', encoded: string,
): string {
  const data = Buffer.from(encoded, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', config.encryptionKey, data.subarray(0, 12));
  decipher.setAAD(additionalData(owner, purpose));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
}

export function calendarAuthorization(
  config: GoogleCalendarConfig, owner: CalendarOwner, now: number, cleanupConnectionId?: string,
) {
  const verifier = randomBytes(32).toString('base64url');
  const state = sealGoogleValue(config, owner, 'oauth', JSON.stringify({
    verifier, expiresAt: now + STATE_TTL_MS, cleanupConnectionId,
  }));
  const url = new URL(GOOGLE_ACCOUNT_URL);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: ['openid', 'email', CALENDAR_SCOPE].join(' '),
    access_type: 'offline',
    prompt: 'consent select_account',
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  }).toString();
  return { authorizationUrl: url.toString(), state };
}

export function readCalendarAuthorizationState(config: GoogleCalendarConfig, owner: CalendarOwner, state: string, now: number) {
  try {
    const payload = JSON.parse(openGoogleValue(config, owner, 'oauth', state)) as {
      verifier: string;
      expiresAt: number;
      cleanupConnectionId?: string;
    };
    if (typeof payload.verifier !== 'string' || !/^[\w-]{43}$/.test(payload.verifier) ||
        !Number.isFinite(payload.expiresAt) || payload.expiresAt <= now ||
        (payload.cleanupConnectionId !== undefined && typeof payload.cleanupConnectionId !== 'string')) {
      throw new Error();
    }
    return { verifier: payload.verifier, cleanupConnectionId: payload.cleanupConnectionId };
  } catch {
    throw new BadRequestException('La autorización de Google venció o pertenece a otra sesión.');
  }
}
