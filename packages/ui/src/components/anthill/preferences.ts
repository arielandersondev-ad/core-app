import { useSyncExternalStore } from "react";

export const intensities = {
  classic: "Sin dibujo",
  soft: "Suave",
  normal: "Normal",
  strong: "Intenso",
};

type Preference = { intensity: keyof typeof intensities; motion: boolean };
const key = "crowant.anthill";
const defaults: Preference = { intensity: "normal", motion: true };
let fallback: string | null = null;

export function parsePreference(value: string | null): Preference {
  if (!value) return defaults;
  try {
    const data = JSON.parse(value);
    return {
      intensity:
        typeof data?.intensity === "string" && Object.hasOwn(intensities, data.intensity)
          ? data.intensity
          : defaults.intensity,
      motion: typeof data?.motion === "boolean" ? data.motion : defaults.motion,
    };
  } catch {
    return defaults;
  }
}

function read() {
  try {
    return fallback ?? localStorage.getItem(key);
  } catch {
    return fallback;
  }
}

function subscribe(notify: () => void) {
  window.addEventListener(key, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(key, notify);
    window.removeEventListener("storage", notify);
  };
}

function update(change: Partial<Preference>) {
  const value = JSON.stringify({ ...parsePreference(read()), ...change });
  try {
    localStorage.setItem(key, value);
    fallback = null;
  } catch {
    fallback = value;
  }
  window.dispatchEvent(new Event(key));
}

export function useAnthillPreference() {
  const value = useSyncExternalStore(subscribe, read, () => null);
  return { ...parsePreference(value), update };
}

const reduced = "(prefers-reduced-motion: reduce)";
const portrait = "(orientation: portrait)";
const hidden = "print, (forced-colors: active), (prefers-reduced-transparency: reduce)";

function subscribeDisplay(notify: () => void) {
  const queries = [reduced, portrait, hidden].map((query) => matchMedia(query));
  queries.forEach((query) => query.addEventListener("change", notify));
  document.addEventListener("visibilitychange", notify);
  return () => {
    queries.forEach((query) => query.removeEventListener("change", notify));
    document.removeEventListener("visibilitychange", notify);
  };
}

function display() {
  if (matchMedia(reduced).matches) return "reduced";
  if (document.hidden || matchMedia(hidden).matches) return "hidden";
  return matchMedia(portrait).matches ? "portrait" : "landscape";
}

export function useDisplay() {
  return useSyncExternalStore(subscribeDisplay, display, () => "hidden");
}
