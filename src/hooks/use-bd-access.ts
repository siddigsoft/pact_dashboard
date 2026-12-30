import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export interface BdAccess { admin: boolean; edit: boolean; view: boolean; roles: string[]; user?: string }

/** What the signed-in user may do in the BD Pipeline, as decided by the database. */
export function useBdAccess(userId: string | undefined) {
  return useQuery({
    queryKey: ['bd-access', userId],
    enabled: !!userId,
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc('bd_my_access');
      if (error) throw error;
      return data as BdAccess;
    },
  });
}
