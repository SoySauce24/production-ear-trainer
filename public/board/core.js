/* Live Board Trainer: core logic. No DOM here, so it also runs in Node tests.
   - Shared mixer model (one per "night"), addressed by control ids such as "send:ch5:mx3".
   - Board files register a mockup: render(nav, mix, show) returns HTML whose clickable keys carry
     data-act and whose adjustable controls carry data-ctl. The route solver searches over those
     same rendered actions, so the "shortest route" always matches what you can click. */
(function (G) {
'use strict';
const LB = G.LB = G.LB || {};
LB.boards = LB.boards || {};
LB.register = (b) => { LB.boards[b.id] = b; };

LB.BOARD_LIST = [
  { id: 'sq7', name: 'Allen & Heath SQ-7', short: 'SQ-7', blurb: '32 faders in two banks of 16 on 6 layers (A to F), Mix Select keys beside the master strip for sends on faders, and a 7" touchscreen with Processing, Routing and I/O screens.' },
  { id: 'dm7', name: 'Yamaha DM7', short: 'DM7', blurb: 'Two bays of 12 faders, each under its own 12.1" touchscreen and with its own fader bank, SELECTED CHANNEL VIEW, [SENDS ON FADER], and ON keys that are lit when a channel is live.' },
  { id: 'generic', name: 'General board', short: 'General', blurb: 'A typical digital desk: 16 faders on banks, Aux keys for sends on faders, a channel screen and a patch page. Learn the ideas every desk shares.' },
];

/* ---------- utils ---------- */
const rnd = LB.rnd = (n) => Math.floor(Math.random() * n);
const pick = LB.pick = (a) => a[rnd(a.length)];
const shuffle = LB.shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const esc = LB.esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cap = LB.cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
LB.fmtDb = (v) => (v <= -60 ? '-∞' : (v > 0 ? '+' : '') + (+v).toFixed(1));
LB.median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/* ---------- show sheets (what's plugged in tonight) ---------- */
// inputs: [name, dca group, needs 48V]; mixes: [name, who listens, their own input]; dcas: [name, group]
const SHOWS = {
  rock: {
    name: 'Rock band',
    inputs: [['Kick In', 'drums'], ['Kick Out', 'drums'], ['Snare Top', 'drums'], ['Snare Btm', 'drums'], ['Hi-Hat', 'drums', 1], ['Rack Tom', 'drums'], ['Floor Tom', 'drums'], ['OH L', 'drums', 1], ['OH R', 'drums', 1],
      ['Bass DI', 'bass'], ['Bass Mic', 'bass'], ['Gtr 1', 'gtr'], ['Gtr 2', 'gtr'], ['Ac Gtr Mic', 'gtr', 1], ['Keys L', 'keys'], ['Keys R', 'keys'],
      ['Lead Vox', 'vox'], ['BGV 1', 'vox'], ['BGV 2', 'vox'], ['Talkback', null], ['Playback L', 'pb'], ['Playback R', 'pb']],
    mixes: [['Lead Vox wedge', 'the singer', 'Lead Vox'], ['Gtr 1 wedge', 'guitarist 1', 'Gtr 1'], ['Gtr 2 wedge', 'guitarist 2', 'Gtr 2'], ['Bass wedge', 'the bassist', 'Bass DI'],
      ['Keys IEM', 'the keys player', 'Keys L'], ['Drum fill', 'the drummer', 'Snare Top'], ['BGV wedge', 'the BGV singers', 'BGV 1'], ['Sidefill', 'the whole stage', null]],
    dcas: [['Drums', 'drums'], ['Bass', 'bass'], ['Guitars', 'gtr'], ['Keys', 'keys'], ['Vox', 'vox'], ['Playback', 'pb']],
    playback: 'Playback L',
  },
  worship: {
    name: 'Worship band',
    inputs: [['Kick', 'drums'], ['Snare', 'drums'], ['Hat', 'drums', 1], ['Tom 1', 'drums'], ['Tom 2', 'drums'], ['OH L', 'drums', 1], ['OH R', 'drums', 1],
      ['Bass DI', 'band'], ['E-Gtr', 'band'], ['Ac Gtr', 'band'], ['Keys L', 'band'], ['Keys R', 'band'], ['Pad L', 'tracks'], ['Pad R', 'tracks'], ['Tracks L', 'tracks'], ['Tracks R', 'tracks'], ['Click', null],
      ['WL Vox', 'vox'], ['BV 1', 'vox'], ['BV 2', 'vox'], ['BV 3', 'vox'], ['Choir L', 'vox', 1], ['Pastor Lav', 'pastor'], ['Pastor HH', 'pastor'], ['Video L', 'video'], ['Video R', 'video']],
    mixes: [['Drummer IEM', 'the drummer', 'Kick'], ['Bass IEM', 'the bassist', 'Bass DI'], ['WL IEM', 'the worship leader', 'WL Vox'], ['Keys IEM', 'the keys player', 'Keys L'],
      ['E-Gtr IEM', 'the electric player', 'E-Gtr'], ['BV wedge', 'the BV singers', 'BV 1'], ['Pastor wedge', 'the pastor', 'Pastor Lav'], ['Stream mix', 'the livestream', null]],
    dcas: [['Drums', 'drums'], ['Band', 'band'], ['Vox', 'vox'], ['Tracks', 'tracks'], ['Pastor', 'pastor'], ['Video', 'video']],
    playback: 'Video L',
  },
  corporate: {
    name: 'Conference',
    inputs: [['Lectern', 'lectern', 1], ['HH 1', 'hh'], ['HH 2', 'hh'], ['HH 3', 'hh'], ['HH 4', 'hh'], ['Lav 1', 'lav'], ['Lav 2', 'lav'], ['Lav 3', 'lav'], ['Lav 4', 'lav'], ['Lav 5', 'lav'], ['Lav 6', 'lav'],
      ['Q&A Mic 1', 'qa', 1], ['Q&A Mic 2', 'qa', 1], ['Laptop L', 'pb'], ['Laptop R', 'pb'], ['Video L', 'pb'], ['Video R', 'pb'], ['Walk-in L', 'walk'], ['Walk-in R', 'walk'], ['Producer TB', null]],
    mixes: [['Stage foldback', 'the presenter', 'Lectern'], ['Record feed', 'the recording', null], ['Delay speakers', 'the back of the room', null], ['Green room', 'the green room', null],
      ['Interp feed', 'the interpreters', null], ['Lobby', 'the lobby', null], ['Press feed', 'the press desk', null], ['Panel wedge', 'the panel', 'Lav 1']],
    dcas: [['Lavs', 'lav'], ['Handhelds', 'hh'], ['Lectern', 'lectern'], ['Q&A', 'qa'], ['Playback', 'pb'], ['Walk-in', 'walk']],
    playback: 'Walk-in L',
  },
};
LB.SHOWS = SHOWS;

LB.makeShow = (key) => {
  if (!SHOWS[key]) key = pick(Object.keys(SHOWS));
  const t = SHOWS[key];
  const inputs = t.inputs.map((r, i) => ({ id: 'ch' + (i + 1), n: i + 1, name: r[0], grp: r[1], cond: !!r[2], sock: 's' + (i + 1) }));
  const byName = (n) => (inputs.find((c) => c.name === n) || {}).id || null;
  const mixes = t.mixes.map((r, i) => ({ id: 'mx' + (i + 1), n: i + 1, name: r[0], who: r[1], self: r[2] ? byName(r[2]) : null, out: 'o' + (i + 1) }));
  const dcas = t.dcas.map((r, i) => ({ id: 'dca' + (i + 1), n: i + 1, name: r[0], members: inputs.filter((c) => c.grp === r[1]).map((c) => c.id) }));
  return { key, name: t.name, inputs, mixes, dcas, playback: byName(t.playback) };
};

LB.newMix = (show) => {
  const m = { ch: {}, mx: {}, dca: {}, main: { fader: 0, mute: false } };
  for (const c of show.inputs) {
    const sends = {};
    for (const x of show.mixes) sends[x.id] = { lvl: x.self === c.id ? -2 : (Math.random() < 0.3 ? -60 : -6 - rnd(12)), pre: true };
    const dca = {};
    for (const d of show.dcas) dca[d.id] = d.members.includes(c.id);
    m.ch[c.id] = { fader: -4 - rnd(8), mute: false, cue: false, gain: 20 + rnd(25), phantom: c.cond, pad: false, hpf: true, gate: false, comp: Math.random() < 0.5, eq: true, pan: 0, src: c.sock, sends, dca };
  }
  for (const x of show.mixes) m.mx[x.id] = { fader: -3 - rnd(4), mute: false, cue: false, out: x.out };
  for (const d of show.dcas) m.dca[d.id] = { fader: -2 - rnd(4), mute: false };
  return m;
};
LB.cloneMix = (m) => JSON.parse(JSON.stringify(m));

/* control id -> [object, key] */
LB.ref = (m, ctl) => {
  const [k, a, b] = ctl.split(':');
  const ent = a === 'main' ? m.main : (m.ch[a] || m.mx[a] || m.dca[a]);
  if (!ent) return null;
  switch (k) {
    case 'send': return ent.sends && ent.sends[b] ? [ent.sends[b], 'lvl'] : null;
    case 'pre': return ent.sends && ent.sends[b] ? [ent.sends[b], 'pre'] : null;
    case 'dcaa': return ent.dca ? [ent.dca, b] : null;
    case 'patch': return [ent, 'src'];
    case 'opatch': return [ent, 'out'];
    default: return [ent, k];
  }
};
LB.get = (m, ctl) => { const r = LB.ref(m, ctl); return r ? r[0][r[1]] : undefined; };
LB.set = (m, ctl, v) => { const r = LB.ref(m, ctl); if (r) r[0][r[1]] = v; };

/* ---------- names ---------- */
LB.ent = (show, id) => {
  if (id === 'main') return { id, kind: 'main', name: 'Main LR' };
  let e = show.inputs.find((x) => x.id === id); if (e) return { ...e, kind: 'ch' };
  e = show.mixes.find((x) => x.id === id); if (e) return { ...e, kind: 'mx' };
  e = show.dcas.find((x) => x.id === id); if (e) return { ...e, kind: 'dca' };
  return null;
};
// Short label with board terms, e.g. "Mix 3 (Drum fill)", "Snare Top (Ch 3)"
LB.label = (board, show, id, withNum = true) => {
  const e = LB.ent(show, id); if (!e) return id;
  const T = board.terms;
  if (e.kind === 'main') return T.main;
  if (e.kind === 'ch') return withNum ? `${e.name} (${T.ch} ${e.n})` : e.name;
  if (e.kind === 'mx') return `${T.mix} ${e.n} (${e.name})`;
  return `${T.dca} ${e.n} (${e.name})`;
};
LB.portName = (board, p) => {
  const m = /^(s|l|o|lo)(\d+)$/.exec(p || ''); if (!m) return p;
  const n = +m[2], io = board.io;
  return { s: io.stageIn, l: io.localIn, o: io.stageOut, lo: io.localOut }[m[1]](n);
};
LB.inPorts = (board) => { const a = []; for (let i = 1; i <= 32; i++) a.push(['s' + i, LB.portName(board, 's' + i)]); for (let i = 1; i <= 16; i++) a.push(['l' + i, LB.portName(board, 'l' + i)]); return a; };
LB.outPorts = (board) => { const a = []; for (let i = 1; i <= 16; i++) a.push(['o' + i, LB.portName(board, 'o' + i)]); for (let i = 1; i <= 8; i++) a.push(['lo' + i, LB.portName(board, 'lo' + i)]); return a; };

LB.ctlName = (board, show, ctl) => {
  const [k, a, b] = ctl.split(':'); const T = board.terms; const E = (id) => LB.label(board, show, id);
  switch (k) {
    case 'fader': return `${E(a)} fader`;
    case 'mute': return `${T.muteKey} key on ${E(a)}`;
    case 'cue': return `${T.cue} on ${E(a)}`;
    case 'send': return `${E(a)} send to ${E(b)}`;
    case 'pre': return `pre/post switch for ${E(a)} into ${E(b)}`;
    case 'gain': return `${E(a)} preamp gain`;
    case 'phantom': return `48V on ${E(a)}`;
    case 'pad': return `pad on ${E(a)}`;
    case 'hpf': return `high-pass filter on ${E(a)}`;
    case 'gate': return `gate on ${E(a)}`;
    case 'comp': return `compressor on ${E(a)}`;
    case 'eq': return `EQ in on ${E(a)}`;
    case 'pan': return `${E(a)} pan`;
    case 'dcaa': return `${E(a)} membership of ${E(b)}`;
    case 'patch': return `input patch for ${E(a)}`;
    case 'opatch': return `output patch for ${E(a)}`;
    default: return ctl;
  }
};
LB.fmtVal = (board, ctl, v) => {
  const k = ctl.split(':')[0];
  if (k === 'patch' || k === 'opatch') return LB.portName(board, v);
  if (typeof v === 'boolean') {
    if (k === 'mute') return v ? 'muted' : 'live';
    if (k === 'pre') return v ? 'pre' : 'post';
    return v ? 'on' : 'off';
  }
  if (k === 'gain') return v + ' dB';
  if (k === 'pan') return v === 0 ? 'C' : (v < 0 ? 'L' + -v : 'R' + v);
  return LB.fmtDb(v) + ' dB';
};

/* ---------- channel colours ----------
   Real desks let you colour each strip. The mockups colour inputs by instrument group, the way most engineers do,
   using the eight-colour set these desks offer. */
const GROUP_COLORS = {
  drums: 'red', bass: 'yellow', gtr: 'green', keys: 'purple', vox: 'cyan', band: 'green', pb: 'white', tracks: 'white',
  hh: 'cyan', lav: 'blue', lectern: 'yellow', pastor: 'purple', video: 'white', walk: 'green', qa: 'blue',
};
LB.COLORS = { red: '#ff4f5e', green: '#4fdc7b', yellow: '#ffd84a', blue: '#4f8dff', purple: '#c56bff', cyan: '#3fd8e6', white: '#e9edf2', orange: '#ff9a3c' };
LB.colorOf = (e) => {
  if (!e) return null;
  if (e.kind === 'mx' || (e.id && e.id.startsWith('mx'))) return LB.COLORS.blue;
  if (e.kind === 'dca' || (e.id && e.id.startsWith('dca'))) return LB.COLORS.orange;
  return LB.COLORS[GROUP_COLORS[e.grp] || 'white'];
};

/* ---------- HTML kit shared by the board mockups ---------- */
const K = LB.kit = {
  fader(ctl, v, lab) {
    return `<input type="range" class="lb-fader" data-ctl="${ctl}" min="-60" max="10" step="0.5" value="${v}" aria-label="${esc(lab || ctl)}"><span class="lb-fv" data-for="${ctl}">${LB.fmtDb(v)}</span>`;
  },
  knob(ctl, v, o = {}) {
    const min = o.min ?? -60, max = o.max ?? 10, step = o.step ?? 0.5, fmt = o.fmt || 'db';
    const ang = -135 + 270 * (v - min) / (max - min);
    return `<div class="lb-knob${o.cls ? ' ' + o.cls : ''}" data-ctl="${ctl}" data-min="${min}" data-max="${max}" data-step="${step}" data-val="${v}" data-fmt="${fmt}" tabindex="0" role="slider" aria-label="${esc(o.lab || ctl)}"><div class="lb-knob-cap" style="transform:rotate(${ang}deg)"></div><div class="lb-knob-val">${K.fmt(fmt, v)}</div>${o.lab ? `<div class="lb-knob-lab">${esc(o.lab)}</div>` : ''}</div>`;
  },
  fmt(fmt, v) { v = +v; if (fmt === 'gain') return v + ' dB'; if (fmt === 'pan') return v === 0 ? 'C' : (v < 0 ? 'L' + -v : 'R' + v); return LB.fmtDb(v); },
  tog(ctl, on, lab, o = {}) {
    const lit = o.inv ? !on : on;
    return `<button class="lb-key${lit ? ' lit' : ''}${o.cls ? ' ' + o.cls : ''}" data-ctl="${ctl}" data-kind="toggle"${o.title ? ` title="${esc(o.title)}"` : ''}>${lab}</button>`;
  },
  key(act, lab, lit, cls, title) {
    return `<button class="lb-key${lit ? ' lit' : ''}${cls ? ' ' + cls : ''}" data-act="${act}"${title ? ` title="${esc(title)}"` : ''}>${lab}</button>`;
  },
  deco(lab, cls) { return `<span class="lb-key deco${cls ? ' ' + cls : ''}">${lab}</span>`; },
  sel(ctl, v, opts) {
    return `<select class="lb-sel" data-ctl="${ctl}">${opts.map(([val, l]) => `<option value="${val}"${val === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  },
  view(id) { return `<i data-view="${id}" hidden></i>`; },
  // An unassigned strip. o (optional): { top, foot } for boards that draw a knob above and a number below every strip.
  // An unassigned strip: dark display, unlit keys and a parked fader. o (optional): { top, keys, after, foot }.
  blank(cls, o = {}) { return `<div class="lb-strip blank${cls ? ' ' + cls : ''}">${o.top || ''}<div class="lb-scrib"></div><div class="lb-keys">${o.keys || ''}</div>${o.after || ''}<div class="lb-fader-slot"><span class="lb-parked"></span></div>${o.foot != null ? `<div class="lb-foot">${esc(o.foot)}</div>` : ''}</div>`; },
  // A decorative rotary encoder (not part of the trainer), with an optional colour ring.
  enc(color, lab) { return `<span class="lb-enc"${color ? ` style="--c:${color}"` : ''}${lab ? ` title="${esc(lab)}"` : ''}></span>`; },
  // Signal and peak LEDs under the strip keys.
  leds(live) { return `<div class="lb-leds"><i class="sig${live ? ' on' : ''}"></i><i class="pk"></i></div>`; },
  // One channel strip. o: { num, name, tag, keys (html), ctl, v, lab, cls, views: [], top (html above the scribble strip),
  //   color (the channel colour, for scribble strips and colour bars), after (html between the keys and the fader), foot (label under the fader) }
  strip(o) {
    return `<div class="lb-strip${o.cls ? ' ' + o.cls : ''}"${o.color ? ` style="--c:${o.color}"` : ''}>${(o.views || []).map(K.view).join('')}${o.top || ''}<div class="lb-scrib"><b>${esc(o.num)}</b><span>${esc(o.name)}</span>${o.tag ? `<em>${esc(o.tag)}</em>` : ''}</div><div class="lb-keys">${o.keys || ''}</div>${o.after || ''}<div class="lb-fader-slot">${o.ctl ? K.fader(o.ctl, o.v, o.lab) : ''}</div>${o.foot != null ? `<div class="lb-foot">${esc(o.foot)}</div>` : ''}</div>`;
  },
};

/* ---------- route solver ---------- */
const ACT_RE = /data-act="([^"]+)"/g;
const ENT_RE = /\b(ch\d+|mx\d+|dca\d+)\b/g;
LB.actsIn = (html) => { const s = new Set(); let m; ACT_RE.lastIndex = 0; while ((m = ACT_RE.exec(html))) s.add(m[1]); return [...s]; };
LB.marker = (target) => (target.startsWith('view:') ? `data-view="${target.slice(5)}"` : `data-ctl="${target}"`);

// Breadth-first search over the clickable keys of the mockup until `target` (a control id or "view:...")
// is on screen. Keys that name a channel/mix/DCA unrelated to the target are skipped to keep the search small.
LB.solve = (board, show, mix, nav, target, maxDepth = 7, cache) => {
  const marker = LB.marker(target);
  const ents = new Set(target.match(ENT_RE) || []);
  const seen = new Set([JSON.stringify(nav)]);
  let frontier = [{ nav, path: [] }];
  for (let d = 0; d <= maxDepth && frontier.length; d++) {
    const next = [];
    for (const node of frontier) {
      const key = JSON.stringify(node.nav);
      let html = cache && cache.get(key);
      if (!html) { html = board.render(node.nav, mix, show); if (cache) cache.set(key, html); }
      if (html.includes(marker)) return node;
      if (d === maxDepth) continue;
      // Selecting a channel first reads more naturally than opening the screen first, so try Sel keys first.
      const acts = LB.actsIn(html).sort((a, b) => (b.startsWith('sel:') ? 1 : 0) - (a.startsWith('sel:') ? 1 : 0));
      for (const act of acts) {
        if (board.solverSkip && board.solverSkip.test(act)) continue;
        const named = act.match(ENT_RE);
        if (named && !named.every((e) => ents.has(e))) continue;
        const n2 = board.apply(node.nav, act, show);
        const k = JSON.stringify(n2);
        if (seen.has(k)) continue;
        seen.add(k); next.push({ nav: n2, path: node.path.concat(act) });
      }
    }
    frontier = next;
  }
  return null;
};

// An alt is either a navigation target (view: a screen marker, seen: a control that must be on the surface)
// or a value change on a control (ctl + op).
LB.altNav = (a) => !!(a.view || a.seen);
LB.altTarget = (a) => (a.view ? 'view:' + a.view : a.seen || a.ctl);
const perms = (a) => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms(a.slice(0, i).concat(a.slice(i + 1))).map((p) => [x, ...p])));

