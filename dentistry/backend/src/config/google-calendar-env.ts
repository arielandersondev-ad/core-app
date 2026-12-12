export const GOOGLE_CALENDAR_CALLBACK = '/api/integrations/google-calendar/callback';

export function parseGoogleCalendarConfig(env: NodeJS.ProcessEnv) {
  const clientId = env.GOOGLE_CALENDAR_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CALENDAR_CLIENT_SECRET?.trim();
  const redirectUri = env.GOOGLE_CALENDAR_REDIRECT_URI?.trim();
  const encodedKey = env.GOOGLE_CALENDAR_ENCRYPTION_KEY?.trim();
  if (!clientId && !clientSecret && !redirectUri && !encodedKey) return null;
  if (!clientId || !clientSecret || !redirectUri || !encodedKey) {
    throw new Error('Configuración: completa las cuatro variables GOOGLE_CALENDAR_*');
  }

  const encryptionKey = Buffer.from(encodedKey, 'base64');
  if (encryptionKey.length !== 32 || encryptionKey.toString('base64') !== encodedKey) {
    throw new Error('Configuración: GOOGLE_CALENDAR_ENCRYPTION_KEY debe tener 32 bytes en base64');
  }
  const redirect = URL.parse(redirectUri);
  if (!redirect || redirect.pathname !== GOOGLE_CALENDAR_CALLBACK || redirect.search || redirect.hash ||
      redirect.username || redirect.password || (redirect.protocol !== 'https:' &&
      !(env.NODE_ENV !== 'production' && redirect.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(redirect.hostname)))) {
    throw new Error('Configuración: GOOGLE_CALENDAR_REDIRECT_URI debe apuntar al callback de Dentistry');
  }
  const origins = env.FRONTEND_URL?.split(',').map((origin) => URL.parse(origin.trim())?.origin);
  if (!origins?.includes(redirect.origin)) {
    throw new Error('Configuración: el origen del callback de Google debe estar en FRONTEND_URL');
  }
  return { clientId, clientSecret, redirectUri, encryptionKey };
}

export type GoogleCalendarConfig = NonNullable<ReturnType<typeof parseGoogleCalendarConfig>>;
