import { readExperience, readGender } from './odkDemographics';
/**
 * The ODK "Update" form is shaped differently from the registration form: the
 * person's ID lives in SECTION_ID_PIN, only the edited sections are sent (often
 * as final_X / disp_X pairs) and name / location are left blank.
 */
import type { OdkPersonnelRecord } from './odkFieldTeamUtils';

type Raw = Record<string, unknown>;

const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});

export function getUpdateSection(raw: Raw | null | undefined): Raw | null {
  const pin = obj(obj(raw).SECTION_ID_PIN);
  return pin.existing_entity_id || pin.submission_type === 'update' ? pin : null;
}

/** Never show PINs or form bookkeeping anywhere. */
export function isHiddenKey(key: string): boolean {
  const leaf = key.split('.').pop() ?? key;
  return /(^|_)pin(_|$)/i.test(leaf) || /^(submission_id|label|entity_id|existing_entity_id)$/i.test(leaf) || /^SECTION_ID_PIN\./.test(key);
}

/** Personal, contact and banking fields that must not be listed on the public view. */
export function isSensitiveKey(key: string): boolean {
  const leaf = (key.split('.').pop() ?? key).replace(/^(final_|disp_)/, '');
  return /^(L\d|B0[0-4]|D0\d|M02_ref)/i.test(leaf) || /(phone|email|account|bank|proxy|national|passport|_wa_|d00|d04)/i.test(leaf);
}

/** A blank name arrives as the entity label, e.g. "12345678901 - ". */
function isMissingName(name: string | null | undefined): boolean {
  return !name || /^\s*[0-9]{4,}\s*-/.test(name);
}

/** Give Update submissions the name and location of the person they update. */
export function enrichUpdateSubmissions(
  submissions: OdkPersonnelRecord[],
  entities: OdkPersonnelRecord[],
): OdkPersonnelRecord[] {
  const byEntity = new Map(entities.map(e => [e.external_id, e]));
  return submissions.map(sub => {
    const pin = getUpdateSection(sub.raw_data);
    if (!pin) return sub;
    const person = byEntity.get(String(pin.existing_entity_id ?? ''));
    const pick = (own: string | null | undefined, other: string | null | undefined) => own || other || null;
    return {
      ...sub,
      full_name: isMissingName(sub.full_name)
        ? person?.full_name ?? (pin.prev_B00 ? String(pin.prev_B00) : null)
        : sub.full_name,
      hub_raw: pick(sub.hub_raw, person?.hub_raw),
      state_raw: pick(sub.state_raw, person?.state_raw ?? (pin.prev_B05_label as string)),
      locality_raw: pick(sub.locality_raw, person?.locality_raw ?? (pin.prev_B06_label as string)),
      hub_id: pick(sub.hub_id, person?.hub_id),
      state_id: pick(sub.state_id, person?.state_id),
      locality_id: pick(sub.locality_id, person?.locality_id),
      role: pick(sub.role, person?.role),
      // An update form repeats only what changed, so fall back to the person's record
      gender: readGender(sub) ?? (person ? readGender(person) : null),
      pactExperience: readExperience(sub) ?? (person ? readExperience(person) : null),
      phone: pick(sub.phone, person?.phone),
      email: pick(sub.email, person?.email),
    };
  });
}

/** Values an Update form actually changes, keyed like the registration form. */
export function normalizeUpdateValues(flat: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(flat)) {
    if (!key.startsWith('SECTION_') || key.startsWith('SECTION_ID_PIN.')) continue;
    const [section, ...rest] = key.split('.');
    const leaf = rest.join('.');
    if (leaf.startsWith('disp_') || /^M0\d_update_/.test(leaf)) continue;
    out[`${section}.${leaf.replace(/^final_/, '')}`] = value;
  }
  return out;
}

export function previousValueFromPin(pin: Raw, key: string): string | null {
  const leaf = key.split('.').pop() ?? key;
  const value = pin[`prev_val_${leaf}`] ?? pin[`prev_${leaf}`];
  return value == null || value === '' ? null : String(value);
}

export function unflatten(flat: Record<string, string>): Raw {
  const out: Raw = {};
  for (const [key, value] of Object.entries(flat)) {
    const parts = key.split('.');
    let cur = out;
    parts.slice(0, -1).forEach(p => {
      cur[p] = obj(cur[p]);
      cur = cur[p] as Raw;
    });
    cur[parts[parts.length - 1]] = value;
  }
  return out;
}