// Shortest full route for a task from `nav`: list of {act} and {adjust: alt} steps. Goals already met are skipped.
LB.plan = (board, show, mix, nav, goals) => {
  let best = null; const cache = new Map();
  for (const order of perms(goals.slice(0, 3))) {
    let cur = nav; const steps = []; let ok = true;
    for (const g of order) {
      let b = null;
      for (const a of g.alts) {
        const extra = LB.altNav(a) ? 0 : 1;
        const r = LB.solve(board, show, mix, cur, LB.altTarget(a), 7, cache);
        if (r && (!b || r.path.length + extra < b.len)) b = { r, a, len: r.path.length + extra };
      }
      if (!b) { ok = false; break; }
      for (const act of b.r.path) steps.push({ act });
      if (!LB.altNav(b.a)) steps.push({ adjust: b.a });
      cur = b.r.nav;
    }
    if (ok && (!best || steps.length < best.length)) best = steps;
  }
  return best;
};

LB.altMet = (a, mix, start, html) => {
  if (LB.altNav(a)) return html.includes(LB.marker(LB.altTarget(a)));
  const v = LB.get(mix, a.ctl), s = LB.get(start, a.ctl);
  switch (a.op) {
    case 'up': return v >= s + a.by - 1e-9;
    case 'down': return v <= s - a.by + 1e-9;
    case 'on': return v === true;
    case 'off': return v === false;
    case 'eq': return v === a.val;
    default: return false;
  }
};
LB.goalCtls = (goals) => new Set(goals.flatMap((g) => g.alts.filter((a) => a.ctl).map((a) => a.ctl)));

