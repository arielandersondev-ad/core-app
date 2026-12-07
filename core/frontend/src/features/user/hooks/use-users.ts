'use client';

import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { userQueryKeys } from '@/features/user/api/endpoints';
import { userService } from '@/features/user/services/user.service';
import type { ListUsersParams } from '@/features/user/types/user-list';

/** Un usuario por id (HAG-141). `data` es null si no existe. */
export function useUser(userId: string) {
  return useQuery({
    queryKey: userQueryKeys.detail(userId),
    queryFn: () => userService.getById(userId),
    enabled: Boolean(userId),
  });
}

/** Una página filtrada de usuarios; `total` es el total real del filtro (HAG-141). */
export function useUserPage(params: ListUsersParams) {
  return useQuery({
    queryKey: userQueryKeys.list(params),
    queryFn: () => userService.listPaginated(params),
  });
}

/** Todas las páginas de un filtro acotado, p. ej. los usuarios de una sucursal (HAG-141). */
export function useAllUsers(params: Omit<ListUsersParams, 'page' | 'limit'>) {
  return useQuery({
    queryKey: userQueryKeys.allPages(params),
    queryFn: () => userService.listAll(params),
  });
}

/** Total de usuarios asignados a cada sucursal de una organización (HAG-143). */
export function useUserTotalsByBranch(organizationId: string, branchIds: readonly string[]) {
  return useQueries({
    queries: branchIds.map((branchId) => {
      const params: ListUsersParams = { organizationId, branchId, limit: 1 };
      return {
        queryKey: userQueryKeys.list(params),
        queryFn: () => userService.listPaginated(params),
      };
    }),
  });
}

/** Total de usuarios de cada organización sin cargar sus listas (HAG-141). */
export function useUserTotalsByOrganization(organizationIds: readonly string[]) {
  return useQueries({
    queries: organizationIds.map((organizationId) => {
      const params: ListUsersParams = { organizationId, limit: 1 };
      return {
        queryKey: userQueryKeys.list(params),
        queryFn: () => userService.listPaginated(params),
      };
    }),
  });
}

export function useCreateUser() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: userService.create,
    onSuccess: async()=>{
      await queryClient.invalidateQueries({
        queryKey: userQueryKeys.all
      })
    }
  })
}

export function useMembershipRoles(organizationId: string, userId: string) {
  return useQuery({
    queryKey: userQueryKeys.membershipRoles(organizationId, userId),
    queryFn: () => userService.getMembershipRoles(organizationId, userId),
    enabled: Boolean(organizationId && userId),
  });
}

export function useReplaceMembershipRoles() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: userService.replaceMembershipRoles,
    onSuccess: async (result, variables) => {
      queryClient.setQueryData(
        userQueryKeys.membershipRoles(variables.organizationId, variables.userId),
        result,
      );
      // Las listas y el detalle muestran los nombres de los roles de cada membresía.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: userQueryKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: userQueryKeys.detail(variables.userId) }),
      ]);
    },
  });
}

/** Restablece la contraseña de otra persona (HAG-122). No cambia ningún dato listado. */
export function useResetUserPassword() {
  return useMutation({
    mutationFn: userService.resetPassword,
  });
}

/** Suspender, reactivar o dar de baja una membresía (HAG-130). */
export function useChangeMembershipStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: userService.changeMembershipStatus,
    onSuccess: async () => {
      // El estado y las membresías se leen del detalle y de las listas de usuarios, también
      // las de miembros de organizaciones y sucursales.
      await queryClient.invalidateQueries({ queryKey: userQueryKeys.all });
    },
  });
}

/** Reemplaza las sucursales de una membresía (HAG-144). */
export function useReplaceMembershipBranches() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: userService.replaceMembershipBranches,
    onSuccess: async () => {
      // Detalle, listas y miembros de sucursal muestran las sucursales asignadas.
      await queryClient.invalidateQueries({ queryKey: userQueryKeys.all });
    },
  });
}
