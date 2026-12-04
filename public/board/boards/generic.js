/* General board: a typical small-format digital desk, built from ideas most desks share. */
(function (G) {
'use strict';
const LB = G.LB, K = LB.kit, esc = LB.esc;

const BANKS = [
  { id: 'b1', label: '1–16', kind: 'ch', from: 1 },
  { id: 'b2', label: '17–32', kind: 'ch', from: 17 },
  { id: 'mix', label: 'AUX', kind: 'mx', from: 1 },
  { id: 'dca', label: 'DCA', kind: 'dca', from: 1 },
];
const STRIPS = 16;
const SCREENS = [['home', 'HOME'], ['channel', 'CHANNEL'], ['sends', 'SENDS'], ['assign', 'ASSIGN'], ['patch', 'PATCH'], ['scenes', 'SCENES'], ['meters', 'METERS'], ['fx', 'FX']];
const TABS = [['input', 'INPUT'], ['gate', 'GATE'], ['eq', 'EQ'], ['comp', 'COMP']];

const terms = { ch: 'Ch', mix: 'Aux', dca: 'DCA', main: 'Main LR', muteKey: 'MUTE', cue: 'PFL', sel: 'SEL' };
const io = { stageIn: (n) => `Stagebox In ${n}`, localIn: (n) => `Local In ${n}`, stageOut: (n) => `Stagebox Out ${n}`, localOut: (n) => `Local Out ${n}` };

function bankEnts(bank, show) {
  const b = BANKS.find((x) => x.id === bank);
  const list = b.kind === 'ch' ? show.inputs : b.kind === 'mx' ? show.mixes : show.dcas;
  const out = [];
  for (let i = 0; i < STRIPS; i++) { const e = list.find((x) => x.n === b.from + i); out.push(e ? { ...e, kind: b.kind } : null); }
  return out;
}

function strip(e, nav, mix) {
  if (!e) return K.blank();
  const views = ['strip:' + e.id];
  if (e.kind === 'ch') {
    const c = mix.ch[e.id];
    const sof = nav.sof;
    return K.strip({
      color: LB.colorOf(e), num: e.n, name: e.name, tag: sof ? 'AUX ' + sof.slice(2) : '', cls: (sof ? 'sof' : '') + (nav.sel === e.id ? ' selected' : ''), views,
      keys: K.key('sel:' + e.id, 'SEL', nav.sel === e.id) + K.tog('cue:' + e.id, c.cue, 'PFL', { cls: 'pfl' }) + K.tog('mute:' + e.id, c.mute, 'MUTE', { cls: 'mute' }),
      ctl: sof ? `send:${e.id}:${sof}` : 'fader:' + e.id, v: sof ? c.sends[sof].lvl : c.fader, lab: e.name,
    });
  }
  if (e.kind === 'mx') {
    const x = mix.mx[e.id];
    return K.strip({ color: LB.colorOf(e), num: 'AUX ' + e.n, name: e.name, cls: 'out' + (nav.sel === e.id ? ' selected' : ''), views,
      keys: K.key('sel:' + e.id, 'SEL', nav.sel === e.id) + K.tog('cue:' + e.id, x.cue, 'PFL', { cls: 'pfl' }) + K.tog('mute:' + e.id, x.mute, 'MUTE', { cls: 'mute' }),
      ctl: 'fader:' + e.id, v: x.fader, lab: e.name });
  }
  const d = mix.dca[e.id];
  return K.strip({ color: LB.colorOf(e), num: 'DCA ' + e.n, name: e.name, cls: 'dca', views,
    keys: K.deco('SEL') + K.deco('PFL') + K.tog('mute:' + e.id, d.mute, 'MUTE', { cls: 'mute' }),
    ctl: 'fader:' + e.id, v: d.fader, lab: e.name });
}

function master(nav, mix, show) {
  if (nav.sof) {
    const x = LB.ent(show, nav.sof), s = mix.mx[nav.sof];
    return K.strip({ num: 'AUX ' + x.n, name: x.name, tag: 'MASTER', cls: 'master sofm', views: ['strip:' + x.id],
      keys: K.key('sel:' + x.id, 'SEL', nav.sel === x.id) + K.tog('cue:' + x.id, s.cue, 'PFL', { cls: 'pfl' }) + K.tog('mute:' + x.id, s.mute, 'MUTE', { cls: 'mute' }),
      ctl: 'fader:' + x.id, v: s.fader, lab: x.name + ' master' });
  }
  return K.strip({ num: 'MAIN', name: 'L/R', cls: 'master',
    keys: K.key('sel:main', 'SEL', nav.sel === 'main') + K.deco('PFL') + K.tog('mute:main', mix.main.mute, 'MUTE', { cls: 'mute' }),
    ctl: 'fader:main', v: mix.main.fader, lab: 'Main' });
}

function screen(nav, mix, show) {
  const sel = nav.sel && LB.ent(show, nav.sel);
  const isCh = sel && sel.kind === 'ch';
  const head = `<div class="lb-scr-head"><span>${SCREENS.find((s) => s[0] === nav.screen)[1]}</span><span class="muted">${sel ? esc(LB.label(B, show, sel.id)) : 'No channel selected'}</span></div>`;
  const needCh = `<div class="lb-scr-empty">Press SEL on an input channel first.</div>`;
  let body = '';
  switch (nav.screen) {
    case 'home':
      body = K.view('screen:home') + `<div class="lb-scr-empty"><b>${esc(show.name)}</b><br>${show.inputs.length} inputs · ${show.mixes.length} auxes · ${show.dcas.length} DCAs<br><span class="muted">Use the screen keys below the display.</span></div>`;
      break;
    case 'channel': {
      if (!isCh) { body = needCh; break; }
      const c = mix.ch[sel.id];
      const tabs = `<div class="lb-tabs">${TABS.map(([id, l]) => K.key('tab:' + id, l, nav.tab === id, 'tab')).join('')}</div>`;
      let page = '';
      if (nav.tab === 'input') page = K.view(`proc:${sel.id}:pre`) + K.view(`proc:${sel.id}:hpf`) + `<div class="lb-row">${K.knob('gain:' + sel.id, c.gain, { min: 0, max: 60, step: 1, fmt: 'gain', lab: 'GAIN' })}${K.tog('phantom:' + sel.id, c.phantom, '48V', { cls: 'warn' })}${K.tog('pad:' + sel.id, c.pad, 'PAD')}${K.tog('hpf:' + sel.id, c.hpf, 'HPF')}${K.knob('pan:' + sel.id, c.pan, { min: -10, max: 10, step: 1, fmt: 'pan', lab: 'PAN' })}</div>`;
      if (nav.tab === 'gate') page = K.view(`proc:${sel.id}:gate`) + `<div class="lb-row">${K.tog('gate:' + sel.id, c.gate, 'GATE IN')}<span class="lb-graph gate"></span></div>`;
      if (nav.tab === 'eq') page = K.view(`proc:${sel.id}:eq`) + `<div class="lb-row">${K.tog('eq:' + sel.id, c.eq, 'EQ IN')}<span class="lb-graph eq"></span></div>`;
      if (nav.tab === 'comp') page = K.view(`proc:${sel.id}:comp`) + `<div class="lb-row">${K.tog('comp:' + sel.id, c.comp, 'COMP IN')}<span class="lb-graph comp"></span></div>`;
      body = tabs + page;
      break;
    }
    case 'sends': {
      if (!isCh) { body = needCh; break; }
      const c = mix.ch[sel.id];
      body = K.view('sends:' + sel.id) + `<div class="lb-sends">${show.mixes.map((x) => `<div class="lb-send"><div class="lb-send-name">AUX ${x.n}<br><span>${esc(x.name)}</span></div>${K.knob(`send:${sel.id}:${x.id}`, c.sends[x.id].lvl, { lab: '' })}${K.tog(`pre:${sel.id}:${x.id}`, c.sends[x.id].pre, 'PRE')}</div>`).join('')}</div>`;
      break;
    }
    case 'assign': {
      if (!isCh) { body = needCh; break; }
      const c = mix.ch[sel.id];
      body = K.view('dcaassign:' + sel.id) + `<div class="lb-sub">DCA assign</div><div class="lb-row wrap">${show.dcas.map((d) => K.tog(`dcaa:${sel.id}:${d.id}`, c.dca[d.id], `DCA ${d.n}<small>${esc(d.name)}</small>`)).join('')}</div>`;
      break;
    }
    case 'patch': {
      const tabs = `<div class="lb-tabs">${K.key('ptab:in', 'INPUT PATCH', nav.ptab === 'in', 'tab')}${K.key('ptab:out', 'OUTPUT PATCH', nav.ptab === 'out', 'tab')}</div>`;
      body = tabs + (nav.ptab === 'in'
        ? K.view('patch:in') + `<div class="lb-patchlist">${show.inputs.map((c) => `<label><span>Ch ${c.n} ${esc(c.name)}</span>${K.sel('patch:' + c.id, mix.ch[c.id].src, LB.inPorts(B))}</label>`).join('')}</div>`
        : K.view('patch:out') + `<div class="lb-patchlist">${show.mixes.map((x) => `<label><span>AUX ${x.n} ${esc(x.name)}</span>${K.sel('opatch:' + x.id, mix.mx[x.id].out, LB.outPorts(B))}</label>`).join('')}</div>`);
      break;
    }
    default:
      body = K.view('screen:' + nav.screen) + `<div class="lb-scr-empty">${{ scenes: 'Scene list: 1 Walk-in, 2 Set 1, 3 Changeover, 4 Set 2', meters: 'Input and output meters', fx: 'FX rack: 1 Plate reverb, 2 Hall, 3 Tap delay, 4 Chorus' }[nav.screen]}</div>`;
  }
  return `<div class="lb-screen">${head}<div class="lb-scr-body">${body}</div></div>`;
}

function render(nav, mix, show) {
  const sel = nav.sel && LB.ent(show, nav.sel);
  const sc = sel && sel.kind === 'ch' ? mix.ch[sel.id] : null;
  const selSection = `<div class="lb-selsec">${sel ? K.view('sel:' + sel.id) : ''}<div class="lb-sub">SELECTED</div><div class="lb-lcd">${sel ? esc(LB.label(B, show, sel.id)) : '—'}</div>${sc
    ? `<div class="lb-row">${K.knob('gain:' + sel.id, sc.gain, { min: 0, max: 60, step: 1, fmt: 'gain', lab: 'GAIN' })}${K.knob('pan:' + sel.id, sc.pan, { min: -10, max: 10, step: 1, fmt: 'pan', lab: 'PAN' })}</div><div class="lb-row">${K.tog('phantom:' + sel.id, sc.phantom, '48V', { cls: 'warn' })}${K.tog('hpf:' + sel.id, sc.hpf, 'HPF')}</div>`
    : '<div class="lb-row">' + K.deco('GAIN', 'knobdeco') + K.deco('PAN', 'knobdeco') + '</div>'}</div>`;
  const scrKeys = `<div class="lb-scrkeys">${SCREENS.map(([id, l]) => K.key('scr:' + id, l, nav.screen === id)).join('')}</div>`;
  const auxKeys = `<div class="lb-mixkeys"><span class="lb-sub">SENDS ON FADER</span>${K.key('aux:main', 'MAIN', !nav.sof)}${show.mixes.map((x) => K.key('aux:' + x.id, `AUX ${x.n}<small>${esc(x.name)}</small>`, nav.sof === x.id, 'mixkey')).join('')}</div>`;
  const banks = `<div class="lb-banks"><span class="lb-sub">BANK</span>${BANKS.map((b) => K.key('bank:' + b.id, b.label, nav.bank === b.id)).join('')}</div>`;
  const strips = bankEnts(nav.bank, show).map((e) => strip(e, nav, mix)).join('');
  return `<div class="lb-console generic">${nav.sof ? K.view('sof:' + nav.sof) : ''}
  <div class="lb-top"><div class="lb-scrwrap">${screen(nav, mix, show)}${scrKeys}</div>${selSection}</div>
  ${auxKeys}
  <div class="lb-bay">${banks}<div class="lb-strips">${strips}</div>${master(nav, mix, show)}</div></div>`;
}

function apply(nav, act, show) {
  const n = { ...nav };
  const [k, v] = act.split(':');
  if (k === 'bank') n.bank = v;
  else if (k === 'aux') n.sof = v === 'main' ? null : (nav.sof === v ? null : v);
  else if (k === 'sel') n.sel = v;
  else if (k === 'scr') n.screen = v;
  else if (k === 'tab') n.tab = v;
  else if (k === 'ptab') n.ptab = v;
  return n;
}

function say(act, show) {
  const [k, v] = act.split(':');
  if (k === 'bank') return `Press the ${BANKS.find((b) => b.id === v).label} bank key`;
  if (k === 'aux') return v === 'main' ? 'Press MAIN to put the faders back on the main mix' : `Press AUX ${v.slice(2)} (${LB.ent(show, v).name}) to put its sends on the faders`;
  if (k === 'sel') return v === 'main' ? 'Press SEL on the main fader' : `Press SEL on ${LB.label(B, show, v)}`;
  if (k === 'scr') return `Press the ${SCREENS.find((s) => s[0] === v)[1]} screen key`;
  if (k === 'tab') return `Touch the ${TABS.find((s) => s[0] === v)[1]} tab`;
  if (k === 'ptab') return `Touch ${v === 'in' ? 'INPUT PATCH' : 'OUTPUT PATCH'}`;
  return act;
}

const B = {
  id: 'generic', name: 'General board', terms, io,
  initNav: () => ({ bank: 'b1', sof: null, sel: null, screen: 'home', tab: 'input', ptab: 'in' }),
  homeNav(nav) { return { ...nav, sof: null, screen: 'home', bank: 'b1' }; },
  render, apply, say,
  notes: {
    sof: 'Every desk can flip faders to a mix. Here it is an AUX key; on the SQ-7 it is a Mix key; on the DM7 it is [SENDS ON FADER] then the MIX target.',
    mute: 'MUTE lit means muted here and on the SQ-7. The DM7 is the opposite: its ON key is lit when the channel is live.',
    cue: 'PFL here, PAFL on the SQ-7, CUE on the DM7.',
    patch: 'Patching is on the PATCH page here, the I/O screen on the SQ-7, and the PATCH screen on the DM7.',
    dca: 'DCAs are assigned per channel on the ASSIGN page here, Routing > DCA/Mute on the SQ-7, and DCA/Mute in SELECTED CHANNEL VIEW on the DM7.',
    prepost: 'The PRE switch sits next to each send. Monitor sends are normally pre-fader.',
    hpf: 'The HPF is on the INPUT page and has its own key in the SELECTED section.',
    gain: 'Gain has a physical knob in the SELECTED section, so select the channel first.',
    phantom: '48V lives with the gain on almost every desk.',
  },
};
LB.register(B);
})(typeof window !== 'undefined' ? window : globalThis);
