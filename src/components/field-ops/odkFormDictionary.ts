/**
 * Question and answer wording read from the ODK form definition (XForm XML), so
 * codes such as "J00" or "1 2 3" can be shown as words.
 */
export interface OdkFormQuestion {
  label: string;
  multiple: boolean;
  choices: Record<string, string>;
}

export type OdkFormDictionary = Record<string, OdkFormQuestion>;

const all = (node: Element | Document, name: string) =>
  Array.from(node.getElementsByTagName('*')).filter(el => el.localName === name);
const child = (el: Element, name: string) => Array.from(el.children).find(c => c.localName === name);
const clean = (s: string | null | undefined) =>
  (s ?? '').replace(/<[^>]*>/g, ' ').replace(/[*#_]{2,}|^#+\s*/g, ' ').replace(/\s+/g, ' ').trim();

export function parseOdkForm(xml: string): OdkFormDictionary {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');

  // Prefer English, then the form's default language
  const translations = all(doc, 'translation');
  const translation =
    translations.find(t => /english|\ben\b/i.test(t.getAttribute('lang') ?? '')) ??
    translations.find(t => t.hasAttribute('default')) ??
    translations[0];
  const text = new Map<string, string>();
  for (const t of translation ? all(translation, 'text') : []) {
    const value = Array.from(t.children).find(v => v.localName === 'value' && !v.hasAttribute('form'));
    text.set(t.getAttribute('id') ?? '', clean(value?.textContent));
  }
  const labelOf = (el: Element | undefined): string => {
    if (!el) return '';
    const id = el.getAttribute('ref')?.match(/jr:itext\('(.+)'\)/)?.[1];
    return id ? text.get(id) ?? '' : clean(el.textContent);
  };

  // Choice lists stored as secondary instances
  const lists = new Map<string, Element[]>();
  for (const instance of all(doc, 'instance')) {
    const id = instance.getAttribute('id');
    if (id) lists.set(id, all(instance, 'item'));
  }

  const out: OdkFormDictionary = {};
  const body = all(doc, 'body')[0];
  for (const el of body ? Array.from(body.getElementsByTagName('*')) : []) {
    if (!['input', 'select', 'select1', 'upload', 'range', 'rank'].includes(el.localName)) continue;
    const ref = el.getAttribute('ref');
    if (!ref) continue;
    const key = ref.split('/').filter(Boolean).slice(1).join('.');
    const choices: Record<string, string> = {};
    for (const item of Array.from(el.children).filter(c => c.localName === 'item')) {
      const value = child(item, 'value')?.textContent?.trim();
      const label = labelOf(child(item, 'label'));
      if (value && label) choices[value] = label;
    }
    const itemset = child(el, 'itemset');
    const listId = itemset?.getAttribute('nodeset')?.match(/instance\('([^']+)'\)/)?.[1];
    if (itemset && listId) {
      const valueTag = child(itemset, 'value')?.getAttribute('ref') ?? 'name';
      const labelRef = child(itemset, 'label')?.getAttribute('ref') ?? 'label';
      const itextTag = labelRef.match(/jr:itext\((\w+)\)/)?.[1];
      for (const item of lists.get(listId) ?? []) {
        const value = child(item, valueTag)?.textContent?.trim();
        const label = itextTag
          ? text.get(child(item, itextTag)?.textContent?.trim() ?? '')
          : clean(child(item, labelRef)?.textContent);
        if (value && label) choices[value] = label;
      }
    }
    out[key] = { label: labelOf(child(el, 'label')), multiple: el.localName === 'select', choices };
  }
  return out;
}

let dictionary: OdkFormDictionary = {};

export function setOdkFormDictionary(next: OdkFormDictionary) {
  dictionary = next;
}

export function findOdkQuestion(path: string): OdkFormQuestion | undefined {
  const parts = path.split('.');
  const leaf = parts.pop()!.replace(/^(final_|disp_)/, '');
  const full = [...parts, leaf].join('.');
  if (dictionary[full]) return dictionary[full];
  const key = Object.keys(dictionary).find(k => k === leaf || k.endsWith(`.${leaf}`));
  return key ? dictionary[key] : undefined;
}

/** Answer codes to wording; anything unrecognised is returned unchanged. */
export function odkValueLabel(path: string, value: string): string {
  const question = findOdkQuestion(path);
  if (!question) return value;
  if (question.choices[value]) return question.choices[value];
  const codes = value.split(/\s+/);
  if (question.multiple && codes.every(c => question.choices[c])) {
    return codes.map(c => question.choices[c]).join(', ');
  }
  return value;
}