LB.adjustSay = (board, show, a) => {
  const n = LB.ctlName(board, show, a.ctl);
  switch (a.op) {
    case 'up': return `Raise the ${n} by at least ${a.by} dB`;
    case 'down': return `Lower the ${n} by at least ${a.by} dB`;
    case 'on': return a.ctl.startsWith('mute') ? `Mute it with the ${n}` : a.ctl.startsWith('pre') ? `Set the ${n} to pre` : a.ctl.startsWith('dcaa') ? `Turn on the ${n}` : `Turn on the ${n}`;
    case 'off': return a.ctl.startsWith('mute') ? `Unmute it with the ${n}` : `Turn off the ${n}`;
    case 'eq': return `Set the ${n} to ${LB.fmtVal(board, a.ctl, a.val)}`;
    default: return n;
  }
};
LB.stepSay = (board, show, step) => (step.act ? board.say(step.act, show) : LB.adjustSay(board, show, step.adjust));

/* ---------- concepts (shared terminology across brands) ---------- */
LB.CONCEPTS = [
  { id: 'aux', title: 'Aux (monitor) mix', text: 'A separate mix of chosen channels, usually for a wedge or in-ear. Each channel has a send level into it, set independently of the house fader.', names: { generic: 'Aux', sq7: 'Mix (set as an Aux)', dm7: 'MIX bus (VARI type)' } },
  { id: 'group', title: 'Subgroup', text: 'A bus that channels are routed into on/off (no per-channel send level), then processed and sent on as one, e.g. a drum group.', names: { generic: 'Group', sq7: 'Mix (set as a Group)', dm7: 'MIX bus (FIXED type)' } },
  { id: 'matrix', title: 'Matrix', text: 'A mix of mixes: blends Main and groups for extra feeds like delay speakers, lobby or a recording.', names: { generic: 'Matrix', sq7: 'Matrix', dm7: 'MATRIX' } },
  { id: 'sof', title: 'Sends on faders', text: 'Flips the channel faders to control each channel\'s send into one chosen mix, so you can build a monitor mix with faders instead of knobs.', names: { generic: 'Aux key (sends on faders)', sq7: 'Mix keys', dm7: '[SENDS ON FADER]' } },
  { id: 'layer', title: 'Layers / banks', text: 'Pages of fader assignments. The same physical fader controls different channels depending on the layer or bank you are on.', names: { generic: 'Fader banks', sq7: 'Layers A to F', dm7: 'Fader banks per bay ([FADER BANK])' } },
  { id: 'cue', title: 'Solo / listen', text: 'Puts a channel or mix in your headphones without changing the house. PFL listens before the fader, AFL after it.', names: { generic: 'PFL', sq7: 'PAFL', dm7: 'CUE' } },
  { id: 'mute', title: 'Mute key', text: 'Silences a channel everywhere it goes. Watch the logic: on some desks a lit key means muted, on others a lit key means live.', names: { generic: 'MUTE (lit = muted)', sq7: 'Mute (lit = muted)', dm7: 'ON (lit = live, dark = muted)' } },
  { id: 'dca', title: 'DCA / VCA', text: 'A remote control fader for a set of channels. Moving it trims their levels without carrying audio itself.', names: { generic: 'DCA', sq7: 'DCA', dm7: 'DCA' } },
  { id: 'prepost', title: 'Pre / post fader send', text: 'Pre-fader sends ignore the channel fader (monitors stay steady). Post-fader sends follow it (good for effects).', names: { generic: 'PRE switch on the send', sq7: 'Pre Fade (Routing screen)', dm7: 'PRE on the send (SELECTED CHANNEL VIEW)' } },
  { id: 'gain', title: 'Preamp gain', text: 'The first gain stage. Set it so the loudest moments sit well below clipping, before any fader moves.', names: { generic: 'Gain (Input page)', sq7: 'Preamp gain (Processing > Preamp)', dm7: 'A.GAIN in the HA section' } },
  { id: 'hpf', title: 'High-pass filter', text: 'Cuts low rumble and handling noise below a set frequency. On almost everything except kick and bass.', names: { generic: 'HPF / low cut', sq7: 'HPF tab', dm7: 'HPF in the EQ section' } },
  { id: 'patch', title: 'Input / output patch', text: 'Which physical socket feeds which channel, and which mix leaves on which output.', names: { generic: 'Patch page', sq7: 'I/O screen', dm7: 'PATCH screen' } },
  { id: 'scv', title: 'Selected channel screen', text: 'One screen that shows every setting of the channel you selected.', names: { generic: 'Channel screen', sq7: 'Processing screen', dm7: 'SELECTED CHANNEL VIEW' } },
  { id: 'sel', title: 'Select key', text: 'Chooses which channel the screen and the shared knobs control.', names: { generic: 'SEL', sq7: 'Sel', dm7: 'SEL' } },
  { id: 'phantom', title: 'Phantom power', text: 'Powers condenser mics and active DIs through the mic cable.', names: { generic: '48V', sq7: '48V (Preamp tab)', dm7: '+48V (HA section)' } },
  { id: 'stagebox', title: 'Remote stage box', text: 'Mic preamps on stage, sending audio to the desk over one network cable.', names: { generic: 'Stage box', sq7: 'SLink expander (e.g. DX168)', dm7: 'Dante rack (e.g. Rio)' } },
];

