"use client";

import { Icon } from "../ui/Symbols";
import { intensities, useAnthillPreference, useDisplay } from "./preferences";

export function AnthillSettings() {
  const { intensity, motion, update } = useAnthillPreference();
  const reduced = useDisplay() === "reduced";
  return (
    <fieldset className="anthill-settings">
      <legend><Icon name="ant" /> Fondo de hormiguero</legend>
      <label>
        Intensidad
        <select
          value={intensity}
          onChange={(event) => update({ intensity: event.target.value as keyof typeof intensities })}
        >
          {Object.entries(intensities).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Animar hormigas
        <input
          type="checkbox"
          checked={motion && !reduced && intensity !== "classic"}
          disabled={reduced || intensity === "classic"}
          onChange={(event) => update({ motion: event.target.checked })}
        />
      </label>
      {reduced && <small>El sistema tiene activado el movimiento reducido.</small>}
    </fieldset>
  );
}
