/* Live Board Trainer: user interface. Loaded on demand the first time the Live Board section opens.
   Board mockups load one at a time from board/boards/<id>.js. */
(function () {
'use strict';
const LB = window.LB, esc = LB.esc;
const VERSION = LB.VERSION || '1';
const STORE_KEY = 'liveBoard.v1';

let store;
try { const d = JSON.parse(localStorage.getItem(STORE_KEY)); store = Object.assign(LB.newStore(), d || {}); } catch (e) { store = LB.newStore(); }
store.settings = Object.assign(LB.newStore().settings, store.settings || {});
store.crams = store.crams || [];
const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { console.warn('Live board: save failed', e); } };

const S = {
  root: null, board: null, show: null, mix: null, nav: null, html: '',
  mode: 'practice', phase: 'idle', q: null, t0: 0, timer: null, clicks: 0, touched: new Set(),
  startMix: null, startNav: null, route: null, latched: [], hint: false, hintSel: null, lastType: null,
  cram: null, only: null, drill: null, autoTimer: null,
};
const $ = (id) => document.getElementById(id);

/* ---------- loading ---------- */
const pending = {};
function loadBoard(id) {
  if (LB.boards[id]) return Promise.resolve(LB.boards[id]);
  return pending[id] || (pending[id] = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = `board/boards/${id}.js?v=${VERSION}`;
    s.onload = () => (LB.boards[id] ? res(LB.boards[id]) : rej(new Error('Board file did not register: ' + id)));
    s.onerror = () => { delete pending[id]; rej(new Error('Could not load the ' + id + ' board')); };
    document.head.appendChild(s);
  }));
}

/* ---------- shell ---------- */
const MODES = [['practice', 'Practice'], ['cram', 'Pre-gig cram (5 min)'], ['patch', 'Patching drills'], ['concepts', 'Concepts'], ['stats', 'Stats']];

function shell() {
  return `<div class="lbw">
  <div class="lb-hdr">
    <div class="lb-pills" id="lbBoards">${LB.BOARD_LIST.map((b) => `<button data-board="${b.id}" title="${esc(b.blurb)}">${esc(b.name)}</button>`).join('')}</div>
    <div class="lb-pills sub" id="lbModes">${MODES.map(([id, l]) => `<button data-mode="${id}">${l}</button>`).join('')}</div>
    <div class="spacer"></div>
    <label class="small muted">Tonight's show <select id="lbShow">${Object.entries(LB.SHOWS).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join('')}</select></label>
    <button class="btn" id="lbNight" title="Fresh show sheet and a reset board">New night</button>
  </div>
  <div class="small muted lb-boardnote" id="lbNote"></div>
  <div id="lbMain"></div>
</div>`;
}

function mount(el) {
  if (S.root === el) { refreshHeader(); return; }
  S.root = el; el.innerHTML = shell();
  $('lbBoards').onclick = (e) => { const b = e.target.closest('[data-board]'); if (b) selectBoard(b.dataset.board); };
  $('lbModes').onclick = (e) => { const b = e.target.closest('[data-mode]'); if (b) setMode(b.dataset.mode); };
  $('lbShow').value = store.settings.show;
  $('lbShow').onchange = (e) => { store.settings.show = e.target.value; save(); newNight(); };
  $('lbNight').onclick = () => newNight();
  bindSurfaceEvents(el);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', () => { if (S.mode === 'patch') drawLines(); else if (S.mode === 'practice' && $('lbSurface')) fitSurface($('lbSurface')); });
  newNight(true);
  selectBoard(store.settings.board);
}

function newNight(silent) {
  S.show = LB.makeShow(store.settings.show);
  S.mix = LB.newMix(S.show);
  if (S.board) S.nav = S.board.initNav(S.show);
  abandon();
  if (!silent) render();
}

async function selectBoard(id) {
  try {
    $('lbNote').textContent = 'Loading board…';
    S.board = await loadBoard(id);
  } catch (err) { $('lbNote').textContent = err.message; return; }
  store.settings.board = id; save();
  S.nav = S.board.initNav(S.show);
  abandon();
  render();
}

function abandon() {
  stopTimer(); clearTimeout(S.autoTimer);
  S.phase = 'idle'; S.q = null; S.hintSel = null;
  if (S.cram) endCram(true);
}

function refreshHeader() {
  document.querySelectorAll('#lbBoards button').forEach((b) => b.classList.toggle('active', S.board && b.dataset.board === S.board.id));
  document.querySelectorAll('#lbModes button').forEach((b) => b.classList.toggle('active', b.dataset.mode === (S.mode === 'practice' && S.cram ? 'cram' : S.mode)));
  const meta = S.board && LB.BOARD_LIST.find((b) => b.id === S.board.id);
  $('lbNote').innerHTML = meta ? `${esc(meta.blurb)} <span class="lb-disclaim">${S.board.id === 'generic' ? 'A teaching layout, not any one brand.' : 'A close approximation based on the public manuals and product photos, not the manufacturer\'s artwork. The layout, colours and proportions follow the real desk; the touchscreen is drawn a little larger so its text stays readable, and some screens are simplified.'}</span>` : '';
}

function setMode(m) {
  if (m === 'cram') { S.mode = 'practice'; render(); startCram(); return; }
  if (S.cram) endCram(true);
  if (m !== 'practice') { abandon(); S.only = null; }
  S.mode = m; render();
}

function render() {
  if (!S.board) return;
  refreshHeader();
  const main = $('lbMain');
  if (S.mode === 'practice') { main.innerHTML = practiceView(); bindPractice(); renderSurface(); renderTiers(); renderSheet(); if (S.phase === 'idle') idlePrompt(); }
  else if (S.mode === 'patch') { main.innerHTML = drillView(); bindDrill(); }
  else if (S.mode === 'concepts') { main.innerHTML = conceptsView(); bindConcepts(); }
  else if (S.mode === 'stats') { main.innerHTML = statsView(); bindStats(); }
}

