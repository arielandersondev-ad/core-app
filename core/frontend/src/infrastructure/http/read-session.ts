// Exclusivo para GET de sesión. La renovación del token es una escritura.
export async function readSession(url: URL, headers: HeadersInit, timeoutMs: number): Promise<Response> {
  const signal = AbortSignal.timeout(timeoutMs);
  const read = () => fetch(url, { method: "GET", headers, cache: "no-store", signal });
  try {
    const response = await read();
    if (![500, 502, 503, 504].includes(response.status)) return response;
    await response.body?.cancel();
  } catch (error) {
    if (!(error instanceof TypeError) || signal.aborted) throw error;
  }
  await new Promise((resolve) => setTimeout(resolve, 300));
  return read();
}
