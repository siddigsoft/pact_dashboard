import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/** True when the signed-in person was put on the "BD Pipeline only" list. undefined while checking. */
export function useBdOnly(userId: string | undefined): boolean | undefined {
  const { data } = useQuery({
    queryKey: ['bd-only', userId],
    enabled: !!userId,
    staleTime: 60_000,
    queryFn: async () => {
      // The last answer is kept, so a dropped connection does not open the other pages
      const key = `bd_only_${userId}`;
      const { data: only, error } = await (supabase as any).rpc('bd_only_me');
      if (error) return localStorage.getItem(key) === '1';
      if (only === true) localStorage.setItem(key, '1'); else localStorage.removeItem(key);
      return only === true;
    },
  });
  return userId ? data : false;
}
