import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Columns2,
  FileImage,
  History,
  Search,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { flattenOdkRecordForDisplay } from './odkFormFieldLabels';
import type { OdkChangeLogItem, OdkSubmissionComparisonPair } from './odkChangeTracker';

interface OdkUpdatesPanelProps {
  changes: OdkChangeLogItem[];
  comparisonPairs: OdkSubmissionComparisonPair[];
  canAccessDocuments: boolean;
}

export function OdkUpdatesPanel({
  changes,
  comparisonPairs,
  canAccessDocuments,
}: OdkUpdatesPanelProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'info' | 'docs'>('all');
  const [activePair, setActivePair] = useState<OdkSubmissionComparisonPair | null>(null);
  const [onlyChangedInModal, setOnlyChangedInModal] = useState(true);

  const filteredChanges = useMemo(() => {
    const q = search.trim().toLowerCase();
    return changes.filter(ch => {
      const isDoc = ch.changeType === 'document_replaced' || ch.changeType === 'document_uploaded';
      if (typeFilter === 'info' && isDoc) return false;
      if (typeFilter === 'docs' && !isDoc) return false;
      if (q) {
        const hay = `${ch.personName} ${ch.fieldLabel} ${ch.sectionLabel} ${ch.oldValue ?? ''} ${ch.newValue ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [changes, search, typeFilter]);

  const docChangesCount = useMemo(
    () => changes.filter(c => c.changeType === 'document_replaced' || c.changeType === 'document_uploaded').length,
    [changes],
  );

  // Build aligned Old vs New rows for the side-by-side comparison modal
  const sideBySideRows = useMemo(() => {
    if (!activePair) return [];
    const oldSections = flattenOdkRecordForDisplay(activePair.oldSubmission.raw_data);
    const newSections = flattenOdkRecordForDisplay(activePair.newSubmission.raw_data);
    const oldMap = new Map<string, { section: string; label: string; value: string }>();
    const newMap = new Map<string, { section: string; label: string; value: string }>();

    for (const sec of oldSections) {
      for (const e of sec.entries) {
        oldMap.set(`${sec.sectionTitle}::${e.label}`, { section: sec.sectionTitle, label: e.label, value: e.value });
      }
    }
    for (const sec of newSections) {
      for (const e of sec.entries) {
        newMap.set(`${sec.sectionTitle}::${e.label}`, { section: sec.sectionTitle, label: e.label, value: e.value });
      }
    }

    const keys = new Set([...oldMap.keys(), ...newMap.keys()]);
    const rows: Array<{ section: string; label: string; oldVal: string; newVal: string; changed: boolean }> = [];
    for (const k of keys) {
      const o = oldMap.get(k);
      const n = newMap.get(k);
      const section = n?.section ?? o?.section ?? 'Form Details';
      const label = n?.label ?? o?.label ?? k;
      const oldVal = o?.value ?? '—';
      const newVal = n?.value ?? '—';
      // Hide document filename rows if user cannot access documents
      const isDocSection = section.includes('Identification Documents') || section.includes('Profile Photo');
      if (isDocSection && !canAccessDocuments) continue;
      rows.push({
        section,
        label,
        oldVal,
        newVal,
        changed: oldVal !== newVal,
      });
    }
    return onlyChangedInModal ? rows.filter(r => r.changed) : rows;
  }, [activePair, canAccessDocuments, onlyChangedInModal]);

  return (
    <div className="space-y-4">
      {/* Updated Staff Comparison Cards */}
      {comparisonPairs.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-indigo-600" />
              Staff With Updated Forms ({comparisonPairs.length})
            </h3>
            <span className="text-[11px] text-slate-500">Click Compare to view Old Form vs Updated Form side-by-side</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {comparisonPairs.map(pair => (
              <div
                key={pair.personKey}
                className="rounded-xl border border-indigo-200 bg-white p-3.5 shadow-sm flex flex-col justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900">{pair.personName}</p>
                      <p className="text-[11px] text-slate-500">
                        {pair.newSubmission.resolvedHubName} · {pair.newSubmission.resolvedStateName} · {pair.newSubmission.resolvedLocalityName}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-bold shrink-0">
                      {pair.changes.length} change{pair.changes.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-slate-500 pt-1">
                    <span>Old: {pair.oldSubmission.timestamp ? new Date(pair.oldSubmission.timestamp).toLocaleDateString() : '—'}</span>
                    <ArrowRight className="w-3 h-3 text-slate-400" />
                    <span className="font-semibold text-emerald-700">
                      Updated: {pair.newSubmission.timestamp ? new Date(pair.newSubmission.timestamp).toLocaleDateString() : '—'}
                    </span>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setOnlyChangedInModal(true);
                    setActivePair(pair);
                  }}
                  className="w-full h-8 text-xs font-semibold gap-1.5 bg-[#0F2041] hover:bg-[#1D3461]"
                >
                  <Columns2 className="w-3.5 h-3.5 text-teal-300" />
                  Compare Old vs Updated Form
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {([
            { id: 'all', label: `All Changes (${changes.length})` },
            { id: 'info', label: `Info Updated (${changes.length - docChangesCount})` },
            ...(canAccessDocuments ? [{ id: 'docs' as const, label: `Documents (${docChangesCount})` }] : []),
          ] as const).map(f => (
            <button
              key={f.id}
              type="button"
              onClick={() => setTypeFilter(f.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                typeFilter === f.id ? 'bg-[#0F2041] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="relative min-w-[230px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search person, field, old or new value…"
            className="pl-8 h-8 text-xs"
          />
        </div>
      </div>

      {/* Direct Old Data vs Updated Data Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
        {filteredChanges.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <History className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">
              {changes.length === 0 ? 'No form updates detected yet' : 'No changes match your filter'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Whenever a staff member submits an Update form in ODK Central, every changed field and newly uploaded document will appear here side-by-side showing Old Data vs Updated Data.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold whitespace-nowrap">Staff Member</th>
                  <th className="text-left px-3 py-2.5 font-semibold">Field Changed</th>
                  <th className="text-left px-3 py-2.5 font-semibold">Type</th>
                  <th className="text-left px-3 py-2.5 font-semibold">Old Data</th>
                  <th className="text-left px-3 py-2.5 font-semibold">Updated Data</th>
                  <th className="text-left px-3 py-2.5 font-semibold">Updated On</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Compare</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredChanges.map(ch => {
                  const isDoc = ch.changeType === 'document_replaced' || ch.changeType === 'document_uploaded';
                  const matchingPair = comparisonPairs.find(p => p.personKey === ch.personKey);
                  return (
                    <tr key={ch.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-bold text-slate-900 whitespace-nowrap" dir="auto">{ch.personName}</td>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-slate-800">{ch.fieldLabel}</p>
                        <p className="text-[10px] text-slate-400">{ch.sectionLabel}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            ch.changeType === 'document_replaced'
                              ? 'bg-amber-100 text-amber-800'
                              : ch.changeType === 'document_uploaded'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-indigo-100 text-indigo-800'
                          }`}
                        >
                          {isDoc ? <FileImage className="w-3 h-3" /> : <Sparkles className="w-3 h-3" />}
                          {ch.changeType === 'document_replaced'
                            ? 'Doc Replaced'
                            : ch.changeType === 'document_uploaded'
                            ? 'New Doc'
                            : 'Info Updated'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 max-w-[200px]">
                        {ch.oldValue ? (
                          <span className="inline-block px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200/80 line-through break-words">
                            {isDoc ? 'Previous upload' : ch.oldValue}
                          </span>
                        ) : (
                          <span className="text-slate-400 italic">Empty</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 max-w-[220px]">
                        <span className="inline-block px-2 py-0.5 rounded bg-emerald-50 text-emerald-900 border border-emerald-200 font-semibold break-words">
                          {isDoc ? 'New file uploaded' : ch.newValue ?? '—'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-500 whitespace-nowrap">
                        {new Date(ch.detectedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {matchingPair ? (
                          <button
                            type="button"
                            onClick={() => {
                              setOnlyChangedInModal(true);
                              setActivePair(matchingPair);
                            }}
                            className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-semibold"
                          >
                            <Columns2 className="w-3.5 h-3.5" />Side-by-Side
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Side-by-Side Old Form vs Updated Form Comparison Modal */}
      {activePair && (
        <Dialog open onOpenChange={() => setActivePair(null)}>
          <DialogContent className="z-[300] max-w-4xl max-h-[88vh] flex flex-col gap-3">
            <DialogHeader>
              <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
                <div>
                  <DialogTitle className="flex items-center gap-2 text-base">
                    <Columns2 className="w-4 h-4 text-indigo-600" />
                    Old Form vs Updated Form — {activePair.personName}
                  </DialogTitle>
                  <DialogDescription className="text-xs mt-0.5">
                    Comparing previous submission ({activePair.oldSubmission.timestamp ? new Date(activePair.oldSubmission.timestamp).toLocaleString() : '—'}) against updated submission ({activePair.newSubmission.timestamp ? new Date(activePair.newSubmission.timestamp).toLocaleString() : '—'})
                  </DialogDescription>
                </div>
                <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 border border-slate-200 text-xs">
                  <button
                    type="button"
                    onClick={() => setOnlyChangedInModal(true)}
                    className={`px-2.5 py-1 rounded-md font-semibold ${
                      onlyChangedInModal ? 'bg-[#0F2041] text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Changed Only
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnlyChangedInModal(false)}
                    className={`px-2.5 py-1 rounded-md font-semibold ${
                      !onlyChangedInModal ? 'bg-[#0F2041] text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    All Fields
                  </button>
                </div>
              </div>
            </DialogHeader>

            <div className="flex-1 min-h-0 overflow-y-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10">
                  <tr>
                    <th className="text-left px-3 py-2 font-semibold text-slate-600 w-1/3">Form Field</th>
                    <th className="text-left px-3 py-2 font-semibold text-rose-700 w-1/3 bg-rose-50/50">Old Data</th>
                    <th className="text-left px-3 py-2 font-semibold text-emerald-800 w-1/3 bg-emerald-50/50">Updated Data</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sideBySideRows.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-10 text-center text-slate-400">
                        No differences found between these two submissions.
                      </td>
                    </tr>
                  ) : (
                    sideBySideRows.map((row, idx) => (
                      <tr key={`${row.section}-${row.label}-${idx}`} className={row.changed ? 'bg-amber-50/30' : ''}>
                        <td className="px-3 py-2 align-top">
                          <p className="font-semibold text-slate-800">{row.label}</p>
                          <p className="text-[10px] text-slate-400">{row.section}</p>
                        </td>
                        <td className={`px-3 py-2 align-top break-words ${row.changed ? 'bg-rose-50/50 text-rose-900' : 'text-slate-600'}`}>
                          {row.changed && row.oldVal !== '—' ? (
                            <span className="line-through">{row.oldVal}</span>
                          ) : (
                            row.oldVal
                          )}
                        </td>
                        <td className={`px-3 py-2 align-top break-words ${row.changed ? 'bg-emerald-50/60 text-emerald-950 font-semibold' : 'text-slate-700'}`}>
                          {row.newVal}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
