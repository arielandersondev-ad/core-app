/**
 * Validación ligera de la salida del modelo contra el JSON Schema del llamador (HAG-146).
 * El proveedor ya aplica `strict: true`; esto es una segunda barrera sin dependencias: exige
 * un objeto JSON y comprueba en el primer nivel `required`, `type`, `enum` de cada propiedad
 * y `additionalProperties: false`. Devuelve el motivo (solo nombres del esquema, nunca
 * valores) o `null` si es válida.
 */

type JsonSchemaLike = Record<string, unknown>;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function matchesType(value: unknown, type: unknown): boolean {
  switch (type) {
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    case 'array':
      return Array.isArray(value);
    case 'object':
      return isPlainObject(value);
    default:
      // Tipo desconocido o ausente: no se puede comprobar aquí.
      return true;
  }
}

function matchesSchemaType(value: unknown, type: unknown): boolean {
  if (type === undefined) return true;
  if (Array.isArray(type)) return type.some((item) => matchesType(value, item));
  return matchesType(value, type);
}

function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

export function outputSchemaViolation(value: unknown, schema: JsonSchemaLike): string | null {
  if (!isPlainObject(value)) return 'la salida no es un objeto JSON';

  const properties = isPlainObject(schema.properties) ? schema.properties : {};
  const required = Array.isArray(schema.required) ? schema.required : [];
  for (const name of required) {
    if (typeof name === 'string' && !Object.hasOwn(value, name)) return `falta la propiedad requerida "${name}"`;
  }

  for (const [name, propertyValue] of Object.entries(value)) {
    if (!Object.hasOwn(properties, name)) {
      if (schema.additionalProperties === false) return `propiedad no permitida "${name}"`;
      continue;
    }
    const property = properties[name];
    if (!isPlainObject(property)) continue;
    if (!matchesSchemaType(propertyValue, property.type)) return `tipo inválido en "${name}"`;
    if (Array.isArray(property.enum) && !property.enum.some((option) => sameJson(option, propertyValue))) {
      return `valor fuera del enum en "${name}"`;
    }
  }
  return null;
}
