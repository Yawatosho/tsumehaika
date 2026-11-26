export const SOUND_DEFAULTS = Object.freeze({
  bgmEnabled: true, seEnabled: true, bgmVolume: 0.32, seVolume: 0.42,
});

export function soundSettings(saved) {
  const settings = { ...SOUND_DEFAULTS };
  for (const [key, fallback] of Object.entries(settings)) {
    const value = saved?.[key];
    if (typeof fallback === 'boolean') {
      if (typeof value === 'boolean') settings[key] = value;
    } else if (Number.isFinite(value)) {
      settings[key] = Math.min(1, Math.max(0, value));
    }
  }
  return settings;
}

export const MUSIC = {
  menu: { file: 'setting.mp3', loopStart: 4.7484, loopEnd: 77.8913, splice: 0.06, gain: 0.70 },
  puzzle: { file: 'puzzle.mp3', loopStart: 5.3463, loopEnd: 149.9024, splice: 0.06, gain: 0.65 },
};

export const MIX = {
  crossfade: 1,
  singleFade: 0.18,
  switchAt: 0.5,
  switchGain: 0.34,
  duckGain: 0.23,
  duckAttack: 0.14,
  duckRelease: 0.70,
  duckCancelRelease: 0.14,
  reverbTail: 0.085,
  maxVoices: 16,
  filterHz: 2500,
};

// MIDI pitch, start as a fraction of the phrase, length as a fraction,
// relative level, and an optional initial pitch bend in cents.
const note = (pitch, at = 0, length = 1, level = 1, bend = 0) => ({ pitch, at, length, level, bend });
const pluck = { attack: 5, decay: 0.22, harmonics: 0.075, reverb: 0.05 };
const history = { ...pluck, duration: 135, level: 0.10, reverb: 0.045 };

export const EFFECTS = {
  select: { label: '本を1冊選択', ...pluck, duration: 78, level: 0.10, notes: [note(74, 0, 1, 1, 31)] },
  selectMore: { label: '隣の2冊目を選択', ...pluck, duration: 88, level: 0.097, notes: [note(79, 0, 1, 1, 31)] },
  deselect: { label: '選択解除', ...pluck, duration: 98, level: 0.076, notes: [note(74, 0, 1, 1, 105)] },
  insert: {
    label: '本の挿入', ...pluck, duration: 156, attack: 6, level: 0.16, reverb: 0.085,
    harmonics: 0.09, notes: [note(67, 0, 0.95, 1, 25), note(74, 0.085, 0.915, 0.46)],
  },
  undo: { label: '一手戻す', ...history, notes: [note(69, 0, 0.54, 0.72), note(67, 0.39, 0.61, 1, 18)] },
  redo: { label: '一手進める', ...history, notes: [note(67, 0, 0.54, 0.72), note(69, 0.39, 0.61, 1, -18)] },
  restart: {
    label: '初手に戻る・やり直す', ...pluck, duration: 231, level: 0.105, reverb: 0.07,
    notes: [note(74, 0, 0.42, 0.72), note(71, 0.27, 0.48, 0.78), note(67, 0.53, 0.47)],
  },
  menu: {
    label: 'メニュー操作', ...pluck, duration: 51, attack: 3.5, decay: 0.17,
    level: 0.055, harmonics: 0.05, reverb: 0.02, notes: [note(79, 0, 1, 1, 41)],
  },
  invalid: { label: '無効な操作（無音）', ...pluck, duration: 60, level: 0, notes: [] },
  success: {
    label: '正解', ...pluck, duration: 820, attack: 8, decay: 0.32, level: 0.21,
    harmonics: 0.085, reverb: 0.15, duck: true, notes: [
      note(67, 0, 0.29, 0.88), note(71, 0.15, 0.29, 0.82), note(74, 0.31, 0.31, 0.88),
      note(79, 0.49, 0.51, 0.84), note(74, 0.49, 0.51, 0.33), note(67, 0.49, 0.51, 0.29),
    ],
  },
  over: {
    label: '指定手数超過で配架完了', ...pluck, duration: 264, attack: 6, level: 0.105,
    reverb: 0.08, notes: [note(74, 0, 0.45, 0.78), note(67, 0.29, 0.71)],
  },
};

export function finishDelay(effect, insertDuration = EFFECTS.insert.duration) {
  if (effect === 'over') return 0.085;
  // Allow the room tail and compressor lookahead to clear before the jingle.
  return insertDuration / 1000 + MIX.reverbTail + 0.009;
}

const shelf = [['select', 0], ['selectMore', 0.16], ['insert', 0.55]];
const auditions = {
  shelf,
  consecutive: [['select', 0], ['insert', 0.38], ['select', 0.58], ['selectMore', 0.71], ['insert', 1.05]],
};

export function auditionSequence(name, insertDuration) {
  if (name !== 'finish') return auditions[name];
  const [, landedAt] = shelf.at(-1);
  return [...shelf, ['success', landedAt + finishDelay('success', insertDuration)]];
}

// Blend the end into the samples immediately before loopStart, then let the
// buffer source wrap to the next sample. Playback starts with the intact intro.
export function prepareLoop(buffer, track) {
  const { sampleRate, length, numberOfChannels } = buffer;
  const start = Math.round(track.loopStart * sampleRate);
  const end = Math.round(track.loopEnd * sampleRate);
  const overlap = Math.round(track.splice * sampleRate);
  if (start < overlap || end > length || end - start <= overlap || overlap < 2) {
    return { start: 0, end: buffer.duration };
  }
  for (let channel = 0; channel < numberOfChannels; channel++) {
    const pcm = buffer.getChannelData(channel);
    for (let i = 0; i < overlap; i++) {
      const angle = i / (overlap - 1) * Math.PI / 2;
      pcm[end - overlap + i] = pcm[end - overlap + i] * Math.cos(angle) + pcm[start - overlap + i] * Math.sin(angle);
    }
  }
  return { start: start / sampleRate, end: end / sampleRate };
}
