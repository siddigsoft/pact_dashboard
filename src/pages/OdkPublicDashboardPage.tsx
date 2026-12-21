import { Radio } from 'lucide-react';
import OdkFieldTeamCoverage from './OdkFieldTeamCoverage';

const PACT_LOGO_URL = '/pact-logo.png';

export default function OdkPublicDashboardPage() {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-[#0F2041] text-white px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-2.5">
          <img
            src={PACT_LOGO_URL}
            alt="PACT"
            style={{ height: '24px', width: 'auto', objectFit: 'contain', filter: 'brightness(0) invert(1)' }}
          />
          <span className="text-sm font-semibold tracking-tight">PACT · ODK Live Submissions Dashboard</span>
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 px-2 py-0.5 rounded-full">
            <Radio className="w-2.5 h-2.5 animate-pulse" />
            Public Live View
          </span>
        </div>
        <span className="text-[11px] text-slate-300">Read-only · Auto-updated from ODK Central</span>
      </header>
      <main className="max-w-7xl mx-auto p-4 sm:p-6">
        <OdkFieldTeamCoverage publicMode />
      </main>
    </div>
  );
}
