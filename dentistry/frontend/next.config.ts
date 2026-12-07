import type { NextConfig } from "next";
import path from "node:path";

/**
 * Cabeceras de seguridad de todas las respuestas (HAG-125). Sin CSP de scripts: Next inyecta
 * scripts y estilos inline, así que una CSP real exige nonces generados en proxy.ts. La CSP de
 * aquí solo fija directivas que no afectan a scripts, estilos, imágenes ni conexiones.
 */
const SECURITY_HEADERS = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  },
];

const nextConfig: NextConfig = {
  transpilePackages: ["@app/ui"],
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  turbopack: {
    root: path.resolve(__dirname, "../../"),
  },
  devIndicators: false,
  allowedDevOrigins: ["uncriticisable-imogene-summerly.ngrok-free.dev"],
};

export default nextConfig;
