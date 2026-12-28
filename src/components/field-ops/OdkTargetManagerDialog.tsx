import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2, Save, Search, Target, Upload, Download } from 'lucide-react';
import * as XLSX from 'xlsx';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { hubs, sudanStates } from '@/data/sudanStates';
import {
  resolveSudanLocality,
  resolveSudanState,
  type LocalityGapRow,
  type OdkTargetRecord,
} from './odkFieldTeamUtils';

interface OdkTargetManagerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  configId: string | null;
  localities: LocalityGapRow[];
  userId?: string;
  onSaved: () => void;
}

export function OdkTargetManagerDialog({
  open,
  onOpenChange,
  configId,
  localities,
  userId,
  onSaved,
}: OdkTargetManagerDialogProps) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [hubFilter, setHubFilter] = useState('__all__');
  const [stateFilter, setStateFilter] = useState('__all__');
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, { total: number; sup: number; coord: number; en: number }>>({});
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return localities.filter(l => {
      if (hubFilter !== '__all__' && l.hubId !== hubFilter) return false;
      if (stateFilter !== '__all__' && l.stateId !== stateFilter) return false;
      if (q && !`${l.hubName} ${l.stateName} ${l.localityName} ${l.localityNameAr ?? ''}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [localities, hubFilter, stateFilter, search]);

  const statesForHub = useMemo(() => {
    if (hubFilter === '__all__') return sudanStates;
    const h = hubs.find(item => item.id === hubFilter);
    return h ? sudanStates.filter(s => h.states.includes(s.id)) : sudanStates;
  }, [hubFilter]);

  const keyFor = (l: LocalityGapRow) => `${l.stateId}::${l.localityId}`;
  const getVal = (l: LocalityGapRow) =>
    drafts[keyFor(l)] ?? {
      total: l.targetTotal,
      sup: l.targetSupervisors,
      coord: l.targetCoordinators,
      en: l.targetEnumerators,
    };

  const updateDraft = (l: LocalityGapRow, field: 'total' | 'sup' | 'coord' | 'en', raw: string) => {
    const num = Math.max(0, parseInt(raw || '0', 10) || 0);
    const cur = getVal(l);
    const next = { ...cur, [field]: num };
    if (field !== 'total') {
      const roleSum = next.sup + next.coord + next.en;
      if (roleSum > next.total) next.total = roleSum;
    }
    setDrafts(prev => ({ ...prev, [keyFor(l)]: next }));
  };

  const handleSave = async () => {
    if (!configId) {
      toast({ title: 'Migration required', description: 'Run the ODK Field Team SQL migration before saving targets.', variant: 'destructive' });
      return;
    }
    const entries = Object.entries(drafts);
    if (entries.length === 0) {
      onOpenChange(false);
      return;
    }
    setSaving(true);
    const queryKey = ['odk-field-team-targets', configId];
    let previous: OdkTargetRecord[] | undefined;
    try {
      const payload: OdkTargetRecord[] = entries.map(([key, v]) => {
        const [state_id, locality_id] = key.split('::');
        const loc = localities.find(l => l.stateId === state_id && l.localityId === locality_id);
        return {
          config_id: configId,
          hub_id: loc?.hubId ?? 'country-office',
          state_id,
          locality_id,
          target_total: v.total,
          target_supervisors: v.sup,
          target_coordinators: v.coord,
          target_enumerators: v.en,
        };
      });
      const rows = payload.map(r => ({
        ...r,
        updated_by: userId ?? null,
        updated_at: new Date().toISOString(),
      }));
      await qc.cancelQueries({ queryKey });
      previous = qc.getQueryData<OdkTargetRecord[]>(queryKey);
      const changed = new Set(payload.map(r => `${r.state_id}::${r.locality_id}`));
      qc.setQueryData<OdkTargetRecord[]>(queryKey, [
        ...(previous ?? []).filter(r => !changed.has(`${r.state_id}::${r.locality_id}`)),
        ...payload,
      ]);
      onOpenChange(false);
      const { error } = await supabase
        .from('odk_field_team_targets' as any)
        .upsert(rows, { onConflict: 'config_id,state_id,locality_id' })
        .abortSignal(AbortSignal.timeout(20_000));
      if (error) throw error;
      toast({ title: 'Staffing targets saved', description: `Updated ${rows.length} locality target(s).` });
      setDrafts({});
      onSaved();
    } catch (e) {
      qc.setQueryData(queryKey, previous);
      toast({
        title: 'Targets were NOT saved',
        description: `${(e as Error).message}. Your entries are kept: reopen Locality Targets and save again.`,
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const downloadTemplate = () => {
    const rows = localities.map(l => ({
      Hub: l.hubName,
      State: l.stateName,
      Locality: l.localityName,
      Target_Total: l.targetTotal,
      Target_Supervisors: l.targetSupervisors,
      Target_Coordinators: l.targetCoordinators,
      Target_Enumerators: l.targetEnumerators,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Targets');
    XLSX.writeFile(wb, 'PACT_Field_Team_Locality_Targets_Template.xlsx');
  };

  const handleImportExcel = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
      const nextDrafts: typeof drafts = { ...drafts };
      let matched = 0;
      for (const r of rows) {
        const st = resolveSudanState(String(r.State ?? r.state ?? ''));
        const loc = resolveSudanLocality(String(r.Locality ?? r.locality ?? ''), st);
        if (!loc) continue;
        const total = Math.max(0, Number(r.Target_Total ?? r.target_total ?? r.Target ?? 0) || 0);
        const sup = Math.max(0, Number(r.Target_Supervisors ?? r.target_supervisors ?? 0) || 0);
        const coord = Math.max(0, Number(r.Target_Coordinators ?? r.target_coordinators ?? 0) || 0);
        const en = Math.max(0, Number(r.Target_Enumerators ?? r.target_enumerators ?? 0) || 0);
        nextDrafts[`${loc.state.id}::${loc.locality.id}`] = {
          total: Math.max(total, sup + coord + en),
          sup,
          coord,
          en,
        };
        matched++;
      }
      setDrafts(nextDrafts);
      toast({
        title: 'Targets imported into draft',
        description: `Matched ${matched} localities. Review and click Save Targets to apply.`,
      });
    } catch (e) {
      toast({ title: 'Excel import failed', description: (e as Error).message, variant: 'destructive' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[88vh] flex flex-col gap-3">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Target className="w-4 h-4 text-teal-600" />
            Locality Staffing Targets
          </DialogTitle>
          <DialogDescription>
            Set target headcounts per locality so coverage percentages and shortfalls reflect your operational staffing plan. Localities with 0 personnel are always flagged as Critical Gaps.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search state or locality…"
              className="pl-8 h-8 text-xs"
            />
          </div>
          <Select value={hubFilter} onValueChange={v => { setHubFilter(v); setStateFilter('__all__'); }}>
            <SelectTrigger className="w-[170px] h-8 text-xs"><SelectValue placeholder="All Hubs" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All Hubs</SelectItem>
              {hubs.map(h => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={stateFilter} onValueChange={setStateFilter}>
            <SelectTrigger className="w-[170px] h-8 text-xs"><SelectValue placeholder="All States" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All States</SelectItem>
              {statesForHub.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button type="button" size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={downloadTemplate}>
            <Download className="w-3.5 h-3.5" />Template
          </Button>
          <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium cursor-pointer">
            <Upload className="w-3.5 h-3.5" />Import Excel
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) void handleImportExcel(file);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto border border-slate-200 rounded-lg">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10">
              <tr>
                <th className="text-left px-3 py-2 font-semibold text-slate-600">Hub</th>
                <th className="text-left px-3 py-2 font-semibold text-slate-600">State</th>
                <th className="text-left px-3 py-2 font-semibold text-slate-600">Locality</th>
                <th className="text-center px-2 py-2 font-semibold text-slate-600">Active</th>
                <th className="text-center px-2 py-2 font-semibold text-slate-600">Target Total</th>
                <th className="text-center px-2 py-2 font-semibold text-slate-600">Sup.</th>
                <th className="text-center px-2 py-2 font-semibold text-slate-600">Coord.</th>
                <th className="text-center px-2 py-2 font-semibold text-slate-600">Enum.</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(l => {
                const v = getVal(l);
                const dirty = Boolean(drafts[keyFor(l)]);
                return (
                  <tr key={keyFor(l)} className={dirty ? 'bg-teal-50/40 border-b border-slate-100' : 'border-b border-slate-100 hover:bg-slate-50/60'}>
                    <td className="px-3 py-1.5 text-slate-500">{l.hubName}</td>
                    <td className="px-3 py-1.5 font-medium text-slate-700">{l.stateName}</td>
                    <td className="px-3 py-1.5 text-slate-800">{l.localityName}</td>
                    <td className="px-2 py-1.5 text-center font-semibold text-slate-700">{l.actualTotal}</td>
                    <td className="px-2 py-1.5 text-center">
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={v.total || ''}
                        placeholder="0"
                        onFocus={e => e.currentTarget.select()}
                        onChange={e => updateDraft(l, 'total', e.target.value)}
                        className={`h-8 w-20 px-2 mx-auto text-center text-sm font-semibold tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                          v.total > 0 ? 'text-slate-950 border-teal-400 bg-teal-50/40' : 'text-slate-500 bg-white'
                        }`}
                      />
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={v.sup || ''}
                        placeholder="0"
                        onFocus={e => e.currentTarget.select()}
                        onChange={e => updateDraft(l, 'sup', e.target.value)}
                        className={`h-8 w-20 px-2 mx-auto text-center text-sm font-semibold tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                          v.sup > 0 ? 'text-slate-950 border-slate-300 bg-white' : 'text-slate-500 bg-white'
                        }`}
                      />
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={v.coord || ''}
                        placeholder="0"
                        onFocus={e => e.currentTarget.select()}
                        onChange={e => updateDraft(l, 'coord', e.target.value)}
                        className={`h-8 w-20 px-2 mx-auto text-center text-sm font-semibold tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                          v.coord > 0 ? 'text-slate-950 border-slate-300 bg-white' : 'text-slate-500 bg-white'
                        }`}
                      />
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={v.en || ''}
                        placeholder="0"
                        onFocus={e => e.currentTarget.select()}
                        onChange={e => updateDraft(l, 'en', e.target.value)}
                        className={`h-8 w-20 px-2 mx-auto text-center text-sm font-semibold tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                          v.en > 0 ? 'text-slate-950 border-slate-300 bg-white' : 'text-slate-500 bg-white'
                        }`}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between pt-1">
          <p className="text-xs text-slate-500">
            {Object.keys(drafts).length > 0
              ? `${Object.keys(drafts).length} unsaved locality target change(s)`
              : `Showing ${filtered.length} of ${localities.length} localities`}
          </p>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="button" size="sm" disabled={saving || Object.keys(drafts).length === 0} onClick={() => void handleSave()} className="gap-1.5">
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save Targets
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
