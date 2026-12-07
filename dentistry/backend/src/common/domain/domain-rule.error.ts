/**
 * Clase de incumplimiento: `invalid` para datos que la regla rechaza (400) y
 * `conflict` para operaciones incompatibles con el estado actual (409).
 */
export type DomainRuleKind = 'invalid' | 'conflict';

/**
 * Regla de negocio incumplida en una entidad o value object. No depende de
 * HTTP: el filtro global la traduce a 400/409 con su `code` estable, para que
 * los clientes no comparen textos.
 */
export class DomainRuleError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly kind: DomainRuleKind = 'invalid',
  ) {
    super(message);
    this.name = 'DomainRuleError';
  }
}
