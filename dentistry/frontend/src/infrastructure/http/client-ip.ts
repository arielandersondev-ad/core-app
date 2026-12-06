/**
 * IP del navegador para los backends (HAG-124). Los BFF llaman a Core/Dentistry desde el
 * servidor, así que el backend solo ve la IP de Vercel: el BFF le reenvía la del usuario en
 * `x-client-ip` junto con el secreto compartido `x-bff-secret`, sin el cual el backend la
 * ignora. Sin `server-only` para poder usarse desde proxy.ts.
 */

export const BFF_SECRET_HEADER = "x-bff-secret";
export const CLIENT_IP_HEADER = "x-client-ip";

type HeaderReader = { get(name: string): string | null };

const IP_CHARACTERS = /^[0-9A-Fa-f:.]{2,45}$/;

/**
 * IP del cliente según la plataforma. Vercel sobrescribe `x-real-ip` y `x-forwarded-for` con
 * la IP real (el cliente no puede falsificarlas); fuera de Vercel solo es fiable detrás de un
 * proxy que haga lo mismo. El backend vuelve a validar el formato.
 */
export function clientIpFromHeaders(headers: HeaderReader): string | null {
  const candidates = [headers.get("x-real-ip"), headers.get("x-forwarded-for")?.split(",")[0]];
  for (const candidate of candidates) {
    const value = candidate?.trim();
    if (value && IP_CHARACTERS.test(value)) return value;
  }
  return null;
}

/** Cabeceras BFF→backend. Sin `BFF_SHARED_SECRET` no se envía nada (el backend no confiaría). */
export function bffHeaders(clientIp: string | null | undefined): Record<string, string> {
  const secret = process.env.BFF_SHARED_SECRET?.trim();
  if (!secret) return {};
  return clientIp ? { [BFF_SECRET_HEADER]: secret, [CLIENT_IP_HEADER]: clientIp } : { [BFF_SECRET_HEADER]: secret };
}
