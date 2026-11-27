import { EFFECTS, MIX, MUSIC, prepareLoop, soundSettings } from './sound-design.js?v=3';

const fromMidi = pitch => 440 * 2 ** ((pitch - 69) / 12);

// Keep the scheduled gain curve so interrupted fades also work on browsers
// without cancelAndHoldAtTime.
function fader(context, level) {
  const node = context.createGain();
  node.gain.value = level;
  let points = [[0, level]];
  function valueAt(time) {
    for (let i = 1; i < points.length; i++) {
      const [end, to] = points[i];
      if (time <= end) {
        const [start, from] = points[i - 1];
        return from + (to - from) * Math.max(0, (time - start) / (end - start));
      }
    }
    return points.at(-1)[1];
  }
  return {
    node, valueAt,
    fade(steps) {
      const time = context.currentTime;
      const current = valueAt(time);
      node.gain.cancelScheduledValues(time);
      node.gain.setValueAtTime(current, time);
      points = [[time, current]];
      for (const [delay, value] of steps) {
        if (delay === 0) {
          node.gain.setValueAtTime(value, time);
          points[0][1] = value;
        } else {
          node.gain.linearRampToValueAtTime(value, time + delay);
          points.push([time + delay, value]);
        }
      }
    },
  };
}

function shortRoom(context) {
  const impulse = context.createBuffer(2, Math.ceil(context.sampleRate * MIX.reverbTail), context.sampleRate);
  for (let channel = 0; channel < impulse.numberOfChannels; channel++) {
    const samples = impulse.getChannelData(channel);
    samples[Math.round(context.sampleRate * (channel ? 0.016 : 0.012))] = 0.52;
    samples[Math.round(context.sampleRate * (channel ? 0.029 : 0.025))] = 0.25;
    samples[Math.round(context.sampleRate * (channel ? 0.043 : 0.039))] = -0.13;
    let seed = 761 + channel * 4861;
    for (let i = Math.round(context.sampleRate * 0.01); i < samples.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      samples[i] += (seed / 2 ** 31 - 1) * 0.018 * (1 - i / samples.length) ** 2;
    }
  }
  const room = context.createConvolver();
  room.normalize = false;
  room.buffer = impulse;
  return room;
}

