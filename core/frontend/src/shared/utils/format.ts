export function formatDate(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? '-'
    : d.toLocaleDateString('es-BO', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
}

export function timeAgo(iso?: string | null): string {
  if (!iso) return 'N/A';
  const time = new Date(iso).getTime();
  if (isNaN(time)) return 'N/A';
  const diff = Date.now() - time;
  const hours = Math.floor(diff / 3600000);
  if (hours < 1) return 'hace menos de 1h';
  if (hours < 24) return `hace ${hours}h`;
  const days = Math.floor(hours / 24);
  return `hace ${days}d`;
}

/**
 * Valor para `<input type="datetime-local">` en la hora local del navegador
 * (`YYYY-MM-DDTHH:mm`). `toISOString()` daría la hora UTC, y el campo la
 * interpretaría como local: en UTC−4 la vigencia quedaría 4 h en el futuro.
 */
export function toDateTimeLocalInput(value: Date | string = new Date()): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
