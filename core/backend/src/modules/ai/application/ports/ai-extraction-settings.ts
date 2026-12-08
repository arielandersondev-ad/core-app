/** Configuración de la extracción con IA que necesita el caso de uso (HAG-146). */
export abstract class AiExtractionSettings {
  /** `false` si no hay credenciales del proveedor: las peticiones responden AI_DISABLED. */
  abstract readonly enabled: boolean;
  /** Modelo con el proveedor fijado (p. ej. `openai/gpt-oss-20b:deepinfra`). */
  abstract readonly model: string;
  /**
   * HAG-158: modelos de respaldo, también con proveedor fijado, que se prueban en orden si
   * el anterior está saturado (429), falla (5xx/red) o no responde a tiempo.
   */
  abstract readonly fallbackModels?: readonly string[];
  /** Tiempo total para todos los intentos; un respaldo solo se prueba si queda margen. */
  abstract readonly totalBudgetMs?: number;
}
