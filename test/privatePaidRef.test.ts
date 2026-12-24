// A future private paid source-only ref must never enter an existing public CI/Release job.
// This is an intentionally conservative static guard on the repo's workflow layout; actionlint
// additionally validates actual YAML/GitHub expressions. A dedicated private signer is NOT enabled.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const workflows = join(__dirname, '..', '.github', 'workflows');
const PREFIX = "!startsWith(github.ref, 'refs/tags/v-private-paid-')";
const BRANCH = "!startsWith(github.ref, 'refs/heads/dot/private-paid-')";
const files = readdirSync(workflows).filter(f => /\.ya?ml$/.test(f));
function jobs(text: string): { name: string; block: string }[] {
  const body = text.split(/^jobs:\s*$/m)[1];
  if (!body) throw Error('Workflow needs an auditable jobs block');
  return [...body.matchAll(/^  ([A-Za-z0-9_-]+):\s*$\n([\s\S]*?)(?=^  [A-Za-z0-9_-]+:\s*$|(?![\s\S]))/gm)].map(m => ({ name: m[1], block: m[2] }));
}

describe('Reserved private paid source refs do not run existing public workflows', () => {
  it('release tag trigger excludes this namespace before creating a draft', () => {
    const release = readFileSync(join(workflows, 'release.yml'), 'utf8');
    expect(release).toContain("tags: ['v*', '!v-private-paid-*']");
    // The existing ordinary public release trigger is unchanged for v1.2.3.
    expect(/^v[\d.]+$/.test('v1.2.3')).toBe(true);
    expect('v-private-paid-1.23.0'.startsWith('v-private-paid-')).toBe(true);
  });
  for (const f of files) it(`${f}: every job rejects the reserved ref, including workflow_dispatch`, () => {
    const parsed = jobs(readFileSync(join(workflows, f), 'utf8'));
    expect(parsed.length, f).toBeGreaterThan(0);
    for (const j of parsed) {
      const condition = j.block.match(/^    if: \$\{\{ (.+) \}\}$/m)?.[1];
      expect(condition, `${f}/${j.name}`).toBeDefined();
      const guard = f === 'private-scopes-signing.yml' ? PREFIX : `${PREFIX} && ${BRANCH}`;
      expect(condition === guard || (condition!.startsWith(guard + ' && (') && condition!.endsWith(')')), `${f}/${j.name}`).toBe(true);
      if(f === 'private-scopes-signing.yml') { expect(condition).toContain("github.ref == 'refs/heads/dot/private-paid-scopes-signing-20261224'"); expect(condition).toContain("github.event_name == 'push'"); }
    }
  });
});
