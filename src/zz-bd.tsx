import { createRoot } from 'react-dom/client';
import './index.css';
import { Reports } from '@/components/bd/Reports';
import { DEFAULT_BD_CONFIG } from '@/lib/bd/settings';
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
const st = ['draft', 'smt_review', 'preparation', 'quality_check', 'submitted', 'won', 'lost'];
const bids: any[] = st.map((status, i) => ({ id: `b${i}`, bd_no: i + 1, status, title: `Sample opportunity ${i + 1}`, client_name: ['UNDP', 'WFP'][i % 2], category: 'RFP', priority: 'High', country: 'Sudan', deadline: day(i * 3 + 1), deadline_offset: '+02:00', created_at: day(-20), decided_at: day(-10), form: {} }));
const data: any = { bids, tasks: [{ id: 't', bid_id: 'b2', name: 'Budget', owner: 'owner_finance', due: day(2).slice(0, 10), kind: 'work', done_at: null }], decisions: [], config: DEFAULT_BD_CONFIG, members: [{ role: 'owner_finance', user_id: 'u' }], people: { u: 'Sample Person' } };
createRoot(document.getElementById('root')!).render(<div style={{ padding: 16 }}><Reports data={data} open={() => {}} /></div>);
