import { minorToInputValue } from "@/features/billing/utils/money";
import type { DentalService } from "@/features/services/api";
import type { Line } from "@/features/services/quotation-editor";
import type { Summary } from "@/features/services/quotations";
import type { CommandSlots } from "../types/command";
import { normalizeForMatch } from "./command-matching";

function words(text: string) {
  return normalizeForMatch(text)
    .split(" ")
    .filter((word) => word && !["de", "con", "una", "un", "la", "el"].includes(word));
}

export function matchingServices(services: DentalService[], query: string) {
  const key = normalizeForMatch(query);
  if (!key) return services;
  const exact = services.filter(
    (s) => normalizeForMatch(s.name) === key || normalizeForMatch(s.code ?? "") === key,
  );
  if (exact.length) return exact;
  const terms = words(query);
  if (!terms.length) return [];
  return services.filter((s) => {
    const tokens = words(s.name);
    return terms.every((term) =>
      tokens.some(
        (token) =>
          token === term ||
          token + "s" === term ||
          token + "es" === term ||
          (term.length >= 4 && token.startsWith(term)),
      ),
    );
  });
}

export function quoteLines(items: NonNullable<CommandSlots["items"]>, selected: (DentalService | undefined)[]) {
  const lines: Line[] = [];
  for (const [index, item] of items.entries()) {
    const service = selected[index];
    if (!service?.isActive || service.basePriceMinor == null || !service.currency)
      return { error: "Selecciona un servicio activo con precio para cada concepto." };
    if (lines.length && service.currency !== lines[0].currency)
      return { error: "Todos los servicios deben tener la misma moneda." };
    const previous = lines.find((line) => line.serviceId === service.id);
    const quantity = Number(previous?.quantity ?? 0) + item.quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999)
      return { error: "La cantidad de cada servicio debe estar entre 1 y 9999." };
    if (previous) previous.quantity = String(quantity);
    else
      lines.push({
        serviceId: service.id,
        serviceName: service.name,
        quantity: String(quantity),
        price: minorToInputValue(service.basePriceMinor),
        basePriceMinor: service.basePriceMinor,
        currency: service.currency,
      });
  }
  return { lines };
}

export function matchingQuotes(quotes: Summary[], slots: CommandSlots) {
  const name = normalizeForMatch(String(slots.patientName ?? ""));
  return quotes.filter(
    (quote) =>
      (slots.quoteNumber == null || quote.number === slots.quoteNumber) &&
      (!name || normalizeForMatch(quote.patientName ?? "").includes(name)),
  );
}
