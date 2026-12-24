import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const ref='refs/heads/dot/private-paid-scopes-signing-20261224';
const workflow=ref.replace('refs/heads/','larszu/lz-scopes/.github/workflows/private-scopes-signing.yml@refs/heads/');
export const version='1.22.1-private.1', date='2026-12-24';
export function isExactPrivateSigningCI(e=process.env) {
 return e.GITHUB_ACTIONS==='true' && e.GITHUB_REPOSITORY==='larszu/lz-scopes' && e.GITHUB_REPOSITORY_ID==='1395104819' && e.GITHUB_REPOSITORY_OWNER_ID==='209382770' && e.GITHUB_ACTOR_ID==='209382770' && e.GITHUB_EVENT_NAME==='push' && e.GITHUB_REF===ref && e.GITHUB_WORKFLOW_REF===workflow && e.GITHUB_JOB==='sign-private-scopes' && e.RUNNER_OS==='macOS' && e.LZS_PRIVATE_SIGNING_LANE==='one-time-scopes-20261224' && e.LZS_DESKTOP_LICENCE_MODE==='paid-candidate' && e.LZS_PRIVATE_VERSION===version && e.LZS_RELEASE_DATUM===date && /^[0-9a-f]{40}$/.test(e.LZS_PRIVATE_SOURCE_SHA??'') && e.GITHUB_SHA===e.LZS_PRIVATE_SOURCE_SHA && /^[0-9a-f]{40}$/.test(e.LZS_PRIVATE_SOURCE_TREE??'');
}
export function assertPrivateLane(e=process.env) {
 if (!isExactPrivateSigningCI(e)) throw Error('Not the exact approved private Scopes signing CI lane');
 const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
 if(git('rev-parse','HEAD')!==e.LZS_PRIVATE_SOURCE_SHA||git('rev-parse','HEAD^{tree}')!==e.LZS_PRIVATE_SOURCE_TREE) throw Error('Private source pin differs');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
 assertPrivateLane();
 if(execFileSync('git',['status','--porcelain','--untracked-files=all'],{encoding:'utf8'}).trim()) throw Error('Source must be clean before staging');
 const {stampMode}=await import('./licence-build-mode.mjs'); stampMode(true,date);
 console.log('Exact protected Scopes staging context confirmed');
}