/* ---------- practice ---------- */
function practiceView() {
  return `<div class="card lb-q" id="lbQ">
    <div class="row"><div class="lb-pills tiny" id="lbTiers"></div><div class="small muted lb-unlock" id="lbUnlock"></div><div class="spacer"></div><span class="lb-cram" id="lbCram" hidden></span></div>
    <div class="lb-only" id="lbOnly" ${S.only ? '' : 'hidden'}>Terminology quiz only. <button class="btn" id="lbOnlyExit">Back to all questions</button></div>
    <div class="lb-qrow">
      <div class="lb-qtext"><div class="lb-qmeta" id="lbMeta"></div><div class="lb-prompt" id="lbPrompt"></div></div>
      <div class="lb-timer" id="lbTimer">0.0<span>s</span></div>
    </div>
    <div class="lb-mc" id="lbMC"></div>
    <div id="lbDiag"></div>
    <div class="row lb-actions">
      <button class="btn primary" id="lbGo">Start</button>
      <button class="btn" id="lbHint" disabled title="Highlights the next control (H)">Hint</button>
      <button class="btn" id="lbShowMe" disabled title="Shows the shortest route and counts as a miss">Show me</button>
      <button class="btn" id="lbSkip" disabled title="New question, no score">Skip</button>
      <span class="small muted" id="lbClicks"></span>
      <div class="spacer"></div>
      <label class="small muted"><input type="checkbox" id="lbAuto"> Auto-next when perfect</label>
      <label class="small muted" title="Otherwise the board stays where you left it, like a real show"><input type="checkbox" id="lbHome"> Start each question from home</label>
    </div>
    <div class="lb-res" id="lbRes" hidden></div>
  </div>
  <div class="lb-surface" id="lbSurface"></div>
  <div class="lb-fb" id="lbFb" hidden></div>
  <div class="small muted lb-keyshelp"><kbd>Enter</kbd> start or next question · <kbd>H</kbd> hint · drag faders and knobs, or use the mouse wheel over them</div>
  <details class="card lb-sheet"><summary>Show sheet: inputs, mixes and DCAs for tonight</summary><div id="lbSheet"></div></details>`;
}

function bindPractice() {
  $('lbGo').onclick = () => nextQuestion();
  $('lbHint').onclick = () => hint();
  $('lbShowMe').onclick = () => showMe();
  $('lbSkip').onclick = () => { if (S.phase === 'asking') { stopTimer(); nextQuestion(); } };
  $('lbAuto').checked = store.settings.autoNext; $('lbAuto').onchange = (e) => { store.settings.autoNext = e.target.checked; save(); };
  $('lbHome').checked = store.settings.homeEach; $('lbHome').onchange = (e) => { store.settings.homeEach = e.target.checked; save(); };
  $('lbOnlyExit').onclick = () => { S.only = null; abandon(); render(); };
  $('lbTiers').onclick = (e) => {
    const b = e.target.closest('[data-tier]'); if (!b || b.disabled) return;
    store.settings.tier = b.dataset.tier; save(); renderTiers();
  };
}

function renderTiers() {
  const max = LB.maxTier(store, S.board.id); const cur = store.settings.tier;
  const opts = [['all', 'All unlocked']].concat([1, 2, 3].map((t) => [String(t), `${t} · ${LB.TIERS[t]}`]));
  $('lbTiers').innerHTML = opts.map(([id, l]) => {
    const locked = id !== 'all' && +id > max;
    return `<button data-tier="${id}" class="${cur === id ? 'active' : ''}" ${locked || S.cram ? 'disabled' : ''}>${locked ? '🔒 ' : ''}${l}</button>`;
  }).join('');
  if (cur !== 'all' && +cur > max) store.settings.tier = 'all';
  const ts = LB.tierStatus(store, S.board.id); const next = max < 3 ? max + 1 : null;
  $('lbUnlock').textContent = next ? `Tier ${next} (${LB.TIERS[next]}) unlocks when your median time over your last ${ts[next].need} correct Tier ${next - 1} answers is under ${ts[next].target} s. Now: ${ts[next].count} of ${ts[next].need}${ts[next].median != null ? `, median ${ts[next].median.toFixed(1)} s` : ''}.` : (store.settings.unlockAll ? 'Every tier is unlocked (Stats > Unlock every tier).' : 'Every tier is unlocked on this board.');
}

function renderSheet() {
  const T = S.board.terms; const sh = S.show;
  $('lbSheet').innerHTML = `<div class="lb-sheetgrid">
    <table class="lib"><thead><tr><th>${T.ch}</th><th>Input</th><th>Socket</th><th>48V</th></tr></thead><tbody>${sh.inputs.map((c) => `<tr><td>${c.n}</td><td>${esc(c.name)}</td><td>${esc(LB.portName(S.board, c.sock))}</td><td>${c.cond ? '48V' : ''}</td></tr>`).join('')}</tbody></table>
    <div><table class="lib"><thead><tr><th>${T.mix}</th><th>Mix</th><th>Who</th></tr></thead><tbody>${sh.mixes.map((x) => `<tr><td>${x.n}</td><td>${esc(x.name)}</td><td>${esc(x.who)}</td></tr>`).join('')}</tbody></table>
    <table class="lib" style="margin-top:12px"><thead><tr><th>${T.dca}</th><th>Name</th><th>Members</th></tr></thead><tbody>${sh.dcas.map((d) => `<tr><td>${d.n}</td><td>${esc(d.name)}</td><td class="small">${d.members.map((m) => esc(LB.ent(sh, m).name)).join(', ')}</td></tr>`).join('')}</tbody></table></div></div>`;
}