/* ---------- question templates ---------- */
const V = (view) => ({ alts: [{ view }] });
const C = (ctl, op, extra) => ({ alts: [{ ctl, op, ...extra }] });
const pickIn = (show, f) => { const a = show.inputs.filter(f || (() => true)); return a.length ? pick(a) : null; };
const SECTIONS = { pre: 'preamp (gain) page', hpf: 'high-pass filter', gate: 'gate', eq: 'EQ', comp: 'compressor' };

LB.TEMPLATES = [
  // Tier 1: navigation
  { type: 'find-strip', tier: 1, label: 'Find a channel fader', make(c) { const ch = pickIn(c.show); return { prompt: `Get the ${c.L(ch.id)} fader in front of you.`, goals: [V('strip:' + ch.id)] }; } },
  { type: 'find-dca', tier: 1, label: 'Find a DCA fader', make(c) { const d = pick(c.show.dcas); return { prompt: `Get the ${c.L(d.id)} fader on the surface.`, goals: [V('strip:' + d.id)] }; } },
  { type: 'find-master', tier: 1, label: 'Find a mix master fader', make(c) { const x = pick(c.show.mixes); return { prompt: `Find the master fader for ${c.L(x.id)}.`, goals: [{ alts: [{ seen: 'fader:' + x.id }] }] }; } },
  { type: 'select', tier: 1, label: 'Select a channel', make(c) { const ch = pickIn(c.show); return { prompt: `Select ${c.L(ch.id)}.`, goals: [V('sel:' + ch.id)] }; } },
  { type: 'open-proc', tier: 1, label: 'Open a processing section', make(c) { const ch = pickIn(c.show); const s = pick(Object.keys(SECTIONS)); return { prompt: `Open the ${SECTIONS[s]} for ${c.L(ch.id)}.`, goals: [V(`proc:${ch.id}:${s}`)] }; } },
  { type: 'open-sends', tier: 1, label: 'Show a channel\'s sends', make(c) { const ch = pickIn(c.show); return { prompt: `Show every mix send for ${c.L(ch.id)} on the screen.`, goals: [V('sends:' + ch.id)] }; } },
  { type: 'sof', tier: 1, label: 'Sends on faders', make(c) { const x = pick(c.show.mixes); return { prompt: `Put ${c.L(x.id)} on the faders so you can build that mix.`, goals: [V('sof:' + x.id)], note: 'sof' }; } },
  { type: 'open-patch', tier: 1, label: 'Open the patch', make(c) { const io = pick(['in', 'out']); return { prompt: `Open the ${io === 'in' ? 'input' : 'output'} patch.`, goals: [V('patch:' + io)], note: 'patch' }; } },
  { type: 'open-screen', tier: 1, label: 'Open a utility screen', make(c) { const s = pick([['scenes', 'scene memory'], ['meters', 'meters'], ['fx', 'effects rack']]); return { prompt: `Open the ${s[1]} screen.`, goals: [V('screen:' + s[0])] }; } },
  { type: 'cue', tier: 1, label: 'Listen in headphones', setup(m) { for (const k in m.ch) m.ch[k].cue = false; for (const k in m.mx) m.mx[k].cue = false; }, make(c) { const ch = pickIn(c.show); return { prompt: `Listen to ${c.L(ch.id)} in your headphones (${c.T.cue}).`, goals: [C('cue:' + ch.id, 'on')], note: 'cue' }; } },
  { type: 'term', tier: 1, label: 'Terminology', mc: true, boards: ['generic'], make(c) { return LB.termQuestion(c.board.id); } },

  // Tier 2: routing and adjustments
  { type: 'send-up', tier: 2, label: 'Raise a monitor send', make(c) {
    const x = pick(c.show.mixes); const ch = pickIn(c.show, (i) => i.id !== x.self);
    return { prompt: pick([`${cap(x.who)} wants more ${ch.name} in the ${x.name}.`, `Turn up the ${ch.name} in the ${x.name} (at least 3 dB).`]), goals: [C(`send:${ch.id}:${x.id}`, 'up', { by: 3 })],
      setup(m) { m.ch[ch.id].sends[x.id].lvl = -12; }, diagram: { kind: 'send', ch: ch.id, mx: x.id }, note: 'sof' };
  } },
  { type: 'send-down', tier: 2, label: 'Lower a monitor send', make(c) {
    const x = pick(c.show.mixes); const ch = pickIn(c.show, (i) => i.id !== x.self);
    return { prompt: pick([`Pull ${ch.name} down in the ${x.name}.`, `${cap(x.who)} wants less ${ch.name}.`]), goals: [C(`send:${ch.id}:${x.id}`, 'down', { by: 3 })],
      setup(m) { m.ch[ch.id].sends[x.id].lvl = -4; }, diagram: { kind: 'send', ch: ch.id, mx: x.id }, note: 'sof' };
  } },
  { type: 'mix-master', tier: 2, label: 'Raise a whole mix', make(c) { const x = pick(c.show.mixes); return { prompt: `Turn the whole ${x.name} up 3 dB.`, goals: [C('fader:' + x.id, 'up', { by: 3 })], setup(m) { m.mx[x.id].fader = -8; } }; } },
  { type: 'ch-fader', tier: 2, label: 'House fader move', make(c) { const ch = pickIn(c.show); return { prompt: `Bring ${ch.name} up 3 dB in the house.`, goals: [C('fader:' + ch.id, 'up', { by: 3 })], setup(m) { m.ch[ch.id].fader = -10; } }; } },
  { type: 'mute', tier: 2, label: 'Mute or unmute', make(c) {
    const ch = pickIn(c.show); const on = Math.random() < 0.5;
    return { prompt: on ? `Mute ${ch.name}.` : `${ch.name} is muted. Bring it back.`, goals: [C('mute:' + ch.id, on ? 'on' : 'off')], setup(m) { m.ch[ch.id].mute = !on; }, note: 'mute' };
  } },
  { type: 'pre', tier: 2, label: 'Pre-fader send', make(c) {
    const x = pick(c.show.mixes); const ch = pickIn(c.show);
    return { prompt: `Make ${ch.name}'s send to the ${x.name} pre-fader, so house fader moves don't change it.`, goals: [C(`pre:${ch.id}:${x.id}`, 'on')], setup(m) { m.ch[ch.id].sends[x.id].pre = false; }, diagram: { kind: 'send', ch: ch.id, mx: x.id }, note: 'prepost' };
  } },
  { type: 'phantom', tier: 2, label: 'Phantom power', when: (c) => c.show.inputs.some((i) => i.cond), make(c) {
    const ch = pickIn(c.show, (i) => i.cond);
    return { prompt: `${ch.name} is a condenser and there's no signal. Turn on 48V.`, goals: [C('phantom:' + ch.id, 'on')], setup(m) { m.ch[ch.id].phantom = false; }, note: 'phantom' };
  } },
  { type: 'hpf', tier: 2, label: 'High-pass filter', make(c) { const ch = pickIn(c.show, (i) => !/kick|bass/i.test(i.name)); return { prompt: `Engage the high-pass filter on ${ch.name}.`, goals: [C('hpf:' + ch.id, 'on')], setup(m) { m.ch[ch.id].hpf = false; }, note: 'hpf' }; } },
  { type: 'gain', tier: 2, label: 'Preamp gain', make(c) { const ch = pickIn(c.show); return { prompt: `${ch.name} is clipping the preamp. Bring the gain down 4 dB.`, goals: [C('gain:' + ch.id, 'down', { by: 4 })], setup(m) { m.ch[ch.id].gain = 44; }, note: 'gain' }; } },
  { type: 'dyn', tier: 2, label: 'Gate or compressor in', make(c) {
    const ch = pickIn(c.show); const k = pick(['gate', 'comp']);
    return { prompt: `Switch the ${k === 'gate' ? 'gate' : 'compressor'} in on ${ch.name}.`, goals: [C(`${k}:${ch.id}`, 'on')], setup(m) { m.ch[ch.id][k] = false; } };
  } },
  { type: 'dca-assign', tier: 2, label: 'DCA assignment', make(c) {
    const d = pick(c.show.dcas); const ch = pickIn(c.show, (i) => !d.members.includes(i.id));
    return { prompt: `Add ${ch.name} to ${c.L(d.id)}.`, goals: [C(`dcaa:${ch.id}:${d.id}`, 'on')], setup(m) { m.ch[ch.id].dca[d.id] = false; }, note: 'dca' };
  } },
  { type: 'in-patch', tier: 2, label: 'Input patch', make(c) {
    const ch = pickIn(c.show); const p = 's' + (1 + rnd(32));
    return { prompt: `${ch.name} is plugged into ${LB.portName(c.board, p)}. Patch that socket to ${c.T.ch} ${ch.n}.`, goals: [C('patch:' + ch.id, 'eq', { val: p })],
      setup(m) { m.ch[ch.id].src = p === 's' + ch.n ? 's' + (ch.n % 32 + 1) : 's' + ch.n; if (m.ch[ch.id].src === p) m.ch[ch.id].src = 'l1'; }, diagram: { kind: 'ipatch', ch: ch.id, port: p }, note: 'patch' };
  } },
  { type: 'out-patch', tier: 2, label: 'Output patch', make(c) {
    const x = pick(c.show.mixes); const p = 'o' + (1 + rnd(16));
    return { prompt: `The amp for the ${x.name} is on ${LB.portName(c.board, p)}. Patch ${c.T.mix} ${x.n} to it.`, goals: [C('opatch:' + x.id, 'eq', { val: p })],
      setup(m) { if (m.mx[x.id].out === p) m.mx[x.id].out = 'lo1'; }, diagram: { kind: 'opatch', mx: x.id, port: p }, note: 'patch' };
  } },

  // Tier 3: live pressure
  { type: 'feedback', tier: 3, label: 'Feedback in a monitor', make(c) {
    const x = pick(c.show.mixes);
    return { prompt: `Feedback is ringing in the ${x.name}! Kill it now.`, goals: [{ alts: [{ ctl: 'mute:' + x.id, op: 'on' }, { ctl: 'fader:' + x.id, op: 'down', by: 6 }] }],
      setup(m) { m.mx[x.id].mute = false; m.mx[x.id].fader = -2; }, why: 'Muting the mix master (or pulling it down 6 dB) stops the ring in one move. Then find the offending channel calmly.' };
  } },
  { type: 'two-sends', tier: 3, label: 'Two sends at once', make(c) {
    const x = pick(c.show.mixes); const [a, b] = shuffle(c.show.inputs.filter((i) => i.id !== x.self)).slice(0, 2);
    return { prompt: `${cap(x.who)}: "I can't hear the ${a.name} or the ${b.name}!"`, goals: [C(`send:${a.id}:${x.id}`, 'up', { by: 3 }), C(`send:${b.id}:${x.id}`, 'up', { by: 3 })],
      setup(m) { m.ch[a.id].sends[x.id].lvl = -15; m.ch[b.id].sends[x.id].lvl = -15; }, diagram: { kind: 'send', ch: a.id, mx: x.id }, why: 'Put that mix on the faders once, then raise both channels.' };
  } },
  { type: 'more-me', tier: 3, label: 'More me, less them', when: (c) => c.show.mixes.some((x) => x.self), make(c) {
    const x = pick(c.show.mixes.filter((m) => m.self)); const o = pickIn(c.show, (i) => i.id !== x.self); const self = LB.ent(c.show, x.self);
    return { prompt: `${cap(x.who)} wants more of the ${self.name} and less ${o.name} in the ${x.name}.`, goals: [C(`send:${self.id}:${x.id}`, 'up', { by: 3 }), C(`send:${o.id}:${x.id}`, 'down', { by: 3 })],
      setup(m) { m.ch[self.id].sends[x.id].lvl = -8; m.ch[o.id].sends[x.id].lvl = -4; }, diagram: { kind: 'send', ch: self.id, mx: x.id } };
  } },
  { type: 'dead-mic', tier: 3, label: 'Dead channel', make(c) {
    const ch = pickIn(c.show); const muted = Math.random() < 0.5;
    const goals = [C('patch:' + ch.id, 'eq', { val: ch.sock })]; if (muted) goals.push(C('mute:' + ch.id, 'off'));
    return { prompt: `${ch.name} is dead. It's plugged into ${LB.portName(c.board, ch.sock)}${muted ? ', and someone may have touched the channel too' : ', but the patch was changed'}. Fix it fast.`, goals,
      setup(m) { m.ch[ch.id].src = ch.n < 32 ? 's' + (ch.n + 1) : 's1'; m.ch[ch.id].mute = muted; }, diagram: { kind: 'ipatch', ch: ch.id, port: ch.sock },
      why: 'Check the source first (patch), then the channel (mute, gain), then the outputs.' };
  } },
  { type: 'hot-input', tier: 3, label: 'Distorting input', make(c) { const ch = pickIn(c.show, (i) => /vox|lav|hh|lectern|bv|wl|pastor/i.test(i.name)) || pickIn(c.show); return { prompt: `${ch.name} is distorting on loud phrases. The preamp is clipping. Drop the gain 6 dB.`, goals: [C('gain:' + ch.id, 'down', { by: 6 })], setup(m) { m.ch[ch.id].gain = 50; } }; } },
  { type: 'walk-in', tier: 3, label: 'Kill playback', when: (c) => !!c.show.playback, make(c) {
    const ch = LB.ent(c.show, c.show.playback); const d = c.show.dcas.find((x) => x.members.includes(ch.id));
    const alts = [{ ctl: 'mute:' + ch.id, op: 'on' }, { ctl: 'fader:' + ch.id, op: 'down', by: 20 }]; if (d) alts.push({ ctl: 'mute:' + d.id, op: 'on' });
    return { prompt: `Go time! The ${ch.name} is still up. Kill it now.`, goals: [{ alts }], setup(m) { m.ch[ch.id].mute = false; if (d) m.dca[d.id].mute = false; m.ch[ch.id].fader = -2; },
      why: d ? `Muting ${c.L(d.id)} kills both sides of the stereo pair in one press.` : '' };
  } },
  { type: 'dca-mute', tier: 3, label: 'Mute a DCA', make(c) { const d = pick(c.show.dcas); return { prompt: `The ${d.name} section is done and their mics are still open. Mute ${c.L(d.id)}.`, goals: [C('mute:' + d.id, 'on')], setup(m) { m.dca[d.id].mute = false; }, note: 'dca' }; } },
  { type: 'rumble', tier: 3, label: 'Rumble in a monitor', make(c) {
    const x = pick(c.show.mixes); const ch = pickIn(c.show, (i) => !/kick|bass/i.test(i.name) && i.id !== x.self);
    return { prompt: `${ch.name} is full of low rumble and it's feeding into the ${x.name}. Clean it up: high-pass it and pull it down 3 dB in that mix.`, goals: [C('hpf:' + ch.id, 'on'), C(`send:${ch.id}:${x.id}`, 'down', { by: 3 })],
      setup(m) { m.ch[ch.id].hpf = false; m.ch[ch.id].sends[x.id].lvl = -3; }, diagram: { kind: 'send', ch: ch.id, mx: x.id } };
  } },
];
LB.TEMPLATE_BY_TYPE = Object.fromEntries(LB.TEMPLATES.map((t) => [t.type, t]));
LB.TIERS = { 1: 'Navigate', 2: 'Route & adjust', 3: 'Live pressure' };


