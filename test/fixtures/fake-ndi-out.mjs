#!/usr/bin/env node
// Test-only NDI sender stand-in. Save a sample of the actual RGBA output for comparison.
import { writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
const [operation,name,w] = process.argv.slice(2);
if (operation === '--list') { console.log('{"ok":true,"sources":[]}'); process.exit(0); }
if (operation !== '--send-rgba' || !process.env.LZS_USER_DATA || !['LZ Clean','LZ Scopes'].includes(name)) process.exit(1);
const output = join(process.env.LZS_USER_DATA,name+'.json');
const bytes = Number(w)**2*9/4;
let n=0,frame=0,sum=0;
process.stdout.write(Buffer.from([1]));
for await (const chunk of process.stdin) {
  for (let i=(4-n%4)%4;i<chunk.length;i+=4) sum+=chunk[i];
  n+=chunk.length;
  if (n<bytes) continue;
  if (n!==bytes) process.exit(2);
  frame++;
  writeFileSync(output+'.tmp', JSON.stringify({ width:Number(w), frame, avg:sum*4/n }));
  renameSync(output+'.tmp',output);
  sum=0; n=0;
  await new Promise(resolve=>setTimeout(resolve,40));
  process.stdout.write(Buffer.from([1]));
}
