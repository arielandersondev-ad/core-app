"use client";

import { interventions } from "@/features/odontogram/classification";
import { ClassificationFields } from "../procedure-classification";
import type { ProcedureClassification, ServiceOption } from "../../types/clinical-encounter";

import { useCallback, useMemo, useState } from "react";
import {
  Button,
  Combobox,
  Icons,
  Input,
  ResponsiveModal,
  Select,
} from "@/shared/components/ui";
import { ClinicalEncounterTargetBadge } from "@/features/clinical-encounter/components/clinical-encounter-target-badge";
import type {
  ClinicalEncounterProcedureDraft,
  ClinicalEncounterTargetType,
  TreatmentProcedureOption,
} from "@/features/clinical-encounter/types/clinical-encounter";
import {
  ProcedureValidationError,
  targetOptions,
  toProcedureDrafts,
} from "@/features/clinical-encounter/utils/procedures";

export interface ProcedureModalProps {
  open: boolean;
  services?: ServiceOption[];
  onClose: () => void;
  onConfirm: (procedures: ClinicalEncounterProcedureDraft[]) => void;
  treatmentProcedures: TreatmentProcedureOption[];
  defaultTreatmentId?: string;
  submitting?: boolean;
  /** Muestra el precio nominal (el plan incluye pagos). */
  showPrice?: boolean;
  /** Moneda de los precios ya registrados en la atención; una atención usa una sola. */
  defaultCurrency?: string;
}

interface ProcedurePreview {
  drafts: ClinicalEncounterProcedureDraft[];
  error: string | null;
}