LB.termQuestion = (boardId) => {
  const targets = boardId === 'generic' ? ['sq7', 'dm7'] : [boardId];
  const tb = pick(targets); const bname = LB.BOARD_LIST.find((b) => b.id === tb).name;
  const pool = LB.CONCEPTS.filter((k) => k.names[tb] !== k.names.generic || Math.random() < 0.3);
  const k = pick(pool.length ? pool : LB.CONCEPTS);
  const wrong = shuffle(LB.CONCEPTS.filter((o) => o.id !== k.id && o.names[tb] !== k.names[tb])).slice(0, 3).map((o) => o.names[tb]);
  const options = shuffle([k.names[tb], ...wrong]);
  return { prompt: `On the ${bname}, what is the "${k.title.toLowerCase()}" called?`, mc: { options, answer: k.names[tb] }, goals: [], why: k.text, concept: k.id };
};

/* ---------- practice selection, stats, spaced repetition, tiers ---------- */
LB.FAST = { 0: 45, 1: 6, 2: 10, 3: 16 };     // tier 0 = patching drills          // seconds: a correct answer at or under this moves the question type up a box
LB.UNLOCK = { 2: { from: 1, n: 8, med: 8 }, 3: { from: 2, n: 8, med: 14 } };

LB.newStore = () => ({ v: 1, boards: {}, settings: { board: 'generic', show: 'rock', autoNext: true, unlockAll: false, homeEach: false, tier: 'all' }, crams: [] });
LB.boardStats = (store, id) => (store.boards[id] = store.boards[id] || { types: {}, history: [], unlocked: 1 });

