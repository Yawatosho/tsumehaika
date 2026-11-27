import assert from 'node:assert/strict';
import { join } from 'node:path';
import { EFFECTS, finishDelay, MIX } from '../js/sound-design.js';

async function verifySamples(page) {
  const results = await page.evaluate(async () => {
    const { createAudio } = await import('./js/audio.js?v=4');
    const { finishDelay, MUSIC, prepareLoop } = await import('./js/sound-design.js?v=3');
    const sampleRate = 48000;
    const native = window.AudioContext;
    async function render(withMusic, mode = 'full') {
      const offline = new OfflineAudioContext(2, sampleRate * 3, sampleRate);
      window.AudioContext = function () {
        return new Proxy(offline, {
          get(target, key) {
            if (key === 'state') return 'running';
            const value = target[key];
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
      };
      const audio = createAudio({ bgmEnabled: withMusic, bgmVolume: 1, seEnabled: mode !== 'music', seVolume: 1 });
      await audio.activate();
      window.AudioContext = native;
      if (withMusic && !await audio.setTrack('puzzle')) throw new Error('Offline BGM did not load');
      audio.play('insert', 0.66);
      const successAt = 0.66 + finishDelay('success');
      if (mode !== 'insert') {
        audio.play('menu', 0.05);
        audio.play('select', 0.2);
        audio.play('selectMore', 0.35);
        audio.play('success', successAt);
        offline.suspend(1.6).then(() => {
          for (let i = 0; i < 13; i++) audio.play('insert', 0.09 + i * 0.006);
          return offline.resume();
        });
      }
      const pcm = (await offline.startRendering()).getChannelData(0);
      const peak = (from, to) => pcm.subarray(from * sampleRate, to * sampleRate)
        .reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
      if (mode === 'insert') return { previous: peak(0.735, 0.755), updated: peak(successAt, successAt + 0.02) };
      const step = pcm.reduce((max, sample, i) => i ? Math.max(max, Math.abs(sample - pcm[i - 1])) : max, 0);
      return {
        pcm,
        metrics: {
          peak: peak(0, 3), step, tail: peak(2.3, 3),
          menu: peak(0.05, 0.15), select: peak(0.2, 0.3), insert: peak(0.66, 0.73), success: peak(successAt, 1.55),
        },
      };
    }
    const dry = await render(false);
    const mixed = await render(true);
    const music = await render(true, 'music');
    const insertAtJingle = await render(false, 'insert');
    function musicRatio(from, to) {
      let ducked = 0;
      let normal = 0;
      for (let i = Math.round(from * sampleRate); i < Math.round(to * sampleRate); i++) {
        ducked += (mixed.pcm[i] - dry.pcm[i]) ** 2;
        normal += music.pcm[i] ** 2;
      }
      return Math.sqrt(ducked / normal);
    }
    const musicRatios = {
      before: musicRatio(0.62, 0.65),
      attack: musicRatio(0.83, 0.85),
      onset: musicRatio(0.93, 0.99),
      hold: musicRatio(1.77, 1.80),
      release: musicRatio(2.14, 2.18),
      restored: musicRatio(2.57, 2.68),
    };
    const decoder = new OfflineAudioContext(2, 480, sampleRate);
    const loops = [];
    for (const track of Object.values(MUSIC)) {
      const response = await fetch(new URL(`./assets/bgm/${track.file}`, location.href));
      const buffer = await decoder.decodeAudioData(await response.arrayBuffer());
      const points = prepareLoop(buffer, track);
      const head = Math.round(points.start * sampleRate);
      const end = Math.round(points.end * sampleRate);
      const width = Math.round(0.03 * sampleRate);
      const pcm = buffer.getChannelData(0);
      const db = samples => 10 * Math.log10(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
      const windows = [pcm.subarray(end - width * 2, end - width), pcm.subarray(end - width, end),
        pcm.subarray(head, head + width), pcm.subarray(head + width, head + width * 2)].map(db);
      loops.push({
        step: Math.abs(pcm[head] - pcm[end - 1]),
        reference: Math.abs(pcm[head] - pcm[head - 1]),
        span: Math.max(...windows) - Math.min(...windows),
        minimum: Math.min(...windows),
      });
    }
    return { dry: dry.metrics, mixed: mixed.metrics, loops, insertAtJingle, musicRatios };
  });
  const { dry, mixed, loops, insertAtJingle, musicRatios } = results;
  assert.ok(dry.menu > 0 && dry.menu < dry.select && dry.select < dry.insert && dry.insert < dry.success, JSON.stringify(dry));
  assert.ok(dry.tail < 0.0001, JSON.stringify(dry));
  assert.ok(insertAtJingle.previous > 0.0001 && insertAtJingle.updated < 0.0001, JSON.stringify(insertAtJingle));
  for (const key of ['before', 'restored']) assert.ok(Math.abs(musicRatios[key] - 1) < 0.03, JSON.stringify(musicRatios));
  for (const key of ['onset', 'hold']) assert.ok(Math.abs(musicRatios[key] - MIX.duckGain) < 0.03, JSON.stringify(musicRatios));
  for (const key of ['attack', 'release']) assert.ok(musicRatios[key] > 0.40 && musicRatios[key] < 0.80, JSON.stringify(musicRatios));
  for (const { peak, step } of [dry, mixed]) assert.ok(peak < 0.98 && step < 0.2, JSON.stringify(results));
  for (const loop of loops) {
    assert.ok(Math.abs(loop.step - loop.reference) < 1e-6 && loop.span < 9 && loop.minimum > -34, JSON.stringify(loop));
  }
  console.log('Offline audio:', JSON.stringify(results));
}

export async function verifySound(browser, base, screens, puzzle, errors) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await context.route('https://www.googletagmanager.com/gtag/js?**', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
  try {
    await context.addInitScript(() => {
      const Audio = window.AudioContext;
      const animate = Element.prototype.animate;
      window.soundCheck = { contexts: [], tracks: [], notes: [], landings: [], ramps: [], gainId: 0 };
      window.AudioContext = class extends Audio {
        constructor(...args) {
          super(...args);
          soundCheck.contexts.push(this);
        }
        createGain() {
          const node = super.createGain();
          const id = soundCheck.gainId++;
          const ramp = node.gain.linearRampToValueAtTime.bind(node.gain);
          node.gain.linearRampToValueAtTime = (value, time) => {
            soundCheck.ramps.push({ id, value, time, now: this.currentTime });
            return ramp(value, time);
          };
          return node;
        }
        createBufferSource() {
          const source = super.createBufferSource();
          const start = source.start.bind(source);
          const stop = source.stop.bind(source);
          source.start = (...args) => {
            soundCheck.tracks.push({
              duration: source.buffer.duration, loop: source.loop, start: source.loopStart, end: source.loopEnd,
              time: this.currentTime, offset: args[1] ?? 0, stopped: false,
            });
            const record = soundCheck.tracks.at(-1);
            source.stop = (...times) => { record.stopped = true; return stop(...times); };
            return start(...args);
          };
          return source;
        }
        createOscillator() {
          const oscillator = super.createOscillator();
          const start = oscillator.start.bind(oscillator);
          const stop = oscillator.stop.bind(oscillator);
          oscillator.start = when => {
            const record = { hz: oscillator.frequency.value, when, observed: performance.now(), stops: [] };
            soundCheck.notes.push(record);
            oscillator.stop = at => {
              record.stops.push(at);
              return stop(at);
            };
            return start(when);
          };
          return oscillator;
        }
      };
      Element.prototype.animate = function (frames, timing) {
        const animation = animate.call(this, frames, timing);
        if (this.matches('.book') && frames[0].zIndex === 4) {
          animation.finished.then(() => soundCheck.landings.push(performance.now()), () => {});
        }
        return animation;
      };
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(String(error)));
    page.on('response', response => {
      if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
    });
    const hash = async value => page.evaluate(value => { location.hash = value; }, value);
    await page.goto(base);
    await page.locator('#page-title').waitFor();
    assert.equal(await page.evaluate(() => soundCheck.contexts.length), 0);
    await page.locator('.cover-menu').getByRole('link', { name: '問題集', exact: true }).tap();
    await page.waitForFunction(() => soundCheck.tracks.length === 1);
    assert.equal(await page.evaluate(() => soundCheck.contexts[0].state), 'running');
    await hash('#/help');
    await page.getByRole('heading', { name: '遊び方', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => soundCheck.tracks.length), 1);

    await hash(`#/play/${puzzle.id}`);
    await page.waitForFunction(() => soundCheck.tracks.length === 2);
    const tracks = await page.evaluate(() => soundCheck.tracks);
    assert.ok(tracks[0].duration < 80 && tracks[1].duration > 150);
    for (const track of tracks) assert.ok(track.loop && track.start > 4 && track.end < track.duration && !track.stopped);
    await page.waitForFunction(() => soundCheck.tracks[0].stopped);

    let finishNotes;
    for (const [index, step] of puzzle.solution.entries()) {
      await page.locator(`[data-index="${step.from_index}"]`).tap();
      if (step.count === 2) await page.locator(`[data-index="${step.from_index + 1}"]`).tap();
      const notes = await page.evaluate(() => soundCheck.notes.length);
      await page.locator(`[data-gap="${step.to_index}"]`).tap();
      assert.equal(await page.evaluate(() => soundCheck.notes.length), notes);
      const final = index === puzzle.solution.length - 1;
      await page.waitForFunction(expected => soundCheck.notes.length >= expected, notes + (final ? 16 : 4));
      const timing = await page.evaluate(start => ({
        first: soundCheck.notes[start].observed - soundCheck.landings.at(-1),
        notes: soundCheck.notes.slice(start),
      }), notes);
      assert.ok(timing.first >= 0 && timing.first < 60, JSON.stringify(timing));
      assert.ok(Math.abs(timing.notes[0].hz - 392) < 0.5);
      if (final) finishNotes = timing.notes;
    }
    const [insert, , , , jingle] = finishNotes;
    assert.ok(Math.abs(jingle.when - insert.when - finishDelay('success')) < 0.015);
    const duck = await page.evaluate(gain => {
      const id = soundCheck.ramps.find(point => point.value === gain)?.id;
      return soundCheck.ramps.filter(point => point.id === id);
    }, MIX.duckGain);
    assert.deepEqual(duck.map(point => point.value), [1, MIX.duckGain, MIX.duckGain, 1]);
    assert.ok(Math.abs(duck[1].time - duck[0].time - MIX.duckAttack) < 0.005);
    assert.ok(Math.abs(duck[1].time - jingle.when) < 0.01);
    assert.ok(Math.abs(duck[2].time - jingle.when - EFFECTS.success.duration / 1000 - MIX.reverbTail) < 0.01);
    assert.ok(Math.abs(duck[3].time - duck[2].time - MIX.duckRelease) < 0.005);
    await page.getByRole('heading', { name: '正解', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => soundCheck.tracks.length), 2);
    await page.getByRole('link', { name: '次の問題へ' }).tap();
    await page.locator('#result-title').waitFor({ state: 'detached' });
    await page.locator('#board').waitFor();
    assert.equal(await page.evaluate(() => soundCheck.tracks.length), 2);
    const restored = await page.evaluate(id => soundCheck.ramps.findLast(point => point.id === id), duck[0].id);
    assert.equal(restored.value, 1);
    assert.ok(Math.abs(restored.time - restored.now - MIX.duckCancelRelease) < 0.01, JSON.stringify(restored));
    await page.getByRole('button', { name: '解答を見る' }).tap();
    await page.locator('#dialog-confirm').tap();
    await page.getByRole('heading', { name: '解答手順', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => soundCheck.tracks.length), 2);

    await hash('#/settings');
    await page.getByRole('checkbox', { name: 'BGM', exact: true }).waitFor();
    await page.screenshot({ path: join(screens, 'sound-settings-390.png') });
    await page.getByRole('checkbox', { name: 'BGM', exact: true }).uncheck();
    await page.waitForFunction(() => soundCheck.tracks.every(track => track.stopped));
    const notes = await page.evaluate(() => soundCheck.notes.length);
    await page.locator('.menu-toggle').tap();
    assert.equal(await page.evaluate(() => soundCheck.notes.length), notes + 2);
    await page.getByRole('checkbox', { name: '効果音', exact: true }).uncheck();
    const volume = page.getByRole('slider', { name: 'BGMの音量', exact: true });
    await volume.focus();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.reload();
    assert.equal(await page.getByRole('checkbox', { name: 'BGM', exact: true }).isChecked(), false);
    assert.equal(await page.getByRole('checkbox', { name: '効果音', exact: true }).isChecked(), false);
    assert.equal(await volume.inputValue(), '1');
    await page.getByRole('checkbox', { name: 'BGM', exact: true }).check();
    await page.waitForFunction(() => soundCheck.tracks.length === 1);
    await page.locator('.menu-toggle').tap();
    assert.equal(await page.evaluate(() => soundCheck.notes.length), 0);
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await page.waitForFunction(() => soundCheck.contexts[0].state === 'suspended');
    await page.locator('.menu-toggle').tap();
    await page.waitForFunction(() => soundCheck.contexts[0].state === 'running');
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await page.waitForFunction(() => soundCheck.contexts[0].state === 'suspended');
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    await page.waitForFunction(() => soundCheck.contexts[0].state === 'running');
    assert.equal(await page.evaluate(() => soundCheck.tracks.length), 1);

    // Solve again with the game's motion setting and SE disabled while BGM remains on.
    await page.getByRole('checkbox', { name: 'アニメーション' }).uncheck();
    await hash(`#/play/${puzzle.id}`);
    await page.locator('#controls [data-action="restart"]').tap();
    for (const step of puzzle.solution) {
      await page.locator(`[data-index="${step.from_index}"]`).tap();
      if (step.count === 2) await page.locator(`[data-index="${step.from_index + 1}"]`).tap();
      await page.locator(`[data-gap="${step.to_index}"]`).tap();
    }
    assert.ok(await page.getByRole('heading', { name: '正解', exact: true }).isVisible());
    assert.ok(await page.getByRole('link', { name: '次の問題へ' }).isVisible());
    assert.deepEqual(await page.evaluate(gain => ({
      notes: soundCheck.notes.length,
      ducking: soundCheck.ramps.some(point => point.value === gain),
      animations: document.getAnimations().length,
      announcement: document.querySelector('#result-announcement').textContent,
    }), MIX.duckGain), { notes: 0, ducking: false, animations: 0, announcement: '正解' });

    await page.evaluate(({ id, solution }) => {
      const key = 'tsume-haika:v2';
      const saved = JSON.parse(localStorage.getItem(key));
      saved.settings.animation = true;
      saved.attempts[id].snapshot = {
        moves: [[0, 1, 1], [1, 1, 0], ...solution.map(step => [step.from_index, step.count, step.to_index])],
        cursor: solution.length + 2,
      };
      saved.attempts[id].result = 'over';
      localStorage.setItem(key, JSON.stringify(saved));
    }, puzzle);
    await page.reload();
    await page.getByRole('heading', { name: '配架完了', exact: true }).waitFor();
    assert.equal(await page.locator('#board.finished').count(), 0);
    assert.equal(await page.getByRole('heading', { name: '正解', exact: true }).count(), 0);
    assert.equal(await page.getByRole('link', { name: '次の問題へ' }).count(), 0);
    assert.equal(await page.locator('#board').evaluate(board => board.getAnimations({ subtree: true }).length), 0);

    await page.goto(new URL('sound-test.html', base).href);
    await page.getByRole('button', { name: 'Geometric Plucks', exact: true }).tap();
    await page.getByRole('status').filter({ hasText: 'Geometric Plucksを再生中' }).waitFor();
    await page.getByRole('button', { name: '1冊選択 → 2冊目 → 挿入', exact: true }).tap();
    assert.equal(await page.evaluate(() => soundCheck.notes.length), 8);
    await page.getByRole('button', { name: '挿入 → 正解', exact: true }).tap();
    const earlier = await page.evaluate(() => soundCheck.notes.slice(0, 8));
    assert.ok(earlier.some(note => note.stops.length === 2 && note.stops[1] <= note.when));
    const finish = await page.evaluate(() => soundCheck.notes.slice(8));
    assert.equal(finish.length, 20);
    assert.ok(Math.abs(finish[8].when - finish[4].when - finishDelay('success')) < 0.015);
    assert.equal(new Set(finish.slice(-6).map(note => note.when)).size, 1);
    const pitch = page.getByRole('slider', { name: '音程差' });
    await pitch.focus();
    await page.keyboard.press('ArrowRight');
    await page.getByRole('button', { name: 'JSONを出力' }).tap();
    const config = JSON.parse(await page.getByLabel('調整パラメーター').inputValue());
    assert.equal(config.effects.select.pitch, 1);
    await page.getByRole('button', { name: '初期値に戻す' }).tap();
    assert.equal(await pitch.inputValue(), '0');
    await page.setViewportSize({ width: 320, height: 740 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    await page.screenshot({ path: join(screens, 'sound-test-320.png'), fullPage: true });
    await verifySamples(page);
    console.log('Sound: gesture unlock, route continuity, crossfade, landing, success, separate switches, persistence, resume, and tuning passed.');
  } finally {
    await context.close();
  }
}
