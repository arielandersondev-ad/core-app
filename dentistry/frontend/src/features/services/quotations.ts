import { requestJson } from "@/infrastructure/http/request-json";

export const statuses = {
  DRAFT: "Borrador",
  ISSUED: "Emitida",
  CONVERTED: "Convertida",
  CANCELED: "Anulada",
  REJECTED: "Rechazada",
};
export type Summary = {
  id: string;
  title: string;
  number: number | null;
  status: keyof typeof statuses;
  patientName: string | null;
  currency: string;
  totalMinor: number;
  createdAt: string;
  issuedAt: string | null;
  validUntilDate: string | null;
  rowVersion: number;
};
export type Quotation = Summary & {
  patientId: string | null;
  notes: string | null;
  items: {
    id: string;
    serviceId: string;
    serviceName: string;
    quantity: number;
    basePriceMinor: number;
    unitPriceMinor: number;
  }[];
};
export const quoteKey = ["quotations"] as const;
export const listQuotes = () => requestJson<Summary[]>("/api/dentistry/quotations");
export const getQuotation = (id: string) =>
  requestJson<Quotation>("/api/dentistry/quotations/" + encodeURIComponent(id));
export function quoteNumber(number: number | null) {
  return number === null ? "Sin emitir" : "COT-" + String(number).padStart(6, "0");
}