function idlePrompt() {
  $('lbPrompt').textContent = S.cram ? 'Cram is running…' : 'Press Start (or Enter) for a question. Every question is timed.';
  $('lbMeta').textContent = `${S.board.name} · ${S.show.name}`;
  $('lbTimer').innerHTML = '0.0<span>s</span>';
}

function renderSurface() {
  const el = $('lbSurface'); if (!el) return;
  S.html = S.board.render(S.nav, S.mix, S.show);
  el.innerHTML = S.html;
  fitSurface(el);
  if (S.hintSel) { const h = el.querySelector(S.hintSel); if (h) h.classList.add('lb-hint'); }
}

// Scale the mockup down to the window width (never below 65%), so the whole desk is visible without scrolling.
function fitSurface(el) {
  const c = el.firstElementChild; if (!c) return;
  if (el._fitFor !== S.board.id || el._fitW !== el.clientWidth) {
    c.style.zoom = 1; const natural = c.scrollWidth;
    el._zoom = Math.max(0.65, Math.min(1, (el.clientWidth - 2) / natural));
    el._fitFor = S.board.id; el._fitW = el.clientWidth;
  }
  c.style.zoom = el._zoom;
  el.classList.toggle('fit', el._zoom > 0.65);
}

function nextQuestion(guard = 0) {
  clearTimeout(S.autoTimer);
  if (S.mode !== 'practice') return;
  if (S.cram && Date.now() >= S.cram.end) { endCram(); return; }
  if (store.settings.homeEach) S.nav = S.board.homeNav(S.nav);
  for (const k in S.mix.ch) S.mix.ch[k].cue = false;
  S.hintSel = null;
  renderSurface();
  const ctx = LB.ctx(S.board, S.show, S.mix, S.nav);
  const q = LB.chooseTask(store, ctx, { tier: S.cram ? 'all' : store.settings.tier, lastType: S.lastType, cram: !!S.cram, only: S.only });
  if (q.setup) q.setup(S.mix);
  renderSurface();
  const route = q.mc ? [] : LB.plan(S.board, S.show, S.mix, S.nav, q.goals);
  if (!route) { if (guard < 5) return nextQuestion(guard + 1); }
  Object.assign(S, { q, route: route || [], lastType: q.type, startMix: LB.cloneMix(S.mix), startNav: { ...S.nav }, latched: q.goals.map(() => false), clicks: 0, touched: new Set(), hint: false, phase: 'asking' });
  $('lbFb').hidden = true; $('lbRes').hidden = true;
  $('lbPrompt').textContent = q.prompt;
  $('lbMeta').innerHTML = `<span class="lb-tierchip t${q.tier}">Tier ${q.tier}</span> ${esc(q.label)}`;
  $('lbMC').innerHTML = q.mc ? q.mc.options.map((o, i) => `<button class="btn lb-mcopt" data-i="${i}">${esc(o)}</button>`).join('') : '';
  $('lbMC').onclick = (e) => { const b = e.target.closest('.lb-mcopt'); if (b && S.phase === 'asking') answerMC(b); };
  $('lbDiag').innerHTML = q.diagram && /patch/.test(q.diagram.kind) ? diagram(q.diagram, S.startMix) : '';
  $('lbGo').textContent = 'Next'; $('lbGo').disabled = true;
  ['lbHint', 'lbShowMe', 'lbSkip'].forEach((id) => { $(id).disabled = false; });
  $('lbHint').disabled = !!q.mc;
  updateClicks();
  // Keep the prompt and the desk on screen together.
  const qc = $('lbQ'), sf = $('lbSurface');
  if (qc && sf && (qc.getBoundingClientRect().top < 0 || sf.getBoundingClientRect().bottom > window.innerHeight)) qc.scrollIntoView({ block: 'start', behavior: 'smooth' });
  startTimer();
}

function startTimer() {
  stopTimer(); S.t0 = performance.now();
  S.timer = setInterval(() => { const t = (performance.now() - S.t0) / 1000; const el = $('lbTimer'); if (el) el.innerHTML = `${t.toFixed(1)}<span>s</span>`; }, 100);
}
function stopTimer() { clearInterval(S.timer); S.timer = null; }
function updateClicks() { const el = $('lbClicks'); if (el && S.q && !S.q.mc) el.textContent = `Moves: ${S.clicks}`; else if (el) el.textContent = ''; }

function goalStatus() {
  return S.q.goals.map((g, i) => {
    if (S.latched[i]) return true;
    const met = g.alts.some((a) => LB.altMet(a, S.mix, S.startMix, S.html));
    if (met && g.alts.every((a) => LB.altNav(a))) S.latched[i] = true;
    return met;
  });
}
function check() {
  if (S.phase !== 'asking' || S.q.mc) return;
  if (goalStatus().every(Boolean)) finish(true, 'done');
}

function finish(ok, how) {
  if (S.phase !== 'asking') return;
  S.phase = 'done'; stopTimer(); S.hintSel = null;
  const time = (performance.now() - S.t0) / 1000;
  $('lbTimer').innerHTML = `${time.toFixed(1)}<span>s</span>`;
  const q = S.q; const optimal = q.mc ? null : S.route.length;
  const gc = LB.goalCtls(q.goals);
  const collateral = [...S.touched].filter((c) => !gc.has(c) && !c.startsWith('cue:') && JSON.stringify(LB.get(S.mix, c)) !== JSON.stringify(LB.get(S.startMix, c)));
  const good = ok && how === 'done';
  // Changing something else on the way (a house fader instead of a send) counts against you, like a hint.
  const st = LB.record(store, S.board.id, q, { ok: good, time, clicks: S.clicks, optimal, assisted: S.hint || collateral.length > 0 });
  save();
  if (S.cram) S.cram.results.push({ type: q.type, label: q.label, ok: good, time, detour: optimal != null && S.clicks > optimal });
  ['lbHint', 'lbShowMe', 'lbSkip'].forEach((id) => { $(id).disabled = true; });
  $('lbGo').disabled = false; $('lbGo').focus({ preventScroll: true });
  renderSurface(); renderTiers();
  showFeedback({ good, how, time, optimal, collateral, st });
  const perfect = good && !S.hint && !collateral.length && (optimal == null || S.clicks <= optimal);
  if (perfect && (store.settings.autoNext || S.cram)) { const myQ = q; S.autoTimer = setTimeout(() => { if (S.q === myQ && S.phase === 'done') nextQuestion(); }, S.cram ? 700 : 1300); }
}

