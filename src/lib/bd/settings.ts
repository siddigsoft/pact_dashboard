/** BD Pipeline settings: shape, defaults from the approved plan, and checks. */

export const BD_ROLES = {
  bd_lead: 'BD lead',
  bd_member: 'BD members',
  approver_single: 'Single approver',
  approver_single_backup: 'Single approver backup',
  approver_business: 'Business or technical lead',
  approver_business_backup: 'Business or technical backup',
  approver_executive: 'Executive or finance lead',
  approver_executive_backup: 'Executive or finance backup',
  final_signer: 'Final signer (Director, CEO or COO)',
  owner_technical: 'Technical and M&E',
  owner_operations: 'Operations',
  owner_hr: 'HR',
  owner_ict: 'ICT',
  owner_finance: 'Finance',
  owner_compliance: 'Compliance',
} as const;

export type BdRole = keyof typeof BD_ROLES;
export interface BdMember { role: BdRole; user_id: string }

export interface BdConfig {
  approvals: {
    response_hours: number; short_response_hours: number; short_deadline_days: number;
    budget_threshold: number | null; currency: string;
  };
  scoring: { criteria: { label: string; weight: number }[]; green: number; amber: number };
  calendar: { weekend: number[]; holidays: string[]; weekend_work_days: number };
  schedule: { name: string; owner: BdRole; days_before: number }[];
  health: { red_days: number; amber_days: number; amber_task_days: number };
  lists: {
    categories: string[]; priorities: string[]; referrals: string[];
    countries: string[]; sectors: string[]; client_types: string[]; assignment_types: string[]; durations: string[];
    languages: string[]; channels: string[]; positions: string[];
    /** The field a person's profession belongs to; not the sectors of opportunities. */
    expert_sectors: string[];
  };
  /** A category's own score checks and task list; anything not set uses the default. */
  templates?: Record<string, BdTemplate>;
  away: string[];
  /** Extra fields an administrator wants filled before a bid goes to Go/No-Go (ids from OPTIONAL_FIELDS). */
  required: string[];
  /** Fields that must be filled when an expert is saved (ids from EXPERT_FIELDS). The name always is. */
  expert_required: string[];
  /** People who see the BD Pipeline page and nothing else. */
  only_users: string[];
}

/** Always required: the name to save a draft, the rest to send for Go/No-Go. */
export const FIXED_REQUIRED = ['title', 'client_name', 'category', 'deadline'];
export const OPTIONAL_FIELDS: [string, string][] = [
  ['submission_type', 'Submission type'], ['priority', 'Priority'], ['currency', 'Currency'], ['client_type', 'Client type'], ['country', 'Country or area'], ['objective', 'Objective'], ['sectors', 'Sectors'],
  ['assignment_type', 'Assignment type'], ['duration', 'Expected duration'], ['language', 'Proposal language'], ['channel', 'Submission channel'],
  ['start_date', 'Start date'], ['estimated_value', 'Estimated value'], ['task_responsible', 'Task responsible'],
  ['supporting_team', 'Supporting team'], ['referrals', 'Referred by'],
  ['about', 'About the project'], ['purpose', 'Assignment purpose and objective'], ['rationale', 'Project rationale and objective'], ['sow', 'Scope of work'],
  ['experts', 'Key experts'], ['support', 'Supporting roles'], ['deliverables', 'Deliverables'], ['partners', 'Consortium partners'], ['writing', 'Writing plan'],
];

export const EXPERT_FIELDS: [string, string][] = [
  ['photo', 'Passport photo'], ['summary', 'Executive summary'], ['email', 'Email'], ['phone', 'Phone'], ['nationality', 'Nationality'],
  ['residence', 'Country of residence'], ['dob', 'Date of birth'], ['consent_on', 'Consent to store CV'], ['profession', 'Profession'], ['sectors', 'Professional sector'],
  ['years_experience', 'Years of experience'], ['specialisations', 'Specialisations'], ['qualifications', 'Key qualifications'],
  ['countries', 'Countries worked in'], ['memberships', 'Professional memberships'], ['availability', 'Availability'], ['daily_rate', 'Daily rate'], ['linkedin', 'LinkedIn or portfolio link'], ['training', 'Training and certificates'],
  ['computer_skills', 'Computer and other skills'], ['publications', 'Publications'], ['referees', 'References'],
  ['languages', 'Languages'], ['education', 'Education'], ['employment', 'Employment record'], ['assignments', 'Relevant assignments'],
];

