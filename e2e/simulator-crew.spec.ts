import { chromium, expect,test, type Page } from '@playwright/test';
import { spawn,type ChildProcess } from 'node:child_process';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT,freePort,until,launchApp } from './app';
let bridge:ChildProcess,base='',config='';
test.beforeAll(async()=>{config=mkdtempSync(join(tmpdir(),'lzs-crew-'));const port=await freePort();bridge=spawn(process.execPath,[join(ROOT,'server','index.mjs'),'--port',String(port),'--config-dir',config],{cwd:ROOT,stdio:'ignore'});base=`http://127.0.0.1:${port}/`;await until(async()=>{try{return(await fetch(base)).ok}catch{return false}},30_000,'bridge');});
test.afterAll(()=>{bridge?.kill();rmSync(config,{recursive:true,force:true});});
// A button click can take longer than a spoken line on SwiftShader. Observe the
// visible HUD in the page itself, in order, before sending the first request.
async function watchCaptions(page: Page) {
  await page.evaluate(() => {
    const target = document.querySelector<HTMLElement>('.g3 .say')!;
    const history: string[] = [];
    Object.assign(window, { crewCaptions: history });
    new MutationObserver(() => {
      if (target.matches('.say.on') && target.getClientRects().length) {
        const text = target.innerText;
        if (history.at(-1) !== text) history.push(text);
      }
    }).observe(target, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  let from = 0;
  return async (line: string) => {
    await expect.poll(async () => {
      const lines = await page.evaluate(() => (window as any).crewCaptions as string[]);
      const i = lines.findIndex((text, index) => index >= from && text.includes(line));
      if (i >= 0) from = i + 1;
      return i;
    }, { timeout: 90_000, message: 'Visible intercom caption: ' + line }).toBeGreaterThanOrEqual(0);
  };
}

test('Crew practice: real focus fault, two-way command and recovered picture; ordinary missions safe',async({browser})=>{
  const ctx=await browser.newContext({viewport:{width:1280,height:800},locale:'de-DE'});
  test.setTimeout(480_000);
  // Observe real platform speech requests and engine events without replacing the voice or output.
  await ctx.addInitScript(()=>{const w=window as any;w.crewSpeech=[];const synth=window.speechSynthesis;if(!synth)return;const original=synth.speak.bind(synth);synth.speak=(u)=>{const entry={text:u.text,local:u.voice?.localService??false,event:'requested'};w.crewSpeech.push(entry);u.addEventListener('start',()=>entry.event='start');u.addEventListener('end',()=>entry.event='end');u.addEventListener('error',e=>entry.event=`error:${e.error}`);original(u);};});
  const page=await ctx.newPage();
  await page.goto(`${base}simulator.html?view=3d&probe&crewSeed=23000`);
  await page.waitForFunction(()=>!!(window as any).game,null,{timeout:150000});
  // Free practice goes directly to the simulator, with optional incidents off.
  await page.locator('[data-mission="free"]').click();
  await page.getByRole('button',{name:'Intercom',exact:true}).click();
  const check=page.getByLabel('Optionale Crew-Fehler');await expect(check).not.toBeChecked();
  const before=await page.evaluate(()=>{const g=(window as any).game;return Object.fromEntries(Object.entries(g.studio.cams).map(([id,c]:[string,any])=>[id,c.lens.focus]));});
  const caption = await watchCaptions(page);
  await check.check();
  await expect.poll(()=>page.evaluate(()=>(window as any).game.crew.incident),{timeout:90000}).not.toBeNull();
  const fault=await page.evaluate(()=>(window as any).game.crew.incident.cam) as string;
  const n=Number(fault.slice(3));
  await caption(`Kamera ${n}: Fokus ist weggelaufen`);
  await expect.poll(()=>page.evaluate(id=>(window as any).game.studio.cams[id].lens.trainingFocusFault,fault)).toBe(true);
  const wrongFocus=await page.evaluate(id=>(window as any).game.studio.cams[id].lens.focus,fault);
  expect(wrongFocus).toBeLessThan(before[fault]*0.5);
  // Measure high-frequency detail from the actual rendered camera output, not a mock state.
  const detail=()=>page.evaluate(async id=>{const g=(window as any).game;const p=await g.feeds.read(id), w=960;let a=0,c=0;for(let y=120;y<420;y+=2)for(let x=180;x<780;x+=2){const i=(y*w+x)*4,j=i+8;a+=Math.abs(p[i]-p[j]);c++;}return a/c;},fault);
  const soft=await detail();
  await page.getByLabel('Kamera-Kanal').selectOption(fault);
  await page.getByRole('button',{name:'Fokus korrigieren'}).click();
  await caption(`Kamera ${n}, Fokus bitte zurück`);
  await expect.poll(()=>page.evaluate(()=>(window as any).game.crew.incident),{timeout:30000}).toBeNull();
  await caption(`Kamera ${n}: Fokus korrigiert`);
  await expect.poll(()=>page.evaluate(id=>(window as any).game.studio.cams[id].lens.trainingFocusFault,fault)).toBe(false);
  expect(await page.evaluate(id=>(window as any).game.studio.cams[id].lens.focus,fault)).toBeGreaterThan(wrongFocus*2);
  await expect.poll(detail,{timeout:30000}).toBeGreaterThan(soft*1.1);
  const sharp=await detail(); console.log('Actual camera edge detail soft/sharp',soft,sharp);
  const voices=await page.evaluate(()=>speechSynthesis.getVoices().filter(v=>v.localService&&v.lang.toLowerCase().startsWith('de')).length);
  const speechEntries=()=>page.evaluate(()=>(window as any).crewSpeech as {text:string;local:boolean;event:string}[]);
  if(process.env.LZS_REQUIRE_LOCAL_SPEECH==='1') {
    expect(voices).toBeGreaterThan(0);
    await expect.poll(async()=> (await speechEntries()).find(e=>e.text.includes('Fokus korrigiert'))?.event,{timeout:30000}).toBe('end');
  }
  const speech=await speechEntries();
  console.log('Local speech voices available',voices,'real engine events',JSON.stringify(speech));
  expect(speech.every(entry=>entry.local)).toBe(true);
  if(voices)expect(speech.some(entry=>entry.text.includes('Fokus korrigiert'))).toBe(true);
  // Actual range keyboard input mutes speech but preserves both user/crew captions.
  const volume=page.getByLabel('Sprachlautstärke');await volume.focus();await page.keyboard.press('Home');await expect(volume).toHaveValue('0');
  const count=speech.length;await page.getByRole('button',{name:'Status abfragen'}).click();await caption('wie ist dein Status');
  await caption('Bereit, Fokus normal');expect((await speechEntries()).length).toBe(count);
  await check.uncheck();await page.evaluate(()=>(window as any).game.begin('first'));
  await expect(page.getByRole('button',{name:'Intercom',exact:true})).toBeHidden();
  expect(await page.evaluate(()=>(window as any).game.crew.enabled)).toBe(false);
  expect(await page.evaluate(()=>(window as any).game.crew.incident)).toBeNull();await ctx.close();
});

test('Optional shoulder tap stays separate from intercom and resets on leaving free practice', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
  try {
    const page = await ctx.newPage();
    await page.goto(`${base}simulator.html?view=3d&probe`);
    await page.waitForFunction(() => !!(window as any).game, null, { timeout: 150000 });
    await page.locator('[data-mission="free"]').click();
    const intercom = page.getByRole('button', { name: 'Intercom', exact: true });
    await intercom.click();
    const option = page.getByLabel('Slapstick im freien Üben');
    await expect(option).not.toBeChecked();
    await option.check();
    await expect(page.getByLabel('Optionale Crew-Fehler')).not.toBeChecked();
    await intercom.click();
    await page.keyboard.press('e');
    // Just behind the operator at the central pedestal, within arm's reach.
    await page.evaluate(() => (window as any).game.put(1008, 234, 0));
    await expect(page.getByRole('button', { name: /Schulterklaps bei Kamera 1/ })).toBeVisible({ timeout: 30000 });
    await page.keyboard.press('g');
    await expect(page.locator('.crew-reply')).toContainText('Filmklappe', { timeout: 30000 });
    await expect(page.getByRole('button', { name: /Nächster Gag/ })).toBeDisabled();
    await page.keyboard.press('g');
    expect(await page.evaluate(() => (window as any).game.crew.incident)).toBeNull();
    await page.evaluate(() => (window as any).game.begin('first'));
    await expect(intercom).toBeHidden();
    await expect(page.locator('.crew-reply')).toBeHidden();
    expect(await page.evaluate(() => {
      const gag = (window as any).game.studio.slapstick;
      return [gag.enabled, gag.remaining, gag.reply, gag.accent.visible];
    })).toEqual([false, 0, null, false]);
  } finally { await ctx.close(); }
});

test('Crew cable stops the actual camera until the correct Intercom release, then resets', async ({ browser }) => {
  test.setTimeout(600_000);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
  try {
    const page = await ctx.newPage();
    await page.goto(`${base}simulator.html?view=3d&probe&crewSeed=23000`);
    await page.waitForFunction(() => !!(window as any).game, null, { timeout: 150000 });
    await page.locator('[data-mission="free"]').click();
    await page.getByRole('button', { name: 'Intercom', exact: true }).click();
    const release = page.getByRole('button', { name: 'Kabel lösen', exact: true });
    const check = page.getByLabel('Optionale Crew-Fehler');
    await expect(release).toBeHidden();
    const caption = await watchCaptions(page);
    await check.check();
    // Skip only the preceding focus exercise and idle interval. The movement,
    // captions, requests, stop and recovery use the normal frame loop.
    const { id, home } = await page.evaluate(() => {
      const { crew, studio } = (window as any).game;
      const focus = crew.incident ?? crew.tick(8);
      crew.correct(focus.cam, 'focus');
      crew.tick(60, () => false);
      const id: string = crew.motion.cam;
      return { id, home: studio.cams[id].camera.position.toArray() as number[] };
    });
    const displacement = () => page.evaluate(({ id, home }) => {
      const { studio } = (window as any).game;
      const p = studio.cams[id].camera.position;
      return Math.hypot(p.x - home[0], p.z - home[2]);
    }, { id, home });
    const channel = page.getByLabel('Kamera-Kanal');
    await caption('Das Kabel hängt');
    await expect.poll(displacement, { timeout: 120_000 }).toBeCloseTo(34);
    await channel.selectOption('cam4');
    await release.click();
    await caption('Bereit, Fokus normal');
    expect(await displacement()).toBeCloseTo(34);
    await channel.selectOption(id);
    await release.click();
    // The operator starts moving immediately, while the two radio lines
    // are still queued. A full spoken reply can outlast the entire move.
    await Promise.all([
      expect.poll(displacement, { timeout: 120_000, intervals: [100, 200] }).toBeGreaterThan(45),
      (async () => {
        await caption('bitte das Kabel lösen');
        await caption('Kabel frei');
      })(),
    ]);
    await expect.poll(displacement, { timeout: 180_000 }).toBeCloseTo(0);
    await check.uncheck();
    await expect(release).toBeHidden();
    expect(await page.evaluate(() => (window as any).game.crew.motion)).toBeNull();
  } finally { await ctx.close(); }
});

test('Intercom roles: partyline diagnosis, direct order with listen off and production isolation', async ({ browser }) => {
  test.setTimeout(420_000);
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 720 }, locale: 'de-DE' });
  try {
    const page = await ctx.newPage();
    await page.goto(`${base}simulator.html?view=3d&probe`);
    await page.waitForFunction(() => !!(window as any).game, null, { timeout: 150_000 });
    await page.locator('[data-mission="hall"]').click();
    await page.getByRole('button', { name: 'Intercom', exact: true }).click();
    const channel = page.getByLabel('Kamera-Kanal');
    const listen = page.getByLabel('Diesen Kanal hören');
    const status = page.getByRole('button', { name: 'Status abfragen' });
    const correct = page.getByRole('button', { name: 'Fokus korrigieren' });
    const hold = page.getByRole('button', { name: 'Fahrt anhalten' });
    const fault = () => page.evaluate(() => (window as any).game.run.fault);
    const caption = await watchCaptions(page);
    await channel.selectOption('all');
    await expect(correct).toBeHidden();
    await expect(hold).toBeHidden();
    await status.click();
    await caption('Kamera 2: Fokus stimmt noch nicht');
    expect(await fault()).toBe('cam2');
    await channel.selectOption('cam2');
    await listen.uncheck();
    await correct.click();
    await caption('Kamera 2, Fokus bitte zurück');
    await expect.poll(fault).toBeNull();
    await expect(page.locator('.crew-radio-missed')).toContainText('Ruf verpasst · Kamera 2');
    await channel.selectOption('all');
    await expect(listen).toBeChecked();
    await channel.selectOption('cam2');
    await expect(listen).not.toBeChecked();
    await listen.check();
    await status.click();
    await caption('Kamera 2: Bereit, Fokus normal');
    await expect(page.locator('.crew-radio-missed')).toBeHidden();
    await page.getByText('Letzte Funksprüche', { exact: true }).click();
    await expect(page.locator('.crew-transcript')).not.toContainText('Fokus korrigiert');
    await page.locator('[data-production="hall"]').click();
    await expect(page.locator('.crew-transcript li')).toHaveCount(0);
    await expect(channel).toHaveValue('cam1');
    await page.getByLabel('Optionale Crew-Fehler').check();
    await channel.selectOption('all');
    await hold.click();
    await expect(page.locator('.crew-radio-held')).toContainText('1, 2, 3');
    await page.getByRole('button', { name: 'Fahrt freigeben' }).click();
    await expect(page.locator('.crew-radio-held')).toBeHidden();
  } finally { await ctx.close(); }
});