function showFeedback({ good, how, time, optimal, collateral, st }) {
  const q = S.q; const fb = $('lbFb'); const B = S.board;
  let head;
  if (how === 'shown') head = `<div class="lb-fbh bad">Shown. Here is the shortest route.</div>`;
  else if (how === 'wrong') head = `<div class="lb-fbh bad">Not quite. ${time.toFixed(1)} s</div>`;
  else if (collateral.length) head = `<div class="lb-fbh warn">⚠ Done in ${time.toFixed(1)} s, but you changed something else on the way</div>`;
  else head = `<div class="lb-fbh ok">✓ ${time.toFixed(1)} s${optimal != null ? ` · ${S.clicks} move${S.clicks === 1 ? '' : 's'} (shortest: ${optimal})` : ''}${S.hint ? ' · with a hint' : ''}</div>`;
  let body = '';
  if (q.mc) body += `<p>Answer: <b>${esc(q.mc.answer)}</b></p>`;
  if (!q.mc && (how !== 'done' || S.clicks > optimal || S.hint)) {
    body += `<div class="lb-sub">${how === 'done' ? 'You took a longer way. ' : ''}Shortest route from where you started</div><ol class="lb-route">${S.route.map((s) => `<li>${esc(LB.stepSay(B, S.show, s))}</li>`).join('')}</ol>`;
  } else if (!q.mc) body += '<p class="small muted">Shortest route. Nice.</p>';
  if (collateral.length) body += `<div class="lb-warn"><b>Heads up:</b> you also changed ${collateral.map((c) => `${esc(LB.ctlName(B, S.show, c))} (${esc(LB.fmtVal(B, c, LB.get(S.startMix, c)))} → ${esc(LB.fmtVal(B, c, LB.get(S.mix, c)))})`).join('; ')}. On a live show, someone would hear that.</div>`;
  if (q.why) body += `<p class="small">${esc(q.why)}</p>`;
  const note = q.note && B.notes[q.note];
  if (note) body += `<p class="small lb-note">${esc(note)}</p>`;
  if (q.diagram) body += diagram(q.diagram, S.startMix);
  if (st && st.times.length) body += `<p class="small muted">${esc(q.label)} on the ${esc(B.name)}: best ${st.best.toFixed(1)} s, average ${(st.times.reduce((a, b) => a + b, 0) / st.times.length).toFixed(1)} s over your last ${st.times.length}, ${Math.round(100 * st.ok / st.n)}% correct.</p>`;
  body += `<p class="small muted">Press <kbd>Enter</kbd> for the next question.</p>`;
  fb.className = 'lb-fb ' + (good ? 'ok' : 'bad'); fb.innerHTML = head + body; fb.hidden = false;
  // One-line result next to the prompt; the details (route, diagram, warnings) sit under the desk.
  const detour = !q.mc && (how !== 'done' || S.clicks > optimal || S.hint);
  const res = $('lbRes'); res.hidden = false; res.className = 'lb-res ' + (good ? 'ok' : 'bad');
  res.innerHTML = head + (detour || collateral.length ? ' <a href="#lbFb" class="small">Shortest route and details below ↓</a>' : '') + (q.mc ? `<span class="small">Answer: <b>${esc(q.mc.answer)}</b></span>` : '');
}

function answerMC(btn) {
  const q = S.q; const right = q.mc.options[+btn.dataset.i] === q.mc.answer;
  document.querySelectorAll('.lb-mcopt').forEach((b) => { const o = q.mc.options[+b.dataset.i]; if (o === q.mc.answer) b.classList.add('right'); });
  if (!right) btn.classList.add('wrong');
  S.clicks = 1;
  finish(right, right ? 'done' : 'wrong');
}

function hint() {
  if (S.phase !== 'asking' || S.q.mc) return;
  const met = goalStatus();
  const left = S.q.goals.filter((g, i) => !met[i]);
  const steps = LB.plan(S.board, S.show, S.mix, S.nav, left);
  if (!steps || !steps.length) return;
  const s = steps[0];
  S.hint = true;
  S.hintSel = s.act ? `[data-act="${s.act}"]` : `[data-ctl="${s.adjust.ctl}"]`;
  renderSurface();
  const h = $('lbSurface').querySelector(S.hintSel); if (h) h.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  $('lbClicks').textContent = `Moves: ${S.clicks} · Hint: ${LB.stepSay(S.board, S.show, s)}`;
}

function showMe() { if (S.phase === 'asking') finish(false, 'shown'); }

/* ---------- surface events (shared by practice and free play) ---------- */
function inSurface(el) { return el && el.closest && el.closest('#lbSurface'); }

