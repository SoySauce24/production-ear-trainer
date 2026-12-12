/* Allen & Heath SQ-7 style mockup. A close approximation built from the public SQ manuals:
   32 fader strips on layers A to F, a master strip, a row of Mix keys (sends on faders),
   screen keys beside the touchscreen, and the Processing / Routing / I/O screens. */
(function (G) {
'use strict';
const LB = G.LB, K = LB.kit, esc = LB.esc;

const LAYERS = {
  A: { desc: 'inputs 1–32', kind: 'ch', from: 1 },
  B: { desc: 'inputs 33–48 and FX returns', kind: 'ch', from: 33 },
  C: { desc: 'Mix masters', kind: 'mx', from: 1 },
  D: { desc: 'DCAs', kind: 'dca', from: 1 },
  E: { desc: 'empty (custom)', kind: null },
  F: { desc: 'empty (custom)', kind: null },
};
const STRIPS = 32;
const SCREENS = [['home', 'Home'], ['proc', 'Processing'], ['routing', 'Routing'], ['fx', 'FX'], ['io', 'I/O'], ['scenes', 'Scenes'], ['meters', 'Meters'], ['setup', 'Setup']];
const PTABS = [['name', 'Name'], ['pre', 'Preamp'], ['hpf', 'HPF'], ['gate', 'Gate'], ['ins', 'Insert'], ['eq', 'PEQ'], ['comp', 'Compressor'], ['delay', 'Delay']];
const RTABS = [['sends', 'Mix Sends'], ['fxs', 'FX Sends'], ['dca', 'DCA/Mute Assign'], ['dout', 'Direct Out']];

const terms = { ch: 'Ch', mix: 'Mix', dca: 'DCA', main: 'LR', muteKey: 'Mute', cue: 'PAFL', sel: 'Sel' };
const io = { stageIn: (n) => `SLink ${n}`, localIn: (n) => `Local ${n}`, stageOut: (n) => `SLink Out ${n}`, localOut: (n) => `Local Out ${n}` };

function layerEnts(layer, show) {
  const L = LAYERS[layer]; const out = [];
  const list = L.kind === 'ch' ? show.inputs : L.kind === 'mx' ? show.mixes : L.kind === 'dca' ? show.dcas : [];
  for (let i = 0; i < STRIPS; i++) { const e = L.kind && list.find((x) => x.n === L.from + i); out.push(e ? { ...e, kind: L.kind } : null); }
  return out;
}

// SQ strip, top to bottom: colour LCD with the name, Mute, Sel, PAFL, signal and peak LEDs, fader.
function strip(e, nav, mix) {
  if (!e) return K.blank('', { keys: K.deco('Mute', 'mute') + K.deco('Sel', 'selk') + K.deco('PAFL', 'pfl'), after: K.leds(false) });
  const views = ['strip:' + e.id]; const isSel = nav.sel === e.id; const color = LB.colorOf(e);
  if (e.kind === 'ch') {
    const c = mix.ch[e.id], sof = nav.sof;
    return K.strip({ num: e.n, name: e.name, tag: sof ? 'Mix ' + sof.slice(2) : '', cls: (sof ? 'sof' : '') + (isSel ? ' selected' : ''), views, color,
      keys: K.tog('mute:' + e.id, c.mute, 'Mute', { cls: 'mute' }) + K.key('sel:' + e.id, 'Sel', isSel, 'selk') + K.tog('cue:' + e.id, c.cue, 'PAFL', { cls: 'pfl' }),
      after: K.leds(!c.mute),
      ctl: sof ? `send:${e.id}:${sof}` : 'fader:' + e.id, v: sof ? c.sends[sof].lvl : c.fader, lab: e.name });
  }
  if (e.kind === 'mx') {
    const x = mix.mx[e.id];
    return K.strip({ num: 'Mix ' + e.n, name: e.name, cls: 'out' + (isSel ? ' selected' : ''), views, color,
      keys: K.tog('mute:' + e.id, x.mute, 'Mute', { cls: 'mute' }) + K.key('sel:' + e.id, 'Sel', isSel, 'selk') + K.tog('cue:' + e.id, x.cue, 'PAFL', { cls: 'pfl' }),
      after: K.leds(!x.mute),
      ctl: 'fader:' + e.id, v: x.fader, lab: e.name });
  }
  const d = mix.dca[e.id];
  return K.strip({ num: 'DCA ' + e.n, name: e.name, cls: 'dca', views, color,
    keys: K.tog('mute:' + e.id, d.mute, 'Mute', { cls: 'mute' }) + K.deco('Sel', 'selk') + K.deco('PAFL', 'pfl'),
    after: K.leds(!d.mute),
    ctl: 'fader:' + e.id, v: d.fader, lab: e.name });
}

function master(nav, mix, show) {
  if (nav.sof) {
    const x = LB.ent(show, nav.sof), s = mix.mx[x.id];
    return K.strip({ num: 'Mix ' + x.n, name: x.name, tag: 'Master', cls: 'master sofm', views: ['strip:' + x.id], color: LB.COLORS.blue,
      keys: K.tog('mute:' + x.id, s.mute, 'Mute', { cls: 'mute' }) + K.key('sel:' + x.id, 'Sel', nav.sel === x.id, 'selk') + K.tog('cue:' + x.id, s.cue, 'PAFL', { cls: 'pfl' }),
      after: K.leds(!s.mute), ctl: 'fader:' + x.id, v: s.fader, lab: x.name + ' master' });
  }
  return K.strip({ num: 'LR', name: 'Main', tag: 'Master', cls: 'master', color: LB.COLORS.white,
    keys: K.tog('mute:main', mix.main.mute, 'Mute', { cls: 'mute' }) + K.key('sel:main', 'Sel', nav.sel === 'main', 'selk') + K.deco('PAFL', 'pfl'),
    after: K.leds(!mix.main.mute), ctl: 'fader:main', v: mix.main.fader, lab: 'Main LR' });
}

function leftTabs(list, cur, act) { return `<div class="lb-vtabs">${list.map(([id, l]) => K.key(act + ':' + id, l, cur === id, 'tab')).join('')}</div>`; }

function screen(nav, mix, show) {
  const sel = nav.sel && LB.ent(show, nav.sel); const isCh = sel && sel.kind === 'ch';
  const title = SCREENS.find((s) => s[0] === nav.screen)[1];
  const head = `<div class="lb-scr-head"><span>${title}</span><span class="muted">${sel ? esc(LB.label(B, show, sel.id)) : ''}</span></div>`;
  const notCh = sel ? `<div class="lb-scr-empty">${esc(LB.label(B, show, sel.id))} is selected. Its ${nav.screen === 'proc' ? 'processing (PEQ, Compressor, GEQ)' : 'routing'} is not part of this trainer. Select an input channel.</div>` : '<div class="lb-scr-empty">No channel selected. Press a Sel key.</div>';
  let body = '';
  switch (nav.screen) {
    case 'home':
      body = K.view('screen:home') + `<div class="lb-scr-empty"><b>${esc(show.name)}</b><div class="lb-row center">${K.deco('Shut Down')}${K.deco('Lock')}${K.deco('Change User')}${K.deco('Brightness')}</div><span class="muted">Press a screen key under the screen.</span></div>`;
      break;
    case 'proc': {
      if (!isCh) { body = notCh; break; }
      const c = mix.ch[sel.id]; let page = '';
      switch (nav.ptab) {
        case 'pre': page = K.view(`proc:${sel.id}:pre`) + `<div class="lb-sub">Preamp · ${esc(LB.portName(B, c.src))}</div><div class="lb-row">${K.knob('gain:' + sel.id, c.gain, { min: 0, max: 60, step: 1, fmt: 'gain', lab: 'Gain' })}${K.tog('pad:' + sel.id, c.pad, 'Pad')}${K.tog('phantom:' + sel.id, c.phantom, '48V', { cls: 'warn' })}${K.deco('Ø')}</div>`; break;
        case 'hpf': page = K.view(`proc:${sel.id}:hpf`) + `<div class="lb-row">${K.tog('hpf:' + sel.id, c.hpf, 'HPF In')}<span class="lb-graph hpf"></span></div>`; break;
        case 'gate': page = K.view(`proc:${sel.id}:gate`) + `<div class="lb-row">${K.tog('gate:' + sel.id, c.gate, 'Gate In')}<span class="lb-graph gate"></span></div>`; break;
        case 'eq': page = K.view(`proc:${sel.id}:eq`) + `<div class="lb-row">${K.tog('eq:' + sel.id, c.eq, 'PEQ In')}<span class="lb-graph eq"></span></div>`; break;
        case 'comp': page = K.view(`proc:${sel.id}:comp`) + `<div class="lb-row">${K.tog('comp:' + sel.id, c.comp, 'Comp In')}<span class="lb-graph comp"></span></div>`; break;
        default: page = `<div class="lb-scr-empty">${esc(PTABS.find((p) => p[0] === nav.ptab)[1])} for ${esc(sel.name)}</div>`;
      }
      body = `<div class="lb-split">${leftTabs(PTABS, nav.ptab, 'ptab')}<div class="lb-page">${page}</div></div>`;
      break;
    }
    case 'routing': {
      if (!isCh) { body = notCh; break; }
      const c = mix.ch[sel.id]; let page = '';
      if (nav.rtab === 'sends') page = K.view('sends:' + sel.id) + `<div class="lb-sends">${show.mixes.map((x) => `<div class="lb-send"><div class="lb-send-name">Mix ${x.n}<br><span>${esc(x.name)}</span></div>${K.knob(`send:${sel.id}:${x.id}`, c.sends[x.id].lvl)}${K.tog(`pre:${sel.id}:${x.id}`, c.sends[x.id].pre, 'Pre')}</div>`).join('')}</div>`;
      else if (nav.rtab === 'dca') page = K.view('dcaassign:' + sel.id) + `<div class="lb-sub">DCA assign</div><div class="lb-row wrap">${show.dcas.map((d) => K.tog(`dcaa:${sel.id}:${d.id}`, c.dca[d.id], `DCA ${d.n}<small>${esc(d.name)}</small>`)).join('')}</div><div class="lb-sub">Mute groups</div><div class="lb-row wrap">${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => K.deco('MG ' + n)).join('')}</div>`;
      else page = `<div class="lb-scr-empty">${esc(RTABS.find((p) => p[0] === nav.rtab)[1])} for ${esc(sel.name)}</div>`;
      body = `<div class="lb-split">${leftTabs(RTABS, nav.rtab, 'rtab')}<div class="lb-page">${page}</div></div>`;
      break;
    }
    case 'io': {
      const tabs = `<div class="lb-tabs">${K.key('iotab:in', 'Inputs', nav.iotab === 'in', 'tab')}${K.key('iotab:out', 'Outputs', nav.iotab === 'out', 'tab')}</div>`;
      body = tabs + (nav.iotab === 'in'
        ? K.view('patch:in') + `<div class="lb-patchlist">${show.inputs.map((c) => `<label><span>Ip ${c.n} ${esc(c.name)}</span>${K.sel('patch:' + c.id, mix.ch[c.id].src, LB.inPorts(B))}</label>`).join('')}</div>`
        : K.view('patch:out') + `<div class="lb-patchlist">${show.mixes.map((x) => `<label><span>Mix ${x.n} ${esc(x.name)}</span>${K.sel('opatch:' + x.id, mix.mx[x.id].out, LB.outPorts(B))}</label>`).join('')}</div>`);
      break;
    }
    default:
      body = K.view('screen:' + nav.screen) + `<div class="lb-scr-empty">${{ fx: 'FX rack: FX1 Hall, FX2 Plate, FX3 Delay, FX4 Chorus', scenes: 'Scenes: 1 Line check, 2 Set 1, 3 Changeover, 4 Set 2', meters: 'Meters: inputs, mixes, FX', setup: 'Setup: Audio, Surface, Control, Network' }[nav.screen]}</div>`;
  }
  return `<div class="lb-screen">${head}<div class="lb-scr-body">${body}</div></div>`;
}

// The surface follows the real SQ-7: a sloped upper panel (processing rotaries, the 7" screen with its screen keys,
// PEQ, Soft Rotaries, SoftKeys and FX keys) over 32 strips in two banks of 16, with the master strip and the
// Mix Select keys on the right. Sizes are set in strip widths (--p) so the parts keep the real desk's ratios.
// The screen is drawn about 1.6x life size so its text stays readable.
function render(nav, mix, show) {
  const sel = nav.sel && LB.ent(show, nav.sel); const sc = sel && sel.kind === 'ch' ? mix.ch[sel.id] : null;
  const soft = (from) => Array.from({ length: 8 }, (_, i) => K.deco(`Soft ${from + i}`, 'soft')).join('');
  // Left of the screen: the processing rotaries for the selected channel, with SoftKeys 1–8 below.
  const proc = `<div class="sq-proc">${sel ? K.view('sel:' + sel.id) : ''}
    <div class="sq-rots">${sc ? K.knob('gain:' + sel.id, sc.gain, { min: 0, max: 60, step: 1, fmt: 'gain', lab: 'Gain' }) : K.deco('Gain', 'knobdeco')}
      ${K.deco('HPF', 'knobdeco')}${K.deco('Gate', 'knobdeco')}${K.deco('Comp', 'knobdeco')}
      ${sc ? K.knob('pan:' + sel.id, sc.pan, { min: -10, max: 10, step: 1, fmt: 'pan', lab: 'Pan' }) : K.deco('Pan', 'knobdeco')}</div>
    <div class="sq-softgrid">${soft(1)}</div></div>`;
  const scrKeys = `<div class="sq-scrkeys">${SCREENS.map(([id, l]) => K.key('scr:' + id, l, nav.screen === id, id === 'proc' || id === 'routing' ? 'teal' : '')).join('')}${K.deco('Touch rotary', 'knobdeco')}</div>`;
  const eq = `<div class="sq-eq"><div class="sq-meter">${Array.from({ length: 12 }, (_, i) => `<i class="${i < 3 ? 'r' : i < 5 ? 'y' : ''}"></i>`).join('')}</div>
    <div class="sq-eqk">${K.deco('Width', 'knobdeco')}${K.deco('Freq', 'knobdeco')}${K.deco('Gain', 'knobdeco')}<span class="lb-sub">PEQ</span></div>
    <div class="sq-eqb">${['LF', 'LM', 'HM', 'HF'].map((b) => K.deco(b)).join('')}${K.deco('Library')}${K.deco('Talk')}</div></div>`;
  const rot = (n0) => `<div class="sq-srot"><div class="sq-srot-lcd">${[0, 1, 2, 3].map((i) => `<span>Rot ${n0 + i}</span>`).join('')}</div><div class="sq-srot-k">${[0, 1, 2, 3].map(() => K.enc()).join('')}</div><div class="sq-srot-b">${[0, 1, 2, 3].map(() => K.deco('', 'dot')).join('')}</div></div>`;
  const fx = `<div class="sq-fx">${K.deco('Phones', 'knobdeco')}<span class="lb-sub">FX</span>${[1, 2, 3, 4].map((n) => K.deco('' + n, 'blue')).join('')}</div>`;
  const upper = `<div class="sq-upper"><div class="sq-blank"><span class="sq-logo">SQ-7</span></div>${proc}
    <div class="sq-scrcol">${screen(nav, mix, show)}${scrKeys}</div>${eq}
    <div class="sq-srots">${rot(1)}${rot(5)}</div><div class="sq-softcol">${soft(9)}</div>${fx}</div>`;
  // Left of strip 1: View, Pre Fade / Assign / CH to All Mix, Copy / Paste / Reset, then the six layer keys.
  const left = `<div class="sq-left">${K.deco('View')}<div class="sq-grp">${K.deco('Pre Fade')}${K.deco('Assign')}${K.deco('CH to All Mix', 'blue')}</div>
    <div class="sq-grp">${K.deco('Copy')}${K.deco('Paste', 'red')}${K.deco('Reset', 'red')}</div>
    <div class="sq-grp sq-layers"><span class="lb-sub">Layers</span>${Object.keys(LAYERS).map((l) => K.key('layer:' + l, l, nav.layer === l, 'layerk', 'Layer ' + l + ': ' + LAYERS[l].desc)).join('')}</div></div>`;
  // Right of the master strip: Mix Select, LR then Mix 1–12, top to bottom.
  const mixSel = `<div class="sq-mixsel"><span class="lb-sub">Mix select</span>${K.key('mix:main', 'LR', !nav.sof, 'mixkey dark')}${Array.from({ length: 12 }, (_, i) => {
    const x = show.mixes.find((m) => m.n === i + 1); const cls = 'mixkey' + (i >= 8 ? ' dark' : '');
    return x ? K.key('mix:' + x.id, `${x.n}<small>${esc(x.name)}</small>`, nav.sof === x.id, cls) : K.deco(`${i + 1}<small>unused</small>`, cls);
  }).join('')}</div>`;
  const ents = layerEnts(nav.layer, show);
  const bank = (a) => `<div class="lb-strips sq-bank">${a.map((e) => strip(e, nav, mix)).join('')}</div>`;
  return `<div class="lb-console sq7">${nav.sof ? K.view('sof:' + nav.sof) : ''}
  ${upper}
  <div class="lb-bay sq-lower">${left}${bank(ents.slice(0, 16))}${bank(ents.slice(16))}<div class="sq-mastercol">${master(nav, mix, show)}</div>${mixSel}</div></div>`;
}

function apply(nav, act) {
  const n = { ...nav }; const [k, v] = act.split(':');
  if (k === 'layer') n.layer = v;
  else if (k === 'mix') n.sof = v === 'main' ? null : (nav.sof === v ? null : v);
  else if (k === 'sel') n.sel = v;
  else if (k === 'scr') n.screen = v;
  else if (k === 'ptab') n.ptab = v;
  else if (k === 'rtab') n.rtab = v;
  else if (k === 'iotab') n.iotab = v;
  return n;
}

function say(act, show) {
  const [k, v] = act.split(':');
  if (k === 'layer') return `Press Layer ${v} (${LAYERS[v].desc})`;
  if (k === 'mix') return v === 'main' ? 'Press the LR key to put the faders back on the main mix' : `Press the Mix ${v.slice(2)} key (${LB.ent(show, v).name}) to put its sends on the faders`;
  if (k === 'sel') return v === 'main' ? 'Press Sel on the LR master' : `Press Sel on ${LB.label(B, show, v)}`;
  if (k === 'scr') return `Press the ${SCREENS.find((s) => s[0] === v)[1]} screen key`;
  if (k === 'ptab') return `Touch the ${PTABS.find((s) => s[0] === v)[1]} tab`;
  if (k === 'rtab') return `Touch the ${RTABS.find((s) => s[0] === v)[1]} tab`;
  if (k === 'iotab') return `Touch the ${v === 'in' ? 'Inputs' : 'Outputs'} tab`;
  return act;
}

const B = {
  id: 'sq7', name: 'Allen & Heath SQ-7', terms, io,
  initNav: () => ({ layer: 'A', sof: null, sel: null, screen: 'home', ptab: 'pre', rtab: 'sends', iotab: 'in' }),
  homeNav(nav) { return { ...nav, sof: null, screen: 'home', layer: 'A' }; },
  render, apply, say,
  notes: {
    sof: 'On the SQ, press a Mix key and the faders become that mix\'s sends; the master strip becomes the mix master. Press LR to go back.',
    mute: 'SQ Mute keys light when the channel is muted.',
    cue: 'PAFL puts the channel in your headphones without touching the house.',
    patch: 'Input and output patching is on the I/O screen.',
    dca: 'Assign DCAs on Routing > DCA/Mute Assign for the selected channel. On the real desk you can also hold Assign and press Sel keys.',
    prepost: 'Pre/post is per send on Routing > Mix Sends. On the real desk you can also hold Pre Fade and press Sel keys.',
    gain: 'The Gain rotary next to the screen works on whatever channel is selected.',
    hpf: 'The HPF has its own tab on the Processing screen.',
    phantom: '48V is on the Preamp tab of the Processing screen.',
  },
};
LB.register(B);
})(typeof window !== 'undefined' ? window : globalThis);