export function createAudio(saved) {
  let settings = soundSettings(saved);
  let context;
  let master;
  let music;
  let duck;
  let effects;
  let room;
  let visible = true;
  let resuming;
  let gestureAt = -Infinity;
  let desiredTrack = null;
  let audibleTrack = null;
  let request;
  let duckUntil = 0;
  const decoded = new Map();
  const tracks = new Map();
  const positions = new Map();
  const voices = new Set();
  const successVoices = new Set();

  function initialize() {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Audio) return false;
    try {
      context = new Audio();
    } catch (error) {
      console.warn('AudioContext initialization failed', error);
      return false;
    }
    master = fader(context, 1);
    music = fader(context, settings.bgmVolume);
    duck = fader(context, 1);
    effects = fader(context, settings.seEnabled ? settings.seVolume : 0);
    room = shortRoom(context);

    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = MIX.filterHz;
    filter.Q.value = 0.3;
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -5;
    limiter.knee.value = 4;
    limiter.ratio.value = 16;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.08;

    room.connect(effects.node);
    effects.node.connect(filter).connect(master.node);
    music.node.connect(duck.node).connect(master.node);
    master.node.connect(limiter).connect(context.destination);
    context.addEventListener('statechange', () => {
      if (context.state === 'running') syncMusic();
      else clearEffects();
    });
    return true;
  }

  function resume(fromGesture = false) {
    if (!context || !visible) return Promise.resolve(false);
    if (context.state === 'running') return syncMusic();
    if (resuming && !fromGesture) return resuming;
    const pending = context.resume().then(() => {
      if (resuming === pending) resuming = null;
      return syncMusic();
    }, error => {
      if (resuming === pending) resuming = null;
      console.warn('AudioContext resume failed', error);
      return false;
    });
    resuming = pending;
    return resuming;
  }

  function activate() {
    if (!settings.bgmEnabled && !settings.seEnabled) return Promise.resolve(false);
    if (!context && !initialize()) return Promise.resolve(false);
    // Safari can deliver a trusted control click before foreground visibility.
    if (!visible) {
      visible = true;
      master.fade([[0.045, 1]]);
    }
    gestureAt = performance.now();
    return resume(true);
  }

  function loadTrack(key) {
    if (!decoded.has(key)) {
      const track = MUSIC[key];
      const loading = fetch(new URL(`../assets/bgm/${track.file}?v=34`, import.meta.url)).then(response => {
        if (!response.ok) throw new Error(`BGM: ${response.status}`);
        return response.arrayBuffer();
      }).then(bytes => context.decodeAudioData(bytes)).then(buffer => ({
        buffer, loop: prepareLoop(buffer, track),
      })).catch(error => {
        decoded.delete(key);
        console.warn(`BGM loading failed (${key})`, error);
        return null;
      });
      decoded.set(key, loading);
    }
    return decoded.get(key);
  }

  function stopTrack(key, track, at) {
    if (tracks.get(key) !== track) return;
    const introOffset = track.offset + Math.max(0, at - track.started);
    const { start, end } = track.loop;
    positions.set(key, introOffset < end ? introOffset : start + (introOffset - end) % (end - start));
    clearTimeout(track.timer);
    track.source.stop();
    track.source.disconnect();
    track.level.node.disconnect();
    tracks.delete(key);
  }

  function retireTrack(key, track) {
    const remaining = track.stopAt - context.currentTime;
    if (remaining <= 0.004) stopTrack(key, track, track.stopAt);
    else if (context.state === 'running') {
      track.timer = setTimeout(() => retireTrack(key, track), Math.ceil(remaining * 1000) + 8);
    }
  }

  function transition(next, recording) {
    const now = context.currentTime;
    const overlap = Boolean(next && audibleTrack);
    const duration = overlap ? MIX.crossfade : MIX.singleFade;
    const midpoint = duration * MIX.switchAt;
    if (next && !tracks.has(next)) {
      const { buffer, loop } = recording;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = loop.start;
      source.loopEnd = loop.end;
      const level = fader(context, 0);
      source.connect(level.node).connect(music.node);
      const offset = positions.get(next) ?? 0;
      source.start(now, offset);
      tracks.set(next, { source, level, started: now, offset, loop, stopAt: null });
    }

    for (const [key, track] of tracks) {
      clearTimeout(track.timer);
      const incoming = key === next;
      const goal = incoming ? MUSIC[key].gain : 0;
      const current = track.level.valueAt(now);
      const middle = incoming
        ? Math.max(current, goal * MIX.switchGain)
        : Math.min(current, MUSIC[key].gain * MIX.switchGain);
      track.level.fade(overlap ? [[midpoint, middle], [duration, goal]] : [[duration, goal]]);
      track.stopAt = incoming ? null : now + duration;
      if (!incoming) retireTrack(key, track);
    }
    audibleTrack = next;
  }

  function syncMusic() {
    if (!context || !visible || context.state !== 'running') return Promise.resolve(false);
    for (const [key, track] of tracks) {
      if (track.stopAt === null) continue;
      clearTimeout(track.timer);
      retireTrack(key, track);
    }
    const next = settings.bgmEnabled ? desiredTrack : null;
    if (next === audibleTrack) return Promise.resolve(Boolean(next));
    if (!next || tracks.has(next)) {
      transition(next);
      return Promise.resolve(Boolean(next));
    }
    if (request?.key === next) return request.promise;
    const pending = { key: next };
    pending.promise = loadTrack(next).then(recording => {
      if (request === pending) request = null;
      if (!visible || !settings.bgmEnabled || desiredTrack !== next || context.state !== 'running') return false;
      if (next !== audibleTrack) transition(recording ? next : null, recording);
      return Boolean(recording);
    });
    request = pending;
    return pending.promise;
  }

  function setTrack(key) {
    desiredTrack = Object.hasOwn(MUSIC, key) ? key : null;
    return syncMusic();
  }

  function releaseVoice(voice, immediate = false) {
    voices.delete(voice);
    successVoices.delete(voice);
    const now = context.currentTime;
    const end = now + (immediate ? 0 : 0.012);
    if (voice.start <= now && !immediate && end < voice.stop) {
      voice.envelope.gain.cancelScheduledValues(now);
      const elapsed = now - voice.start;
      const fadeAt = voice.attack + voice.decay;
      let current = 0;
      if (elapsed <= voice.attack) current = voice.peak * elapsed / voice.attack;
      else if (elapsed <= fadeAt) current = voice.peak * 0.16 ** ((elapsed - voice.attack) / voice.decay);
      else if (elapsed < voice.length - 0.004) {
        const tail = (elapsed - fadeAt) / (voice.length - 0.004 - fadeAt);
        current = voice.peak * 0.16 * (0.0001 / (voice.peak * 0.16)) ** tail;
      }
      voice.envelope.gain.setValueAtTime(current, now);
      voice.envelope.gain.linearRampToValueAtTime(0, end);
    } else if (immediate || voice.start > now) {
      voice.envelope.gain.cancelScheduledValues(now);
      voice.envelope.gain.setValueAtTime(0, now);
    }
    for (const oscillator of voice.oscillators) oscillator.stop(Math.min(end, voice.stop));
  }

  function clearEffects(immediate = true) {
    for (const voice of voices) releaseVoice(voice, immediate);
    restoreDuck(immediate);
  }

  function restoreDuck(immediate = false) {
    if (duckUntil <= context.currentTime) return;
    const release = immediate ? 0 : MIX.duckCancelRelease;
    duck.fade([[release, 1]]);
    duckUntil = context.currentTime + release;
  }

  function cancelSuccess() {
    if (!context) return;
    for (const voice of successVoices) releaseVoice(voice);
    restoreDuck();
  }

  function stopEffects() {
    if (context) clearEffects(false);
  }

  function setSettings(saved) {
    const previous = settings;
    settings = soundSettings(saved);
    if (!context) return;
    if (previous.bgmVolume !== settings.bgmVolume) music.fade([[0.035, settings.bgmVolume]]);
    if (!settings.bgmEnabled || !settings.bgmVolume) restoreDuck();
    if (previous.seEnabled !== settings.seEnabled || previous.seVolume !== settings.seVolume) {
      effects.fade([[0.025, settings.seEnabled ? settings.seVolume : 0]]);
      if (!settings.seEnabled || settings.seVolume === 0) clearEffects(false);
    }
    if (previous.bgmEnabled !== settings.bgmEnabled) syncMusic();
  }

  function setVisible(next) {
    if (visible === next) {
      if (next) resume();
      return;
    }
    visible = next;
    if (!context) return;
    if (visible) {
      master.fade([[0.045, 1]]);
      resume();
    } else {
      gestureAt = -Infinity;
      clearEffects();
      master.fade([[0, 0]]);
      for (const track of tracks.values()) clearTimeout(track.timer);
      context.suspend().catch(() => {});
    }
  }

  function synthesize(note, preset, start, phraseLength, transpose) {
    if (voices.size >= MIX.maxVoices) releaseVoice(voices.values().next().value);
    const length = Math.max(0.018, note.length * phraseLength);
    const attack = Math.min(preset.attack / 1000, length * 0.45);
    const decay = Math.max(0.004, (length - attack - 0.004) * preset.decay);
    const peak = preset.level * note.level;
    const stop = start + length + 0.004;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(peak, start + attack);
    envelope.gain.exponentialRampToValueAtTime(peak * 0.16, start + attack + decay);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + length - 0.004);
    envelope.gain.linearRampToValueAtTime(0, start + length);
    envelope.connect(effects.node);

    const partialLevel = context.createGain();
    partialLevel.gain.setValueAtTime(preset.harmonics, start);
    partialLevel.gain.linearRampToValueAtTime(preset.harmonics * 0.45, start + attack + decay);
    partialLevel.connect(envelope);

    const send = context.createGain();
    send.gain.value = preset.reverb;
    envelope.connect(send).connect(room);

    const oscillators = [context.createOscillator(), context.createOscillator()];
    const frequency = fromMidi(note.pitch + transpose);
    for (const [index, oscillator] of oscillators.entries()) {
      oscillator.frequency.value = frequency * (index + 1);
      oscillator.detune.setValueAtTime(note.bend, start);
      oscillator.detune.linearRampToValueAtTime(0, start + Math.min(0.064, length * 0.6));
      oscillator.connect(index === 0 ? envelope : partialLevel);
      oscillator.start(start);
      oscillator.stop(stop);
    }
    const voice = { start, length, attack, peak, decay, envelope, stop, oscillators };
    voices.add(voice);
    if (preset.duck) successVoices.add(voice);
    oscillators[0].onended = () => {
      for (const oscillator of oscillators) oscillator.disconnect();
      envelope.disconnect();
      partialLevel.disconnect();
      send.disconnect();
      voices.delete(voice);
      successVoices.delete(voice);
    };
  }

  function play(key, delay = 0, adjustments) {
    const preset = EFFECTS[key];
    if (!context || !visible || !settings.seEnabled || !settings.seVolume || !preset?.notes.length) return;
    if (context.state !== 'running' && !(resuming && performance.now() - gestureAt < 100)) return;
    const design = adjustments ? { ...preset, ...adjustments } : preset;
    if (preset.duck) cancelSuccess();
    const shouldDuck = preset.duck && settings.bgmEnabled && settings.bgmVolume && desiredTrack;
    const lead = shouldDuck ? Math.max(delay, MIX.duckAttack) : delay;
    const start = context.currentTime + lead;
    const seconds = design.duration / 1000;
    for (const note of preset.notes) synthesize(note, design, start + note.at * seconds, seconds, adjustments?.pitch ?? 0);
    if (shouldDuck) {
      const current = duck.valueAt(context.currentTime);
      const holdUntil = lead + seconds + MIX.reverbTail;
      const releaseUntil = holdUntil + MIX.duckRelease;
      duck.fade([[lead - MIX.duckAttack, current], [lead, MIX.duckGain],
        [holdUntil, MIX.duckGain], [releaseUntil, 1]]);
      duckUntil = context.currentTime + releaseUntil;
    }
  }

  return { activate, setTrack, setSettings, setVisible, play, stopEffects, cancelSuccess };
}

export function bindAudioVisibility(audio) {
  const refresh = () => audio.setVisible(!document.hidden);
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('focus', refresh);
  window.addEventListener('pagehide', () => audio.setVisible(false));
  window.addEventListener('pageshow', refresh);
  refresh();
}