function bindSurfaceEvents(root) {
  root.addEventListener('click', (e) => {
    if (!inSurface(e.target)) return;
    const a = e.target.closest('[data-act]');
    if (a) { doAct(a.dataset.act); return; }
    const t = e.target.closest('[data-kind="toggle"]');
    if (t) { const ctl = t.dataset.ctl; LB.set(S.mix, ctl, !LB.get(S.mix, ctl)); committed(ctl); }
  });
  root.addEventListener('input', (e) => {
    const f = e.target; if (!inSurface(f) || !f.matches('.lb-fader')) return;
    LB.set(S.mix, f.dataset.ctl, +f.value); setReadout(f.dataset.ctl, +f.value);
  });
  root.addEventListener('change', (e) => {
    const f = e.target; if (!inSurface(f)) return;
    if (f.matches('.lb-fader')) { LB.set(S.mix, f.dataset.ctl, +f.value); committed(f.dataset.ctl); }
    else if (f.matches('select[data-ctl]')) { LB.set(S.mix, f.dataset.ctl, f.value); committed(f.dataset.ctl); }
  });
  // Mouse wheel on faders and knobs
  root.addEventListener('wheel', (e) => {
    const el = e.target.closest && e.target.closest('.lb-fader, .lb-knob'); if (!el || !inSurface(el)) return;
    e.preventDefault();
    const ctl = el.dataset.ctl; const isKnob = el.classList.contains('lb-knob');
    const min = isKnob ? +el.dataset.min : -60, max = isKnob ? +el.dataset.max : 10, step = isKnob ? +el.dataset.step : 0.5;
    const cur = +LB.get(S.mix, ctl);
    const v = Math.max(min, Math.min(max, cur + (e.deltaY < 0 ? 1 : -1) * Math.max(step, step < 1 ? 1 : step)));
    LB.set(S.mix, ctl, v);
    if (isKnob) knobVisual(el, v); else { el.value = v; setReadout(ctl, v); }
    clearTimeout(el._wt); el._wt = setTimeout(() => committed(ctl), 350);
  }, { passive: false });
  // Knob drag
  root.addEventListener('pointerdown', (e) => {
    const k = e.target.closest && e.target.closest('.lb-knob'); if (!k || !inSurface(k)) return;
    e.preventDefault(); k.setPointerCapture(e.pointerId);
    const min = +k.dataset.min, max = +k.dataset.max, step = +k.dataset.step, y0 = e.clientY, v0 = +LB.get(S.mix, k.dataset.ctl);
    let moved = false;
    const mv = (ev) => {
      const raw = v0 + (y0 - ev.clientY) * (max - min) / 160;
      const v = Math.max(min, Math.min(max, Math.round(raw / step) * step));
      if (v !== +LB.get(S.mix, k.dataset.ctl)) { moved = true; LB.set(S.mix, k.dataset.ctl, v); knobVisual(k, v); }
    };
    const up = () => { k.removeEventListener('pointermove', mv); k.removeEventListener('pointerup', up); k.removeEventListener('pointercancel', up); if (moved) committed(k.dataset.ctl); };
    k.addEventListener('pointermove', mv); k.addEventListener('pointerup', up); k.addEventListener('pointercancel', up);
  });
  root.addEventListener('keydown', (e) => {
    const k = e.target.closest && e.target.closest('.lb-knob'); if (!k || !inSurface(k)) return;
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (!d) return;
    e.preventDefault(); e.stopPropagation();
    const v = Math.max(+k.dataset.min, Math.min(+k.dataset.max, +LB.get(S.mix, k.dataset.ctl) + d * Math.max(1, +k.dataset.step)));
    LB.set(S.mix, k.dataset.ctl, v); knobVisual(k, v);
    clearTimeout(k._wt); k._wt = setTimeout(() => committed(k.dataset.ctl), 350);
  });
}

function setReadout(ctl, v) { const r = document.querySelectorAll(`#lbSurface .lb-fv[data-for="${ctl}"]`); r.forEach((x) => { x.textContent = LB.fmtDb(v); }); }
function knobVisual(k, v) {
  const min = +k.dataset.min, max = +k.dataset.max;
  k.querySelector('.lb-knob-cap').style.transform = `rotate(${-135 + 270 * (v - min) / (max - min)}deg)`;
  k.querySelector('.lb-knob-val').textContent = LB.kit.fmt(k.dataset.fmt, v);
}

function doAct(act) {
  S.nav = S.board.apply(S.nav, act, S.show);
  if (S.phase === 'asking') { S.clicks++; if (S.hintSel === `[data-act="${act}"]`) S.hintSel = null; updateClicks(); }
  renderSurface(); check();
}
function committed(ctl) {
  if (S.phase === 'asking') { S.clicks++; S.touched.add(ctl); if (S.hintSel === `[data-ctl="${ctl}"]`) S.hintSel = null; updateClicks(); }
  renderSurface(); check();
}

/* ---------- I/O and signal-flow diagrams ---------- */
function diagram(d, mix) {
  const B = S.board, T = B.terms, sh = S.show;
  const node = (t, s, cls) => `<div class="lb-node${cls ? ' ' + cls : ''}"><b>${esc(t)}</b>${s ? `<span>${esc(s)}</span>` : ''}</div>`;
  const arrow = (l) => `<div class="lb-arrow${l ? ' l' : ''}">${l ? `<span>${esc(l)}</span>` : ''}</div>`;
  let parts = [], title = '';
  if (d.kind === 'send') {
    const c = LB.ent(sh, d.ch), x = LB.ent(sh, d.mx), snd = mix.ch[c.id].sends[x.id];
    title = 'Signal flow';
    parts = [node(LB.portName(B, mix.ch[c.id].src), 'stage socket'), arrow(''), node(`${T.ch} ${c.n}`, c.name, 'hl'), arrow(snd.pre ? 'pre-fader send' : 'post-fader send'),
      node(`${T.mix} ${x.n}`, x.name, 'hl2'), arrow(''), node(LB.portName(B, mix.mx[x.id].out), 'output'), arrow(''), node(/IEM/.test(x.name) ? 'In-ear pack' : /feed|stream|record/i.test(x.name) ? 'Feed' : 'Wedge / speaker', x.who)];
  } else if (d.kind === 'ipatch') {
    const c = LB.ent(sh, d.ch);
    title = 'Input patch';
    parts = [node(c.name, 'mic or DI on stage'), arrow('cable'), node(LB.portName(B, d.port), 'stage socket', 'hl'), arrow('patch'), node(`${T.ch} ${c.n}`, c.name, 'hl2'), arrow(''), node(T.main + ' and mixes', '')];
  } else if (d.kind === 'opatch') {
    const x = LB.ent(sh, d.mx);
    title = 'Output patch';
    parts = [node(`${T.mix} ${x.n}`, x.name, 'hl2'), arrow('patch'), node(LB.portName(B, d.port), 'output socket', 'hl'), arrow('cable'), node('Amp / transmitter', ''), arrow(''), node(/IEM/.test(x.name) ? 'In-ears' : 'Wedge / speaker', x.who)];
  }
  return `<div class="lb-diag"><div class="lb-sub">${title}</div><div class="lb-flow">${parts.join('')}</div></div>`;
}

