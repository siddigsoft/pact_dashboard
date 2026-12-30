import { useCallback, useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { db } from './data';

interface Status { enabled: boolean; scheduled: boolean; last_run_at: string | null; last_sent: number | null; last_error: string | null }

/** Administrators turn the hourly reminders on here. */
export function ReminderSettings() {
  const { toast } = useToast();
  const [status, setStatus] = useState<Status | null>(null);
  const [ready, setReady] = useState(true);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await db.rpc('bd_reminder_status');
    setReady(!error);
    setStatus(data ?? null);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const call = async (name: string, args: Record<string, unknown> | undefined, done: string) => {
    setBusy(true);
    const { error } = await db.rpc(name, args);
    setBusy(false);
    if (error) return toast({ title: 'Not done', description: error.message, variant: 'destructive' });
    toast({ title: done });
    await load();
  };
  // The database timer calls the same notification service the app uses, so it needs the app's public address and key
  const toggle = (enabled: boolean) => call('bd_set_reminders',
    { p_enabled: enabled, p_url: db.supabaseUrl ?? null, p_key: db.supabaseKey ?? null }, enabled ? 'Reminders are on' : 'Reminders are off');

  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><BellRing className="h-4 w-4" />Reminders and daily summaries</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p className="text-muted-foreground">Approvers are reminded half way through their response time, then the backup is told. Each person gets one task summary a day from 07:00 Sudan time, and the BD lead also sees overdue tasks and missed deadlines.</p>
        {!ready || !status ? (
          <p className="text-destructive">Run supabase/migrations/20270102_bd_reminders.sql in Supabase to use reminders.</p>
        ) : (
          <>
            <p>Status: <b>{status.enabled ? 'On' : 'Off'}</b>{status.enabled && status.last_run_at ? ` · last checked ${new Date(status.last_run_at).toLocaleString()}, ${status.last_sent} sent` : ''}</p>
            {!status.scheduled && <p className="text-destructive">The hourly timer is not set up, so nothing will be sent automatically.</p>}
            {status.last_error && <p className="text-destructive">The last delivery failed ({status.last_error}).</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={busy} variant={status.enabled ? 'outline' : 'default'} onClick={() => void toggle(!status.enabled)}>{status.enabled ? 'Turn reminders off' : 'Turn reminders on'}</Button>
              {status.enabled && <Button type="button" variant="outline" disabled={busy} onClick={() => void call('bd_test_reminder', undefined, 'Test sent. Check your notifications and email.')}>Send me a test</Button>}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
