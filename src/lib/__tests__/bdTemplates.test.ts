import { describe, expect, it } from 'vitest';
import { DEFAULT_BD_CONFIG, bdConfigErrors, criteriaFor, mergeBdConfig } from '../bd/settings';
import { suggestTasks } from '../bd/bids';

const config = mergeBdConfig({ templates: { EOI: { schedule: [{ name: 'Short letter', owner: 'bd_lead', days_before: 2 }] } } });

describe('category templates', () => {
  it('uses the category list when set and the default otherwise', () => {
    expect(suggestTasks('2030-01-31', '2030-01-01', config, true, 'EOI').map(t => t.name)).toEqual(['Short letter']);
    expect(suggestTasks('2030-01-31', '2030-01-01', config, true, 'RFP')).toHaveLength(DEFAULT_BD_CONFIG.schedule.length);
    expect(criteriaFor(config, 'EOI')).toEqual(DEFAULT_BD_CONFIG.scoring.criteria);
  });
  it('stops saving category weights that do not add up', () => {
    expect(bdConfigErrors({ ...config, templates: { EOI: { criteria: [{ label: 'x', weight: 90 }] } } }))
      .toEqual(['EOI checks: every check needs a question, and weights must add up to 100.']);
  });
});