export function ProcedureModal({
  open,
  services,
  onClose,
  onConfirm,
  treatmentProcedures,
  defaultTreatmentId,
  submitting = false,
  showPrice = false,
  defaultCurrency,
}: ProcedureModalProps) {
  const [classification, setClassification] = useState<ProcedureClassification>({});
  const [targetType, setTargetType] = useState<ClinicalEncounterTargetType>("TOOTH");
  const [toothNumber, setToothNumber] = useState("");
  const [targetDescription, setTargetDescription] = useState("");
  const [description, setDescription] = useState("");
  const [treatmentProcedureId, setTreatmentProcedureId] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState(defaultCurrency ?? "BOB");

  const resetForm = useCallback(() => {
    setClassification({});
    setTargetType("TOOTH");
    setToothNumber("");
    setTargetDescription("");
    setDescription("");
    setTreatmentProcedureId("");
    setPrice("");
  }, []);

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const available = defaultTreatmentId
    ? treatmentProcedures.filter((item) => item.treatmentId === defaultTreatmentId)
    : treatmentProcedures.filter((item) => !item.plannedTarget);
  const planned = available.find((item) => item.id === treatmentProcedureId)?.plannedTarget;

  function selectStep(id: string) {
    const step = available.find((item) => item.id === id)?.plannedTarget;
    if (planned || step) resetForm();
    setTreatmentProcedureId(id);
    if (!step) return;
    setTargetType(step.targetType);
    setToothNumber(step.toothNumber ?? "");
    setTargetDescription(step.targetDescription ?? "");
    setDescription(step.description);
    const service = services?.find((item) => item.id === step.serviceId);
    if (step.targetType === "TOOTH" && service) {
      const suggested = service.defaultIntervention;
      setClassification({
        serviceId: service.id,
        intervention: suggested && Object.hasOwn(interventions, suggested) ? suggested : undefined,
      });
    }
  }

  const options = [
    { value: "", label: "Sin vincular a un plan" },
    ...available.map((item) => ({ value: item.id, label: item.label })),
  ];

  const preview = useMemo<ProcedurePreview>(() => {
    try {
      return {
        drafts: toProcedureDrafts({
          ...classification,
          targetType,
          toothNumber,
          targetDescription,
          description,
          treatmentProcedureId,
          ...(showPrice ? { price, currency } : {}),
        }),
        error: null,
      };
    } catch (error) {
      return {
        drafts: [],
        error:
          error instanceof ProcedureValidationError
            ? error.message
            : "Revisa los datos del procedimiento.",
      };
    }
  }, [classification, targetType, toothNumber, targetDescription, description, treatmentProcedureId, showPrice, price, currency]);

  const handleConfirm = () => {
    if (preview.error) return;
    onConfirm(preview.drafts);
    resetForm();
  };

  return (
    <ResponsiveModal
      open={open}
      onClose={handleClose}
      title="Registrar procedimiento"
      description="Objetivo, descripción y vínculo opcional al plan de tratamiento."
      eyebrow="Acción realizada"
      icon={Icons.tooth}
      maxWidth="max-w-xl"
      footer={
        <>
          <Button variant="outline" onClick={handleClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            leftIcon={Icons.tooth}
            onClick={handleConfirm}
            disabled={submitting || Boolean(preview.error)}
            loading={submitting}
          >
            Agregar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Combobox
          id="ce-proc-link"
          label="Vínculo al plan (opcional)"
          options={options}
          value={treatmentProcedureId}
          onChange={selectStep}
          searchPlaceholder="Buscar procedimiento del plan…"
          selectSize="md"
          helperText={planned
            ? "Confirma lo realizado y las superficies antes de agregar el procedimiento."
            : defaultTreatmentId ? "Selecciona un paso pendiente para cargar su objetivo."
              : "Para usar pasos cotizados, vincula la atención al tratamiento."}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            id="ce-proc-target"
            disabled={!!planned}
            label="Objetivo"
            value={targetType}
            onChange={(event) => {
              const next = targetOptions.find((option) => option.value === event.target.value)?.value;
              if (!next) return;
              setClassification({});
              setTargetType(next);
              if (next !== "TOOTH") setToothNumber("");
              if (next === "TOOTH") setTargetDescription("");
            }}
            options={targetOptions}
          />
          {targetType === "TOOTH" ? (
            <Input
              id="ce-proc-tooth"
              readOnly={!!planned}
              label="Pieza FDI"
              placeholder="Ej. 16 o 16, 17"
              inputMode="numeric"
              enterKeyHint="done"
              value={toothNumber}
              onChange={(event) => {
                setClassification((current) => ({ ...current, surfaces: [] }));
                setToothNumber(event.target.value);
              }}
              hint={planned ? "Pieza del plan clínico" : "Varias piezas separadas por coma o espacio generan una fila por pieza."}
            />
          ) : (
            <Input
              id="ce-proc-target-desc"
              readOnly={!!planned}
              label="Descripción del objetivo"
              placeholder="Ej. Cuadrante superior derecho"
              value={targetDescription}
              onChange={(event) => setTargetDescription(event.target.value)}
            />
          )}
        </div>
        {targetType === "TOOTH" && (
          <ClassificationFields
            toothNumber={toothNumber}
            services={planned ? services?.filter((item) => item.id === planned.serviceId) : services}
            value={classification}
            onChange={setClassification}
          />
        )}
        <Input
          id="ce-proc-description"
          label="Descripción del procedimiento"
          placeholder="Ej. Obturación con resina compuesta"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
        {showPrice && (
          <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
            <Input
              id="ce-proc-price"
              label="Precio (opcional)"
              placeholder="Ej. 150"
              inputMode="decimal"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              hint="Por fila. Solo propone el cobro al finalizar; no mueve el saldo."
            />
            <Input
              id="ce-proc-currency"
              label="Moneda"
              maxLength={3}
              value={currency}
              onChange={(event) => setCurrency(event.target.value.toUpperCase())}
              disabled={Boolean(defaultCurrency)}
            />
          </div>
        )}
        <div className="rounded-lg border border-dashed border-border bg-surface-subtle px-3.5 py-3">
          <p className="mb-2 font-mono text-[10px] uppercase tracking-widest text-muted">
            Vista previa · {preview.drafts.length} fila(s)
          </p>
          {preview.error ? (
            <p role="alert" aria-live="polite" className="text-xs text-danger">
              {preview.error}
            </p>
          ) : (
            <ul className="space-y-1.5">
              {preview.drafts.map((row, index) => (
                <li
                  key={`preview-${index}-${row.targetType}-${row.toothNumber ?? row.targetDescription ?? ""}`}
                  className="flex items-center gap-2 text-xs text-foreground"
                >
                  <ClinicalEncounterTargetBadge
                    targetType={row.targetType}
                    toothNumber={row.toothNumber}
                  />
                  <span className="truncate">{row.description}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ResponsiveModal>
  );
}
