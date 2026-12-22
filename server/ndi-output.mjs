import { spawn } from 'node:child_process';
const active = new Set();

// Max. two senders, one complete frame in flight each. A slow SDK never builds up a queue.
export function sendNdi(ws, query, bin, launch = spawn) {
  const name = query.get('name')?.trim(), width = Number(query.get('width'));
  if (!bin) return ws.close(4004,'NDI helper missing');
  if (!name || !/^[\p{L}\p{N} _.-]{1,48}$/u.test(name) || ![640,960,1280,1920].includes(width))
    return ws.close(4000,'Invalid NDI output');
  if (active.has(name) || active.size >= 2) return ws.close(4009,'NDI output busy');
  const child = launch(bin,['--send-rgba',name,String(width)],{ windowsHide:true,stdio:['pipe','pipe','ignore'] });
  active.add(name);
  let ready = false, closed = false;
  function stop(code, reason) {
    if (closed) return;
    closed = true;
    active.delete(name);
    child.stdin.destroy();
    child.kill();
    ws.close(code,reason);
  }
  const failed = () => stop(4010,'NDI sender unavailable');
  ws.on('error', failed);
  ws.on('close', () => stop(1000,''));
  child.on('error',failed);
  child.on('exit',failed);
  child.stdin.on('error',failed);
  child.stdout.on('error',failed);
  child.stdout.on('data', () => {
    if (!closed && ws.readyState === 1) { ready = true; ws.send('ready'); }
  });
  ws.on('message',(bytes,binary) => {
    if (closed) return;
    if (!ready || !binary || bytes.length !== width*width*9/4) return stop(4000,'Invalid NDI frame');
    ready = false;
    child.stdin.write(bytes);
  });
}
