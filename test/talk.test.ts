import { describe, expect, it } from 'vitest';
import { de } from '../src/i18n/de';
import { en } from '../src/i18n/en';
import { allKeys, say } from '../src/simulator/talk';

describe('Gegensprechanlage der Regie', () => {
  it('every line it can say is written in both languages', () => {
    for (const key of allKeys()) {
      expect(en, key).toHaveProperty(key);
      expect(de, key).toHaveProperty(key);
    }
  });

  it('the wording takes turns, so nobody hears the same line twice in a row', () => {
    const lines = [0, 1, 2].map((n) => say({ kind: 'job', task: 'Belichtung' }, n).key);
    expect(new Set(lines).size).toBe(3);
    expect(say({ kind: 'job', task: 'x' }, 3).key).toBe(lines[0]);
  });

  it('the job line carries the task, the complaint carries what is off', () => {
    expect(say({ kind: 'job', task: 'Knie' }).values).toEqual({ task: 'Knie' });
    expect(say({ kind: 'again', crit: 'Weiß' }).values).toEqual({ crit: 'Weiß' });
    expect(say({ kind: 'off', good: true }).key).not.toBe(say({ kind: 'off', good: false }).key);
  });

  it('what the lines ask for is what the dictionaries fill in', () => {
    const line = say({ kind: 'job', task: 'Knie' });
    expect(String(en[line.key])).toContain('{task}');
    expect(String(de[line.key])).toContain('{task}');
    const again = say({ kind: 'again', crit: 'Weiß' });
    expect(String(de[again.key])).toContain('{crit}');
  });
});