LB.record = (store, boardId, task, res) => {
  const bs = LB.boardStats(store, boardId);
  const t = bs.types[task.type] = bs.types[task.type] || { n: 0, ok: 0, times: [], best: null, box: 1, tier: task.tier, clicksOver: 0 };
  t.n++; t.tier = task.tier; t.label = task.label;
  if (res.ok) {
    t.ok++; t.times.push(+res.time.toFixed(2)); if (t.times.length > 20) t.times.shift();
    if (t.best == null || res.time < t.best) t.best = +res.time.toFixed(2);
  }
  if (res.optimal != null && res.clicks > res.optimal) t.clicksOver++;
  const fast = res.time <= (LB.FAST[task.tier] || 10) * (task.mc ? 0.6 : 1);
  if (!res.ok) t.box = 1;
  else if (res.assisted) t.box = Math.max(1, t.box - 1);
  else if (fast && res.clicks <= (res.optimal ?? res.clicks)) t.box = Math.min(5, t.box + 1);
  else if (!fast && t.box > 2) t.box--;
  bs.history.push({ type: task.type, tier: task.tier, ok: !!res.ok, time: +res.time.toFixed(2), clicks: res.clicks, optimal: res.optimal, at: Date.now() });
  if (bs.history.length > 400) bs.history.splice(0, bs.history.length - 400);
  const ts = LB.tierStatus(store, boardId);
  for (const k of [2, 3]) if (ts[k].met && bs.unlocked < k) bs.unlocked = k;
  return t;
};

