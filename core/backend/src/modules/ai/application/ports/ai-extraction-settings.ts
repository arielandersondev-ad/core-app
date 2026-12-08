/** Configuración de la extracción con IA que necesita el caso de uso (HAG-146). */
export abstract class AiExtractionSettings {
  /** `false` si no hay credenciales del proveedor: las peticiones responden AI_DISABLED. */
  abstract readonly enabled: boolean;
  /** Modelo con el proveedor fijado (p. ej. `openai/gpt-oss-20b:deepinfra`). */
  abstract readonly model: string;
}
