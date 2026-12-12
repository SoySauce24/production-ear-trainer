// Checks the processing behind the level, EQ, stereo, saturation and reverb drills in public/index.html.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const start = html.indexOf("'use strict';"), end = html.indexOf('Built-in test material');
const dsp = new Function(html.slice(start, end).replace(/\/\*\s*=+\s*$/, '') +
  '\nreturn { applyFilters, filterResponseDb, gained, balanced, panGains, mixStems, widened, sideToMidDb, saturated, satCurve, makeIR, irEnvelope, lufs, rmsDb, finalize, dbToLin };')();

const SR = 48000;
const noise = (secs = 2, seed = 1) => { let s = seed; const x = new Float32Array(SR * secs); for (let i = 0; i < x.length; i++) { s = (s * 16807) % 2147483647; x[i] = (s / 2147483647 - 0.5) * 0.5; } return x; };
const sine = (f, secs = 1, amp = 0.5) => { const x = new Float32Array(SR * secs); for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin(2 * Math.PI * f * i / SR); return x; };
const seg = (L, R = L) => ({ chs: [L, R], pre: 0, sr: SR });
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a.toFixed(3)} vs ${b.toFixed(3)}`);

test('peaking EQ hits its gain at the centre frequency and stays flat far away', () => {
  const f = [{ type: 'peak', f: 1000, gain: 6, q: 1.4 }];
  close(dsp.filterResponseDb(f, 1000, SR), 6, 0.05, 'centre');
  close(dsp.filterResponseDb(f, 30, SR), 0, 0.2, '30 Hz');
  const out = dsp.applyFilters(seg(sine(1000)), f);
  close(dsp.rmsDb(out, SR / 2) - dsp.rmsDb([sine(1000), sine(1000)], SR / 2), 6, 0.1, 'rendered sine');
});

test('24 dB/oct high-pass is -6 dB at the cutoff and falls about 24 dB per octave', () => {
  const f = [{ type: 'hp', f: 200, order: 2 }];
  close(dsp.filterResponseDb(f, 200, SR), -6, 0.1, 'at cutoff');
  close(dsp.filterResponseDb(f, 50, SR) - dsp.filterResponseDb(f, 100, SR), -24, 1.5, 'per octave below');
});

test('balance and level change by the dB asked for', () => {
  const x = noise();
  const [L, R] = dsp.balanced(seg(x), 2);
  close(dsp.rmsDb([L]) - dsp.rmsDb([R]), 2, 0.01, 'L minus R');
  const g = dsp.gained(seg(x), 3);
  close(dsp.rmsDb(g) - dsp.rmsDb([x, x]), 3, 0.01, 'gain');
});

test('equal-power pan: unity at centre, -3 dB each side at the middle of the arc, silent on the far side at hard left', () => {
  const [l0, r0] = dsp.panGains(0); close(l0, 1, 1e-9, 'centre L'); close(r0, 1, 1e-9, 'centre R');
  const [lh, rh] = dsp.panGains(-1); close(rh, 0, 1e-9, 'hard left R'); close(20 * Math.log10(lh), 3.01, 0.01, 'hard left L');
});

test('mixStems turns one stem up without touching the others', () => {
  const a = noise(1, 3), b = noise(1, 9);
  const stems = [{ chs: [a, a], mono: true }, { chs: [b, b], mono: true }];
  const base = dsp.mixStems(stems), up = dsp.mixStems(stems, { gain: { 1: 6 } });
  const diff = base[0].map((v, i) => up[0][i] - v);
  close(dsp.rmsDb([diff]), dsp.rmsDb([b]) + 20 * Math.log10(dsp.dbToLin(6) - 1), 0.01, 'added energy is stem 2 only');
});

test('mid/side width changes the side level by the dB asked for', () => {
  const s = seg(noise(1, 2), noise(1, 5)), base = dsp.sideToMidDb(s.chs);
  close(dsp.sideToMidDb(dsp.widened(s, 4)) - base, 4, 0.05, 'wider');
  close(dsp.sideToMidDb(dsp.widened(s, -4)) - base, -4, 0.05, 'narrower');
});

test('saturation: near clean at 0 dB drive, clearly bent at high drive', () => {
  close(dsp.satCurve(0.5, 0) / dsp.satCurve(1, 0), 0.5, 0.04, 'low drive stays nearly linear');
  assert.ok(dsp.satCurve(0.5, 24) > 0.9, 'high drive pushes 0.5 close to full scale');
});

test('the synthetic reverb decays at its RT60', () => {
  for (const rt of [0.5, 1.5]) {
    const env = dsp.irEnvelope(dsp.makeIR(rt, SR, 3), SR);
    // fit the decay between -5 and -35 dB and extrapolate to -60
    const pk = env.indexOf(0), i5 = env.findIndex((v, i) => i > pk && v < -5), i35 = env.findIndex((v, i) => i > pk && v < -35);
    const measured = (i35 - i5) * 0.01 * 60 / 30;
    assert.ok(Math.abs(measured - rt) / rt < 0.2, `RT60 ${rt} s measured ${measured.toFixed(2)} s`);
  }
});

test('finalize keeps a deliberate level offset after loudness matching', () => {
  const x = noise(2, 4), v = { A: { chs: [x.slice(), x.slice()], offsetDb: 1.5 }, B: { chs: [x.slice(), x.slice()] } };
  dsp.finalize(v, SR);
  close(v.A.lufsOut - v.B.lufsOut, 1.5, 0.02, 'A over B');
});
