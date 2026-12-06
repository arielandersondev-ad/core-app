'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { userQueryKeys } from '@/features/user/api/endpoints';
import { userService } from '@/features/user/services/user.service';

export function useUsers() {
  return useQuery({
    queryKey: userQueryKeys.list(),
    queryFn: userService.list,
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
      // La lista de usuarios muestra los nombres de los roles de cada membresía.
      await queryClient.invalidateQueries({ queryKey: userQueryKeys.list() });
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
      // El estado y las membresías se leen de la lista de usuarios; las organizaciones
      // muestran a sus miembros a partir de ella.
      await queryClient.invalidateQueries({ queryKey: userQueryKeys.all });
    },
  });
}
