import { EmptyState } from '@app/ui';

interface Props {
  message: string;
}

export function DataTableEmpty({ message }: Props) {
  return <EmptyState message={message} description="Intenta cambiar los filtros." />;
}
