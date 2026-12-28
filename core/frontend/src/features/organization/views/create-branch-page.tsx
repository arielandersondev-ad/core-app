'use client';

import { Skeleton } from "@app/ui/skeleton";
import { useParams, useRouter } from 'next/navigation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Input, Select, Button, Card, SectionHeader } from '@/shared/components/ui';
import { useCreateBranch, useOrganization } from '../hooks/use-organizations';
import {
  createBranchSchema,
  toCreateBranchPayload,
  type CreateBranchFormValues,
} from '../schemas/create-branch.schema';
import {
  COUNTRY_OPTIONS,
  DEFAULT_TIMEZONE_BY_COUNTRY,
  TIMEZONE_OPTIONS,
} from '../data/location-options';
import { createBranchErrorMessage } from '../utils/create-branch-error';
import { apiErrorMessage } from '@/infrastructure/http/api-error';

const EMPTY_VALUES: CreateBranchFormValues = {
  name: '',
  code: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  postalCode: '',
  country: 'BO',
  timezone: DEFAULT_TIMEZONE_BY_COUNTRY.BO,
  phone: '',
  email: '',
  latitude: '',
  longitude: '',
};

/** Alta real de una sucursal (HAG-128): al crearla abre su detalle. */
export default function CreateBranch() {
  const params = useParams<{ id: string }>();
  const orgId = params.id;
  const { data: org, isLoading: loadingOrgs, error: orgError } = useOrganization(orgId);

  if (loadingOrgs) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <Skeleton layout="form" message="Cargando organización..." />
      </div>
    );
  }

  if (orgError) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <p className="text-muted-foreground">{apiErrorMessage(orgError, 'No se pudo cargar la organización.')}</p>
      </div>
    );
  }

  if (!org) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <p className="text-muted-foreground">Organización no encontrada</p>
      </div>
    );
  }

  // El formulario se monta con la organización ya cargada para partir de su país.
  return <CreateBranchForm organizationId={org.id} organizationName={org.name} country={org.country} />;
}

function CreateBranchForm({
  organizationId,
  organizationName,
  country,
}: {
  organizationId: string;
  organizationName: string;
  country: string;
}) {
  const router = useRouter();
  const createBranch = useCreateBranch();
  const initialCountry = COUNTRY_OPTIONS.some((option) => option.value === country) ? country : EMPTY_VALUES.country;

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CreateBranchFormValues>({
    resolver: zodResolver(createBranchSchema),
    defaultValues: {
      ...EMPTY_VALUES,
      country: initialCountry,
      timezone: DEFAULT_TIMEZONE_BY_COUNTRY[initialCountry] ?? EMPTY_VALUES.timezone,
    },
  });

  const submitting = isSubmitting || createBranch.isPending;
  const submitError = createBranch.error ? createBranchErrorMessage(createBranch.error) : null;

  async function onSubmit(values: CreateBranchFormValues) {
    try {
      const branch = await createBranch.mutateAsync(toCreateBranchPayload(organizationId, values));
      router.push(`/organizations/${organizationId}/branches/${branch.id}`);
    } catch {
      // El error queda en la mutación y se muestra abajo.
    }
  }

  const countryField = register('country');

  return (
    <form
      noValidate
      onSubmit={handleSubmit(onSubmit)}
      className="flex flex-col h-full overflow-y-auto p-4 md:p-8 max-w-2xl mx-auto w-full gap-5"
    >
      <p className="text-sm text-muted-foreground">
        Nueva sucursal para <strong className="text-foreground">{organizationName}</strong>.
      </p>

      <SectionHeader>Identificación</SectionHeader>
      <Card className="p-4 flex flex-col gap-4">
        <Input
          id="branch-name"
          label="Nombre de la sucursal"
          placeholder="Ej. Sede Miraflores"
          error={errors.name?.message}
          {...register('name')}
        />
        <Input
          id="branch-code"
          label="Código (opcional)"
          placeholder="Ej. MIRAFLORES"
          hint="Único dentro de la organización; se guarda en mayúsculas."
          error={errors.code?.message}
          {...register('code')}
        />
      </Card>

      <SectionHeader>Ubicación física</SectionHeader>
      <Card className="p-4 flex flex-col gap-4">
        <Input
          id="branch-address-1"
          label="Dirección (opcional)"
          placeholder="Av. Larco 1150"
          error={errors.addressLine1?.message}
          {...register('addressLine1')}
        />
        <Input
          id="branch-address-2"
          label="Referencia o piso (opcional)"
          error={errors.addressLine2?.message}
          {...register('addressLine2')}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input id="branch-city" label="Ciudad (opcional)" error={errors.city?.message} {...register('city')} />
          <Input
            id="branch-state"
            label="Departamento o estado (opcional)"
            error={errors.state?.message}
            {...register('state')}
          />
          <Input
            id="branch-postal-code"
            label="Código postal (opcional)"
            error={errors.postalCode?.message}
            {...register('postalCode')}
          />
          <Select
            id="branch-country"
            label="País"
            error={errors.country?.message}
            {...countryField}
            onChange={(event) => {
              void countryField.onChange(event);
              const timezone = DEFAULT_TIMEZONE_BY_COUNTRY[event.target.value];
              if (timezone) setValue('timezone', timezone, { shouldValidate: true });
            }}
          >
            {COUNTRY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
          <Select
            id="branch-timezone"
            label="Zona horaria"
            error={errors.timezone?.message}
            {...register('timezone')}
          >
            {TIMEZONE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
          <div className="hidden sm:block" />
          <Input
            id="branch-latitude"
            label="Latitud (opcional)"
            inputMode="decimal"
            placeholder="-12.1211"
            error={errors.latitude?.message}
            {...register('latitude')}
          />
          <Input
            id="branch-longitude"
            label="Longitud (opcional)"
            inputMode="decimal"
            placeholder="-77.0297"
            error={errors.longitude?.message}
            {...register('longitude')}
          />
        </div>
      </Card>

      <SectionHeader>Contacto</SectionHeader>
      <Card className="p-4 flex flex-col gap-4">
        <Input
          id="branch-phone"
          label="Teléfono (opcional)"
          type="tel"
          placeholder="+51 1 615 8902"
          error={errors.phone?.message}
          {...register('phone')}
        />
        <Input
          id="branch-email"
          label="Correo (opcional)"
          type="email"
          placeholder="sucursal@empresa.com"
          error={errors.email?.message}
          {...register('email')}
        />
      </Card>

      {submitError && (
        <div role="alert" className="rounded-sm border border-danger/20 bg-danger-subtle px-4 py-3 text-sm text-danger">
          {submitError}
        </div>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        <Button
          type="button"
          variant="outline"
          fullWidth
          disabled={submitting}
          onClick={() => router.push(`/organizations/${organizationId}`)}
        >
          Cancelar
        </Button>
        <Button type="submit" fullWidth size="lg" disabled={submitting}>
          {submitting ? 'Creando sucursal…' : 'Crear sucursal'}
        </Button>
      </div>
    </form>
  );
}
