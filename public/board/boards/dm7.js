/* Yamaha DM7 style mockup. A close approximation built from the public DM7 manuals:
   Bay L and Bay C (12 faders each, each with its own fader bank), touchscreens above each bay,
   a main section with [HOME] and [SENDS ON FADER], SELECTED CHANNEL VIEW, and ON keys that
   light when a channel is live (dark = muted). */
(function (G) {
'use strict';
const LB = G.LB, K = LB.kit, esc = LB.esc;

const BANKS = [
  { id: 'in1', label: 'INPUT 1–12', kind: 'ch', from: 1 },
  { id: 'in2', label: 'INPUT 13–24', kind: 'ch', from: 13 },
  { id: 'in3', label: 'INPUT 25–36', kind: 'ch', from: 25 },
  { id: 'mix', label: 'MIX 1–12', kind: 'mx', from: 1 },
  { id: 'dca', label: 'DCA 1–12', kind: 'dca', from: 1 },
  { id: 'cust', label: 'CUSTOM', kind: null },
];
const STRIPS = 12;
const MENU = [['scene', 'SCENE'], ['meter', 'METER'], ['patch', 'PATCH'], ['rack', 'RACK'], ['setup', 'SETUP']];
const SCREEN_NAMES = { overview: 'OVERVIEW', scv: 'SELECTED CHANNEL VIEW', eq: 'EQ', dyn1: 'DYNAMICS 1', dyn2: 'DYNAMICS 2', dcamute: 'DCA/MUTE ASSIGN', patch: 'PATCH', scene: 'SCENE', meter: 'METER', rack: 'RACK', setup: 'SETUP' };

const terms = { ch: 'CH', mix: 'MIX', dca: 'DCA', main: 'STEREO', muteKey: 'ON', cue: 'CUE', sel: 'SEL' };
const io = { stageIn: (n) => `Dante ${n} (Rio)`, localIn: (n) => `INPUT ${n}`, stageOut: (n) => `Dante Out ${n} (Rio)`, localOut: (n) => `OUTPUT ${n}` };

function bankEnts(bank, show) {
  const b = BANKS.find((x) => x.id === bank); const out = [];
  const list = b.kind === 'ch' ? show.inputs : b.kind === 'mx' ? show.mixes : b.kind === 'dca' ? show.dcas : [];
  for (let i = 0; i < STRIPS; i++) { const e = b.kind && list.find((x) => x.n === b.from + i); out.push(e ? { ...e, kind: b.kind } : null); }
  return out;
}

// ON key: lit = live. The model stores "mute", so the key is drawn inverted.
const onKey = (ctl, muted) => K.tog(ctl, muted, 'ON', { inv: true, cls: 'on' });
const DM_BLANK_KEYS = K.deco('SEL', 'selk') + K.deco('CUE', 'pfl') + K.deco('ON', 'on');

// DM7 strip, top to bottom: the channel name sits on the bottom row of the touchscreen, then the channel encoder
// (its ring shows the channel colour), SEL, CUE, ON, the fader and the strip number.
function strip(e, nav, mix, foot) {
  if (!e) return K.blank('', { top: K.enc(), foot, keys: DM_BLANK_KEYS });
  const views = ['strip:' + e.id]; const isSel = nav.sel === e.id; const color = LB.colorOf(e);
  const top = K.enc(color);
  if (e.kind === 'ch') {
    const c = mix.ch[e.id], sof = nav.sof;
    return K.strip({ num: 'CH' + e.n, name: e.name, tag: sof ? 'MIX' + sof.slice(2) : '', cls: (sof ? 'sof' : '') + (isSel ? ' selected' : ''), views, color, top, foot,
      keys: K.key('sel:' + e.id, 'SEL', isSel, 'selk') + K.tog('cue:' + e.id, c.cue, 'CUE', { cls: 'pfl' }) + onKey('mute:' + e.id, c.mute),
      ctl: sof ? `send:${e.id}:${sof}` : 'fader:' + e.id, v: sof ? c.sends[sof].lvl : c.fader, lab: e.name });
  }
  if (e.kind === 'mx') {
    const x = mix.mx[e.id];
    return K.strip({ num: 'MIX' + e.n, name: e.name, cls: 'out' + (isSel ? ' selected' : ''), views, color, top, foot,
      keys: K.key('sel:' + e.id, 'SEL', isSel, 'selk') + K.tog('cue:' + e.id, x.cue, 'CUE', { cls: 'pfl' }) + onKey('mute:' + e.id, x.mute),
      ctl: 'fader:' + e.id, v: x.fader, lab: e.name });
  }
  const d = mix.dca[e.id];
  return K.strip({ num: 'DCA' + e.n, name: e.name, cls: 'dca', views, color, top, foot,
    keys: K.deco('SEL', 'selk') + K.deco('CUE', 'pfl') + onKey('mute:' + e.id, d.mute),
    ctl: 'fader:' + e.id, v: d.fader, lab: e.name });
}

function bankPopup(bay, nav) {
  const cur = bay === 'L' ? nav.bankL : nav.bankC;
  return `<div class="lb-popup"><div class="lb-sub">FADER BANK · Bay ${bay}</div><div class="lb-row wrap">${BANKS.map((b) => K.key(`bank:${bay}:${b.id}`, b.label, cur === b.id, 'wide')).join('')}</div></div>`;
}

function miniOverview(bank, nav, mix, show) {
  const ents = bankEnts(bank, show);
  return `<div class="lb-ovw">${ents.map((e) => {
    if (!e) return '<div class="lb-ovw-ch empty"></div>';
    const muted = e.kind === 'ch' ? mix.ch[e.id].mute : e.kind === 'mx' ? mix.mx[e.id].mute : mix.dca[e.id].mute;
    const lvl = e.kind === 'ch' ? (nav.sof ? mix.ch[e.id].sends[nav.sof].lvl : mix.ch[e.id].fader) : e.kind === 'mx' ? mix.mx[e.id].fader : mix.dca[e.id].fader;
    const pos = Math.round(100 * (Math.max(-60, Math.min(10, lvl)) + 60) / 70);
    const inner = `<b>${e.kind === 'ch' ? 'CH' : e.kind === 'mx' ? 'MIX' : 'DCA'}${e.n}</b><span>${esc(e.name)}</span><i class="${muted ? 'off' : ''}"></i><u style="--v:${pos}%;--c:${LB.colorOf(e)}"></u>`;
    return e.kind === 'dca' ? `<div class="lb-ovw-ch">${inner}</div>` : `<button class="lb-ovw-ch${nav.sel === e.id ? ' lit' : ''}" data-act="sel:${e.id}">${inner}</button>`;
  }).join('')}</div>`;
}

function scv(nav, mix, show) {
  const sel = nav.sel && LB.ent(show, nav.sel);
  if (!sel) return '<div class="lb-scr-empty">No channel selected. Press a [SEL] key.</div>';
  const chooser = `<div class="lb-chsel">${K.key('chprev', '‹')}<b>${esc(LB.label(B, show, sel.id))}</b>${K.key('chnext', '›')}</div>`;
  if (sel.kind !== 'ch') return chooser + `<div class="lb-scr-empty">${esc(LB.label(B, show, sel.id))}: output channel processing is not part of this trainer.</div>`;
  const c = mix.ch[sel.id];
  return chooser + K.view(`proc:${sel.id}:pre`) + K.view('sends:' + sel.id) + `<div class="lb-scv">
    <div class="lb-blk"><div class="lb-sub">HA · ${esc(LB.portName(B, c.src))}</div><div class="lb-row">${K.knob('gain:' + sel.id, c.gain, { min: 0, max: 60, step: 1, fmt: 'gain', lab: 'A.GAIN' })}${K.tog('phantom:' + sel.id, c.phantom, '+48V', { cls: 'warn' })}${K.deco('Ø')}</div></div>
    <div class="lb-blk"><div class="lb-sub">EQ</div><div class="lb-row">${K.tog('hpf:' + sel.id, c.hpf, 'HPF')}${K.tog('eq:' + sel.id, c.eq, 'EQ ON')}${K.key('scr:eq', '⤢', false, 'exp', 'Open the EQ screen')}</div></div>
    <div class="lb-blk"><div class="lb-sub">DYN1</div><div class="lb-row">${K.tog('gate:' + sel.id, c.gate, 'ON')}${K.key('scr:dyn1', '⤢', false, 'exp', 'Open DYNAMICS 1')}</div></div>
    <div class="lb-blk"><div class="lb-sub">DYN2</div><div class="lb-row">${K.tog('comp:' + sel.id, c.comp, 'ON')}${K.key('scr:dyn2', '⤢', false, 'exp', 'Open DYNAMICS 2')}</div></div>
    <div class="lb-blk"><div class="lb-sub">PAN</div>${K.knob('pan:' + sel.id, c.pan, { min: -10, max: 10, step: 1, fmt: 'pan' })}</div>
    <div class="lb-blk">${K.key('scr:dcamute', 'DCA/Mute', false, 'wide')}<div class="small muted">${show.dcas.filter((d) => c.dca[d.id]).map((d) => 'DCA' + d.n).join(' ') || 'no DCA'}</div></div>
    <div class="lb-blk wide"><div class="lb-sub">MIX/MATRIX SENDS</div><div class="lb-sends">${show.mixes.map((x) => `<div class="lb-send"><div class="lb-send-name">MIX${x.n}<br><span>${esc(x.name)}</span></div>${K.knob(`send:${sel.id}:${x.id}`, c.sends[x.id].lvl)}${K.tog(`pre:${sel.id}:${x.id}`, c.sends[x.id].pre, 'PRE')}</div>`).join('')}</div></div>
  </div>`;
}

function mainScreen(nav, mix, show) {
  const sel = nav.sel && LB.ent(show, nav.sel); const isCh = sel && sel.kind === 'ch'; const c = isCh ? mix.ch[sel.id] : null;
  const back = K.key('scr:scv', '×', false, 'close', 'Back to SELECTED CHANNEL VIEW');
  const needCh = '<div class="lb-scr-empty">Select an input channel first.</div>';
  let body = '';
  switch (nav.screen) {
    case 'overview': body = K.view('screen:overview') + miniOverview(nav.bankC, nav, mix, show); break;
    case 'scv': body = scv(nav, mix, show); break;
    case 'eq': body = !isCh ? needCh : back + K.view(`proc:${sel.id}:eq`) + K.view(`proc:${sel.id}:hpf`) + `<div class="lb-sub">${esc(LB.label(B, show, sel.id))}</div><div class="lb-row">${K.tog('hpf:' + sel.id, c.hpf, 'HPF ON')}${K.tog('eq:' + sel.id, c.eq, 'EQ ON')}<span class="lb-graph eq"></span></div>`; break;
    case 'dyn1': body = !isCh ? needCh : back + K.view(`proc:${sel.id}:gate`) + `<div class="lb-sub">${esc(LB.label(B, show, sel.id))} · GATE</div><div class="lb-row">${K.tog('gate:' + sel.id, c.gate, 'DYN1 ON')}<span class="lb-graph gate"></span></div>`; break;
    case 'dyn2': body = !isCh ? needCh : back + K.view(`proc:${sel.id}:comp`) + `<div class="lb-sub">${esc(LB.label(B, show, sel.id))} · COMP</div><div class="lb-row">${K.tog('comp:' + sel.id, c.comp, 'DYN2 ON')}<span class="lb-graph comp"></span></div>`; break;
    case 'dcamute': body = !isCh ? needCh : back + K.view('dcaassign:' + sel.id) + `<div class="lb-sub">DCA GROUP ASSIGN · ${esc(LB.label(B, show, sel.id))}</div><div class="lb-row wrap">${show.dcas.map((d) => K.tog(`dcaa:${sel.id}:${d.id}`, c.dca[d.id], `DCA${d.n}<small>${esc(d.name)}</small>`)).join('')}</div><div class="lb-sub">MUTE GROUP ASSIGN</div><div class="lb-row wrap">${[1, 2, 3, 4, 5, 6].map((n) => K.deco('MUTE' + n)).join('')}</div>`; break;
    case 'patch': {
      const tabs = `<div class="lb-tabs">${K.key('ptab:in', 'INPUT', nav.ptab === 'in', 'tab')}${K.key('ptab:out', 'OUTPUT', nav.ptab === 'out', 'tab')}</div>`;
      body = tabs + (nav.ptab === 'in'
        ? K.view('patch:in') + `<div class="lb-patchlist">${show.inputs.map((x) => `<label><span>CH${x.n} ${esc(x.name)}</span>${K.sel('patch:' + x.id, mix.ch[x.id].src, LB.inPorts(B))}</label>`).join('')}</div>`
        : K.view('patch:out') + `<div class="lb-patchlist">${show.mixes.map((x) => `<label><span>MIX${x.n} ${esc(x.name)}</span>${K.sel('opatch:' + x.id, mix.mx[x.id].out, LB.outPorts(B))}</label>`).join('')}</div>`);
      break;
    }
    default: body = K.view('screen:' + { scene: 'scenes', meter: 'meters', rack: 'fx', setup: 'setup' }[nav.screen]) + `<div class="lb-scr-empty">${{ scene: 'SCENE list: 001 Line check, 002 Set 1, 003 Changeover', meter: 'METER: input and output levels', rack: 'RACK: FX and GEQ racks', setup: 'SETUP: user, surface and system settings' }[nav.screen]}</div>`;
  }
  const sofBar = nav.sof ? `<div class="lb-sofbar"><span class="lb-sub">SENDS ON FADER</span>${show.mixes.map((x) => K.key('sofmix:' + x.id, `MIX${x.n}<small>${esc(x.name)}</small>`, nav.sof === x.id, 'mixkey')).join('')}</div>` : '';
  const menu = nav.menu ? `<div class="lb-menubar">${MENU.map(([id, l]) => K.key('scr:' + id, l, nav.screen === id)).join('')}</div>` : '';
  const head = `<div class="lb-scr-head"><span>${SCREEN_NAMES[nav.screen]}</span>${K.key('menu', '≡', nav.menu, 'menu', 'Menu')}</div>`;
  return `<div class="lb-screen dm-scr">${head}${menu}${sofBar}<div class="lb-scr-body">${nav.pop === 'C' ? bankPopup('C', nav) : body}</div></div>`;
}

// The surface follows the real DM7: Bay L and Bay C, each 12 strips under a 12.1" touchscreen the same width as the bay,
// a key column after each screen ([HOME], [FADER BANK], [SENDS ON FADER], [ENCODER MODE]) with TOUCH AND TURN,
// SHIFT and the USER DEFINED KEYS under it, and the main section (strips A to D) under the 7" utility screen.
// Sizes are set in strip widths (--p) so the parts keep the real desk's ratios.
function render(nav, mix, show) {
  const sel = nav.sel && LB.ent(show, nav.sel); const sc = sel && sel.kind === 'ch' ? mix.ch[sel.id] : null;
  const bankLabel = (id) => BANKS.find((b) => b.id === id).label;
  const bay = (bank) => `<div class="lb-strips dm-bay">${bankEnts(bank, show).map((e, i) => strip(e, nav, mix, i + 1)).join('')}</div>`;
  const screenL = `<div class="lb-screen dm-scr"><div class="lb-scr-head"><span>OVERVIEW · Bay L</span><span class="muted">${bankLabel(nav.bankL)}</span></div><div class="lb-scr-body">${nav.pop === 'L' ? bankPopup('L', nav) : miniOverview(nav.bankL, nav, mix, show)}</div></div>`;
  const keyCol = (id) => `<div class="dm-keycol">${id === 'C' ? K.key('home', 'HOME', false) : K.deco('HOME')}
    ${K.key('fb:' + id, 'FADER BANK', nav.pop === id, '', 'Bay ' + id + ' fader bank: ' + bankLabel(id === 'L' ? nav.bankL : nav.bankC))}
    ${id === 'C' ? K.key('sof', 'SENDS ON FADER', !!nav.sof) : K.deco('SENDS ON FADER')}${K.deco('ENCODER MODE')}</div>`;
  const userKeys = (a, b) => `<div class="dm-ukeys"><span class="lb-sub">User defined keys</span>${K.deco('BANK', 'tiny')}${[[a, a + 1], [a + 2, a + 3], [a + 4, a + 5]].map(([x, y]) => `<div class="dm-ulcd"><span>${x}</span><span>${y}</span></div><div class="lb-row">${K.deco('' + x, 'tiny')}${K.deco('' + y, 'tiny')}</div>`).join('')}</div>`;
  const lowColL = `<div class="dm-lowcol">${K.enc(null, 'TOUCH AND TURN')}<span class="lb-sub">Touch and turn</span>${K.deco('SHIFT', 'tiny')}${userKeys(1, 6)}</div>`;
  const lowColC = `<div class="dm-lowcol">${sel ? K.view('sel:' + sel.id) : ''}<div class="lb-lcd" title="Selected channel">${sel ? esc(LB.label(B, show, sel.id)) : '—'}</div>${sc
    ? K.knob('gain:' + sel.id, sc.gain, { min: 0, max: 60, step: 1, fmt: 'gain', lab: 'GAIN' })
    : K.deco('GAIN', 'knobdeco')}<span class="lb-sub">Touch and turn</span>${K.deco('SHIFT', 'tiny')}${userKeys(7, 12)}</div>`;
  let mainStrips = '';
  if (nav.sof) {
    const x = LB.ent(show, nav.sof), s = mix.mx[x.id];
    mainStrips += K.strip({ num: 'MIX' + x.n, name: x.name, tag: 'SOF master', cls: 'master sofm', views: ['strip:' + x.id], color: LB.COLORS.blue, top: K.enc(LB.COLORS.blue), foot: 'A',
      keys: K.key('sel:' + x.id, 'SEL', nav.sel === x.id, 'selk') + K.tog('cue:' + x.id, s.cue, 'CUE', { cls: 'pfl' }) + onKey('mute:' + x.id, s.mute), ctl: 'fader:' + x.id, v: s.fader, lab: x.name + ' master' });
  } else mainStrips += K.blank('master', { top: K.enc(), foot: 'A', keys: DM_BLANK_KEYS });
  mainStrips += K.blank('master', { top: K.enc(), foot: 'B', keys: DM_BLANK_KEYS });
  mainStrips += K.strip({ num: 'ST', name: 'STEREO', cls: 'master', color: LB.COLORS.white, top: K.enc(LB.COLORS.white), foot: 'C',
    keys: K.key('sel:main', 'SEL', nav.sel === 'main', 'selk') + K.deco('CUE', 'pfl') + onKey('mute:main', mix.main.mute), ctl: 'fader:main', v: mix.main.fader, lab: 'Stereo' });
  mainStrips += K.blank('master', { top: K.enc(), foot: 'D', keys: DM_BLANK_KEYS });
  const util = `<div class="lb-screen dm-util"><div class="lb-scr-head"><span>${esc(show.name)}</span><span class="muted">UTILITY</span></div><div class="lb-scr-body">
    <div class="lb-sub">User defined keys</div><div class="dm-utilgrid">${Array.from({ length: 12 }, (_, i) => `<span>${i + 1}</span>`).join('')}</div>
    <div class="lb-sub">Main</div><div class="dm-utilmain"><span>A<br>${nav.sof ? 'MIX' + LB.ent(show, nav.sof).n : '—'}</span><span>B<br>—</span><span>C<br>ST</span><span>D<br>—</span></div></div></div>`;
  return `<div class="lb-console dm7">${nav.sof ? K.view('sof:' + nav.sof) : ''}
  <div class="dm-row dm-top"><div class="dm-w12">${screenL}</div>${keyCol('L')}<div class="dm-w12">${mainScreen(nav, mix, show)}</div>${keyCol('C')}<div class="dm-w4">${util}</div></div>
  <div class="dm-row dm-bottom lb-bay"><div class="dm-w12">${bay(nav.bankL)}</div>${lowColL}<div class="dm-w12">${bay(nav.bankC)}</div>${lowColC}<div class="dm-w4"><div class="lb-strips dm-main">${mainStrips}</div></div></div></div>`;
}

function apply(nav, act, show) {
  const n = { ...nav }; const p = act.split(':');
  switch (p[0]) {
    case 'fb': n.pop = nav.pop === p[1] ? null : p[1]; break;
    case 'bank': if (p[1] === 'L') n.bankL = p[2]; else n.bankC = p[2]; n.pop = null; break;
    case 'sel': n.sel = p[1]; break;
    case 'home': n.screen = nav.screen === 'overview' ? 'scv' : 'overview'; n.menu = false; n.pop = null; break;
    case 'menu': n.menu = !nav.menu; break;
    case 'scr': n.screen = p[1]; n.menu = false; break;
    case 'ptab': n.ptab = p[1]; break;
    case 'sof': if (nav.sof) n.sof = null; else n.sof = nav.sofT || 'mx1'; break;
    case 'sofmix': n.sof = p[1]; n.sofT = p[1]; break;
    case 'chprev': case 'chnext': {
      const all = show.inputs.map((x) => x.id); const i = all.indexOf(nav.sel);
      if (i >= 0) n.sel = all[Math.max(0, Math.min(all.length - 1, i + (p[0] === 'chnext' ? 1 : -1)))];
      break;
    }
  }
  return n;
}

function say(act, show) {
  const p = act.split(':');
  switch (p[0]) {
    case 'fb': return `Press [FADER BANK] beside the Bay ${p[1]} screen`;
    case 'bank': return `Tap ${BANKS.find((b) => b.id === p[2]).label} on the Bay ${p[1]} screen`;
    case 'sel': return p[1] === 'main' ? 'Press [SEL] on STEREO' : `Press [SEL] on ${LB.label(B, show, p[1])} (or tap it on the overview)`;
    case 'home': return 'Press [HOME] (switches between OVERVIEW and SELECTED CHANNEL VIEW)';
    case 'menu': return 'Tap the menu button (≡) on the screen';
    case 'scr': return { scv: 'Tap × to go back to SELECTED CHANNEL VIEW', eq: 'Tap the EQ expand button', dyn1: 'Tap the DYN1 expand button', dyn2: 'Tap the DYN2 expand button', dcamute: 'Tap DCA/Mute' }[p[1]] || `Tap ${SCREEN_NAMES[p[1]]} in the menu bar`;
    case 'ptab': return `Tap the ${p[1] === 'in' ? 'INPUT' : 'OUTPUT'} tab`;
    case 'sof': return 'Press [SENDS ON FADER]';
    case 'sofmix': return `Tap MIX${p[1].slice(2)} (${LB.ent(show, p[1]).name}) as the SENDS ON FADER target`;
    default: return act;
  }
}

const B = {
  id: 'dm7', name: 'Yamaha DM7', terms, io,
  solverSkip: /^ch(prev|next)$/,
  initNav: () => ({ bankL: 'in1', bankC: 'in2', pop: null, sof: null, sofT: 'mx1', sel: null, screen: 'overview', menu: false, ptab: 'in' }),
  homeNav(nav) { return { ...nav, sof: null, screen: 'overview', menu: false, pop: null, bankL: 'in1', bankC: 'in2' }; },
  render, apply, say,
  notes: {
    sof: 'On the DM7, press [SENDS ON FADER], then pick the MIX target on the screen. The faders become sends to that mix and main section strip A becomes its master.',
    mute: 'Careful: the DM7 ON key is lit when the channel is live. Dark means muted. Most other desks light a Mute key instead.',
    cue: 'CUE is Yamaha\'s solo / listen key.',
    patch: 'Patching lives on the PATCH screen from the menu (≡).',
    dca: 'Open DCA/Mute from SELECTED CHANNEL VIEW to assign DCAs.',
    prepost: 'Each send in SELECTED CHANNEL VIEW has its own PRE switch.',
    gain: 'A.GAIN is right in the HA section of SELECTED CHANNEL VIEW, and on the GAIN knob beside Bay C for the selected channel.',
    hpf: 'HPF sits in the EQ block of SELECTED CHANNEL VIEW.',
    phantom: '+48V is in the HA block of SELECTED CHANNEL VIEW.',
  },
};
LB.register(B);
})(typeof window !== 'undefined' ? window : globalThis);