/** Labels of the required expert fields that are still empty. */
export function missingExpertFields(values: object, required: string[]): string[] {
  const v = values as Record<string, unknown>;
  const empty = (x: unknown) => x === null || x === undefined || x === false
    || (Array.isArray(x) ? !x.some(r => Object.values(r as object).some(Boolean)) : !String(x).trim());
  return EXPERT_FIELDS.filter(([id]) => required.includes(id) && empty(v[id])).map(([, label]) => label);
}

/** Labels of the administrator's required fields that are still empty. */
export function missingRequired(bid: object, config: BdConfig): string[] {
  const top = bid as Record<string, unknown>;
  const form = (top.form ?? {}) as Record<string, unknown>;
  const empty = (x: unknown) => x === null || x === undefined || (Array.isArray(x) ? !x.length : !String(x).trim());
  return OPTIONAL_FIELDS.filter(([id]) => config.required.includes(id) && empty(top[id] ?? form[id])).map(([, label]) => label);
}

export type BdTemplate = { criteria?: BdConfig['scoring']['criteria']; schedule?: BdConfig['schedule'] };

export const criteriaFor = (c: BdConfig, category?: string | null) => c.templates?.[category ?? '']?.criteria ?? c.scoring.criteria;
export const scheduleFor = (c: BdConfig, category?: string | null) => c.templates?.[category ?? '']?.schedule ?? c.schedule;

export const DEFAULT_BD_CONFIG: BdConfig = {
  approvals: { response_hours: 48, short_response_hours: 24, short_deadline_days: 14, budget_threshold: null, currency: 'USD' },
  scoring: {
    criteria: [
      { label: 'Within targeted geographical scope?', weight: 20 },
      { label: 'Within core competencies?', weight: 30 },
      { label: 'Resources available (money and people)?', weight: 30 },
      { label: 'Budget threshold or strategic importance?', weight: 20 },
    ],
    green: 75,
    amber: 50,
  },
  calendar: { weekend: [6, 0], holidays: [], weekend_work_days: 7 },
  schedule: [
    { name: 'Kickoff, scope and writing calendar', owner: 'bd_lead', days_before: 12 },
    { name: 'Technical narrative and M&E design', owner: 'owner_technical', days_before: 9 },
    { name: 'Staffing, level of effort and field plan', owner: 'owner_operations', days_before: 8 },
    { name: 'Budget and pricing', owner: 'owner_finance', days_before: 6 },
    { name: 'Safeguarding and compliance', owner: 'owner_compliance', days_before: 5 },
    { name: 'Red-team quality check', owner: 'bd_lead', days_before: 4 },
    { name: 'Final sign-off', owner: 'final_signer', days_before: 3 },
    { name: 'Submission', owner: 'bd_lead', days_before: 2 },
  ],
  health: { red_days: 3, amber_days: 7, amber_task_days: 2 },
  lists: {
    categories: ['EOI', 'RFP', 'Tender', 'ITB', 'RFQ'],
    priorities: ['High', 'Mid', 'Low'],
    referrals: ['Portal or advert', 'Tender alert service', 'Client', 'AB member or core expert', 'Consortium partner',
      'PACT concept note', 'PACT in-house project', 'PACT staff'],
    countries: ['Sudan', 'South Sudan', 'Uganda', 'Kenya', 'Ethiopia', 'Rwanda', 'Tanzania', 'Somalia', 'Chad', 'Egypt', 'Regional', 'Global'],
    sectors: ['Monitoring and evaluation', 'Third party monitoring', 'Data collection and surveys', 'Market assessment', 'Protection and gender',
      'Humanitarian', 'Economic development and livelihoods', 'Agriculture and food security', 'Energy and climate', 'Health', 'Education',
      'Governance', 'ICT and call centre', 'Capacity building'],
    client_types: ['UN agency', 'International NGO', 'Bilateral donor', 'Multilateral bank', 'Government', 'Private sector', 'Foundation', 'National NGO'],
    assignment_types: ['Consultancy', 'Long-term agreement (LTA)', 'Framework contract', 'Lump sum', 'Time-based', 'Grant'],
    durations: ['Less than 1 month', '1 to 3 months', '3 to 6 months', '6 to 12 months', '1 to 2 years', 'More than 2 years'],
    languages: ['English', 'Arabic', 'French', 'English and Arabic'],
    channels: ['Online portal', 'Email', 'Hand delivery', 'Courier'],
    expert_sectors: ['Monitoring and evaluation', 'Statistics and data', 'Social sciences', 'Economics and development', 'Health and medicine', 'Education',
      'Engineering', 'Information technology', 'Finance and accounting', 'Management and administration', 'Agriculture and veterinary',
      'Environment and climate', 'Water, sanitation and hygiene', 'Law and governance', 'Communication and media', 'Other'],
    positions: ['Team Leader', 'Deputy Team Leader', 'Project Manager', 'Evaluation specialist', 'M&E specialist', 'Data manager',
      'Field coordinator', 'Gender and protection specialist', 'Economist', 'Sector expert', 'Quality assurance adviser'],
  },
  away: [],
  required: [],
  expert_required: [],
  only_users: [],
};

