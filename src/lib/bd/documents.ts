/**
 * Documents usually asked for in UN notices (UNGM) and similar tenders. A guide only:
 * each notice's own list of documents is what counts.
 */
export interface DocItem { key: string; name: string; hint: string; ifAsked?: boolean }

const REGISTRATION: DocItem = { key: 'registration', name: 'Company registration certificate', hint: 'Certificate of incorporation or legal registration' };
const FINANCIALS: DocItem = { key: 'financials', name: 'Audited financial statements', hint: 'Usually the last two or three years' };
const EXPERIENCE: DocItem = { key: 'experience', name: 'Experience and client references', hint: 'Similar contracts, completion certificates, contacts' };
const CVS: DocItem = { key: 'cvs', name: 'CVs of key experts', hint: 'Signed CVs, with availability statements if asked' };
const TAX: DocItem = { key: 'tax', name: 'Tax registration or clearance', hint: 'Tax number or clearance certificate' };
const SIGNATORY: DocItem = { key: 'signatory', name: 'Authorised signatory letter', hint: 'Power of attorney for whoever signs the offer' };
const DECLARATION: DocItem = { key: 'declaration', name: 'Signed declarations', hint: 'Eligibility and UN Supplier Code of Conduct' };
const CONSORTIUM: DocItem = { key: 'consortium', name: 'Consortium or joint venture agreement', hint: 'Only when bidding with partners', ifAsked: true };
const SECURITY: DocItem = { key: 'security', name: 'Bid or proposal security', hint: 'Bank guarantee in the form requested', ifAsked: true };

/** What the client sends to us. */
export const CLIENT_DOCS: DocItem[] = [
  { key: 'notice', name: 'Notice and ToR', hint: 'REOI, RFP, ITB or RFQ document with the terms of reference' },
  { key: 'annexes', name: 'Annexes and forms', hint: 'Templates, contract terms and schedules', ifAsked: true },
  { key: 'clarifications', name: 'Clarifications and amendments', hint: 'Questions, answers and deadline changes', ifAsked: true },
];

const LISTS: Record<'eoi' | 'proposal' | 'tender' | 'quote', { title: string; docs: DocItem[] }> = {
  eoi: { title: 'Expression of interest', docs: [
    { key: 'eoi-letter', name: 'Expression of interest letter', hint: 'Signed cover letter or the EOI form' },
    { key: 'profile', name: 'Company profile', hint: 'Capabilities, offices and staff' },
    REGISTRATION, EXPERIENCE, FINANCIALS, CVS, TAX, CONSORTIUM,
  ] },
  proposal: { title: 'Proposal (RFP)', docs: [
    { key: 'submission-form', name: 'Proposal submission form', hint: 'Signed cover form from the RFP' },
    { key: 'technical', name: 'Technical proposal', hint: 'Methodology, work plan and team' },
    { key: 'financial', name: 'Financial proposal', hint: 'A separate file, often password protected' },
    CVS, EXPERIENCE, REGISTRATION, FINANCIALS, TAX, SIGNATORY, DECLARATION, CONSORTIUM, SECURITY,
  ] },
  tender: { title: 'Tender / invitation to bid', docs: [
    { key: 'submission-form', name: 'Bid submission form', hint: 'Signed cover form from the tender' },
    { key: 'compliance', name: 'Technical offer and compliance sheet', hint: 'How each specification is met' },
    { key: 'financial', name: 'Price schedule', hint: 'Unit and total prices in the form given' },
    EXPERIENCE, REGISTRATION, FINANCIALS, TAX, SIGNATORY, DECLARATION,
    { key: 'manufacturer', name: 'Manufacturer’s authorisation', hint: 'For goods supplied on a maker’s behalf', ifAsked: true },
    CONSORTIUM, SECURITY,
  ] },
  quote: { title: 'Request for quotation (RFQ)', docs: [
    { key: 'financial', name: 'Signed quotation', hint: 'Prices, validity and delivery time' },
    { key: 'compliance', name: 'Specification compliance', hint: 'Confirmation of what is offered' },
    REGISTRATION, EXPERIENCE, TAX, DECLARATION,
    { key: 'bank', name: 'Bank details form', hint: 'Payment account information', ifAsked: true },
  ] },
};

export function checklistFor(category?: string | null, submissionType?: string | null) {
  const c = (category ?? '').toUpperCase();
  if (c === 'EOI') return LISTS.eoi;
  if (c === 'RFP') return LISTS.proposal;
  if (c === 'TENDER' || c === 'ITB') return LISTS.tender;
  if (c === 'RFQ') return LISTS.quote;
  return submissionType === 'EOI' ? LISTS.eoi : LISTS.proposal;
}

/** The checklist item is kept in the stored file name: <time>__doc-<key>--<name>. */
export function readStoredName(stored: string) {
  const [, time = '', key = '', name = stored] = /^(?:(\d+)__)?(?:doc-([a-z]+(?:-[a-z]+)*)--)?(.*)$/.exec(stored) ?? [];
  return { at: time ? Number(time) : null, key: key || null, name };
}

/** A unique, plain-ASCII storage name that still reads like the original. */
export function storageName(name: string, docKey?: string) {
  const ext = /\.[a-z0-9]{1,8}$/i.exec(name)?.[0] ?? '';
  const stem = name.slice(0, name.length - ext.length).replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'file';
  return `${Date.now()}__${docKey ? `doc-${docKey}--` : ''}${stem}${ext}`;
}
