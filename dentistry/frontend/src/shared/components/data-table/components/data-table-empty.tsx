import { Button, EmptyState } from '@app/ui';

export function DataTableEmpty({ message, onClear }: { message: string; onClear?: () => void }) {
  return <EmptyState message={message} illustration={onClear ? "search" : "folder"}
    description={onClear ? "Prueba otra búsqueda o quita los filtros." : undefined}
    action={onClear && <Button variant="outline" onClick={onClear}>Limpiar filtros</Button>} />;
}
