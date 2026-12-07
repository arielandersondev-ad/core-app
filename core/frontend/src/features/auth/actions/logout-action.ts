'use server';

import { redirect } from 'next/navigation';
import { clearSession, getRefreshToken } from '@/infrastructure/auth/server-session';
import { requestSessionRevocation } from '@/infrastructure/auth/session-refresh';
import { requestClientIp } from '@/infrastructure/http/request-client-ip';

export async function logoutAction() {
  const refreshToken = await getRefreshToken();
  if (refreshToken) {
    await requestSessionRevocation(refreshToken, await requestClientIp());
  }
  await clearSession();
  redirect('/login');
}
