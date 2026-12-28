import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { invokeOdkSyncFunction } from './odkFieldTeamUtils';

const EVERY_MS = 30_000;
const QUERY_KEYS = [
  'odk-sync-config',
  'odk-field-team-entities',
  'odk-field-team-submissions',
  'odk-field-team-targets',
  'odk-field-team-change-log',
];

/**
 * While a dashboard tab is visible, ask the server to pull from ODK if its copy
 * is stale, then reload. The server throttles, so many viewers cost one sync.
 */
export function useOdkAutoRefresh(configSlug: string | undefined) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!configSlug) return;
    let busy = false;
    let stopped = false;
    let serverSupportsRefresh = true;

    const tick = async () => {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        if (serverSupportsRefresh) {
          const { data, errorMessage } = await invokeOdkSyncFunction(supabase as any, { action: 'refresh', configSlug });
          // An older Edge Function has no 'refresh' action: stop calling it.
          const outdated = errorMessage ? /authentication required|invalid user session/i.test(errorMessage) : !data?.refresh;
          if (outdated) serverSupportsRefresh = false;
        }
        if (!stopped) {
          await Promise.all(QUERY_KEYS.map(key => qc.invalidateQueries({ queryKey: [key] })));
        }
      } finally {
        busy = false;
      }
    };

    void tick();
    const timer = window.setInterval(() => void tick(), EVERY_MS);
    const onVisible = () => void tick();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [configSlug, qc]);
}
