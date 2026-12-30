import { useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppContext } from '@/context/AppContext';
import { useBdAccess, type BdAccess } from '@/hooks/use-bd-access';
import { BidDetail } from '@/components/bd/BidDetail';
import { BidForm } from '@/components/bd/BidForm';
import { Overview, SelectedProjects } from '@/components/bd/Dashboards';
import { Register } from '@/components/bd/Register';
import { useBdData } from '@/components/bd/data';
import BdPipelineSettings from './BdPipelineSettings';

const Message = ({ text }: { text: string }) => <p className="p-6 text-sm">{text}</p>;

function Pipeline({ access, userId }: { access: BdAccess; userId?: string }) {
  const [params, setParams] = useSearchParams();
  const { data, problem, reload } = useBdData();
  const tab = params.get('tab') ?? 'overview';
  const bidId = params.get('bid');
  const editing = params.get('edit') === '1';
  const go = (next: Record<string, string>) => setParams({ tab, ...next });
  const open = (id: string) => go({ bid: id });

  const tabs = [['overview', 'Executive & SMT'], ['selected', 'Selected projects'], ['register', 'Register'], ...(access.admin ? [['settings', 'Settings']] : [])];
  const bid = data?.bids.find(b => b.id === bidId);

  let body: React.ReactNode;
  if (tab === 'settings') body = <BdPipelineSettings />;
  else if (problem) body = <div className="space-y-2"><p className="text-sm text-destructive">{problem}</p><Button type="button" variant="outline" onClick={() => void reload()}>Reload</Button></div>;
  else if (!data) body = <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  else if (access.edit && (bidId === 'new' || (bid && editing))) body = <BidForm key={bidId} bid={bid ?? null} data={data} onDone={async id => { await reload(); go(id ? { bid: id } : {}); }} />;
  else if (bid) body = <BidDetail key={bid.id} bid={bid} data={data} access={access} reload={reload} onBack={() => go({})} open={open} onEdit={() => go({ bid: bid.id, edit: '1' })} />;
  else if (tab === 'register') body = <Register data={data} canEdit={access.edit} open={open} create={() => go({ bid: 'new' })} />;
  else if (tab === 'selected') body = <SelectedProjects data={data} open={open} />;
  else body = <Overview data={data} open={open} userId={userId} />;

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">BD Pipeline</h1>
        <div className="flex flex-wrap gap-2">
          {tabs.map(([key, label]) => <Button key={key} type="button" size="sm" variant={tab === key ? 'default' : 'outline'} onClick={() => setParams({ tab: key })}>{label}</Button>)}
        </div>
      </div>
      {access.admin && !access.edit && tab === 'register' && <p className="text-xs text-muted-foreground">To add opportunities, add yourself as BD lead or BD member in Settings.</p>}
      {body}
    </div>
  );
}

export default function BdPipeline() {
  const { currentUser } = useAppContext();
  const { data: access, isLoading, error } = useBdAccess(currentUser?.id);
  if (isLoading) return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  if (error || !access) return <Message text="The BD Pipeline database is not ready. Run the BD Pipeline SQL files in Supabase (settings, bids, then delivery), then reload." />;
  if (!access.view) return <Message text="You are not on the BD team or an approver. Ask an administrator to add you in the BD Pipeline settings." />;
  return <Pipeline access={access} userId={currentUser?.id} />;
}
