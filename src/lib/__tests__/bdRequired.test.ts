import { describe, expect, it } from 'vitest';
import { buildTemplate, readTemplate } from '../bd/template';
import { mergeBdConfig, missingRequired } from '../bd/settings';
import { involves, workload } from '../bd/reports';

const config = mergeBdConfig({ required: ['country', 'sectors', 'experts'] });

describe('required fields chosen by an administrator', () => {
  it('lists only the ticked fields that are still empty', () => {
    expect(missingRequired({ country: ' ', form: { sectors: [] } }, config)).toEqual(['Country or area', 'Sectors', 'Key experts']);
    expect(missingRequired({ country: 'Sudan', form: { sectors: ['Health'], experts: [{ name: 'A' }] } }, config)).toEqual([]);
    expect(missingRequired({}, mergeBdConfig(null))).toEqual([]);
  });
  it('marks them in the Excel sheet and still imports', async () => {
    const context = { config, clients: [], people: [] };
    const book = await buildTemplate(context);
    const sheet = book.getWorksheet('New opportunity')!;
    const labels: string[] = [];
    sheet.eachRow(row => { labels.push(String(row.getCell(1).value)); if (row.getCell(1).value === 'Country or area *') row.getCell(2).value = 'Sudan'; });
    expect(labels).toEqual(expect.arrayContaining(['Project name / opportunity *', 'Country or area *', 'Sectors *', 'Step 3 · Key experts *']));
    expect(labels).toContain('Client type');
    expect(readTemplate(book, context).bid.country).toBe('Sudan');
  });
});

describe('a writing task with a named person', () => {
  it('counts for that person only, not the whole role', () => {
    const bid = { id: 'b', status: 'preparation', priority: 'Mid', form: {} } as never;
    const task = { id: 't', bid_id: 'b', owner: 'bd_lead', assignee: 'writer', done_at: null, due: null, kind: 'work' } as never;
    const members = [{ role: 'bd_lead' as const, user_id: 'lead' }];
    const people = { writer: 'Writer One', lead: 'Lead Person' };
    expect(workload([bid], [task], members, people).map(r => r.name)).toEqual(['Writer One']);
    expect(involves(bid, 'writer', [task], members, [], people)).toBe(true);
    expect(involves(bid, 'lead', [task], members, [], people)).toBe(false);
  });
});