/* ---------- cram ---------- */
function startCram() {
  abandon(); S.only = null;
  S.cram = { end: Date.now() + 5 * 60 * 1000, results: [], tick: null };
  refreshHeader(); renderTiers();
  const el = $('lbCram'); el.hidden = false;
  const tick = () => {
    const left = Math.max(0, S.cram ? S.cram.end - Date.now() : 0);
    if (el) el.textContent = `Cram ${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')} left`;
    if (S.cram && left <= 0) endCram();
  };
  S.cram.tick = setInterval(tick, 250); tick();
  nextQuestion();
}

function endCram(silent) {
  const c = S.cram; if (!c) return;
  clearInterval(c.tick); S.cram = null; stopTimer(); clearTimeout(S.autoTimer);
  if (S.phase === 'asking') { S.phase = 'idle'; S.q = null; }
  const n = c.results.length, ok = c.results.filter((r) => r.ok).length;
  const avg = n ? c.results.reduce((a, r) => a + r.time, 0) / n : 0;
  if (n) { store.crams.push({ board: S.board.id, at: Date.now(), n, ok, avg: +avg.toFixed(2) }); if (store.crams.length > 60) store.crams.shift(); save(); }
  if (silent || S.mode !== 'practice') return;
  const byType = {};
  for (const r of c.results) { const t = byType[r.label] = byType[r.label] || { n: 0, ok: 0, time: 0 }; t.n++; t.ok += r.ok ? 1 : 0; t.time += r.time; }
  const weak = Object.entries(byType).map(([l, t]) => ({ l, acc: t.ok / t.n, avg: t.time / t.n })).sort((a, b) => a.acc - b.acc || b.avg - a.avg).slice(0, 3);
  $('lbCram').hidden = true;
  $('lbPrompt').textContent = 'Cram done.';
  $('lbMeta').textContent = `${S.board.name}`;
  $('lbMC').innerHTML = ''; $('lbDiag').innerHTML = '';
  ['lbHint', 'lbShowMe', 'lbSkip'].forEach((id) => { $(id).disabled = true; });
  $('lbGo').disabled = false; $('lbGo').textContent = 'Practice';
  $('lbFb').hidden = true;
  const fb = $('lbRes'); fb.hidden = false; fb.className = 'lb-res ok';
  fb.innerHTML = `<div class="lb-fbh ok">${n} questions in 5 minutes · ${n ? Math.round(100 * ok / n) : 0}% correct · ${avg.toFixed(1)} s average</div>${weak.length ? `<div class="lb-sub">Look at these before doors</div><ul>${weak.map((w) => `<li>${esc(w.l)}: ${Math.round(w.acc * 100)}% correct, ${w.avg.toFixed(1)} s average</li>`).join('')}</ul>` : ''}<p class="small muted">Weak spots come up more often next time, too.</p>`;
  refreshHeader(); renderTiers();
}

/* ---------- patching drills ---------- */
function drillView() {
  return `<div class="card lb-drillcard">
    <div class="row"><div class="lb-pills tiny" id="lbDKinds"><button data-k="in">Input patch</button><button data-k="out">Output patch</button><button data-k="dca">DCA groups</button></div>
    <div class="spacer"></div><span class="small muted" id="lbDErr"></span><div class="lb-timer small" id="lbDTimer">0.0<span>s</span></div></div>
    <p class="small muted" id="lbDHow">Pick a drill. Drag from a socket (or channel) on the left to its match on the right, or click one then the other. Each drill is timed.</p>
    <div class="lb-drill" id="lbDrill" hidden>
      <div class="lb-dsheet"><div class="lb-sub">Paperwork</div><ul id="lbDSheet"></ul></div>
      <div class="lb-dboard" id="lbDBoard"><div class="lb-dcol" id="lbDL"></div><svg id="lbDSvg"></svg><div class="lb-dcol right" id="lbDR"></div></div>
    </div>
    <div class="lb-fb" id="lbDFb" hidden></div>
  </div>`;
}

function bindDrill() {
  $('lbDKinds').onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) startDrill(b.dataset.k); };
  if (S.drill && !S.drill.finished) startDrill(S.drill.kind);
}

function startDrill(kind) {
  stopTimer();
  const d = LB.makeDrill(kind, S.board, S.show);
  S.drill = Object.assign(d, { kind, done: new Set(), errors: 0, sel: null, t0: performance.now(), finished: false });
  document.querySelectorAll('#lbDKinds button').forEach((b) => b.classList.toggle('active', b.dataset.k === kind));
  $('lbDrill').hidden = false; $('lbDFb').hidden = true;
  $('lbDHow').textContent = d.how + ' Drag from the left column to the right, or click one then the other.';
  $('lbDSheet').innerHTML = d.sheet.map((s) => `<li>${esc(s)}</li>`).join('');
  const item = (x, side) => `<div class="lb-jack" data-side="${side}" data-id="${x.id}">${side === 'R' ? '<i class="dot"></i>' : ''}<div><b>${esc(x.label)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</div>${side === 'L' ? '<i class="dot"></i>' : ''}</div>`;
  $('lbDL').innerHTML = `<div class="lb-sub">${esc(d.leftTitle)}</div>` + d.left.map((x) => item(x, 'L')).join('');
  $('lbDR').innerHTML = `<div class="lb-sub">${esc(d.rightTitle)}</div>` + d.right.map((x) => item(x, 'R')).join('');
  $('lbDErr').textContent = '';
  const tEl = $('lbDTimer');
  S.timer = setInterval(() => { tEl.innerHTML = `${((performance.now() - S.drill.t0) / 1000).toFixed(1)}<span>s</span>`; }, 100);
  bindDrillBoard();
  drawLines();
}

