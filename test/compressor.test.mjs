// Checks the hardware-style compressor models in public/index.html behave like the units they copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const start = html.indexOf("'use strict';"), end = html.indexOf('Built-in test material');
const dsp = new Function(html.slice(start, end).replace(/\/\*\s*=+\s*$/, '') +
  '\nreturn { sidechain, fetGR, optoGR, renderComp, grStats, fetAttackUs, fetReleaseMs, dbToLin };')();

const SR = 48000;
const sine = (amp, secs = 4, f = 1000) => { const x = new Float32Array(SR * secs); for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin(2 * Math.PI * f * i / SR); return x; };
const seg = (ch) => ({ chs: [ch, ch], pre: 0, sr: SR, sc: dsp.sidechain([ch, ch]) });
const tailMean = (gr) => { let s = 0; const from = gr.length >> 1; for (let i = from; i < gr.length; i++) s += gr[i]; return s / (gr.length - from); };
const fet = (ratio) => ({ model: 'fet', ratio, threshold: -30, attackUs: 200, releaseMs: 300 });

test('FET 76-style ratio buttons give their ratios well above the knee', () => {
  for (const r of [4, 8, 12, 20]) {
    const g1 = tailMean(dsp.fetGR(seg(sine(dsp.dbToLin(-15))), fet(r)));
    const g2 = tailMean(dsp.fetGR(seg(sine(dsp.dbToLin(-5))), fet(r)));
    const measured = 10 / (10 - (g2 - g1));
    assert.ok(Math.abs(measured - r) / r < 0.15, `${r}:1 measured ${measured.toFixed(2)}:1`);
  }
});

test('FET 76-style all buttons in folds back: louder input, quieter output', () => {
  const out = (db) => db - tailMean(dsp.fetGR(seg(sine(dsp.dbToLin(db))), fet('all')));
  assert.ok(out(0) < out(-10), 'output should drop as input rises past the fold');
});

test('FET 76-style knobs cover 800 µs to 20 µs attack and 1.1 s to 50 ms release', () => {
  assert.equal(Math.round(dsp.fetAttackUs(1)), 800); assert.equal(Math.round(dsp.fetAttackUs(7)), 20);
  assert.equal(Math.round(dsp.fetReleaseMs(1)), 1100); assert.equal(Math.round(dsp.fetReleaseMs(7)), 50);
});

test('Opto 2A-style: ~10 ms attack, half the release in under ~100 ms, the rest over seconds', () => {
  const x = new Float32Array(SR * 6);
  for (let i = 0; i < x.length; i++) x[i] = (i < SR * 2 ? 0.5 : 0.01) * Math.sin(2 * Math.PI * 300 * i / SR);
  const gr = dsp.optoGR(seg(x), { model: 'opto', mode: 'compress', threshold: -30 });
  const at = (t) => gr[Math.round(t * SR)];
  const held = at(1.99);
  assert.ok(at(0.01) > 0.6 * held && at(0.002) < 0.5 * held, 'attack about 10 ms');
  assert.ok(at(2.1) < 0.65 * held, 'fast first stage of the release');
  assert.ok(at(3) > 0.25 * held, 'slow second stage still holding after 1 s');
  assert.ok(at(5.9) < at(3), 'and still recovering');
});

test('Opto 2A-style Limit is firmer than Compress', () => {
  const slope = (mode) => {
    const g = (db) => tailMean(dsp.optoGR(seg(sine(dsp.dbToLin(db))), { model: 'opto', mode, threshold: -30 }));
    return 10 / (10 - (g(0) - g(-10)));
  };
  const c = slope('compress'), l = slope('limit');
  assert.ok(c > 2.2 && c < 4, `compress ~3:1, got ${c.toFixed(2)}`);
  assert.ok(l > c * 1.8, `limit firmer, got ${l.toFixed(2)}`);
});

test('renderComp hits the requested peak gain reduction on both units', () => {
  const x = new Float32Array(SR * 3);
  for (let i = 0; i < x.length; i++) x[i] = Math.sin(2 * Math.PI * 110 * i / SR) * (0.2 + 0.7 * Math.abs(Math.sin(Math.PI * i / SR * 2)));
  for (const p of [{ model: 'fet', ratio: 4, attackUs: 234, releaseMs: 140 }, { model: 'opto', mode: 'compress' }]) {
    for (const target of [0.5, 6]) {
      const v = dsp.renderComp({ ...seg(x), pre: SR / 2 }, { ...p, targetGR: target });
      assert.ok(Math.abs(v.peakGR - target) < 0.2, `${p.model} target ${target} got ${v.peakGR}`);
      assert.ok(v.chs[0].every(Number.isFinite));
    }
  }
});