test('English intercom: real local speech, partyline diagnosis, direct correction and captions', async ({ browser }) => {
  test.setTimeout(420_000);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
  type Speech = { text: string; local: boolean; voiceLang: string; lang: string; event: string };
  try {
    // Observe the browser's own utterances and delegate to the real engine.
    // Do not install a voice, intercept getVoices or simulate playback events.
    await ctx.addInitScript(() => {
      const entries: Speech[] = [];
      Object.assign(window, { englishCrewSpeech: entries });
      const synth = window.speechSynthesis;
      if (!synth) return;
      const speak = synth.speak.bind(synth);
      synth.speak = u => {
        const entry = {
          text: u.text, local: u.voice?.localService === true,
          voiceLang: u.voice?.lang ?? '', lang: u.lang, event: 'requested',
        };
        entries.push(entry);
        u.addEventListener('start', () => { entry.event = 'start'; });
        u.addEventListener('end', () => { entry.event = 'end'; });
        u.addEventListener('error', e => { entry.event = 'error:' + e.error; });
        speak(u);
      };
    });
    const page = await ctx.newPage();
    await page.goto(`${base}simulator.html?view=3d&probe`);
    await page.waitForFunction(() => !!(window as any).game, null, { timeout: 150_000 });
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.locator('[data-mission="hall"]').click();
    await page.getByRole('button', { name: 'Intercom', exact: true }).click();
    const channel = page.getByLabel('Camera channel');
    const status = page.getByRole('button', { name: 'Ask for status' });
    const correct = page.getByRole('button', { name: 'Correct focus' });
    const volume = page.getByLabel('Voice volume');
    const caption = await watchCaptions(page);
    const speech = () => page.evaluate(() => (window as any).englishCrewSpeech as Speech[]);
    const english = () => page.evaluate(() => window.speechSynthesis?.getVoices()
      .filter(v => v.localService && /^en(?:[-_]|$)/i.test(v.lang)).length ?? 0);
    const requireSpeech = process.env.LZS_REQUIRE_LOCAL_SPEECH === '1';
    if (requireSpeech) await expect.poll(english, { timeout: 30_000 }).toBeGreaterThan(0);
    const available = await english();
    await expect(page.locator('.crew-content')).toContainText(available ? 'Local voice available' : 'No local voice');
    await expect(page.getByLabel('Listen on this channel')).toBeChecked();
    await expect(volume).toHaveValue('75');
    const focusFault = () => page.evaluate(() => (window as any).game.venue.cameras.cams.cam2.lens.trainingFocusFault);
    await expect.poll(focusFault).toBe(true);
    const lines = [
      'All cameras, any problems?', 'Camera 2: Focus still off.',
      'Camera 2, pull focus back please.', 'Camera 2: Focus corrected, picture is sharp.',
    ];
    await channel.selectOption({ label: 'All cameras' });
    await expect(page.locator('.crew-radio-state')).toContainText('Partyline');
    await expect(correct).toBeHidden();
    await status.click();
    await caption(lines[0]);
    await caption(lines[1]);
    expect(await focusFault()).toBe(true);
    await channel.selectOption({ label: 'Camera 2' });
    await expect(page.locator('.crew-radio-state')).toContainText('Direct call · Camera 2');
    await correct.click();
    await caption(lines[2]);
    await caption(lines[3]);
    await expect.poll(focusFault).toBe(false);
    await page.getByText('Recent calls', { exact: true }).click();
    await expect(page.locator('.crew-transcript li')).toContainText([...lines].reverse());

    const calls = ['Camera 2 is out of focus. Ask the crew to correct it via intercom.', ...lines];
    if (available) {
      await expect.poll(async () => (await speech()).map(entry => entry.text)).toEqual(calls);
      if (requireSpeech) await expect.poll(async () => (await speech()).map(entry => entry.event),
        { timeout: 60_000 }).toEqual(calls.map(() => 'end'));
    } else if (!(await english())) {
      expect(await speech()).toEqual([]);
    }
    const before = await speech();
    console.log('English intercom engine', { available, requests: before });
    for (const entry of before) {
      expect(entry.local).toBe(true);
      expect(entry.voiceLang).toMatch(/^en(?:[-_]|$)/i);
      expect(entry.lang).toMatch(/^en(?:-|$)/i);
      expect(calls).toContain(entry.text);
    }
    await volume.focus();
    await page.keyboard.press('Home');
    await expect(volume).toHaveValue('0');
    await status.click();
    await caption('Camera 2, what is your status?');
    await caption('Camera 2: Ready, focus normal.');
    expect(await speech()).toHaveLength(before.length);
  } finally { await ctx.close(); }
});

