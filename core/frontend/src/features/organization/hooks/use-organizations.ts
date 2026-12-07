'use client';

import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { organizationQueryKeys } from '../api/endpoints';
import { organizationService } from '../services/organization.service';
import type { ListOrganizationsParams } from '../types/organization-list';

/** Todas las organizaciones, para selectores y filtros (HAG-143). */
export function useOrganizations() {
  return useQuery({
    queryKey: organizationQueryKeys.allPages(),
    queryFn: organizationService.listAll,
  });
}

/** Una página filtrada; mantiene la anterior mientras carga la siguiente (HAG-143). */
export function useOrganizationPage(params: ListOrganizationsParams) {
  return useQuery({
    queryKey: organizationQueryKeys.page(params),
    queryFn: () => organizationService.listPaginated(params),
    placeholderData: keepPreviousData,
  });
}

/** Una organización por id; `data` es null si no existe (HAG-143). */
export function useOrganization(organizationId: string) {
  return useQuery({
    queryKey: organizationQueryKeys.detail(organizationId),
    queryFn: () => organizationService.getById(organizationId),
    enabled: Boolean(organizationId),
  });
}

/** Totales de sucursales para el panel (HAG-143). */
export function useBranchSummary() {
  return useQuery({
    queryKey: organizationQueryKeys.branchSummary(),
    queryFn: organizationService.branchSummary,
  });
}

export function useCreateOrganizationSetup() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: organizationService.createSetup,
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: organizationQueryKeys.all,
      });
    },
  });
}

export function useBranches(organizationId: string) {
  return useQuery({
    queryKey: organizationQueryKeys.branches(organizationId),
    queryFn: () => organizationService.branchList(organizationId),
    enabled: Boolean(organizationId),
  });
}

export function useBranchesByOrganizations(organizationIds: readonly string[]) {
  return useQueries({
    queries: organizationIds.map((organizationId) => ({
      queryKey: organizationQueryKeys.branches(organizationId),
      queryFn: () => organizationService.branchList(organizationId),
    })),
  });
}

/**
 * Crea una sucursal (HAG-128). Invalida todas las consultas de organizaciones: la lista de
 * sucursales de la organización y la propia lista de organizaciones.
 */
export function useCreateBranch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: organizationService.createBranch,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: organizationQueryKeys.all });
    },
  });
}

/**
 * Desactiva o reactiva una sucursal (HAG-142). Invalida las consultas de organizaciones,
 * que incluyen las listas de sucursales con su estado.
 */
export function useChangeBranchStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: organizationService.changeBranchStatus,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: organizationQueryKeys.all });
    },
  });
}
