/**
 * Human-readable ODK Central form field & section label mappings for
 * PFT_2025_12_09 (PACT Field Team Personnel Update) with graceful fallback
 * formatting so raw ODK XML codes (e.g. SECTION_K.K00) never leak into the UI.
 */

import { findOdkQuestion, odkValueLabel } from './odkFormDictionary';

export interface FormattedOdkField {
  sectionLabel: string;
  fieldLabel: string;
  shortTag: string;
}

const SECTION_LABELS: Record<string, string> = {
  SECTION_A: 'Submission Details',
  SECTION_B: 'Personal & Location Details',
  SECTION_C: 'Languages & Education',
  SECTION_D: 'Contact Information',
  SECTION_E: 'Role & Deployment',
  SECTION_F: 'Field Experience',
  SECTION_G: 'Equipment & Mobility',
  SECTION_H: 'Training & Certifications',
  SECTION_I: 'Availability & Coverage',
  SECTION_J: 'References',
  SECTION_K: 'Identification Documents',
  SECTION_L: 'Banking & Payment Details',
  SECTION_M: 'Profile Photo & Documents',
  SECTION_N: 'Declarations & Signature',
};

const EXACT_FIELD_LABELS: Record<string, { label: string; tag?: string }> = {
  // Submission / Meta
  submission_type: { label: 'Submission Type' },
  entity_type: { label: 'Record Type' },
  today: { label: 'Submission Date' },
  start: { label: 'Form Start Time' },
  end: { label: 'Form Completion Time' },
  deviceid: { label: 'Device ID' },

  // Section A — Contract & Registration
  A00: { label: 'Registration Status' },
  A00_wfp_id: { label: 'WFP Personnel ID' },
  A00_contract_type: { label: 'Contract Type' },

  // Section B — Personal & Location
  B00: { label: 'Full Name' },
  b00: { label: 'Full Name' },
  B00_ar: { label: 'Full Name (Arabic)' },
  B01: { label: 'Gender' },
  B02: { label: 'Date of Birth' },
  B03: { label: 'ID Document Type' },
  B04: { label: 'National ID Number' },
  B05: { label: 'State Code' },
  B05_label: { label: 'State' },
  b05_label: { label: 'State' },
  B06: { label: 'Locality Code' },
  B06_label: { label: 'Locality' },
  b06_label: { label: 'Locality' },
  B07: { label: 'Town / Village / Address' },
  B08: { label: 'Area Office / Hub' },
  B09: { label: 'GPS Location Coordinates' },
  B10_pop: { label: 'Community Population Type' },
  B10_road: { label: 'Road Access Condition' },
  B10_barriers: { label: 'Access & Field Barriers' },
  B11_nearest_locality: { label: 'Nearest Secondary Locality' },
  B11_other_localities: { label: 'Other Reachable Localities' },
  all_other_state_localities: { label: 'Cross-State Surge Localities' },
  other_states_count: { label: 'Other Reachable States Count' },

  // Section C — Languages & Education
  C00: { label: 'Reporting Languages' },
  C00_report_langs: { label: 'Reporting Languages' },
  C01: { label: 'Spoken Languages' },
  C02: { label: 'Education Level' },
  C03: { label: 'Field of Study' },

  // Section D — Contact
  D00: { label: 'Primary Mobile Number' },
  D00_full: { label: 'Primary Mobile Number' },
  d00_full: { label: 'Primary Mobile Number' },
  D01: { label: 'WhatsApp / Alternative Number' },
  D02: { label: 'Email Address' },
  D03: { label: 'Emergency Contact Name' },
  D04: { label: 'Emergency Contact Phone' },

  // Training & Role
  role: { label: 'Field Role' },
  position: { label: 'Position' },
  training_certs: { label: 'WFP & Technical Certifications' },
  employment_status: { label: 'Employment Status' },

  // Section K — Identification Uploads
  K00: { label: 'National ID / Passport (Front)', tag: 'ID Front' },
  K01: { label: 'National ID / Passport (Back)', tag: 'ID Back' },
  K02: { label: 'Supporting ID Document', tag: 'Supporting ID' },
  K03: { label: 'Passport Copy', tag: 'Passport' },

  // Section L — Banking
  L00: { label: 'Payment Method / Banking' },
  L00_account_active: { label: 'Bank Account Active' },
  L01: { label: 'Bank Name' },
  L01_branch: { label: 'Bank Branch' },
  L02: { label: 'Account Holder Name' },
  L03: { label: 'Account Number / IBAN' },
  L06_provider: { label: 'Mobile Money Provider' },
  L06_name: { label: 'Mobile Money Account Name' },
  L06_number: { label: 'Mobile Money Number' },
  L07_proxy_name: { label: 'Proxy Account Holder Name' },
  L07_proxy_rel: { label: 'Proxy Relationship' },
  L07_proxy_bank: { label: 'Proxy Bank Name' },
  L07_proxy_id: { label: 'Proxy National ID' },

  // Section M — Profile Photo & Supporting Files
  M00: { label: 'Passport / Profile Photo', tag: 'Profile Photo' },
  M01: { label: 'Signed Contract Copy', tag: 'Contract' },
  M01_has_contract: { label: 'Has Active Signed Contract' },
  M02_ref_name: { label: 'Reference Contact Name' },
  M02_ref_org: { label: 'Reference Organization' },
  M02_ref_phone: { label: 'Reference Phone' },

  // Section N — Declarations & Signature
  N01_vetting_history: { label: 'Vetting / Misconduct History' },
  N01_vetting_details: { label: 'Vetting History Details' },
  N02_coi_has: { label: 'Conflict of Interest Disclosed' },
  N02_coi_entity_type: { label: 'COI Entity Type' },
  N02_coi_details: { label: 'COI Details' },
  N03: { label: 'PSEA Policy Declaration' },
  N03_decl_psea: { label: 'PSEA Policy Declaration' },
  N04: { label: 'Data Protection & Privacy' },
  N04_decl_data_protection: { label: 'Data Protection & Privacy' },
  N05: { label: 'Integrity & Anti-Fraud' },
  N05_decl_integrity: { label: 'Integrity & Anti-Fraud' },
  N06: { label: 'Security & Field Conduct' },
  N06_decl_security_conduct: { label: 'Security & Field Conduct' },
  N07a_decl_accuracy: { label: 'Information Accuracy' },
  N07b_decl_verify: { label: 'Verification Consent' },
  N07c_decl_references: { label: 'Reference Check Consent' },
  N07d_decl_client_share: { label: 'Client / Donor Sharing Consent' },
  N08_typed_signature: { label: 'Typed Signature Name' },
  N09: { label: 'Handwritten Signature', tag: 'Signature' },
  N09_hand_signature: { label: 'Handwritten Signature', tag: 'Signature' },
  N10_comments: { label: 'Additional Comments' },
};

