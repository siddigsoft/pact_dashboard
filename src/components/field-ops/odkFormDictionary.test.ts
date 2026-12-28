import { afterAll, describe, expect, it } from 'vitest';
import { odkValueLabel, parseOdkForm, setOdkFormDictionary } from './odkFormDictionary';
import { computeOdkChangeHistory } from './odkChangeTracker';

const xml = `<h:html xmlns="http://www.w3.org/2002/xforms" xmlns:h="http://www.w3.org/1999/xhtml" xmlns:jr="http://openrosa.org/javarosa">
<h:head><model><itext>
<translation lang="Arabic (ar)" default="true()"><text id="q"><value>سؤال</value></text></translation>
<translation lang="English (en)"><text id="q"><value>Which references can we contact?</value></text>
<text id="c1"><value>Supervisor</value></text><text id="c2"><value>Colleague</value></text></translation>
</itext><instance><data/></instance>
<instance id="refs"><root><item><itextId>c1</itextId><name>1</name></item><item><itextId>c2</itextId><name>2</name></item></root></instance></model></h:head>
<h:body><group ref="/data/SECTION_J"><select ref="/data/SECTION_J/J00"><label ref="jr:itext('q')"/>
<itemset nodeset="instance('refs')/root/item"><value ref="name"/><label ref="jr:itext(itextId)"/></itemset></select></group></h:body></h:html>`;

describe('ODK form wording', () => {
  afterAll(() => setOdkFormDictionary({}));

  it('shows question and answer wording instead of codes', () => {
    setOdkFormDictionary(parseOdkForm(xml));
    expect(odkValueLabel('SECTION_J.J00', '1 2')).toBe('Supervisor, Colleague');
    expect(odkValueLabel('SECTION_J.J00', '7')).toBe('7');

    const rec = (id: string, timestamp: string, J00: string): any => ({
      id, external_id: id, source: 'submission', full_name: 'A Person', timestamp,
      raw_data: { B04: '12345678', SECTION_J: { J00 } },
    });
    const { changes } = computeOdkChangeHistory([rec('a', '2026-01-01', '2'), rec('b', '2026-01-02', '1 2')]);
    expect(changes[0]).toMatchObject({
      fieldLabel: 'Which references can we contact?', oldValue: 'Colleague', newValue: 'Supervisor, Colleague',
    });
  });
});
