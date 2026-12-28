'use client';

import { Icon, IconButton } from "@app/ui/icons";
import { useEffect, useRef, useState } from 'react';

import type { ActionButton, ActionsMode } from '../types';

interface Props<T> {
  row: T;
  actions: ActionButton<T>[];
  mode?: ActionsMode;
}

export function DataTableActions<T>({
  row,
  actions,
  mode = 'buttons',
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        ref.current &&
        !ref.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    document.addEventListener(
      'mousedown',
      handleClickOutside
    );

    return () =>
      document.removeEventListener(
        'mousedown',
        handleClickOutside
      );
  }, [open]);

  const visibleActions = actions.filter(
    (action) => (action.show ? action.show(row) : true)
  );

  if (mode === 'buttons') {
    return (
      <div className="flex flex-wrap gap-2">
        {visibleActions.map((action, index) => action.compact ? (
          <IconButton key={index} name={action.compact.name} label={action.compact.label(row)}
            onClick={(event) => { event.stopPropagation(); action.onClick(row); }} />
        ) : (
          <button type="button"
            key={index}
            onClick={(e) => {
              e.stopPropagation();
              action.onClick(row);
            }}
            className="ui-button ui-button--outline min-h-9 border border-border px-3 py-1 text-xs hover:bg-background transition-colors"
          >
            {action.icon}
            {action.label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div
      ref={ref}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={event => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          setOpen(false);
          ref.current?.querySelector("button")?.focus();
        }
      }}
      className="relative"
    >
      <button
        type="button" aria-label="Más opciones" aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
        className="
          h-11
          w-11
          rounded-lg
          hover:bg-background
          flex
          items-center
          justify-center
          transition-colors
        "
      >
        <Icon name="more" />
      </button>

      {open && (
        <div
          className="
            absolute
            right-0
            z-50
            mt-2
            min-w-[180px]
            rounded-xl
            border
            border-border
            bg-surface-elevated
            shadow-lg
            overflow-hidden
          "
        >
          {visibleActions.map((action, index) => (
            <button type="button"
              key={index}
              onClick={(e) => {
                e.stopPropagation();
                action.onClick(row);
                setOpen(false);
              }}
              className="
                flex
                w-full
                items-center
                gap-2
                px-4
                py-2
                text-left
                text-sm
                hover:bg-background
              "
            >
              {action.icon}
              {action.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}