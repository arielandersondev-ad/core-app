'use client';
import { useMemo } from 'react';
import type { ColumnConfig } from '../types';
import { getNestedValue } from '../utils/get-nested-value';

export function useTableFilter<T>(
  data: T[],
  columns: ColumnConfig<T>[],
  searchTerm: string
) {
  return useMemo(() => {
    if (!searchTerm) return data;

    return data.filter((row) => {
      return columns.some((column) => {
        if (column.searchable === false)
          return false;

        const value = getNestedValue(
          row,
          column.key as string
        );

        return String(value ?? '')
          .toLowerCase()
          .includes(searchTerm.toLowerCase());
      });
    });
  }, [data, columns, searchTerm]);
}