function bindDrillBoard() {
  const board = $('lbDBoard');
  board.onpointerdown = (e) => {
    const j = e.target.closest('.lb-jack'); if (!j || S.drill.finished) return;
    if (j.dataset.side === 'R') { if (S.drill.sel) connect(S.drill.sel, j.dataset.id, j); return; }
    if (!S.drill.multi && S.drill.done.has(j.dataset.id)) return;
    if (S.drill.multi && S.drill.done.has(j.dataset.id)) return;
    e.preventDefault();
    const src = j.dataset.id; const x0 = e.clientX, y0 = e.clientY; let moved = false;
    const mv = (ev) => { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 6) moved = true; if (moved) drawLines(src, ev.clientX, ev.clientY); };
    const up = (ev) => {
      document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up);
      const over = document.elementFromPoint(ev.clientX, ev.clientY); const r = over && over.closest('.lb-jack[data-side="R"]');
      if (moved && r) connect(src, r.dataset.id, r);
      else if (!moved) { S.drill.sel = S.drill.sel === src ? null : src; markSel(); }
      drawLines();
    };
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
  };
}

function markSel() { document.querySelectorAll('#lbDL .lb-jack').forEach((j) => j.classList.toggle('sel', j.dataset.id === S.drill.sel)); }

function connect(src, dst, el) {
  const d = S.drill;
  const right = d.pairs.some((p) => p.src === src && p.dst === dst);
  const taken = !d.multi && [...d.done].some((s) => d.pairs.find((p) => p.src === s).dst === dst);
  d.sel = null; markSel();
  if (right && !taken) {
    d.done.add(src);
    document.querySelector(`#lbDL .lb-jack[data-id="${src}"]`).classList.add('ok');
    if (!d.multi || d.pairs.filter((p) => p.dst === dst).every((p) => d.done.has(p.src))) el.classList.add('ok');
  } else {
    d.errors++; el.classList.add('err'); setTimeout(() => el.classList.remove('err'), 500);
    $('lbDErr').textContent = `Mistakes: ${d.errors}`;
  }
  drawLines();
  if (d.done.size === d.pairs.length) finishDrill();
}

function finishDrill() {
  const d = S.drill; d.finished = true; stopTimer();
  const time = (performance.now() - d.t0) / 1000;
  const task = { type: 'drill-' + d.kind, tier: 0, label: d.title + ' drill' };
  const st = LB.record(store, S.board.id, task, { ok: d.errors === 0, time, clicks: d.pairs.length + d.errors, optimal: d.pairs.length });
  save();
  const fb = $('lbDFb'); fb.hidden = false; fb.className = 'lb-fb ' + (d.errors ? 'bad' : 'ok');
  fb.innerHTML = `<div class="lb-fbh ${d.errors ? 'bad' : 'ok'}">${d.errors ? 'Done' : '✓ Clean patch'} · ${time.toFixed(1)} s · ${d.errors} mistake${d.errors === 1 ? '' : 's'}</div><p class="small muted">${esc(task.label)} on the ${esc(S.board.name)}: best ${st.best != null ? st.best.toFixed(1) + ' s' : 'n/a'} over ${st.n} tries.</p><button class="btn primary" id="lbDAgain">Again</button>`;
  $('lbDAgain').onclick = () => startDrill(d.kind);
}

function drawLines(dragSrc, px, py) {
  const svg = $('lbDSvg'), board = $('lbDBoard'); if (!svg || !board || !S.drill) return;
  const br = board.getBoundingClientRect();
  svg.setAttribute('width', br.width); svg.setAttribute('height', br.height);
  const dot = (side, id) => { const j = board.querySelector(`.lb-jack[data-side="${side}"][data-id="${id}"] .dot`); if (!j) return null; const r = j.getBoundingClientRect(); return [r.left + r.width / 2 - br.left, r.top + r.height / 2 - br.top]; };
  const path = (a, b, cls) => a && b ? `<path class="${cls}" d="M${a[0]},${a[1]} C${(a[0] + b[0]) / 2},${a[1]} ${(a[0] + b[0]) / 2},${b[1]} ${b[0]},${b[1]}"/>` : '';
  let out = '';
  for (const p of S.drill.pairs) if (S.drill.done.has(p.src)) out += path(dot('L', p.src), dot('R', p.dst), 'ok');
  if (dragSrc) out += path(dot('L', dragSrc), [px - br.left, py - br.top], 'drag');
  svg.innerHTML = out;
}

/* ---------- concepts ---------- */
function conceptsView() {
  const ids = LB.BOARD_LIST.map((b) => b.id);
  return `<div class="row" style="margin-bottom:12px"><h2>Concepts every desk shares</h2><div class="spacer"></div><button class="btn primary" id="lbQuiz">Timed terminology quiz</button></div>
  <p class="small muted">The same idea goes by different names on each brand. Learn the idea once, then map it. Your current board is highlighted.</p>
  <div class="lb-concepts">${LB.CONCEPTS.map((k) => `<div class="card lb-concept"><b>${esc(k.title)}</b><p class="small">${esc(k.text)}</p><table>${ids.map((id) => `<tr class="${id === S.board.id ? 'cur' : ''}"><td>${esc(LB.BOARD_LIST.find((b) => b.id === id).short)}</td><td>${esc(k.names[id])}</td></tr>`).join('')}</table></div>`).join('')}</div>`;
}
function bindConcepts() {
  $('lbQuiz').onclick = () => { S.only = 'term'; S.mode = 'practice'; render(); nextQuestion(); };
}

