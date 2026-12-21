import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, PlugZap, RefreshCw, Save, Settings2, AlertTriangle } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import type { OdkSyncConfig, OdkSyncRun } from './odkFieldTeamUtils';

interface OdkSyncSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: OdkSyncConfig | null;
  recentRuns: OdkSyncRun[];
  userId?: string;
  onUpdated: () => void;
}

const MAPPING_FIELDS: Array<{ key: string; label: string }> = [
  { key: 'full_name', label: 'Full Name' },
  { key: 'hub', label: 'Hub' },
  { key: 'state', label: 'State' },
  { key: 'locality', label: 'Locality' },
  { key: 'role', label: 'Role / Position' },
  { key: 'gender', label: 'Gender' },
  { key: 'phone', label: 'Phone / WhatsApp' },
  { key: 'email', label: 'Email' },
  { key: 'status', label: 'Employment Status' },
];

export function OdkSyncSettingsDialog({
  open,
  onOpenChange,
  config,
  recentRuns,
  userId,
  onUpdated,
}: OdkSyncSettingsDialogProps) {
  const { toast } = useToast();
  const [baseUrl, setBaseUrl] = useState('https://odk.pactorg.com');
  const [projectId, setProjectId] = useState('7');
  const [formId, setFormId] = useState('PFT_2025_12_09');
  const [entityListName, setEntityListName] = useState('');
  const [syncEntities, setSyncEntities] = useState(true);
  const [syncSubmissions, setSyncSubmissions] = useState(true);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [intervalMinutes, setIntervalMinutes] = useState('5');
  const [fieldMapping, setFieldMapping] = useState<Record<string, string>>({});
  const [discoveredFields, setDiscoveredFields] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testMessage, setTestMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!config) return;
    setBaseUrl(config.base_url);
    setProjectId(String(config.project_id));
    setFormId(config.form_id);
    setEntityListName(config.entity_list_name ?? '');
    setSyncEntities(config.sync_entities);
    setSyncSubmissions(config.sync_submissions);
    setAutoSyncEnabled(config.auto_sync_enabled);
    setIntervalMinutes(String(config.auto_sync_interval_minutes ?? 5));
    setFieldMapping(config.field_mapping ?? {});
    setDiscoveredFields(Array.isArray(config.discovered_fields) ? config.discovered_fields : []);
    setTestMessage(null);
  }, [config, open]);

  const handleSave = async () => {
    if (!config?.id) {
      toast({ title: 'Migration required', description: 'Run the ODK SQL migration in Supabase Studio first.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const cleanedMapping: Record<string, string> = {};
      for (const [k, v] of Object.entries(fieldMapping)) {
        if (v && v !== '__auto__') cleanedMapping[k] = v;
      }
      const { error } = await supabase
        .from('odk_sync_configs' as any)
        .update({
          base_url: baseUrl.trim().replace(/\/$/, ''),
          project_id: Math.max(1, parseInt(projectId, 10) || 7),
          form_id: formId.trim(),
          entity_list_name: entityListName.trim() || null,
          sync_entities: syncEntities,
          sync_submissions: syncSubmissions,
          auto_sync_enabled: autoSyncEnabled,
          auto_sync_interval_minutes: Math.max(1, parseInt(intervalMinutes, 10) || 5),
          field_mapping: cleanedMapping,
          updated_by: userId ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', config.id);
      if (error) throw error;
      toast({ title: 'ODK connection settings saved' });
      onUpdated();
    } catch (e) {
      toast({ title: 'Failed to save settings', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestMessage(null);
    try {
      const { data, error } = await supabase.functions.invoke('odk-field-team-sync', {
        body: { action: 'test', configSlug: config?.slug ?? 'field_team_2027' },
      });
      if (error) throw error;
      if (data?.error) {
        setTestMessage({ ok: false, text: data.error });
        return;
      }
      if (data?.entityListName) setEntityListName(data.entityListName);
      if (Array.isArray(data?.discoveredFields)) setDiscoveredFields(data.discoveredFields);
      setTestMessage({ ok: true, text: data?.message ?? 'Connected to ODK Central successfully.' });
      onUpdated();
    } catch (e) {
      setTestMessage({ ok: false, text: (e as Error).message });
    } finally {
      setTesting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto space-y-4">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-teal-600" />
            ODK Central Connection &amp; Field Mapping
          </DialogTitle>
          <DialogDescription>
            Configure the OData connection to ODK Central. Credentials are stored exclusively in Supabase Edge Function Secrets (ODK_CENTRAL_EMAIL and ODK_CENTRAL_PASSWORD) and never exposed to browsers.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">ODK Central Server URL</Label>
            <Input value={baseUrl} onChange={e => setBaseUrl(e.target.value)} placeholder="https://odk.pactorg.com" className="h-8 text-xs" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Project ID</Label>
            <Input type="number" min={1} value={projectId} onChange={e => setProjectId(e.target.value)} className="h-8 text-xs" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">XML Form ID</Label>
            <Input value={formId} onChange={e => setFormId(e.target.value)} placeholder="PFT_2025_12_09" className="h-8 text-xs" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Linked Entity List Name (blank = auto-discover)</Label>
            <Input value={entityListName} onChange={e => setEntityListName(e.target.value)} placeholder="Auto-discovered on Test Connection" className="h-8 text-xs" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
          <label className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700">
            <span>Sync Linked Entity List</span>
            <Switch checked={syncEntities} onCheckedChange={setSyncEntities} />
          </label>
          <label className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700">
            <span>Sync Form Submissions</span>
            <Switch checked={syncSubmissions} onCheckedChange={setSyncSubmissions} />
          </label>
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700">
            <span>Auto-Sync (min)</span>
            <div className="flex items-center gap-2">
              <Switch checked={autoSyncEnabled} onCheckedChange={setAutoSyncEnabled} />
              <Input
                type="number"
                min={1}
                max={1440}
                value={intervalMinutes}
                onChange={e => setIntervalMinutes(e.target.value)}
                className="h-7 w-14 text-center text-xs"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" disabled={testing} onClick={() => void handleTestConnection()} className="gap-1.5 text-xs">
            {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlugZap className="w-3.5 h-3.5" />}
            Test Connection &amp; Discover Fields
          </Button>
          <Button type="button" size="sm" disabled={saving} onClick={() => void handleSave()} className="gap-1.5 text-xs">
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save Configuration
          </Button>
        </div>

        {testMessage && (
          <div className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${testMessage.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
            {testMessage.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" /> : <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />}
            <span>{testMessage.text}</span>
          </div>
        )}

        {/* Field mapping */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-700">Field Mapping (leave as Auto-detect unless your ODK form uses custom names)</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {MAPPING_FIELDS.map(f => (
              <div key={f.key} className="space-y-1">
                <Label className="text-[11px] text-slate-500">{f.label}</Label>
                {discoveredFields.length > 0 ? (
                  <Select
                    value={fieldMapping[f.key] || '__auto__'}
                    onValueChange={v => setFieldMapping(prev => ({ ...prev, [f.key]: v === '__auto__' ? '' : v }))}
                  >
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__auto__">Auto-detect</SelectItem>
                      {discoveredFields.map(df => <SelectItem key={df} value={df}>{df}</SelectItem>)}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    value={fieldMapping[f.key] ?? ''}
                    onChange={e => setFieldMapping(prev => ({ ...prev, [f.key]: e.target.value }))}
                    placeholder="Auto-detect"
                    className="h-8 text-xs"
                  />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Recent Sync Runs */}
        {recentRuns.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5 text-slate-400" />Recent Sync Runs
            </p>
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-[11px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="text-left px-2.5 py-1.5">Started</th>
                    <th className="text-left px-2.5 py-1.5">Trigger</th>
                    <th className="text-left px-2.5 py-1.5">Status</th>
                    <th className="text-right px-2.5 py-1.5">Entities</th>
                    <th className="text-right px-2.5 py-1.5">Submissions</th>
                    <th className="text-left px-2.5 py-1.5">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {recentRuns.slice(0, 8).map(run => (
                    <tr key={run.id} className="border-b border-slate-100 last:border-0">
                      <td className="px-2.5 py-1.5 text-slate-600">{new Date(run.started_at).toLocaleString()}</td>
                      <td className="px-2.5 py-1.5 capitalize text-slate-600">{run.trigger_type}</td>
                      <td className="px-2.5 py-1.5">
                        <span className={`px-1.5 py-0.5 rounded font-semibold ${run.status === 'success' ? 'bg-emerald-50 text-emerald-700' : run.status === 'error' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}`}>
                          {run.status}
                        </span>
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-medium">{run.entities_synced}</td>
                      <td className="px-2.5 py-1.5 text-right font-medium">{run.submissions_synced}</td>
                      <td className="px-2.5 py-1.5 text-slate-500 truncate max-w-[200px]">{run.error_message ?? (run.duration_ms ? `${(run.duration_ms / 1000).toFixed(1)}s` : '—')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
