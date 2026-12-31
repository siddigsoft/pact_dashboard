import { useSearchParams } from 'react-router-dom';
import { Briefcase, ClipboardList, Download, FileSpreadsheet, LayoutDashboard, ListChecks, Plus, RefreshCw, Settings, Users, BarChart3 } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Button } from '@/components/ui/button';
import { useAppContext } from '@/context/AppContext';
import { useBdAccess, type BdAccess } from '@/hooks/use-bd-access';
import { BidDetail } from '@/components/bd/BidDetail';
import { BidForm } from '@/components/bd/BidForm';
import { Overview, SelectedProjects } from '@/components/bd/Dashboards';
import { Register, registerRow } from '@/components/bd/Register';
import { ReportExportGate } from '@/components/auth/ReportExportGate';
import { exportToExcel } from '@/utils/report-export';
import { IN_PROGRESS, OPEN, daysLeft, type Bid } from '@/lib/bd/bids';
import { useBdData } from '@/components/bd/data';
import { Experts } from '@/components/bd/Experts';
import { Reports } from '@/components/bd/Reports';
import { ReminderSettings } from '@/components/bd/ReminderSettings';
import { LoadingBar, ScreenSkeleton, BD_BUTTONS } from '@/components/bd/ui';
import BdPipelineSettings from './BdPipelineSettings';

const Message = ({ text }: { text: string }) => <p className="p-6 text-sm">{text}</p>;

function exportPdf(bids: Bid[]) {
  const doc = new jsPDF({ orientation: 'landscape' });
  const columns = ['BD No.', 'Category', 'Client / market', 'Opportunity', 'Country', 'Sectors', 'Go/No-Go', 'Priority', 'Deadline', 'Status'] as const;
  doc.setFontSize(14);
  doc.text(`PACT BD Pipeline · ${new Date().toLocaleDateString()}`, 14, 14);
  autoTable(doc, {
    startY: 20, head: [[...columns]], body: bids.map(b => columns.map(c => String(registerRow(b)[c]))),
    styles: { fontSize: 8 }, headStyles: { fillColor: [15, 32, 65] },
  });
  doc.save('BD_pipeline.pdf');
}