// For an audible acceptance run set LZS_REQUIRE_LOCAL_SPEECH=1. Use installed,
// headed Chrome and repeat in the packaged app via LZS_E2E_EXECUTABLE.
// Engine events establish timing, not whether audio reached a physical speaker.
test('Mission opening: activated, complete local director call with matching caption', async ({ browser }) => {
  test.setTimeout(360_000);
  const strict = process.env.LZS_REQUIRE_LOCAL_SPEECH === '1';
  const desktop = process.env.LZS_E2E_EXECUTABLE ? await launchApp({ lang: 'de' }) : null;
  const chrome = strict && !desktop
    ? await chromium.launch({ channel: 'chrome', headless: false, ignoreDefaultArgs: ['--mute-audio'] }) : null;
  const ctx = desktop ? null : await (chrome ?? browser).newContext({ locale: 'de-DE', viewport: { width: 1280, height: 800 } });
  try {
    let page: Page;
    if (desktop) {
      const popup = desktop.app.waitForEvent('window');
      await desktop.page.evaluate(() => { window.open('/simulator.html?quality=light', '_blank'); });
      page = await popup;
      await expect(page).toHaveURL(/simulator\.html/);
    } else {
      page = await ctx!.newPage();
      await page.goto(base + 'simulator.html?quality=light');
    }
    await page.locator('[data-mission="first"]').click({ timeout: 150_000 });
    const slider = page.locator('.crew-speech').getByLabel('Sprachlautstärke');
    await expect(slider).toHaveValue('75');
    const go = page.getByRole('button', { name: 'Los geht’s', exact: true });
    const opening = 'Morgen! Dein Platz ist der mit den vier Blendenhebeln.';
    const caption = await watchCaptions(page);
    type Entry = { text: string; local: boolean; lang: string; volume: number; active: boolean; events: string[]; captions: string[] };
    await page.evaluate(() => {
      const calls: Entry[] = [];
      Object.assign(window, { missionSpeech: calls });
      const engine = window.speechSynthesis;
      if (!engine) return;
      const speak = engine.speak.bind(engine);
      engine.speak = u => {
        const call: Entry = { text: u.text, local: u.voice?.localService === true, lang: u.lang, volume: u.volume,
          active: navigator.userActivation.isActive, events: [], captions: [] };
        calls.push(call);
        for (const event of ['start', 'end', 'error']) u.addEventListener(event, () => {
          call.events.push(event);
          call.captions.push(document.querySelector<HTMLElement>('.g3 .say.on span')?.innerText ?? '');
        });
        speak(u);
      };
    });
    const available = () => page.evaluate(() => window.speechSynthesis?.getVoices()
      .some(v => v.localService && /^de(?:[-_]|$)/i.test(v.lang)) ?? false);
    if (strict) await expect.poll(available, { timeout: 30_000 }).toBe(true);
    const ready = await available();
    await go.click();
    await caption(opening);
    const calls = () => page.evaluate(() => (window as any).missionSpeech as Entry[]);
    if (ready) {
      await expect.poll(calls).toHaveLength(1);
      expect((await calls())[0]).toMatchObject({ text: opening, local: true, lang: expect.stringMatching(/^de(?:-|$)/i), volume: .75, active: true });
    }
    if (strict) {
      await expect.poll(async () => (await calls())[0]?.events, { timeout: 30_000 }).toEqual(['start', 'end']);
      expect((await calls())[0].captions).toEqual([opening, opening]);
    }
    console.log('Mission voice', desktop ? 'packaged' : chrome ? 'Chrome' : 'browser', await calls());
  } finally { await ctx?.close(); await chrome?.close(); await desktop?.close(); }
});
