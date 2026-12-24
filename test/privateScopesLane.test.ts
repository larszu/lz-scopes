import { describe,it,expect } from 'vitest';
// @ts-expect-error isolated signing module does not have a public TS API
import { isExactPrivateSigningCI } from '../scripts/private-scopes-lane.mjs';
const sha='a'.repeat(40),branch='refs/heads/dot/private-paid-scopes-signing-20261224';
const e={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'larszu/lz-scopes',GITHUB_REPOSITORY_ID:'1395104819',GITHUB_REPOSITORY_OWNER_ID:'209382770',GITHUB_ACTOR_ID:'209382770',GITHUB_EVENT_NAME:'push',GITHUB_REF:branch,GITHUB_WORKFLOW_REF:`larszu/lz-scopes/.github/workflows/private-scopes-signing.yml@${branch}`,GITHUB_JOB:'sign-private-scopes',RUNNER_OS:'macOS',LZS_PRIVATE_SIGNING_LANE:'one-time-scopes-20261224',LZS_DESKTOP_LICENCE_MODE:'paid-candidate',LZS_PRIVATE_VERSION:'1.22.1-private.1',LZS_RELEASE_DATUM:'2026-12-24',LZS_PRIVATE_SOURCE_SHA:sha,GITHUB_SHA:sha,LZS_PRIVATE_SOURCE_TREE:'b'.repeat(40)};
describe('exact one-off signing lane',()=>{it('accepts only exact pinned identity',()=>expect(isExactPrivateSigningCI(e)).toBe(true));for(const key of Object.keys(e))it(`fails on ${key} mismatch`,()=>expect(isExactPrivateSigningCI({...e,[key]:'bad'})).toBe(false));});