LB.tierStatus = (store, boardId) => {
  const bs = LB.boardStats(store, boardId); const out = {};
  for (const k of [2, 3]) {
    const u = LB.UNLOCK[k];
    const okTimes = bs.history.filter((h) => h.tier === u.from && h.ok && h.type !== 'term').slice(-u.n).map((h) => h.time);
    const med = LB.median(okTimes);
    out[k] = { count: okTimes.length, need: u.n, median: med, target: u.med, met: okTimes.length >= u.n && med <= u.med };
  }
  return out;
};
LB.maxTier = (store, boardId) => (store.settings.unlockAll ? 3 : LB.boardStats(store, boardId).unlocked);

LB.templatesFor = (boardId, opts = {}) => LB.TEMPLATES.filter((t) => {
  if (opts.only) return t.type === opts.only;
  if (t.boards && !t.boards.includes(boardId)) return false;
  return true;
});

// Weighted pick: types in a low box (missed or slow) come up more often; the last type is damped.
LB.chooseTask = (store, ctx, opts = {}) => {
  const bs = LB.boardStats(store, ctx.board.id);
  const maxT = opts.only ? 3 : LB.maxTier(store, ctx.board.id);
  let tiers = opts.tier && opts.tier !== 'all' ? [+opts.tier] : [1, 2, 3];
  tiers = tiers.filter((t) => t <= maxT);
  if (!tiers.length) tiers = [1];
  const cand = LB.templatesFor(ctx.board.id, opts).filter((t) => (opts.only || tiers.includes(t.tier)) && (!t.when || t.when(ctx)));
  const weightOf = (t) => {
    const s = bs.types[t.type]; const box = s ? s.box : 1;
    let w = Math.pow(2, 5 - box);
    if (opts.cram) w *= w;
    if (!s) w *= 1.5;
    if (t.type === opts.lastType) w *= 0.15;
    if (t.type === 'term') w *= 0.5;
    return w;
  };
  for (let tries = 0; tries < 40; tries++) {
    const total = cand.reduce((a, t) => a + weightOf(t), 0);
    let r = Math.random() * total, tpl = cand[0];
    for (const t of cand) { r -= weightOf(t); if (r <= 0) { tpl = t; break; } }
    const q = tpl.make(ctx);
    if (!q) continue;
    q.type = tpl.type; q.tier = tpl.tier; q.label = tpl.label; q.mc = q.mc || null;
    if (tpl.setup) { const s0 = q.setup; q.setup = (m) => { tpl.setup(m); if (s0) s0(m); }; }
    // Skip questions that are already answered by where you are standing.
    if (!q.mc && ctx.html && q.goals.every((g) => g.alts.some((a) => LB.altNav(a) && ctx.html.includes(LB.marker(LB.altTarget(a)))))) continue;
    return q;
  }
  const t = LB.TEMPLATE_BY_TYPE['find-strip'];
  return Object.assign(t.make(ctx), { type: t.type, tier: t.tier, label: t.label, mc: null });
};

