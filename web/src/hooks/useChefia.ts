import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import type { CreateChefiaPayload, UpdateChefiaPayload } from "../lib/types";

export function useChefia() {
    return useQuery({
        queryKey: ["chefia"],
        queryFn: api.getChefia,
        refetchInterval: 60_000,
    });
}

/** Chefe na Mesa da 2031: a API dispensa o PIN (o porteiro diz, o nginx repassa). */
export function usePinDispensado(): boolean {
    const { data } = useQuery({
        queryKey: ["chefia-pin-dispensado"],
        queryFn: api.getPinDispensado,
        staleTime: 60_000,
        refetchInterval: 60_000,
        retry: false,
    });
    return data === true;
}

export function useCreateChefia() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (data: CreateChefiaPayload) => api.createChefia(data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["chefia"] });
        },
    });
}

export function useRemoveChefia() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, removidoPor, pin }: { id: number; removidoPor: string; pin: string }) =>
            api.removeChefia(id, removidoPor, pin),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["chefia"] });
        },
    });
}

export function useUpdateChefia() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data, pin }: { id: number; data: UpdateChefiaPayload; pin: string }) =>
            api.updateChefia(id, data, pin),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["chefia"] });
        },
    });
}
