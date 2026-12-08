import { Injectable } from '@nestjs/common';
import {
  AiRateLimiter,
  type AiRateLimitDecision,
  type AiRateLimitWindow,
} from '../application/ports/ai-rate-limiter.js';

type WindowState = { count: number; resetAt: number };

/** A partir de este número de claves se purgan las ventanas caducadas. */
const SWEEP_THRESHOLD = 10_000;

/**
 * Ventana fija en memoria (HAG-146), como el resto de límites de Core: con varias
 * instancias cada una cuenta por separado. Una petición rechazada no consume cupo.
 */
@Injectable()
export class InMemoryAiRateLimiter extends AiRateLimiter {
  private readonly windows = new Map<string, WindowState>();

  consume(windows: AiRateLimitWindow[], now: number = Date.now()): AiRateLimitDecision {
    if (this.windows.size >= SWEEP_THRESHOLD) this.sweep(now);

    const states = windows.map((window) => {
      const current = this.windows.get(window.key);
      const state = current && current.resetAt > now ? current : { count: 0, resetAt: now + window.windowMs };
      return { window, state };
    });

    let retryAfterSeconds = 0;
    for (const { window, state } of states) {
      if (state.count >= window.limit) {
        retryAfterSeconds = Math.max(retryAfterSeconds, Math.ceil((state.resetAt - now) / 1000), 1);
      }
    }
    if (retryAfterSeconds > 0) return { allowed: false, retryAfterSeconds };

    for (const { window, state } of states) {
      state.count += 1;
      this.windows.set(window.key, state);
    }
    return { allowed: true };
  }

  private sweep(now: number): void {
    for (const [key, state] of this.windows) {
      if (state.resetAt <= now) this.windows.delete(key);
    }
  }
}
