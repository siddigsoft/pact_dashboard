import { useEffect, useRef, useState } from 'react';
import { Building2, Loader2, Plus, RotateCcw, Save, Target, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { sudanStates } from '@/data/sudanStates';
import {
  getEffectiveOdkHubs,
  type OdkHubConfig,
  type OdkSyncConfig,
  type StateGapRow,
} from './odkFieldTeamUtils';

interface OdkHubTargetConfigDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: OdkSyncConfig | null;
  states: StateGapRow[];
  userId?: string;
  onSaved: (updatedConfig?: OdkSyncConfig) => void;
  onOpenLocalityTargets: () => void;
}

const COLOR_SWATCHES = [
  '#2563eb', '#0d9488', '#d97706', '#9333ea', '#e11d48',
  '#059669', '#4f46e5', '#ea580c', '#0284c7', '#475569',
];

export function OdkHubTargetConfigDialog({
  open,
  onOpenChange,
  config,
  states,
  userId,
  onSaved,
  onOpenLocalityTargets,
}: OdkHubTargetConfigDialogProps) {
  const { toast } = useToast();
  const [tab, setTab] = useState<'hubs' | 'targets'>('hubs');
  const [hubList, setHubList] = useState<OdkHubConfig[]>([]);
  const [stateTargets, setStateTargets] = useState<Record<string, number>>({});
  const [newHubName, setNewHubName] = useState('');
  const [saving, setSaving] = useState(false);
  const wasOpenRef = useRef(false);
  const keepDraftRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current && !keepDraftRef.current) {
      setHubList(getEffectiveOdkHubs(config));
      setStateTargets({ ...(config?.state_targets ?? {}) });
    }
    wasOpenRef.current = open;
  }, [open, config]);

  const actualByState = new Map(states.map(s => [s.stateId, s.actualTotal]));

  const getStateHubId = (stateId: string): string => {
    const found = hubList.find(h => h.states.includes(stateId));
    return found?.id ?? '__unassigned__';
  };

  const assignStateToHub = (stateId: string, targetHubId: string) => {
    setHubList(prev =>
      prev.map(h => {
        const without = h.states.filter(s => s !== stateId);
        if (h.id === targetHubId) return { ...h, states: [...without, stateId] };
        return { ...h, states: without };
      }),
    );
  };

  const addHub = () => {
    const name = newHubName.trim();
    if (!name) return;
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `hub-${Date.now()}`;
    if (hubList.some(h => h.id === id)) {
      toast({ title: 'Hub already exists', variant: 'destructive' });
      return;
    }
    const color = COLOR_SWATCHES[hubList.length % COLOR_SWATCHES.length];
    setHubList(prev => [...prev, { id, name, color, states: [] }]);
    setNewHubName('');
  };

  const deleteHub = (hubId: string) => {
    if (hubList.length <= 1) {
      toast({ title: 'Keep at least one Hub', variant: 'destructive' });
      return;
    }
    setHubList(prev => prev.filter(h => h.id !== hubId));
  };

  const handleSave = async () => {
    if (!config?.id) {
      toast({ title: 'Run the SQL migration first', variant: 'destructive' });
      return;
    }
    setSaving(true);
    keepDraftRef.current = false;
    const previous = config;
    try {
      const cleanedTargets: Record<string, number> = {};
      for (const [k, v] of Object.entries(stateTargets)) {
        const n = Math.max(0, Math.floor(Number(v) || 0));
        if (n > 0) cleanedTargets[k] = n;
      }
      // Show the change at once, then save in the background
      onSaved({ ...config, hub_config: hubList, state_targets: cleanedTargets });
      onOpenChange(false);
      const { data: updatedRow, error } = await supabase
        .from('odk_sync_configs' as any)
        .update({
          hub_config: hubList,
          state_targets: cleanedTargets,
          updated_by: userId ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', config.id)
        .select('*')
        .abortSignal(AbortSignal.timeout(20_000))
        .maybeSingle();
      if (error) {
        if (String(error.message).includes('hub_config') || String(error.message).includes('state_targets')) {
          throw new Error('Please run supabase/migrations/20261221_odk_hubs_and_attachments.sql in Supabase SQL Editor first.');
        }
        throw error;
      }
      if (!updatedRow) {
        throw new Error('Your account did not have database write permission (0 rows updated). Check can_manage_odk_field_team() RLS policy.');
      }
      toast({
        title: 'ODK Hubs & State Targets saved',
        description: `Saved ${hubList.length} hub(s) and ${Object.keys(cleanedTargets).length} state target(s).`,
      });
      onSaved(updatedRow as unknown as OdkSyncConfig);
    } catch (e) {
      keepDraftRef.current = true;
      onSaved(previous);
      toast({
        title: 'Hubs and targets were NOT saved',
        description: `${(e as Error).message}. Your entries are kept: reopen Hubs & Targets and save again.`,
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const totalStateTarget = Object.values(stateTargets).reduce((s, v) => s + (Math.max(0, Number(v) || 0)), 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[88vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-teal-600" />
            ODK Hubs, States &amp; Targets Configuration
          </DialogTitle>
          <DialogDescription>
            Self-contained ODK Dashboard settings — configure your own Hubs, custom map colors, State assignments, and State targets independently of all other modules.
          </DialogDescription>
        </DialogHeader>

        {/* Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('hubs')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                tab === 'hubs' ? 'bg-[#0F2041] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              1. Configure Hubs &amp; States ({hubList.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('targets')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                tab === 'targets' ? 'bg-[#0F2041] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Target className="w-3.5 h-3.5" />
              2. State Targets (Total: {totalStateTarget})
            </button>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5"
            onClick={() => { onOpenChange(false); onOpenLocalityTargets(); }}
          >
            <Target className="w-3.5 h-3.5 text-indigo-600" />
            Locality-Level Targets…
          </Button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto space-y-4 pr-1 py-1">
          {tab === 'hubs' ? (
            <>
              {/* Hub definitions */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Your ODK Hubs &amp; Map Colors</h4>
                  <button
                    type="button"
                    onClick={() => setHubList(getEffectiveOdkHubs(null))}
                    className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800"
                  >
                    <RotateCcw className="w-3 h-3" />Reset defaults
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {hubList.map(hub => (
                    <div key={hub.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                      <div className="flex items-center gap-2">
                        <span className="w-4 h-4 rounded-full shrink-0 border border-white shadow-sm" style={{ backgroundColor: hub.color }} />
                        <Input
                          value={hub.name}
                          onChange={e => setHubList(prev => prev.map(h => h.id === hub.id ? { ...h, name: e.target.value } : h))}
                          className="h-8 text-xs font-semibold bg-white"
                        />
                        <span className="text-[11px] text-slate-500 shrink-0">{hub.states.length} states</span>
                        <button
                          type="button"
                          onClick={() => deleteHub(hub.id)}
                          className="p-1 text-slate-400 hover:text-red-600"
                          title="Delete Hub"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {COLOR_SWATCHES.map(c => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setHubList(prev => prev.map(h => h.id === hub.id ? { ...h, color: c } : h))}
                            className={`w-4 h-4 rounded-full transition-transform ${hub.color === c ? 'ring-2 ring-offset-1 ring-slate-900 scale-110' : ''}`}
                            style={{ backgroundColor: c }}
                            title={c}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <Input
                    value={newHubName}
                    onChange={e => setNewHubName(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && addHub()}
                    placeholder="Add a new ODK Hub name (e.g. Port Sudan Hub)…"
                    className="h-8 text-xs max-w-xs"
                  />
                  <Button type="button" size="sm" variant="outline" onClick={addHub} className="h-8 text-xs gap-1">
                    <Plus className="w-3.5 h-3.5" />Add Hub
                  </Button>
                </div>
              </div>

              {/* State -> Hub Assignment */}
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Assign States to Hubs</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {sudanStates.map(st => {
                    const currentHubId = getStateHubId(st.id);
                    const currentHub = hubList.find(h => h.id === currentHubId);
                    return (
                      <div key={st.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-800 truncate">{st.name}</p>
                          <p className="text-[10px] text-slate-400">{st.nameAr}</p>
                        </div>
                        <Select value={currentHubId} onValueChange={v => assignStateToHub(st.id, v)}>
                          <SelectTrigger className="w-[140px] h-7 text-[11px]">
                            <span className="flex items-center gap-1.5 truncate">
                              {currentHub && <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: currentHub.color }} />}
                              <SelectValue />
                            </span>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__unassigned__">Unassigned</SelectItem>
                            {hubList.map(h => (
                              <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-slate-500">
                Set your target headcount or submission goal per State. Gaps, percentages, and map statuses update automatically.
              </p>
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="text-left px-3 py-2 font-semibold">Hub</th>
                      <th className="text-left px-3 py-2 font-semibold">State</th>
                      <th className="text-center px-3 py-2 font-semibold">Synced Active</th>
                      <th className="text-center px-3 py-2 font-semibold w-36">State Target</th>
                      <th className="text-center px-3 py-2 font-semibold">Shortfall</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {sudanStates.map(st => {
                      const assignedHub = hubList.find(h => h.states.includes(st.id));
                      const active = actualByState.get(st.id) ?? 0;
                      const target = stateTargets[st.id] ?? 0;
                      const shortfall = Math.max(0, target - active);
                      return (
                        <tr key={st.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2">
                            {assignedHub ? (
                              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: assignedHub.color }} />
                                {assignedHub.name}
                              </span>
                            ) : (
                              <span className="text-slate-400 italic">Unassigned</span>
                            )}
                          </td>
                          <td className="px-3 py-2 font-semibold text-slate-800">{st.name}</td>
                          <td className="px-3 py-2 text-center font-bold text-slate-900">{active}</td>
                          <td className="px-3 py-1.5 text-center">
                            <Input
                              type="number"
                              inputMode="numeric"
                              min={0}
                              value={target || ''}
                              placeholder="0"
                              onFocus={e => e.currentTarget.select()}
                              onChange={e =>
                                setStateTargets(prev => ({
                                  ...prev,
                                  [st.id]: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                }))
                              }
                              className={`h-8 w-28 px-2 mx-auto text-center text-sm font-semibold tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                                target > 0 ? 'text-slate-950 border-teal-400 bg-teal-50/40' : 'text-slate-500 bg-white'
                              }`}
                            />
                          </td>
                          <td className={`px-3 py-2 text-center font-semibold ${shortfall > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                            {shortfall > 0 ? `-${shortfall}` : target > 0 ? 'Met' : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="button" size="sm" disabled={saving} onClick={() => void handleSave()} className="gap-1.5 bg-[#0F2041] hover:bg-[#1D3461]">
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save Hubs &amp; Targets
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
