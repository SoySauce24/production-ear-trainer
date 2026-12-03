// Live Board Trainer: every question on every board must have a route the solver can find,
// and replaying that route on the mockup must expose the control (or screen) the question asks for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({ console, Math, JSON, Date });
for (const f of ['core.js', 'boards/generic.js', 'boards/sq7.js', 'boards/dm7.js']) {
  try { vm.runInContext(readFileSync(new URL('../public/board/' + f, import.meta.url), 'utf8'), ctx, { filename: f }); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
}
const LB = ctx.globalThis ? ctx.LB : ctx.LB;

const boards = Object.values(LB.boards);
const N = +(process.env.LB_N || 60);

for (const board of boards) {
  for (const showKey of Object.keys(LB.SHOWS)) {
    test(`${board.id} / ${showKey}: every question type is solvable and the route works`, () => {
      const show = LB.makeShow(showKey);
      let mix = LB.newMix(show);
      let nav = board.initNav(show);
      const store = LB.newStore(); store.settings.unlockAll = true;
      let worst = 0;
      for (const tpl of LB.templatesFor(board.id).concat(LB.TEMPLATES.filter((t) => t.type === 'term'))) {
        for (let i = 0; i < Math.ceil(N / 10); i++) {
          const c = LB.ctx(board, show, mix, nav);
          if (tpl.when && !tpl.when(c)) continue;
          const q = tpl.make(c); if (!q) continue;
          if (tpl.setup) tpl.setup(mix);
          if (q.setup) q.setup(mix);
          if (q.mc) { assert.ok(q.mc.options.includes(q.mc.answer)); assert.equal(new Set(q.mc.options).size, q.mc.options.length, 'mc options unique'); continue; }
          const start = LB.cloneMix(mix);
          const t0 = performance.now();
          const steps = LB.plan(board, show, mix, nav, q.goals);
          worst = Math.max(worst, performance.now() - t0);
          assert.ok(steps, `${tpl.type}: no route for "${q.prompt}" from ${JSON.stringify(nav)}`);
          // replay
          for (const st of steps) {
            const html = board.render(nav, mix, show);
            if (st.act) {
              assert.ok(html.includes(`data-act="${st.act}"`), `${tpl.type}: act ${st.act} not on screen`);
              assert.ok(typeof board.say(st.act, show) === 'string');
              nav = board.apply(nav, st.act, show);
            } else {
              const a = st.adjust;
              assert.ok(html.includes(`data-ctl="${a.ctl}"`), `${tpl.type}: control ${a.ctl} not on screen`);
              const cur = LB.get(mix, a.ctl);
              const v = a.op === 'up' ? Math.min(10, cur + a.by) : a.op === 'down' ? cur - a.by : a.op === 'on' ? true : a.op === 'off' ? false : a.val;
              LB.set(mix, a.ctl, v);
            }
          }
          const html = board.render(nav, mix, show);
          for (const g of q.goals) assert.ok(g.alts.some((a) => LB.altMet(a, mix, start, html)), `${tpl.type}: goal not met after route: ${q.prompt}`);
        }
      }
      assert.ok(worst < 1500, `route search too slow: ${worst.toFixed(0)} ms`);
      console.log(`  ${board.id}/${showKey}: slowest route search ${worst.toFixed(0)} ms`);
    });
  }
}

test('stats, spaced repetition and tier unlocks', () => {
  const store = LB.newStore();
  const board = LB.boards.generic; const show = LB.makeShow('rock'); const mix = LB.newMix(show); const nav = board.initNav(show);
  assert.equal(LB.maxTier(store, 'generic'), 1);
  for (let i = 0; i < 8; i++) LB.record(store, 'generic', { type: 'select', tier: 1 }, { ok: true, time: 3, clicks: 1, optimal: 1 });
  assert.equal(LB.maxTier(store, 'generic'), 2, 'tier 2 unlocks after 8 fast tier-1 answers');
  assert.equal(LB.boardStats(store, 'generic').types.select.box, 5);
  LB.record(store, 'generic', { type: 'select', tier: 1 }, { ok: false, time: 9, clicks: 4, optimal: 1 });
  assert.equal(LB.boardStats(store, 'generic').types.select.box, 1, 'a miss sends the type back to box 1');
  for (let i = 0; i < 20; i++) { const q = LB.chooseTask(store, LB.ctx(board, show, mix, nav), {}); assert.ok(q.tier <= 2); }
});

test('drills have a valid answer for every item', () => {
  for (const board of boards) for (const kind of ['in', 'out', 'dca']) {
    const d = LB.makeDrill(kind, board, LB.makeShow('worship'));
    const L = new Set(d.left.map((x) => x.id)), R = new Set(d.right.map((x) => x.id));
    for (const p of d.pairs) { assert.ok(L.has(p.src), kind + ' src'); assert.ok(R.has(p.dst), kind + ' dst'); }
  }
});
