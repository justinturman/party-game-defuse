import fs from 'node:fs';
import vm from 'node:vm';
import { game } from './server.js';
import { memoryAnswer } from './generate.js';

const src = fs.readFileSync(new URL('./public/view.js', import.meta.url), 'utf8');

function makePage() {
  const els = {};
  const mk = () => ({ innerHTML: '', textContent: '', className: '', hidden: false, style: {}, dataset: {},
    classList: { _s: new Set(), toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); }, add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); } } });
  const reg = (html) => { for (const m of html.matchAll(/id="([\w-]+)"/g)) if (!els[m[1]]) els[m[1]] = mk(); };
  const root = mk();
  let html = '';
  Object.defineProperty(root, 'innerHTML', { get: () => html, set: (v) => { html = v; for (const k of Object.keys(els)) delete els[k]; reg(v); } });
  const handlers = {}; const rootHandlers = {}; const posted = [];
  root.addEventListener = (t, f) => { rootHandlers[t] = f; };
  const parent = { postMessage: (m) => posted.push(m) };
  const ctx = {
    document: { getElementById: (id) => (id === 'root' ? root : els[id] || null), querySelectorAll: () => [], body: { classList: { add() {}, remove() {} } } },
    window: { addEventListener: (t, f) => { handlers[t] = f; } },
    parent, setInterval: () => 0, setTimeout: () => 0, console, Date, Math, Number, String, Array, JSON,
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return { els, root, posted, parent,
    send: (data) => handlers.message({ source: parent, data }),
    click: (dataset) => rootHandlers.click({ target: { closest: () => ({ dataset, disabled: false }) } }) };
}

function seeded(seed) {
  let s = seed;
  const next = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { Number: next, Shuffle: (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; } };
}
const ctx = { numPlayers: 4, currentPlayer: '0' };
const random = seeded(Number(process.argv[2] || 9));
const G = game.setup({ ctx, random });
const names = { 0: 'Ann', 1: 'Bo<b>', 2: 'Cy', 3: 'Di' };
const msg = (id, view) => ({ type: 'state', view, playerID: id, names, state: { G: game.playerView({ G, ctx, playerID: id }), ctx } });
let fails = 0;
const ok = (label, cond) => { console.log(cond ? 'PASS' : 'FAIL', label); if (!cond) fails++; };

const tv = makePage();
const phones = G.players.map(() => makePage());
const feed = () => { tv.send(msg(null, 'public')); G.players.forEach((id, i) => phones[i].send(msg(id, 'player'))); };

feed();
ok('the TV waits for readiness and hides the serial', /Ready/.test(tv.els.banner.innerHTML) && /appears when the clock starts/.test(tv.els.serial.innerHTML));
ok('every phone shows a manual page and a ready button before the start', phones.every((p) => /I’m ready!/.test(p.els.banner.innerHTML) && /manual/.test(p.els.pman.innerHTML)));
ok('a phone with the Ready button sends it', (() => { phones[0].click({ do: 'ready' }); return JSON.stringify(phones[0].posted.at(-1)) === JSON.stringify({ type: 'move', name: 'ready', args: [] }); })());

for (const id of G.players) game.moves.ready.move({ G, ctx, playerID: id });
feed();
ok('the TV shows the clock, serial and every module', /<span class="serial">/.test(tv.els.serial.innerHTML) && (tv.els.modgrid.innerHTML.match(/class="mod/g) || []).length === G.modules.length);
ok('the TV shows who holds which page', /Who has which manual page/.test(tv.els.dir.innerHTML) && /Ann|Cy|Di/.test(tv.els.dir.innerHTML));
ok('player names are escaped', tv.els.dir.innerHTML.includes('Bo&lt;b&gt;') && !tv.els.dir.innerHTML.includes('Bo<b>') && !tv.els.modgrid.innerHTML.includes('Bo<b>'));
ok('the TV never contains a module face', !/data-act/.test(tv.root.innerHTML));
G.players.forEach((id, i) => {
  const mine = G.modules.filter((m) => m.operator === id);
  const html = phones[i].els.pmods.innerHTML;
  ok(`phone ${id} draws its ${mine.length} module(s) and nobody else's`, (html.match(/class="card"/g) || []).length === mine.length && mine.every((m) => html.includes(`module ${m.id + 1}`)));
});

// Click on every kind of control and make sure the right move is posted
const seen = {};
for (const mod of G.modules) {
  const i = G.players.indexOf(mod.operator);
  const p = phones[i];
  const buttons = [...p.els.pmods.innerHTML.matchAll(/<button[^>]*data-act="(\w+)" data-m="(\d+)"([^>]*)>/g)].filter((m) => Number(m[2]) === mod.id);
  if (!buttons.length) { ok(`module ${mod.id} (${mod.type}) has controls`, false); continue; }
  const [, act, m, rest] = buttons[0];
  const dataset = { act, m }; for (const k of ['n', 's', 'd']) { const mm = rest.match(new RegExp(`data-${k}="([^"]*)"`)); if (mm) dataset[k] = mm[1]; }
  p.click(dataset);
  const sent = p.posted.at(-1);
  seen[mod.type] = true;
  ok(`a ${mod.type} control posts a well-formed act move`, sent.name === 'act' && sent.args[0] === mod.id && typeof sent.args[1] === 'string' && sent.args.every((a) => a !== undefined && a !== null));
}

// Play through some strikes and the end
const strikeMod = G.modules[0];
game.moves.act.move({ G, ctx, playerID: strikeMod.operator, random }, 0, strikeMod.type === 'wires' ? 'cut' : strikeMod.type === 'password' ? 'submit' : 'press', strikeMod.type === 'signals' ? (['red','blue','green','yellow'].find((c) => c !== strikeMod.answer?.[0])) : strikeMod.type === 'wires' ? strikeMod.colors.findIndex((_, k) => k !== strikeMod.answer) : strikeMod.type === 'symbols' ? strikeMod.shown.indexOf(strikeMod.order[1]) : (memoryAnswer(G.manual.memory, 1, strikeMod.display, strikeMod.labels, []) + 1) % 4);
feed();
ok('a strike shows on the TV and in its feed', G.strikes === 1 && /strike on/.test(tv.els.strikes.innerHTML) && /ev strike/.test(tv.els.feed.innerHTML));
G.endsAt = Date.now() - 1; game.moves.timeUp.move({ G, ctx, playerID: '0' });
feed();
ok('the TV announces the explosion', /OUT OF TIME/.test(tv.els.banner.innerHTML));
ok('each phone offers Play again', phones.every((p) => /Play again/.test(p.els.banner.innerHTML)));
phones[2].click({ do: 'newGame' });
ok('Play again posts newGame', phones[2].posted.at(-1).name === 'newGame');
game.moves.newGame.move({ G, ctx, playerID: '2', random });
feed();
ok('the next game redraws everything for the same players', /Ready/.test(tv.els.banner.innerHTML) && phones.every((p) => /I’m ready!/.test(p.els.banner.innerHTML)) && /Game 2/.test(tv.els.meta.textContent));
console.log('types exercised:', Object.keys(seen).join(','));
console.log(fails ? `\n${fails} smoke check(s) FAILED` : '\nSmoke test passed.');
process.exit(fails ? 1 : 0);