'use client';
import { Icon } from '@app/ui/icons';
import { isValidElement, useState, type ReactNode } from 'react';
import Image from 'next/image';

import type { DynamicTableProps, ColumnConfig } from './types';

import { DataTableAvatar } from './components/data-table-avatar';
import { DataTableStatus } from './components/data-table-status';
import { DataTableEmpty } from './components/data-table-empty';
import { DataTablePagination } from './components/data-table-pagination';
import { DataTableToolbar } from './components/data-table-toolbar';
import { DataTableActions } from './components/data-table-actions';

import { useTableFilter } from './hooks/use-table-filter';
import { useTableSort } from './hooks/use-table-sort';
import { useTablePagination } from './hooks/use-table-pagination';

import { getNestedValue } from './utils/get-nested-value';
import { formatDate } from './utils/format-date';
import { getDensityClass } from './utils/get-density-class';

// Lo que React puede pintar tal cual; el resto se muestra como texto.
function toCellContent(value: unknown): ReactNode {
  if (value === null || value === undefined) return '-';
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    isValidElement(value)
  ) {
    return value;
  }
  return String(value);
}

export function DynamicTable<
  T extends object
>({
  data,
  columns,
  actions = [],

  pageSize = 10,

  density = 'normal',

  actionsMode = 'dropdown',

  stickyHeader = true,

  showToolbar = true,
  toolbarFilters,
  filterKey,
  filterCount = 0,
  onClearFilters,

  showPagination = true,

  showResultCount = true,

  emptyMessage = 'No se encontraron registros',

  onRowClick,

  className = '',
}: DynamicTableProps<T>) {
  const [visibleColumns, setVisibleColumns] = useState<string[]>(
    columns.filter((c) => c.defaultVisible !== false).map((c) => c.key as string)
  );

  const displayedColumns = columns.filter(
    column => visibleColumns.includes(String(column.key))
  );
  
  const [searchTerm, setSearchTerm] =
    useState('');

  const [currentPage, setCurrentPage] =
    useState(1);

  const [sortConfig, setSortConfig] =
    useState<{
      key: string;
      direction: 'asc' | 'desc';
    } | null>(null);

  const filteredData =
    useTableFilter(
      data,
      columns,
      searchTerm
    );

  const sortedData = useTableSort(
    filteredData,
    columns,
    sortConfig
  );

  const totalPages = Math.ceil(sortedData.length / pageSize);
  const [previousFilter, setPreviousFilter] = useState(filterKey);
  const page = Math.min(currentPage, Math.max(1, totalPages));
  if (previousFilter !== filterKey) {
    setPreviousFilter(filterKey);
    setCurrentPage(1);
  } else if (page !== currentPage) {
    setCurrentPage(page);
  }
  const pageData = useTablePagination(sortedData, page, pageSize);
  const paginatedData = showPagination ? pageData : sortedData;

  const activeCount = filterCount + Number(Boolean(searchTerm.trim()));
  function clearFilters() {
    setSearchTerm('');
    setCurrentPage(1);
    onClearFilters?.();
  }
  const empty = <DataTableEmpty message={emptyMessage} onClear={activeCount ? clearFilters : undefined} />;

  const densityClass =
    getDensityClass(density);

  const handleSort = (
    key: string
  ) => {
    setCurrentPage(1);
    setSortConfig((current) => {
      if (current?.key === key) {
        return {
          key,
          direction:
            current.direction === 'asc'
              ? 'desc'
              : 'asc',
        };
      }

      return {
        key,
        direction: 'asc',
      };
    });
  };

  const renderCell = (
    column: ColumnConfig<T>,
    row: T
  ) => {
    const value = getNestedValue(
      row,
      column.key as string
    );

    if (column.render) {
      return column.render(
        value,
        row
      );
    }

    switch (column.type) {
      case 'avatar':
        return (
          <DataTableAvatar
            value={String(value ?? '')}
          />
        );

      case 'date':
        return formatDate(value);

      case 'status': {
        const status =
          column.statusOptions?.find(
            (s) =>
              s.value ===
              String(value)
          );

        return (
          <DataTableStatus
            label={
              status?.label ??
              String(value)
            }
            color={
              status?.color ??
              'neutral'
            }
          />
        );
      }

      case 'number':
        return typeof value ===
          'number'
          ? value.toLocaleString(
              'es-ES'
            )
          : toCellContent(value);

      case 'image':
        return typeof value === 'string' && value ? (
          // unoptimized: la URL puede venir de cualquier origen (incluidas URLs
          // firmadas) y se usa tal cual, sin el optimizador ni remotePatterns.
          <Image
            src={value}
            alt=""
            width={40}
            height={40}
            unoptimized
            className="
              h-10
              w-10
              rounded-md
              object-cover
            "
          />
        ) : (
          '-'
        );

      default:
        return toCellContent(value);
    }
  };

  return (
    <div
      className={`
        overflow-hidden
        ui-surface
        ${className}
      `}
    >
      {showToolbar && (
        <DataTableToolbar
          filters={toolbarFilters}
          activeCount={activeCount}
          onClear={clearFilters}
          sort={sortConfig}
          onSort={(value) => { setCurrentPage(1); setSortConfig(value); }}
          searchTerm={searchTerm}
          onSearch={(value) => {
            setSearchTerm(value);
            setCurrentPage(1);
          }}
          columns={columns.map((c) => ({
            key: String(c.key),
            label: c.label,
            sortable: c.sortable !== false,
          }))}
          visibleColumns={visibleColumns}
          onToggleColumn={(key) => {
            if (sortConfig?.key === key) setSortConfig(null);
            setVisibleColumns((prev) =>
              prev.includes(key)
                ? prev.filter((c) => c !== key)
                : [...prev, key]
            );
          }}
        />
      )}

      {/* Vista Móvil: Tarjetas (< 768px / md) */}
      <div className="block md:hidden divide-y divide-border">
        {paginatedData.length === 0 ? (
          <div className="p-4">
            {empty}
          </div>
        ) : (
          paginatedData.map((row, rowIndex) => (
            <article
              key={rowIndex}
              onClick={() => onRowClick?.(row)}
              className={`p-4 transition-colors hover:bg-background/60 ${
                onRowClick ? 'cursor-pointer' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-3 mb-2">
                {displayedColumns.length > 0 && (
                  <div className="min-w-0 wrap-anywhere font-medium text-sm text-foreground">
                    {renderCell(displayedColumns[0], row)}
                  </div>
                )}
                {actions.length > 0 && (
                  <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
                    <DataTableActions
                      row={row}
                      actions={actions}
                      mode={actionsMode}
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 wrap-anywhere text-xs pt-1">
                {displayedColumns.slice(1).map((column) => (
                  <div key={String(column.key)}>
                    <span className="ui-caption block mb-0.5">
                      {column.label}
                    </span>
                    <div className="text-foreground">
                      {renderCell(column, row)}
                    </div>
                  </div>
                ))}
              </div>
            </article>
          ))
        )}
      </div>

      {/* Vista Desktop: Tabla tradicional (>= 768px / md) */}
      <div className="hidden md:block overflow-auto">
        <table className="w-full">
          <thead
            className={`
              bg-[var(--soft-fill)]
              ${
                stickyHeader
                  ? 'sticky top-0 z-10'
                  : ''
              }
            `}
          >
            <tr>
              {displayedColumns.map((column) => {
                const key = String(column.key);
                const direction = sortConfig?.key === key ? sortConfig.direction : null;
                return (
                  <th
                    key={key}
                    scope="col"
                    aria-sort={direction === 'asc' ? 'ascending' : direction === 'desc' ? 'descending' : undefined}
                    className="ui-caption px-4 py-2 text-left"
                  >
                    {column.sortable === false ? column.label : (
                      <button
                        type="button"
                        onClick={() => handleSort(key)}
                        className={`flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg hover:text-foreground ${column.type === 'number' ? 'justify-end' : ''}`}
                      >
                        {column.label}
                        {direction && <span className={direction === 'asc' ? '-rotate-90' : 'rotate-90'}><Icon name="forward" size={14} /></span>}
                      </button>
                    )}
                  </th>
                );
              })}
              {actions.length > 0 && (
                <th scope="col" className="w-16 px-4 py-3"><span className="sr-only">Acciones</span></th>
              )}
            </tr>
          </thead>

          <tbody>
            {paginatedData.length ===
            0 ? (
              <tr>
                <td
                  colSpan={
                    displayedColumns.length +
                    (actions.length >
                    0
                      ? 1
                      : 0)
                  }
                >
                  {empty}
                </td>
              </tr>
            ) : (
              paginatedData.map(
                (
                  row,
                  rowIndex
                ) => (
                  <tr
                    key={rowIndex}
                    onClick={() =>
                      onRowClick?.(
                        row
                      )
                    }
                    className={`
                      border-t
                      border-border
                      transition-colors
                      hover:bg-background
                      ${
                        onRowClick
                          ? 'cursor-pointer'
                          : ''
                      }
                    `}
                  >
                    {displayedColumns.map(
                      (
                        column
                      ) => (
                        <td
                          key={String(
                            column.key
                          )}
                          className={`
                            px-4
                            ${column.type === 'number' ? 'text-right tabular-nums' : ''}
                            ${densityClass}
                            text-sm
                          `}
                        >
                          {renderCell(
                            column,
                            row
                          )}
                        </td>
                      )
                    )}

                    {actions.length >
                      0 && (
                      <td className="px-4">
                        <DataTableActions
                          row={row}
                          actions={
                            actions
                          }
                          mode={
                            actionsMode
                          }
                        />
                      </td>
                    )}
                  </tr>
                )
              )
            )}
          </tbody>
        </table>
      </div>

      {(showPagination ||
        showResultCount) && (
        <div
          className="
            flex flex-wrap gap-3
            items-center
            justify-between
            border-t border-border
            px-4
            py-3
          "
        >
          {showResultCount && (
            <span role="status"
              className="
                text-sm
                text-muted-foreground
              "
            >
              {
                sortedData.length
              }{' '}
              {sortedData.length === 1 ? "resultado" : "resultados"}
            </span>
          )}

          {showPagination &&
            totalPages > 1 && (
              <DataTablePagination
                currentPage={page}
                totalPages={
                  totalPages
                }
                onChange={
                  setCurrentPage
                }
              />
            )}
        </div>
      )}
    </div>
  );
}