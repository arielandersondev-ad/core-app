import { z } from 'zod';
import type { CreateBranchPayload } from '../types/branch';

const optionalText = (maxLength: number) =>
  z.string().trim().max(maxLength, `Máximo ${maxLength} caracteres.`);

const optionalCoordinate = (label: string, minimum: number, maximum: number) =>
  z
    .string()
    .trim()
    .refine((value) => value === '' || Number.isFinite(Number(value)), `${label} debe ser un número.`)
    .refine(
      (value) => value === '' || (Number(value) >= minimum && Number(value) <= maximum),
      `${label} debe estar entre ${minimum} y ${maximum}.`,
    );

/** Mismas reglas que valida POST /branches/create (HAG-128). */
export const createBranchSchema = z.object({
  name: z.string().trim().min(1, 'El nombre es obligatorio.').max(150, 'Máximo 150 caracteres.'),
  code: optionalText(50),
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(100),
  state: optionalText(100),
  postalCode: optionalText(20),
  country: z.string().trim().length(2, 'Selecciona un país.'),
  timezone: z.string().trim().min(1, 'Selecciona una zona horaria.'),
  phone: optionalText(50),
  email: z
    .string()
    .trim()
    .max(254, 'Máximo 254 caracteres.')
    .refine((value) => value === '' || z.email().safeParse(value).success, 'Ingresa un correo válido.'),
  latitude: optionalCoordinate('La latitud', -90, 90),
  longitude: optionalCoordinate('La longitud', -180, 180),
});

export type CreateBranchFormValues = z.infer<typeof createBranchSchema>;

export function toCreateBranchPayload(
  organizationId: string,
  values: CreateBranchFormValues,
): CreateBranchPayload {
  const optional = (value: string) => (value ? value : undefined);
  return {
    organizationId,
    name: values.name,
    code: optional(values.code.toUpperCase()),
    addressLine1: optional(values.addressLine1),
    addressLine2: optional(values.addressLine2),
    city: optional(values.city),
    state: optional(values.state),
    postalCode: optional(values.postalCode),
    country: values.country.toUpperCase(),
    timezone: values.timezone,
    phone: optional(values.phone),
    email: optional(values.email),
    latitude: values.latitude ? Number(values.latitude) : undefined,
    longitude: values.longitude ? Number(values.longitude) : undefined,
  };
}