/** Saved settings win; anything not saved yet takes the approved default. */
export function mergeBdConfig(saved: Partial<BdConfig> | null | undefined): BdConfig {
  const d = DEFAULT_BD_CONFIG;
  const s = saved ?? {};
  return {
    approvals: { ...d.approvals, ...s.approvals },
    scoring: { ...d.scoring, ...s.scoring },
    calendar: { ...d.calendar, ...s.calendar },
    schedule: s.schedule ?? d.schedule,
    health: { ...d.health, ...s.health },
    lists: { ...d.lists, ...s.lists },
    templates: s.templates ?? {},
    away: s.away ?? [],
    required: s.required ?? [],
    expert_required: s.expert_required ?? [],
    only_users: s.only_users ?? [],
  };
}

/** Problems that stop saving. */
export function bdConfigErrors(c: BdConfig): string[] {
  const errors: string[] = [];
  const total = c.scoring.criteria.reduce((sum, x) => sum + x.weight, 0);
  if (total !== 100) errors.push(`Score weights add up to ${total}, not 100.`);
  if (c.scoring.criteria.some(x => !x.label.trim() || x.weight < 0)) errors.push('Every check needs a question and a weight of 0 or more.');
  if (!(c.scoring.amber > 0 && c.scoring.amber < c.scoring.green && c.scoring.green <= 100)) errors.push('Amber must be above 0 and below Green; Green at most 100.');
  const { response_hours, short_response_hours, short_deadline_days, budget_threshold } = c.approvals;
  if (!(response_hours > 0 && short_response_hours > 0 && short_deadline_days > 0)) errors.push('Response times and short deadline must be above 0.');
  if (budget_threshold !== null && !(budget_threshold >= 0)) errors.push('Budget threshold cannot be negative.');
  if (c.calendar.weekend.length >= 7) errors.push('At least one day must be a working day.');
  if (c.schedule.some(t => !t.name.trim() || t.days_before < 0)) errors.push('Every task needs a name and days of 0 or more.');
  for (const [category, t] of Object.entries(c.templates ?? {})) {
    if (t.criteria && (t.criteria.reduce((sum, x) => sum + x.weight, 0) !== 100 || t.criteria.some(x => !x.label.trim() || x.weight < 0))) {
      errors.push(`${category} checks: every check needs a question, and weights must add up to 100.`);
    }
    if (t.schedule?.some(x => !x.name.trim() || x.days_before < 0)) errors.push(`${category} tasks: every task needs a name and days of 0 or more.`);
  }
  return errors;
}

/** Gaps worth knowing about; saving is still allowed. */
export function bdPeopleWarnings(members: BdMember[]): string[] {
  const of = (role: BdRole) => members.filter(m => m.role === role).map(m => m.user_id);
  const needed: BdRole[] = ['bd_lead', 'approver_single', 'approver_single_backup', 'approver_business', 'approver_executive', 'final_signer'];
  const warnings = needed.filter(r => of(r).length === 0).map(r => `${BD_ROLES[r]} is not chosen.`);
  for (const role of ['approver_single', 'approver_business', 'approver_executive'] as const) {
    if (of(role).some(id => of(`${role}_backup`).includes(id))) warnings.push(`${BD_ROLES[role]} and backup are the same person.`);
  }
  if (of('approver_business').some(id => of('approver_executive').includes(id))) warnings.push('The two approvers for large bids are the same person.');
  return warnings;
}
