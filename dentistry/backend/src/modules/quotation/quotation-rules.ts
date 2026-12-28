import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import type { DraftDto } from './quotation.dto.js';

type Service = {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  currency: string | null;
  basePriceMinor: number | null;
};

export function priceDraft(
  dto: DraftDto,
  services: Service[],
  canOverride: boolean,
) {
  const catalog = new Map(services.map((service) => [service.id, service]));
  let totalMinor = 0;
  const items = dto.items.map((line, position) => {
    const service = catalog.get(line.serviceId);
    if (
      !service ||
      service.basePriceMinor === null ||
      service.currency !== dto.currency ||
      service.basePriceMinor !== line.basePriceMinor
    ) {
      throw new ConflictException(
        'El catálogo cambió. Revisa los servicios, la moneda y sus precios.',
      );
    }
    if (!canOverride && line.unitPriceMinor !== service.basePriceMinor) {
      throw new ForbiddenException(
        'Necesitas permiso para cambiar el precio cotizado.',
      );
    }
    totalMinor += line.quantity * line.unitPriceMinor;
    if (!Number.isSafeInteger(totalMinor) || totalMinor > 2147483647)
      throw new BadRequestException('El total excede el importe permitido.');
    return {
      serviceId: service.id,
      serviceName: service.name,
      serviceCode: service.code,
      description: service.description,
      basePriceMinor: service.basePriceMinor,
      unitPriceMinor: line.unitPriceMinor,
      quantity: line.quantity,
      position,
    };
  });
  return { items, totalMinor };
}

export type Destination = 'ISSUED' | 'REJECTED' | 'CANCELED';
export function assertTransition(status: string, destination: Destination) {
  const allowed =
    status === 'DRAFT'
      ? destination !== 'REJECTED'
      : status === 'ISSUED' && destination !== 'ISSUED';
  if (!allowed)
    throw new ConflictException('La cotización ya no admite esta operación.');
}