function humanizeCodeToken(raw: string): string {
  // Strip leading question codes like "K00_", "N09_", "B05_" if followed by descriptive text
  const stripped = raw.replace(/^[A-Za-z]\d{2}[a-z]?_/, '');
  return stripped
    .replace(/[._-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim()
    .replace(/\b\w/g, ch => ch.toUpperCase());
}

/**
 * Converts a raw ODK field path such as "SECTION_K.K00" or "SECTION_N.N09_hand_signature"
 * into clean form-style labels (e.g. "National ID / Passport (Front)", "Handwritten Signature").
 */
export function formatOdkFieldName(rawPath: string): FormattedOdkField {
  const parts = rawPath.split('.').filter(Boolean);
  const leaf = parts[parts.length - 1] ?? rawPath;
  const parentSection = parts.find(p => /^SECTION_[A-Z]/i.test(p))?.toUpperCase() ?? '';
  const sectionLabel =
    SECTION_LABELS[parentSection] ??
    (parts.length > 1 ? humanizeCodeToken(parts[0]) : 'Form Details');

  const exact =
    EXACT_FIELD_LABELS[leaf] ??
    EXACT_FIELD_LABELS[leaf.toUpperCase()] ??
    EXACT_FIELD_LABELS[leaf.toLowerCase()];

  // The form's own question wording wins over the built-in names
  const question = findOdkQuestion(rawPath);
  if (question?.label) {
    return { sectionLabel, fieldLabel: question.label, shortTag: exact?.tag ?? question.label };
  }

  if (exact) {
    return {
      sectionLabel,
      fieldLabel: exact.label,
      shortTag: exact.tag ?? exact.label,
    };
  }

  // Fallback heuristics for common upload/question names
  const lower = leaf.toLowerCase();
  if (lower.includes('signature')) {
    return { sectionLabel, fieldLabel: 'Handwritten Signature', shortTag: 'Signature' };
  }
  if (lower.includes('passport') || lower.includes('photo') || lower.includes('portrait') || lower.includes('selfie')) {
    return { sectionLabel, fieldLabel: 'Profile / Passport Photo', shortTag: 'Photo' };
  }
  if (lower.includes('cv') || lower.includes('resume')) {
    return { sectionLabel, fieldLabel: 'CV / Resume', shortTag: 'CV' };
  }
  if (lower.includes('cert')) {
    return { sectionLabel, fieldLabel: 'Training Certificate', shortTag: 'Certificate' };
  }
  if (lower.includes('id_front') || lower.includes('front')) {
    return { sectionLabel, fieldLabel: 'ID Document (Front)', shortTag: 'ID Front' };
  }
  if (lower.includes('id_back') || lower.includes('back')) {
    return { sectionLabel, fieldLabel: 'ID Document (Back)', shortTag: 'ID Back' };
  }

  const friendly = humanizeCodeToken(leaf);
  return {
    sectionLabel,
    fieldLabel: friendly || rawPath,
    shortTag: friendly || rawPath,
  };
}

export interface FlattenedOdkSection {
  sectionTitle: string;
  entries: { label: string; value: string }[];
}

/**
 * Flattens nested raw_data JSON from an ODK submission into clean human-readable
 * sections & fields for the Record Inspector dialog.
 */
export function flattenOdkRecordForDisplay(rawData: Record<string, unknown> | null | undefined): FlattenedOdkSection[] {
  if (!rawData || typeof rawData !== 'object') return [];
  const grouped = new Map<string, { label: string; value: string }[]>();

  const pushEntry = (sectionTitle: string, label: string, value: string) => {
    const arr = grouped.get(sectionTitle) ?? [];
    arr.push({ label, value });
    grouped.set(sectionTitle, arr);
  };

  const formatScalar = (v: unknown): string => {
    if (v === null || v === undefined || v === '') return '—';
    if (typeof v === 'boolean') return v ? 'Yes' : 'No';
    if (typeof v === 'object') {
      const obj = v as Record<string, unknown>;
      if (obj.type === 'Point' && Array.isArray(obj.coordinates)) {
        const [lng, lat] = obj.coordinates;
        return `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`;
      }
      return JSON.stringify(v);
    }
    const str = String(v).trim();
    if (str.toLowerCase() === 'ok') return 'Confirmed';
    if (str.toLowerCase() === 'yes') return 'Yes';
    if (str.toLowerCase() === 'no') return 'No';
    return str;
  };

  const walk = (obj: Record<string, unknown>, prefix: string) => {
    for (const [k, v] of Object.entries(obj)) {
      if (k === '__system' || k === 'meta' || k === 'audit' || k.startsWith('@odata') || k.endsWith('@odata.navigationLink')) {
        continue;
      }
      if (v === null || v === undefined || v === '') continue;
      // Never display PINs
      if (/(^|_)pin(_|$)/i.test(k) && typeof v !== 'object') continue;
      const path = prefix ? `${prefix}.${k}` : k;
      if (typeof v === 'object' && !Array.isArray(v) && (v as any).type !== 'Point') {
        walk(v as Record<string, unknown>, path);
      } else {
        const formatted = formatOdkFieldName(path);
        const taken = grouped.get(formatted.sectionLabel)?.some(e => e.label === formatted.fieldLabel);
        const label = taken ? `${formatted.fieldLabel} (${k})` : formatted.fieldLabel;
        pushEntry(formatted.sectionLabel, label, odkValueLabel(path, formatScalar(v)));
      }
    }
  };

  walk(rawData, '');

  return [...grouped.entries()].map(([sectionTitle, entries]) => ({
    sectionTitle,
    entries,
  }));
}
