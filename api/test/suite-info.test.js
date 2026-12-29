import { describe, expect, it } from 'vitest';
import { SUITES } from '../src/redteam/suites/index.js';
import { SUITE_INFO, groupSuites } from '../public/js/suiteInfo.js';

const all = Object.keys(SUITES).map(id => ({ id }));

describe('the test dropdown', () => {
  it('explains every suite, and nothing that does not exist', () => {
    expect(Object.keys(SUITE_INFO).sort()).toEqual([...Object.keys(SUITES), 'custom'].sort());
    for (const id of Object.keys(SUITES)) expect(SUITE_INFO[id]).toMatchObject({ checks: expect.any(String), passes: expect.any(String), example: expect.any(String) });
  });
  it('lists every suite once, also one that has no description yet', () => {
    const groups = groupSuites([{ id: 'brandnew' }, ...all]);
    expect(groups.flatMap(g => g.items.map(s => s.id)).sort()).toEqual(['brandnew', ...Object.keys(SUITES)].sort());
    expect(groups.at(-1)).toEqual({ group: 'More tests', items: [{ id: 'brandnew' }] });
  });
});
