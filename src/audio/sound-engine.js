import { TABLE_SKINS_CFG } from '../config.js';

function defaultCreateAudioContext() {
  const Ctor = globalThis.window?.AudioContext || globalThis.window?.webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

function defaultIsUserActivated() {
  return globalThis.navigator?.userActivation?.hasBeenActive !== false;
}

export function createSoundEngine({
  createAudioContext = defaultCreateAudioContext,
  isUserActivated = defaultIsUserActivated,
  random = Math.random,
} = {}) {
  let audioCtx = null;
  let muted = false;
  const ambientLayers = {};

  function ensureStarted() {
    if (!audioCtx) {
      if (!isUserActivated()) return false;
      const ctx = createAudioContext();
      if (!ctx) return false;
      audioCtx = ctx;

      const buffer = audioCtx.createBuffer(1, audioCtx.sampleRate * 2, audioCtx.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = random() * 2 - 1;

      const noise = audioCtx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;

      for (const [effect, type, frequency, quality] of [
        ['fire', 'lowpass', 175, 1],
        ['rain', 'bandpass', 1600, 0.6],
        ['wind', 'bandpass', 560, 3.2],
      ]) {
        const filter = audioCtx.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = frequency;
        filter.Q.value = quality;
        const gain = audioCtx.createGain();
        gain.gain.value = 0;
        noise.connect(filter).connect(gain).connect(audioCtx.destination);
        ambientLayers[effect] = { filter, gain, volume: 0 };
      }
      noise.start();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume?.().catch(() => {});
    }
    return true;
  }

  function updateAmbient({ fireCoverage = 0, rainOn = false, windOn = false, windStrength = 0.5 } = {}) {
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const volumes = {
      fire: Math.min(0.24, fireCoverage * 1.4),
      rain: rainOn ? 0.08 : 0,
      wind: windOn ? 0.04 + windStrength * 0.08 : 0,
    };
    if (windOn && !muted && ambientLayers.wind) {
      ambientLayers.wind.filter.frequency.setTargetAtTime(320 + windStrength * 480, now, 0.12);
    }
    for (const [effect, layer] of Object.entries(ambientLayers)) {
      const volume = muted ? 0 : volumes[effect];
      if (volume === layer.volume) continue;
      layer.gain.gain.setTargetAtTime(volume, now, 0.15);
      layer.volume = volume;
    }
  }

  function playNoiseBurst(duration, type, frequency, volume) {
    if (muted || !audioCtx || audioCtx.state !== 'running') return;
    const buffer = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * duration), audioCtx.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = (random() * 2 - 1) * Math.exp(-i / (samples.length * 0.35));
    }
    const impact = audioCtx.createBufferSource();
    impact.buffer = buffer;
    const filter = audioCtx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    const gain = audioCtx.createGain();
    gain.gain.value = volume;
    impact.connect(filter).connect(gain).connect(audioCtx.destination);
    impact.start();
  }

  function playImpact({ strength, matKey, skinKey, rainOn = false, sandOn = false }) {
    if (muted || !audioCtx || audioCtx.state !== 'running') return;
    const v = Math.min(1, Math.max(0.05, strength / 12));
    const now = audioCtx.currentTime;
    if (sandOn) {
      playNoiseBurst(0.08, 'lowpass', 650, v * 0.35);
      return;
    }
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    const basePitch = TABLE_SKINS_CFG[skinKey].pitch;
    if (rainOn) {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(720 + random() * 120 + v * 100, now);
      osc.frequency.exponentialRampToValueAtTime(252, now + 0.07);
      g.gain.setValueAtTime(v * 0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    } else if (matKey === 'metal') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(620 + random() * 280, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.16);
      g.gain.setValueAtTime(v * 0.34, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    } else if (matKey === 'rubber') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(110 + v * 60, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.09);
      g.gain.setValueAtTime(v * 0.3, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(basePitch + random() * 90 + v * 90, now);
      osc.frequency.exponentialRampToValueAtTime(basePitch * 0.4, now + 0.07);
      g.gain.setValueAtTime(v * 0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    }
    osc.connect(g).connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  function playAbyssDrop() {
    if (muted || !audioCtx || audioCtx.state !== 'running') return;
    const now = audioCtx.currentTime;
    const oscillator = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(380, now);
    oscillator.frequency.exponentialRampToValueAtTime(75, now + 0.45);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    oscillator.connect(gain).connect(audioCtx.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.5);
  }

  function playSlabCrack() {
    if (muted || !audioCtx || audioCtx.state !== 'running') return;
    playNoiseBurst(0.075, 'bandpass', 1250, 0.19);
    const now = audioCtx.currentTime;
    const oscillator = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.setValueAtTime(175 + random() * 60, now);
    oscillator.frequency.exponentialRampToValueAtTime(38, now + 0.13);
    gain.gain.setValueAtTime(0.19, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    oscillator.connect(gain).connect(audioCtx.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.18);
  }

  return {
    ensureStarted,
    isMuted: () => muted,
    setMuted(value) { muted = Boolean(value); },
    toggleMute() { muted = !muted; return muted; },
    updateAmbient,
    playNoiseBurst,
    playImpact,
    playSandCrunch(strength, rainOn) {
      playNoiseBurst(0.065, 'bandpass', (rainOn ? 1250 : 2800) + random() * 900, Math.min(0.25, strength * 0.033));
    },
    playAbyssDrop,
    playSlabCrack,
  };
}
