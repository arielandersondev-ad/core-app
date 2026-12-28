"use client";

import { useEffect, useState } from "react";
import { Button } from "./Button";
import { Input } from "./Input";
import { Modal } from "./Modal";
import { Icon } from "./Symbols";

interface Props {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  reasonLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  error?: string | null;
  onConfirm: (reason?: string) => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  title, description, confirmLabel, cancelLabel = "Volver", reasonLabel,
  destructive = true, busy, error, onConfirm, onCancel,
}: Props) {
  const [reason, setReason] = useState("");
  return (
    <Modal open title={title} maxWidth="max-w-md" showCloseButton={false}
      icon={<Icon name={destructive ? "warning" : "receipt"} />}
      onClose={() => { if (!busy) onCancel(); }}>
      <form className="space-y-5 text-sm text-[var(--foreground)]" onSubmit={(event) => {
        event.preventDefault();
        if (!busy && (!reasonLabel || reason.trim())) onConfirm(reason.trim() || undefined);
      }}>
        <p>{description}</p>
        {reasonLabel && <Input label={reasonLabel} required value={reason} disabled={busy}
          onChange={(event) => setReason(event.target.value)}
          error={reason && !reason.trim() ? "Escribe un motivo." : undefined} />}
        {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{cancelLabel}</Button>
          <Button type="submit" variant={destructive ? "danger" : "primary"} loading={busy}
            disabled={busy || (!!reasonLabel && !reason.trim())}>{confirmLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}

export function useDiscardChanges(dirty: boolean, busy: boolean, close: () => void) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  return {
    requestClose() {
      if (busy) return;
      if (dirty) setAsking(true);
      else close();
    },
    confirmation: asking && (
      <ConfirmDialog title="¿Descartar cambios?" description="Si sales ahora, perderás los cambios sin guardar."
        cancelLabel="Seguir editando" confirmLabel="Descartar cambios" busy={busy}
        onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); close(); }} />
    ),
  };
}
