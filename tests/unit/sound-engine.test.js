import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSoundEngine } from '../../src/audio/sound-engine.js';
import { TABLE_SKINS_CFG } from '../../src/config.js';

function createMockAudioContext(initialState = 'running') {
  const filters = [];
  const gains = [];
  const oscillators = [];
  const sources = [];
  let resumed = 0;

  const makeParam = (initial = 0) => ({
    value: initial,
    targets: [],
    ramps: [],
    setTargetAtTime(val, t, tc) { this.value = val; this.targets.push({ val, t, tc }); },
    setValueAtTime(val, t) { this.value = val; this.targets.push({ val, t }); },
    exponentialRampToValueAtTime(val, t) { this.ramps.push({ val, t }); },
  });

  const ctx = {
    state: initialState,
    sampleRate: 1000,
    currentTime: 1.0,
    destination: { kind: 'destination' },
    createBuffer(channels, length) {
      const data = new Float32Array(length);
      return { channels, length, getChannelData: () => data };
    },
    createBufferSource() {
      const node = {
        buffer: null,
        loop: false,
        started: false,
        connect(target) { return target; },
        start() { this.started = true; },
      };
      sources.push(node);
      return node;
    },
    createBiquadFilter() {
      const node = {
        type: 'lowpass',
        frequency: makeParam(0),
        Q: makeParam(0),
        connect(target) { return target; },
      };
      filters.push(node);
      return node;
    },
    createGain() {
      const node = {
        gain: makeParam(0),
        connect(target) { return target; },
      };
      gains.push(node);
      return node;
    },
    createOscillator() {
      const node = {
        type: 'sine',
        frequency: makeParam(0),
        startedAt: null,
        stoppedAt: null,
        connect(target) { return target; },
        start(t) { this.startedAt = t; },
        stop(t) { this.stoppedAt = t; },
      };
      oscillators.push(node);
      return node;
    },
    resume() {
      resumed++;
      this.state = 'running';
      return Promise.resolve();
    },
  };

  return { ctx, filters, gains, oscillators, sources, getResumed: () => resumed };
}

test('sound engine gates creation on user activation and resumes suspended contexts', () => {
  let activated = false;
  let creations = 0;
  const mock = createMockAudioContext('suspended');
  const engine = createSoundEngine({
    isUserActivated: () => activated,
    createAudioContext: () => { creations++; return mock.ctx; },
    random: () => 0.5,
  });

  assert.equal(engine.ensureStarted(), false);
  assert.equal(creations, 0);

  activated = true;
  assert.equal(engine.ensureStarted(), true);
  assert.equal(creations, 1);
  assert.equal(mock.getResumed(), 1);
  assert.equal(mock.sources.length, 1);
  assert.equal(mock.sources[0].loop, true);
  assert.equal(mock.sources[0].started, true);
  assert.equal(mock.filters.length, 3);
  assert.equal(mock.gains.length, 3);
});

test('updateAmbient scales fire/rain/wind volumes and mutes cleanly', () => {
  const mock = createMockAudioContext();
  const engine = createSoundEngine({
    isUserActivated: () => true,
    createAudioContext: () => mock.ctx,
    random: () => 0.5,
  });
  engine.ensureStarted();

  engine.updateAmbient({ fireCoverage: 0.5, rainOn: true, windOn: true, windStrength: 0.75 });
  assert.equal(mock.gains[0].gain.value, 0.24);
  assert.equal(mock.gains[1].gain.value, 0.08);
  assert.ok(Math.abs(mock.gains[2].gain.value - (0.04 + 0.75 * 0.08)) < 1e-10);
  assert.equal(mock.filters[2].frequency.value, 320 + 0.75 * 480);

  assert.equal(engine.toggleMute(), true);
  assert.equal(engine.isMuted(), true);
  engine.updateAmbient({ fireCoverage: 0.5, rainOn: true, windOn: true, windStrength: 0.75 });
  assert.deepEqual(mock.gains.map(g => g.gain.value), [0, 0, 0]);
});

test('playImpact branches on sand, rain, metal, rubber, and standard skin pitch', () => {
  const mock = createMockAudioContext();
  const engine = createSoundEngine({
    isUserActivated: () => true,
    createAudioContext: () => mock.ctx,
    random: () => 0.5,
  });
  engine.ensureStarted();

  engine.playImpact({ strength: 6, matKey: 'acrylic', skinKey: 'oak', sandOn: true });
  assert.equal(mock.sources.length, 2);
  assert.equal(mock.oscillators.length, 0);

  engine.playImpact({ strength: 6, matKey: 'acrylic', skinKey: 'oak', rainOn: true });
  assert.equal(mock.oscillators[0].type, 'sine');
  assert.equal(mock.oscillators[0].frequency.value, 720 + 60 + 50);

  engine.playImpact({ strength: 6, matKey: 'metal', skinKey: 'oak' });
  assert.equal(mock.oscillators[1].type, 'sine');
  assert.equal(mock.oscillators[1].frequency.value, 620 + 140);

  engine.playImpact({ strength: 6, matKey: 'rubber', skinKey: 'oak' });
  assert.equal(mock.oscillators[2].type, 'sine');
  assert.equal(mock.oscillators[2].frequency.value, 110 + 30);

  engine.playImpact({ strength: 6, matKey: 'acrylic', skinKey: 'stone' });
  assert.equal(mock.oscillators[3].type, 'triangle');
  assert.equal(mock.oscillators[3].frequency.value, TABLE_SKINS_CFG.stone.pitch + 45 + 45);

  engine.setMuted(true);
  engine.playImpact({ strength: 6, matKey: 'metal', skinKey: 'oak' });
  assert.equal(mock.oscillators.length, 4);
});

test('sand crunch varies with rain and both new sounds respect mute', () => {
  const mock = createMockAudioContext();
  const sound = createSoundEngine({
    createAudioContext: () => mock.ctx, isUserActivated: () => true, random: () => 0.5,
  });
  assert.equal(sound.ensureStarted(), true);
  sound.playSandCrunch(4, false);
  assert.equal(mock.filters.at(-1).frequency.value, 3250);
  sound.playSandCrunch(4, true);
  assert.equal(mock.filters.at(-1).frequency.value, 1700);
  sound.playSlabCrack();
  assert.equal(mock.oscillators.at(-1).type, 'triangle');
  assert.equal(mock.oscillators.at(-1).frequency.ramps.at(-1).val, 38);

  sound.setMuted(true);
  const filters = mock.filters.length, oscillators = mock.oscillators.length;
  sound.playSandCrunch(4, false);
  sound.playSlabCrack();
  assert.equal(mock.filters.length, filters);
  assert.equal(mock.oscillators.length, oscillators);
});
