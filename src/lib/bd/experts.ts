import type { Bid, Row } from './bids';

export interface Expert {
  id: string; full_name: string; email?: string | null; phone?: string | null; nationality?: string | null; residence?: string | null;
  profession?: string | null; specialisations?: string | null; years_experience?: number | null; qualifications?: string | null;
  countries?: string | null; memberships?: string | null; languages: Row[]; education: Row[]; employment: Row[]; assignments: Row[];
  relationship: 'staff' | 'consortium' | 'external'; partner_firm?: string | null; consent_on?: string | null; consent_note?: string | null;
  summary?: string | null; training?: string | null; computer_skills?: string | null; publications?: string | null; referees?: string | null;
  sectors?: string[];
  availability?: 'now' | 'from' | 'no' | null; available_from?: string | null; linkedin?: string | null;
  updated_at?: string;
}
/** Only people who can edit experts can read these. */
export interface ExpertPrivate { daily_rate?: number | null; rate_currency?: string | null; rating?: number | null; notes?: string | null }
export const AVAILABILITY = { now: 'Available now', from: 'Available from a date', no: 'Not available' } as const;
export const RATINGS = ['1 · Poor', '2 · Below expectations', '3 · Good', '4 · Very good', '5 · Excellent'];

/** A date that has arrived counts as available now; empty when nobody has said. */
export function availabilityLabel(e: Partial<Expert>, today = new Date().toISOString().slice(0, 10)): string {
  if (e.availability === 'from') return !e.available_from ? 'Available later' : e.available_from <= today ? AVAILABILITY.now : `From ${e.available_from}`;
  return e.availability ? AVAILABILITY[e.availability] : '';
}
/** Always a web address, so a typed value can never run as script. */
export const webLink = (value: string) => (/^https?:\/\//i.test(value) ? value : `https://${value}`);
export interface ExpertFile { id: string; expert_id: string; kind: 'cv' | 'certificate' | 'letter' | 'photo'; path: string; name: string; uploaded_at: string }
export const RELATIONSHIPS = { staff: 'PACT staff', consortium: 'Consortium', external: 'External' } as const;
export const SYSTEM_CV = 'CV created in PACT';
/** The repeating tables on an expert record: columns are [key, label, input type]. */
export const EXPERT_LISTS: { key: 'languages' | 'education' | 'employment' | 'assignments'; title: string; columns: [string, string, string?][] }[] = [
  { key: 'languages', title: 'Languages', columns: [['language', 'Language'], ['speaking', 'Speaking level'], ['reading', 'Reading level'], ['writing', 'Writing level']] },
  { key: 'education', title: 'Education', columns: [['degree', 'Degree or diploma'], ['institution', 'Institution'], ['year', 'Year']] },
  { key: 'employment', title: 'Employment record', columns: [['from', 'From', 'month'], ['to', 'To (empty if current)', 'month'], ['employer', 'Employer'], ['position', 'Position'], ['country', 'Country'], ['duties', 'Main duties']] },
  { key: 'assignments', title: 'Relevant assignments', columns: [['name', 'Assignment'], ['year', 'Year'], ['client', 'Client'], ['location', 'Country'], ['role', 'Role'], ['description', 'What they did']] },
];

export interface TenderEntry { bid: Bid; position: string; role: string; cv: string; state: string; live: boolean }

const ENDED = ['won', 'lost', 'no_go', 'cancelled', 'deadline_missed', 'shortlisted'];
/** "Proposed" until the bid is actually submitted, so a name on a draft is not counted as an application. */
function tenderState(b: Bid): string {
  if (b.status === 'won') return 'Won';
  if (b.status === 'lost') return 'Lost';
  if (b.status === 'shortlisted') return 'Shortlisted';
  if (b.status === 'no_go' || b.status === 'deadline_missed') return 'Not submitted';
  if (b.status === 'cancelled') return b.client_submitted_at ? 'Cancelled' : 'Not submitted';
  return b.client_submitted_at ? 'Submitted' : 'Proposed';
}

export function tenderHistory(expertId: string, bids: Bid[]): TenderEntry[] {
  return bids.flatMap(bid => (bid.form?.experts ?? []).filter(r => r.expert_id === expertId).map(r => ({
    bid, position: r.position ?? '', role: r.role ?? '', cv: r.cv ?? '', state: tenderState(bid), live: !ENDED.includes(bid.status),
  })));
}

/** True when the person is on two or more bids that are still running. */
export const overlapping = (history: TenderEntry[]) => new Set(history.filter(h => h.live).map(h => h.bid.id)).size > 1;

const words = (name: string) => name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort().join(' ');
const digits = (phone?: string | null) => (phone ?? '').replace(/\D/g, '').slice(-9);
export function duplicatesOf(candidate: Partial<Expert>, experts: Expert[]): Expert[] {
  const name = words(candidate.full_name ?? '');
  const email = candidate.email?.trim().toLowerCase();
  const phone = digits(candidate.phone);
  return experts.filter(e => e.id !== candidate.id && (
    (!!name && words(e.full_name) === name) || (!!email && e.email?.trim().toLowerCase() === email) || (phone.length >= 7 && digits(e.phone) === phone)));
}

export const latestPhoto = (expertId: string, files: ExpertFile[]) =>
  files.filter(f => f.expert_id === expertId && f.kind === 'photo').sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at))[0] ?? null;

/** Newest uploaded CV, or null when none has been uploaded. */
export const latestCv = (expertId: string, files: ExpertFile[]) =>
  files.filter(f => f.expert_id === expertId && f.kind === 'cv').sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at))[0] ?? null;

export function cvStatus(expert: Expert, files: ExpertFile[], now = Date.now()): 'none' | 'old' | 'current' {
  const uploaded = latestCv(expert.id, files)?.uploaded_at;
  // A record with an employment history can be exported as a CV, so its last update counts too
  const created = expert.employment?.length ? expert.updated_at : undefined;
  const latest = [uploaded, created].filter(Boolean).map(d => Date.parse(d as string)).sort((a, b) => b - a)[0];
  if (!latest) return 'none';
  return now - latest > 365 * 86400000 ? 'old' : 'current';
}

export interface ExpertFilter { text: string; country: string; language: string; minYears: string; tender: string; relationship: string; sector?: string; available?: string }
export function filterExperts(experts: Expert[], bids: Bid[], f: ExpertFilter): Expert[] {
  const has = (value: string, term: string) => value.toLowerCase().includes(term.trim().toLowerCase());
  return experts.filter(e => {
    const tenders = f.tender.trim() ? tenderHistory(e.id, bids).map(h => `bd ${h.bid.bd_no} ${h.bid.title} ${h.bid.client_name ?? ''}`).join(' | ') : '';
    return has([e.full_name, e.profession, e.specialisations, e.qualifications].join(' '), f.text)
      && has([e.countries, e.nationality, e.residence].join(' '), f.country)
      && has(e.languages.map(l => l.language).join(' '), f.language)
      && (!f.minYears || (e.years_experience ?? -1) >= Number(f.minYears))
      && (!f.relationship || e.relationship === f.relationship)
      && (!f.sector || !!e.sectors?.includes(f.sector))
      && (!f.available || availabilityLabel(e) === AVAILABILITY.now)
      && (!f.tender.trim() || has(tenders, f.tender));
  });
}
