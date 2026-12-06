import "server-only";

import { headers } from "next/headers";
import { bffHeaders, clientIpFromHeaders } from "./client-ip";

/** IP del navegador de la petición en curso (Server Actions, Route Handlers, Server Components). */
export async function requestClientIp(): Promise<string | null> {
  return clientIpFromHeaders(await headers());
}

/** Cabeceras BFF→backend para la petición en curso. */
export async function requestBffHeaders(): Promise<Record<string, string>> {
  return bffHeaders(await requestClientIp());
}
