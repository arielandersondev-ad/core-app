/** Países y zonas horarias ofrecidos al registrar organizaciones y sucursales. */
export const COUNTRY_OPTIONS = [
  { value: 'BO', label: 'Bolivia' },
  { value: 'PE', label: 'Perú' },
  { value: 'CL', label: 'Chile' },
  { value: 'CO', label: 'Colombia' },
  { value: 'MX', label: 'México' },
  { value: 'AR', label: 'Argentina' },
  { value: 'EC', label: 'Ecuador' },
] as const;

/** Identificadores IANA: el backend rechaza cualquier otro valor (`INVALID_TIMEZONE`). */
export const TIMEZONE_OPTIONS = [
  { value: 'America/La_Paz', label: 'La Paz (UTC-4)' },
  { value: 'America/Lima', label: 'Lima (UTC-5)' },
  { value: 'America/Bogota', label: 'Bogotá (UTC-5)' },
  { value: 'America/Santiago', label: 'Santiago' },
  { value: 'America/Mexico_City', label: 'Ciudad de México' },
  { value: 'America/Argentina/Buenos_Aires', label: 'Buenos Aires (UTC-3)' },
  { value: 'America/Guayaquil', label: 'Guayaquil (UTC-5)' },
] as const;

/** Zona horaria sugerida para cada país de la lista. */
export const DEFAULT_TIMEZONE_BY_COUNTRY: Record<string, string> = {
  BO: 'America/La_Paz',
  PE: 'America/Lima',
  CL: 'America/Santiago',
  CO: 'America/Bogota',
  MX: 'America/Mexico_City',
  AR: 'America/Argentina/Buenos_Aires',
  EC: 'America/Guayaquil',
};