function Pipeline({ access, userId }: { access: BdAccess; userId?: string }) {
  const [params, setParams] = useSearchParams();
  const { data, problem, reload, loading } = useBdData();
  const tab = params.get('tab') ?? 'overview';
  const bidId = params.get('bid');
  const editing = params.get('edit') === '1';
  const go = (next: Record<string, string>) => setParams({ tab, ...next });
  const open = (id: string) => go({ bid: id });

  const bids = data?.bids ?? [];
  const tabs = [
    { key: 'overview', label: 'Executive & SMT', icon: LayoutDashboard },
    { key: 'selected', label: `Selected projects${data ? ` (${bids.filter(b => IN_PROGRESS.includes(b.status)).length})` : ''}`, icon: ListChecks },
    { key: 'register', label: `Register${data ? ` (${bids.length})` : ''}`, icon: ClipboardList },
    { key: 'reports', label: 'Reports', icon: BarChart3 },
    ...(access.admin || access.roles.some(r => /^(bd_|approver_|final_signer)/.test(r))
      ? [{ key: 'experts', label: `Experts${data?.experts ? ` (${data.experts.length})` : ''}`, icon: Users }] : []),
    ...(access.admin ? [{ key: 'settings', label: 'Settings', icon: Settings }] : []),
  ];
  const create = access.edit && data ? () => setParams({ tab, bid: 'new' }) : undefined;
  const soon = bids.filter(b => { const d = daysLeft(b); return OPEN.includes(b.status) && d !== null && d >= 0 && d <= 14; }).length;
  const bid = data?.bids.find(b => b.id === bidId);

  let body: React.ReactNode;
  if (tab === 'settings') body = <><BdPipelineSettings onSaved={() => void reload()} />{access.admin && <ReminderSettings />}</>;
  else if (problem && !data) body = <div className="space-y-2"><p className="text-sm text-destructive">{problem}</p><Button type="button" variant="outline" onClick={() => void reload()}>Reload</Button></div>;
  else if (!data) body = <ScreenSkeleton shape={bidId ? 'form' : tab === 'register' || tab === 'experts' ? 'table' : tab === 'selected' ? 'cards' : 'dashboard'} />;
  else if (tab === 'experts' && tabs.some(t => t.key === 'experts') && !bidId) body = (
    <Experts data={data} canEdit={access.edit || access.admin} selected={params.get('expert')} reload={reload}
      select={id => go(id ? { expert: id } : {})} openBid={open} />
  );
  else if (access.edit && (bidId === 'new' || (bid && editing))) body = <BidForm key={bidId} bid={bid ?? null} data={data} onDone={async id => { await reload(); go(id ? { bid: id } : {}); }} />;
  else if (bid) body = <BidDetail key={bid.id} bid={bid} data={data} access={access} reload={reload} onBack={() => go({})} open={open} onEdit={() => go({ bid: bid.id, edit: '1' })} />;
  else if (tab === 'register') body = <Register data={data} canEdit={access.edit} open={open} create={() => go({ bid: 'new' })} />;
  else if (tab === 'reports') body = <Reports data={data} open={open} />;
  else if (tab === 'selected') body = <SelectedProjects data={data} open={open} />;
  else body = <Overview data={data} open={open} userId={userId} create={create} />;

  return (
    <div className={`p-4 md:p-6 space-y-4 ${BD_BUTTONS}`}>
      <div className="rounded-xl bg-gradient-to-r from-[#0F2041] via-[#1D3461] to-[#0f5e59] p-5 text-white shadow-sm">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-200">
          <Briefcase className="h-3 w-3" />Business development
        </span>
        <h1 className="mt-1.5 text-xl font-bold tracking-tight sm:text-2xl">PACT BD Pipeline</h1>
        <p className="text-xs text-slate-200">
          {data ? `${bids.length} opportunities · ${bids.filter(b => OPEN.includes(b.status)).length} open · ${soon} due within 14 days · ${data.pending.length} waiting for your decision` : 'Loading…'}
        </p>
        <div className="mt-3 flex flex-wrap gap-2 border-t border-white/10 pt-3">
          {create && (
            <Button type="button" size="sm" onClick={create} className="h-8 gap-1.5 bg-emerald-500 text-xs font-semibold text-slate-950 hover:bg-emerald-400">
              <Plus className="h-3.5 w-3.5" />New opportunity
            </Button>
          )}
          <Button type="button" size="sm" disabled={loading} onClick={() => void reload()} className="h-8 gap-1.5 border border-white/20 bg-white/15 text-xs text-white hover:bg-white/25">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} />Refresh
          </Button>
          <ReportExportGate resource="crm">
            <Button type="button" size="sm" variant="secondary" disabled={!bids.length} onClick={() => exportToExcel(bids.map(registerRow), 'BD Pipeline', 'BD_pipeline.xlsx')} className="h-8 gap-1.5 bg-white text-xs text-slate-900 hover:bg-slate-100">
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />Excel
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled={!bids.length} onClick={() => exportPdf(bids)} data-testid="button-export-bd-pdf" className="h-8 gap-1.5 bg-white text-xs text-slate-900 hover:bg-slate-100">
              <Download className="h-3.5 w-3.5 text-indigo-700" />PDF
            </Button>
          </ReportExportGate>
        </div>
      </div>
      <div className="flex gap-1 overflow-x-auto rounded-xl border bg-card p-2 shadow-sm">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button key={key} type="button" onClick={() => setParams({ tab: key })}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold ${tab === key ? 'bg-[#0F2041] text-white' : 'text-muted-foreground hover:bg-muted'}`}>
            <Icon className="h-4 w-4" />{label}
          </button>
        ))}
      </div>
      {access.admin && !access.edit && tab === 'register' && <p className="text-xs text-muted-foreground">To add opportunities, add yourself as BD lead or BD member in Settings.</p>}
      <LoadingBar active={loading && !!data} />
      {problem && data && tab !== 'settings' && <p role="alert" className="text-sm text-destructive">Not updated: {problem} Press Refresh.</p>}
      {body}
    </div>
  );
}

export default function BdPipeline() {
  const { currentUser } = useAppContext();
  const { data: access, isLoading, error } = useBdAccess(currentUser?.id);
  if (isLoading) return <div className="p-4 md:p-6"><ScreenSkeleton /></div>;
  if (error || !access) return <Message text="The BD Pipeline database is not ready. Run the BD Pipeline SQL files in Supabase (settings, bids, then delivery), then reload." />;
  if (!access.view) return <Message text="You are not on the BD team or an approver. Ask an administrator to add you in the BD Pipeline settings." />;
  return <Pipeline access={access} userId={currentUser?.id} />;
}