LB.ctx = (board, show, mix, nav) => ({
  board, show, mix, nav, T: board.terms,
  L: (id) => LB.label(board, show, id),
  html: nav ? board.render(nav, mix, show) : '',
});

/* ---------- drills (drag-to-patch) ---------- */
LB.makeDrill = (kind, board, show) => {
  if (kind === 'in') {
    const chans = shuffle(show.inputs).slice(0, 8).sort((a, b) => a.n - b.n);
    const socks = shuffle(Array.from({ length: 32 }, (_, i) => i + 1)).slice(0, 12);
    const pairs = chans.map((c, i) => ({ src: 's' + socks[i], dst: c.id }));
    const left = socks.slice().sort((a, b) => a - b).map((n) => ({ id: 's' + n, label: LB.portName(board, 's' + n) }));
    const right = chans.map((c) => ({ id: c.id, label: `${board.terms.ch} ${c.n}`, sub: c.name }));
    const sheet = pairs.map((p) => `${LB.ent(show, p.dst).name}: ${LB.portName(board, p.src)}`);
    return { kind, title: 'Input patch', how: `The band's stage plot says where each mic is plugged in. Patch each socket to its channel.`, leftTitle: 'Stage sockets', rightTitle: 'Channels', left, right, pairs, sheet, multi: false };
  }
  if (kind === 'out') {
    const mixes = shuffle(show.mixes).slice(0, 6).sort((a, b) => a.n - b.n);
    const outs = shuffle(Array.from({ length: 16 }, (_, i) => i + 1)).slice(0, 9);
    const pairs = mixes.map((x, i) => ({ src: x.id, dst: 'o' + outs[i] }));
    const left = mixes.map((x) => ({ id: x.id, label: `${board.terms.mix} ${x.n}`, sub: x.name }));
    const right = outs.slice().sort((a, b) => a - b).map((n) => ({ id: 'o' + n, label: LB.portName(board, 'o' + n) }));
    const sheet = pairs.map((p) => `${LB.ent(show, p.src).name} amp: ${LB.portName(board, p.dst)}`);
    return { kind, title: 'Output patch', how: 'The monitor tech wired the amps. Patch each mix to the output its amp is on.', leftTitle: 'Mixes', rightTitle: 'Output sockets', left, right, pairs, sheet, multi: false };
  }
  // DCA groups
  const dcas = shuffle(show.dcas.filter((d) => d.members.length)).slice(0, 3).sort((a, b) => a.n - b.n);
  const pairs = []; const members = [];
  for (const d of dcas) for (const m of d.members.slice(0, 4)) { pairs.push({ src: m, dst: d.id }); members.push(m); }
  const left = shuffle(members).map((id) => { const e = LB.ent(show, id); return { id, label: e.name, sub: `${board.terms.ch} ${e.n}` }; });
  const right = dcas.map((d) => ({ id: d.id, label: `${board.terms.dca} ${d.n}`, sub: d.name }));
  const sheet = dcas.map((d) => `${board.terms.dca} ${d.n} ${d.name}: ${d.members.slice(0, 4).map((m) => LB.ent(show, m).name).join(', ')}`);
  return { kind, title: 'DCA groups', how: 'Set up the DCAs for tonight. Drag each channel into its DCA.', leftTitle: 'Channels', rightTitle: 'DCAs', left, right, pairs, sheet, multi: true };
};

})(typeof window !== 'undefined' ? window : globalThis);