/* ---------- stats ---------- */
function statsView() {
  const bs = LB.boardStats(store, S.board.id);
  const hist = bs.history; const ok = hist.filter((h) => h.ok);
  const med = LB.median(ok.map((h) => h.time));
  const ts = LB.tierStatus(store, S.board.id); const max = LB.maxTier(store, S.board.id);
  const tiers = [2, 3].map((t) => {
    const s = ts[t]; const pct = Math.min(100, 100 * s.count / s.need);
    return `<div class="lb-tierstat"><b>Tier ${t} · ${LB.TIERS[t]}</b> ${max >= t ? '<span class="lb-tierchip ok">unlocked</span>' : ''}<div class="pbar"><div style="width:${pct}%"></div></div><span class="small muted">${s.count}/${s.need} correct Tier ${t - 1} answers · median ${s.median != null ? s.median.toFixed(1) + ' s' : 'n/a'} (target under ${s.target} s)</span></div>`;
  }).join('');
  const rows = Object.entries(bs.types).map(([type, t]) => {
    const tpl = LB.TEMPLATE_BY_TYPE[type]; const label = tpl ? tpl.label : (t.label || type);
    const avg = t.times.length ? t.times.reduce((a, b) => a + b, 0) / t.times.length : null;
    return { type, label, tier: t.tier, n: t.n, acc: t.ok / t.n, best: t.best, avg, box: t.box, detours: t.clicksOver };
  }).sort((a, b) => a.tier - b.tier || a.label.localeCompare(b.label));
  const weak = rows.filter((r) => r.n >= 2).sort((a, b) => a.box - b.box || a.acc - b.acc).slice(0, 3);
  const due = (b) => ['', 'Most often', 'Often', 'Sometimes', 'Rarely', 'Mastered'][b];
  const crams = store.crams.filter((c) => c.board === S.board.id).slice(-8).reverse();
  return `<div class="row" style="margin-bottom:12px"><h2>Stats · ${esc(S.board.name)}</h2><div class="spacer"></div>
    <label class="small muted"><input type="checkbox" id="lbUnlockAll" ${store.settings.unlockAll ? 'checked' : ''}> Unlock every tier</label>
    <button class="btn" id="lbReset">Reset this board's stats</button></div>
  <div class="grid-cards">
    <div class="card"><div class="lb-sub">Overall</div><div class="lb-big">${hist.length}</div><div class="small muted">questions answered · ${hist.length ? Math.round(100 * ok.length / hist.length) : 0}% correct · median ${med != null ? med.toFixed(1) + ' s' : 'n/a'}</div></div>
    <div class="card"><div class="lb-sub">Tiers</div>${tiers}</div>
    <div class="card"><div class="lb-sub">Weak spots (come up more often)</div>${weak.length ? `<ul>${weak.map((w) => `<li>${esc(w.label)}: ${Math.round(w.acc * 100)}% correct${w.avg ? `, ${w.avg.toFixed(1)} s avg` : ''}</li>`).join('')}</ul>` : '<p class="small muted">Answer a few more questions first.</p>'}</div>
  </div>
  <div class="card" style="margin-top:16px"><table class="lib"><thead><tr><th>Question type</th><th>Tier</th><th>Tries</th><th>Correct</th><th>Best</th><th>Avg (last 20)</th><th>Took a longer way</th><th>Comes up</th></tr></thead><tbody>
  ${rows.length ? rows.map((r) => `<tr><td>${esc(r.label)}</td><td>${r.tier === 0 ? 'Drill' : r.tier}</td><td>${r.n}</td><td>${Math.round(r.acc * 100)}%</td><td>${r.best != null ? r.best.toFixed(1) + ' s' : '–'}</td><td>${r.avg != null ? r.avg.toFixed(1) + ' s' : '–'}</td><td>${r.detours}</td><td>${due(r.box)}</td></tr>`).join('') : '<tr><td colspan="8" class="muted">No answers on this board yet.</td></tr>'}
  </tbody></table></div>
  <div class="card" style="margin-top:16px"><div class="lb-sub">Pre-gig crams on this board</div>${crams.length ? `<table class="lib"><tbody>${crams.map((c) => `<tr><td>${new Date(c.at).toLocaleString()}</td><td>${c.n} questions</td><td>${Math.round(100 * c.ok / c.n)}% correct</td><td>${c.avg.toFixed(1)} s avg</td></tr>`).join('')}</tbody></table>` : '<p class="small muted">None yet.</p>'}</div>`;
}
function bindStats() {
  $('lbUnlockAll').onchange = (e) => { store.settings.unlockAll = e.target.checked; save(); };
  $('lbReset').onclick = () => { if (!confirm(`Erase all Live Board stats for the ${S.board.name}?`)) return; delete store.boards[S.board.id]; store.crams = store.crams.filter((c) => c.board !== S.board.id); save(); render(); };
}

/* ---------- keyboard ---------- */
function onKey(e) {
  if (!document.body.classList.contains('mode-board') || S.mode !== 'practice') return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.matches && e.target.matches('input:not([type=range]):not([type=checkbox]), select, textarea')) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    if (S.phase !== 'asking') { if (!S.cram && $('lbGo') && $('lbGo').textContent === 'Practice') { $('lbGo').textContent = 'Start'; } nextQuestion(); }
  } else if (e.key === 'h' || e.key === 'H') { hint(); }
}

LB.app = { mount, store: () => store, state: () => S };
})();
