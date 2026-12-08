"use client";

import { useCallback, useSyncExternalStore } from "react";
import { DEFAULT_HOUR_RANGE, type HourRange, normalizeHourRange } from "./agenda-layout";

/** Preferencias de la agenda por usuario, en localStorage del navegador. */
export const hourRangeStorageKey = (userId: string) => `dentistry.agenda.hourRange.${userId}`;
export const practitionerStorageKey = (userId: string) => `dentistry.agenda.practitioner.${userId}`;

export function parseHourRange(raw: string | null): HourRange {
  if (!raw) return DEFAULT_HOUR_RANGE;
  try {
    return normalizeHourRange(JSON.parse(raw));
  } catch {
    return DEFAULT_HOUR_RANGE;
  }
}

/** El profesional recordado solo vale si sigue en la lista; si no, "Todos" (null). */
export function validPractitionerChoice(stored: string | null, knownIds: readonly string[]): string | null {
  return stored && knownIds.includes(stored) ? stored : null;
}

/**
 * Profesional filtrado: el de la URL (`?practitioner=`) manda mientras siga en
 * la lista; si no, el recordado. Con la lista aún cargando se conserva el pedido.
 */
export function resolvePractitionerChoice(
  requested: string | null,
  stored: string | null,
  knownIds: readonly string[] | undefined,
): string | null {
  if (!knownIds) return requested ?? stored;
  return validPractitionerChoice(requested, knownIds) ?? validPractitionerChoice(stored, knownIds);
}

const CHANGE_EVENT = "dentistry:agenda-preferences";

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Sin almacenamiento (modo privado, cuota): la preferencia dura solo mientras se muestre.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(listener: () => void) {
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

/** Valor crudo guardado bajo `key`; null en el servidor y mientras no haya nada guardado. */
export function useStoredValue(key: string): [string | null, (value: string | null) => void] {
  const value = useSyncExternalStore(subscribe, () => readStorage(key), () => null);
  const set = useCallback((next: string | null) => writeStorage(key, next), [key]);
  return [value, set];
}
