import { AiError } from '../application/ai-error.js';
import {
  TextExtractionProvider,
  type TextExtractionRequest,
  type TextExtractionResult,
} from '../application/ports/text-extraction.provider.js';

/** Router de Hugging Face Inference Providers (API compatible con OpenAI). */
export const HF_CHAT_COMPLETIONS_URL = 'https://router.huggingface.co/v1/chat/completions';

export type HuggingFaceExtractionOptions = {
  token: string | null;
  timeoutMs: number;
  /** Inyectable para las pruebas; por defecto el `fetch` global. */
  fetch?: typeof fetch;
};

type ChatCompletionPayload = {
  choices?: { message?: { content?: unknown }; finish_reason?: unknown }[];
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
};

function tokenCount(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

/**
 * Adaptador de Hugging Face (HAG-146) con `fetch` y salida estructurada `json_schema`
 * estricta. Ningún error incluye el token, el texto ni el cuerpo de la respuesta (podría
 * repetir la entrada): solo el estado HTTP.
 */
export class HuggingFaceExtractionProvider extends TextExtractionProvider {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: HuggingFaceExtractionOptions) {
    super();
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
  }

  async extract(request: TextExtractionRequest): Promise<TextExtractionResult> {
    const token = this.options.token;
    if (!token) throw new AiError('AI_DISABLED');

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.options.timeoutMs);
    const cancel = () => controller.abort();
    if (request.signal?.aborted) controller.abort();
    request.signal?.addEventListener('abort', cancel, { once: true });

    try {
      let response: Response;
      let payload: ChatCompletionPayload;
      try {
        response = await this.fetchImpl(HF_CHAT_COMPLETIONS_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            model: request.model,
            messages: [
              { role: 'system', content: request.instructions },
              { role: 'user', content: request.text },
            ],
            response_format: {
              type: 'json_schema',
              json_schema: { name: request.schemaName, schema: request.jsonSchema, strict: true },
            },
            max_tokens: request.maxOutputTokens,
            ...(request.reasoningEffort ? { reasoning_effort: request.reasoningEffort } : {}),
            temperature: 0,
          }),
          signal: controller.signal,
        });
        if (!response.ok) {
          // Se descarta el cuerpo sin leerlo: puede repetir el texto de entrada.
          await response.body?.cancel().catch(() => undefined);
          throw new AiError('AI_PROVIDER_ERROR', undefined, undefined, response.status);
        }
        payload = (await response.json()) as ChatCompletionPayload;
      } catch (error) {
        if (error instanceof AiError) throw error;
        if (timedOut) throw new AiError('AI_PROVIDER_TIMEOUT');
        // Error de red, cancelación o sobre JSON ilegible: sin detalles del fallo original.
        throw new AiError('AI_PROVIDER_ERROR');
      }

      const choice = payload?.choices?.[0];
      const content = choice?.message?.content;
      // `length`: la salida se cortó por max_tokens y el JSON estaría incompleto.
      if (typeof content !== 'string' || choice?.finish_reason === 'length') {
        throw new AiError('AI_INVALID_OUTPUT');
      }
      let json: unknown;
      try {
        json = JSON.parse(content);
      } catch {
        throw new AiError('AI_INVALID_OUTPUT');
      }
      return {
        json,
        usage: {
          inputTokens: tokenCount(payload.usage?.prompt_tokens),
          outputTokens: tokenCount(payload.usage?.completion_tokens),
        },
      };
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener('abort', cancel);
    }
  }
}
