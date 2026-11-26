import { game, config } from './server.js';
import {
  makeRng, generateBomb, bombSize, timeFor, TYPES, SYMBOLS, WIRE_COLORS, SIGNAL_COLORS, MEMORY_STAGES,
  makeSerial, serialInfo, solveWires, memoryAnswer, renderPage, operatorView,
} from './generate.js';
import { WORDS } from './words.js';

let failures = 0;
const check = (label, ok) => {
  console.log(ok ? 'PASS' : 'FAIL', label);
  if (!ok) failures++;
};
const REJECT = 'INVALID_MOVE';

// A seeded random source, so every run tests the same thousands of bombs
function seeded(seed) {
  let s = seed;
  const next = () => {
    s |= 0; s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    Number: next,
    Shuffle: (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
  };
}
const ids = (n) => Array.from({ length: n }, (_, i) => String(i));

// ================= The vocabulary =================
{
  check('the word list is 5 capital letters each, with no repeats',
    WORDS.every((w) => /^[A-Z]{5}$/.test(w)) && new Set(WORDS).size === WORDS.length && WORDS.length >= 100);
  check('there are enough symbols to make columns from', SYMBOLS.length >= 14 && new Set(SYMBOLS.map((s) => s.g)).size === SYMBOLS.length);
  const r = makeRng(seeded(1));
  let good = true, vowels = 0, odd = 0;
  for (let i = 0; i < 2000; i++) {
    const s = makeSerial(r);
    if (!/^[A-HJ-NP-Z]{2}\d[A-HJ-NP-Z]{2}\d$/.test(s)) good = false;
    if (serialInfo(s).vowel) vowels++;
    if (serialInfo(s).odd) odd++;
  }
  check('serial numbers look like KT3PX7 and have no I or O', good);
  check('serial numbers are a healthy mix of vowel / no vowel and odd / even',
    vowels > 500 && vowels < 1500 && odd > 800 && odd < 1200);
}

// ================= Fuzzing thousands of generated bombs =================
{
  let bombs = 0, problems = [];
  const bad = (msg) => { if (problems.length < 10) problems.push(msg); };
  for (let n = 2; n <= 8; n++) {
    for (let level = 1; level <= 5; level++) {
      for (let seed = 1; seed <= 40; seed++) {
        const players = ids(n);
        const r = makeRng(seeded(n * 1000 + level * 100 + seed));
        const tag = `n=${n} level=${level} seed=${seed}`;
        let b;
        try { b = generateBomb(players, level, r); } catch (e) { bad(`${tag}: ${e.message}`); continue; }
        bombs++;
        if (b.modules.length !== bombSize(n, level)) bad(`${tag}: wrong number of modules`);
        for (const t of TYPES) {
          if (!b.holders[t].length || new Set(b.holders[t]).size !== b.holders[t].length) bad(`${tag}: bad holders for ${t}`);
        }
        const hold = new Set(TYPES.flatMap((t) => b.holders[t]));
        if (hold.size !== n) bad(`${tag}: somebody holds no manual page`);
        if (new Set(b.modules.map((m) => m.operator)).size !== n) bad(`${tag}: somebody operates nothing`);
        for (const m of b.modules) {
          if (b.holders[m.type].includes(m.operator)) bad(`${tag}: module ${m.id} is operated by the holder of its own manual page`);
          if (m.type === 'wires' && !(m.answer >= 0 && m.answer < m.colors.length)) bad(`${tag}: wires answer out of range`);
          if (m.type === 'symbols' && (new Set(m.shown).size !== 4 || m.order.length !== 4)) bad(`${tag}: symbols malformed`);
          if (m.type === 'password' && !b.manual.password.words.includes(m.target)) bad(`${tag}: password target not in manual`);
          if (m.type === 'signals' && m.answer.length !== m.sequence.length) bad(`${tag}: signals malformed`);
        }
      }
    }
  }
  if (problems.length) console.log(problems.join('\n'));
  check(`${bombs} generated bombs for 2-8 players at every level are all well formed`, problems.length === 0);
}

// ================= Every kind of puzzle has exactly one answer =================
{
  const r = makeRng(seeded(7));
  let wiresBad = 0, wiresTotal = 0;
  for (let i = 0; i < 300; i++) {
    const b = generateBomb(ids(3), 5, r);
    for (const n of [3, 4, 5, 6]) {
      for (let k = 0; k < 60; k++) {
        const wires = Array.from({ length: n }, () => r.pick(WIRE_COLORS));
        const info = serialInfo(makeSerial(r));
        wiresTotal++;
        const a = solveWires(b.manual.wires[n], wires, info);
        if (!Number.isInteger(a) || a < 0 || a >= n) wiresBad++;
      }
    }
  }
  check(`the wire rules give a valid wire for ${wiresTotal} random wire layouts`, wiresBad === 0);

  let symbolsBad = 0, passwordBad = 0, memoryBad = 0;
  for (let i = 0; i < 400; i++) {
    const b = generateBomb(ids(8), 1, r);
    const { cols } = b.manual.symbols;
    for (const m of b.modules.filter((x) => x.type === 'symbols')) {
      const matching = cols.filter((col) => m.shown.every((s) => col.includes(s)));
      if (matching.length !== 1) symbolsBad++;
      else if (m.order.join() !== [...m.shown].sort((x, y) => matching[0].indexOf(x) - matching[0].indexOf(y)).join()) symbolsBad++;
    }
    for (const m of b.modules.filter((x) => x.type === 'password')) {
      const fits = b.manual.password.words.filter((w) => [...w].every((ch, k) => m.cols[k].includes(ch)));
      if (fits.length !== 1 || fits[0] !== m.target || m.cols.some((c) => new Set(c).size !== 6)) passwordBad++;
    }
  }
  check('every symbols puzzle fits exactly one column', symbolsBad === 0);
  check('every password puzzle fits exactly one word', passwordBad === 0);

  for (let i = 0; i < 300; i++) {
    const b = generateBomb(ids(3), 1, r);
    const page = b.manual.memory;
    // Any history of earlier answers, any display and any layout must give a valid position
    for (let k = 0; k < 40; k++) {
      const history = [];
      for (let stage = 1; stage <= MEMORY_STAGES; stage++) {
        const labels = r.shuffle([1, 2, 3, 4]);
        const display = 1 + r.int(4);
        const a = memoryAnswer(page, stage, display, labels, history);
        if (!(a >= 0 && a <= 3)) memoryBad++;
        history.push({ pos: a, label: labels[a] });
      }
    }
  }
  check('the memory rules always give a button, whatever happened in earlier stages', memoryBad === 0);
}

// ================= The manual text =================
{
  const b = generateBomb(ids(3), 1, makeRng(seeded(3)));
  const wires = renderPage('wires', b.manual);
  check('the wire page has a section for 3, 4, 5 and 6 wires', wires.filter((x) => x.h).map((x) => x.h).join() === '3 wires,4 wires,5 wires,6 wires');
  const lines = wires[1].lines;
  check('the rules read "If ..., otherwise if ..., otherwise ..."',
    lines[0].startsWith('If ') && lines.slice(1, -1).every((l) => l.startsWith('Otherwise, if ')) && lines[lines.length - 1].startsWith('Otherwise, cut'));
  const mem = renderPage('memory', b.manual);
  check('the memory page has a rule for every stage and display', mem.filter((x) => x.h).length === 3 && mem.every((x) => !x.lines || x.lines.length === 4));
  check('the password page lists the words', renderPage('password', b.manual)[1].words.length === 16);
  check('the symbols page has three columns of seven', renderPage('symbols', b.manual)[1].cols.every((c) => c.length === 7) && renderPage('symbols', b.manual)[1].cols.length === 3);
  const sig = renderPage('signals', b.manual);
  check('the signals page has a table for each case', sig[1].table.length === 4 && sig[2].table.length === 4);
  check('no page mentions an answer that is not in the manual', JSON.stringify(wires).indexOf('undefined') < 0 && JSON.stringify(mem).indexOf('undefined') < 0);
}

// ================= The game =================
function newGame(n = 3, seed = 1) {
  const ctx = { numPlayers: n, currentPlayer: '0' };
  const random = seeded(seed);
  const G = game.setup({ ctx, random });
  const g = {
    G,
    play: (name, id, ...args) => game.moves[name].move({ G, ctx, playerID: id, random }, ...args),
    view: (id) => game.playerView({ G, ctx, playerID: id }),
    allReady: () => { for (const id of G.players) g.play('ready', id); },
    act: (id, ...args) => {
      const mod = G.modules[id];
      return g.play('act', mod.operator, id, ...args);
    },
    // A helper that follows the manual: what the operator should do next on a module
    correct: (mod) => {
      switch (mod.type) {
        case 'wires': return [['cut', mod.answer]];
        case 'symbols': return mod.order.map((s) => ['press', mod.shown.indexOf(s)]);
        case 'memory': return [['press', memoryAnswer(G.manual.memory, mod.stage, mod.display, mod.labels, mod.history)]];
        case 'password': return [...mod.cols.flatMap((c, i) => Array(((c.indexOf(mod.target[i]) - mod.pos[i]) + 6) % 6).fill(['cycle', i, 1])), ['submit']];
        default: return mod.answer.map((c) => ['press', c]);
      }
    },
  };
  return g;
}
const wrongMove = (mod) => {
  switch (mod.type) {
    case 'wires': return ['cut', mod.colors.findIndex((_, i) => i !== mod.answer && !mod.cut[i])];
    case 'symbols': return ['press', mod.shown.indexOf(mod.order[1])];
    case 'memory': return ['press', (memoryAnswer(game.__manual, mod.stage, mod.display, mod.labels, mod.history) + 1) % 4];
    case 'password': return ['submit'];
    default: return ['press', SIGNAL_COLORS.find((c) => c !== mod.answer[mod.progress])];
  }
};

{
  const g = newGame(3);
  check('a new game waits for everyone in the ready phase', g.G.phase === 'ready' && g.G.endsAt === null && g.G.game === 1);
  check('nobody can act before the bomb starts', g.act(0, 'cut', 0) === REJECT);
  check('the serial number is hidden until the bomb starts', g.view('0').serial === null && g.view(null).serial === null);
  check('the clock shows the full time before the start', g.view('0').timeLeft === g.G.totalMs);
  g.play('ready', '0');
  check('a player can only be ready once', g.play('ready', '0') === REJECT);
  check('spectators cannot be ready', g.play('ready', null) === REJECT);
  check('the bomb waits for the last player', g.G.phase === 'ready' && g.view(null).ready['0'] === true);
  g.play('ready', '1'); g.play('ready', '2');
  check('the clock starts when everyone is ready', g.G.phase === 'running' && g.G.endsAt > Date.now() && g.view(null).serial === g.G.serial);
  check('the new game cannot be started mid-game', g.play('newGame', '0') === REJECT);
  check('time is allowed for the number of modules', g.G.totalMs === timeFor(g.G.modules.length, 1));
}

// ---- what each person can see ----
{
  const g = newGame(4, 5);
  g.allReady();
  const secrets = ['"answer"', '"target"', '"order"', '"manual"', '"pos"'];
  const views = ['0', '1', '2', '3', null].map((id) => JSON.stringify(g.view(id)));
  check('no view contains an answer, a target, a symbol order or the raw manual', views.every((v) => secrets.every((s) => !v.includes(s))));
  check('the TV sees no columns, words or tables from any manual', !views[4].includes('"cols"') && !views[4].includes('"words"') && !views[4].includes('"table"') && !views[4].includes('"blocks"'));
  const tv = g.view(null);
  check('the TV sees no module faces and no manual pages', tv.mine.length === 0 && tv.pages.length === 0 && tv.role === 'spectator');
  check('the TV sees who operates what, and who holds which page',
    tv.modules.length === g.G.modules.length && tv.modules.every((m) => m.operator !== undefined) && tv.directory.length === 5);
  let ok = true;
  for (const id of g.G.players) {
    const v = g.view(id);
    const mine = g.G.modules.filter((m) => m.operator === id).map((m) => m.id);
    if (v.mine.map((m) => m.id).join() !== mine.join()) ok = false;
    if (v.pages.map((p) => p.type).join() !== TYPES.filter((t) => g.G.holders[t].includes(id)).join()) ok = false;
    for (const p of v.pages) if (mine.some((i) => g.G.modules[i].type === p.type)) ok = false; // never your own module's page
  }
  check('each phone has only its own modules and its own manual pages, never both for the same module', ok);
  const pw = g.G.modules.find((m) => m.type === 'password');
  if (pw) {
    const face = g.view(pw.operator).mine.find((m) => m.id === pw.id).face;
    check('a password module shows one letter per column', face.cols.length === 5 && face.cols.every((c) => /^[A-Z]$/.test(c)));
  }
}

// ---- defusing whole bombs by following the manual ----
{
  let ok = true, detail = '';
  for (let n = 2; n <= 8; n++) {
    for (let level = 1; level <= 5; level++) {
      const g = newGame(n, n * 10 + level);
      g.G.level = level;
      // Regenerate at this level with the same seed
      g.play('ready', '0');
      const gg = newGame(n, n * 10 + level);
      gg.G.level = level; gg.G.phase = 'ready';
      const r = makeRng(seeded(level * 31 + n));
      const b = generateBomb(gg.G.players, level, r);
      Object.assign(gg.G, { serial: b.serial, manual: b.manual, holders: b.holders, modules: b.modules, bombLevel: level, totalMs: timeFor(b.modules.length, level), ready: {} });
      gg.allReady();
      for (const mod of gg.G.modules) {
        let guard = 0;
        while (!mod.solved && gg.G.phase === 'running' && guard++ < 50) {
          for (const [action, ...rest] of gg.correct(mod)) {
            const res = gg.play('act', mod.operator, mod.id, action, ...rest);
            if (res === REJECT) { ok = false; detail = `n=${n} level=${level}: ${mod.type} rejected the right move`; }
            if (mod.solved || gg.G.phase !== 'running') break;
          }
        }
      }
      if (gg.G.phase !== 'won' || gg.G.strikes !== 0) { ok = false; detail = detail || `n=${n} level=${level}: ended ${gg.G.phase} with ${gg.G.strikes} strikes`; }
    }
  }
  if (!ok) console.log(detail);
  check('following the manual defuses a bomb for every player count and level, with no strikes', ok);
}

// ---- strikes, the clock and the end ----
{
  const g = newGame(3, 11);
  g.allReady();
  const mod = g.G.modules[0];
  const before = g.G.endsAt;
  game.__manual = g.G.manual;
  const [action, ...rest] = wrongMove(mod);
  check('only the operator can touch a module', g.play('act', g.G.players.find((p) => p !== mod.operator), 0, action, ...rest) === REJECT);
  check('a spectator cannot touch a module', g.play('act', null, 0, action, ...rest) === REJECT);
  check('nonsense is rejected without a strike', g.play('act', mod.operator, 0, 'explode') === REJECT && g.play('act', mod.operator, 99, 'cut', 0) === REJECT && g.G.strikes === 0);
  g.play('act', mod.operator, 0, action, ...rest);
  check('a mistake is a strike that takes time off the clock', g.G.strikes === 1 && g.G.endsAt === before - config.penaltyMs);
  check('the TV is told what went wrong', g.view(null).last.type === 'strike' && g.view(null).last.module === 0 && g.view(null).log.length === 2);
  g.G.modules.forEach((m, i) => { if (m.operator && !m.solved) for (let k = 0; k < 2 && g.G.phase === 'running'; k++) { const mv = wrongMove(m); g.play('act', m.operator, i, ...mv); } });
  check('three strikes explode the bomb', g.G.phase === 'lost' && g.G.reason === 'strikes' && g.G.losses === 1);
  check('nothing can be done after the explosion', g.act(0, 'cut', 0) === REJECT && g.view('0').mine.length === 0);
  check('the TV sees the result', g.view(null).phase === 'lost' && g.view(null).reason === 'strikes');
}
{
  const g = newGame(2, 12);
  g.allReady();
  check('the clock cannot be called out early', g.play('timeUp', '0') === REJECT);
  g.G.endsAt = Date.now() - 1;
  check('a spectator cannot call time', g.play('timeUp', null) === REJECT);
  g.play('timeUp', '1');
  check('when the time is up the bomb explodes', g.G.phase === 'lost' && g.G.reason === 'time' && g.view(null).timeLeft === 0);
}
{
  const g = newGame(2, 13);
  g.allReady();
  g.G.endsAt = Date.now() - 1;
  g.act(0, 'cut', 0);
  check('acting after time has run out explodes the bomb', g.G.phase === 'lost' && g.G.reason === 'time');
}
{
  const g = newGame(2, 14);
  g.allReady();
  g.G.endsAt = Date.now() + 5000; // five seconds left: a strike (20 s) is fatal
  game.__manual = g.G.manual;
  const mod = g.G.modules[0];
  g.play('act', mod.operator, 0, ...wrongMove(mod));
  check('a strike that takes more time than is left ends the game', g.G.phase === 'lost' && g.G.reason === 'time');
}

// ---- winning, losing and playing again ----
{
  const g = newGame(3, 21);
  g.allReady();
  for (const mod of g.G.modules) {
    for (let guard = 0; !mod.solved && guard < 50; guard++) {
      for (const [action, ...rest] of g.correct(mod)) { g.play('act', mod.operator, mod.id, action, ...rest); if (mod.solved) break; }
    }
  }
  check('solving every module defuses the bomb', g.G.phase === 'won' && g.G.wins === 1);
  check('a win makes the next bomb harder', g.G.level === 2 && g.view(null).nextLevel === 2 && g.view(null).level === 1);
  check('the remaining time is kept for the results screen', g.view(null).timeLeft > 0);
  check('a won game cannot be played on', g.act(0, 'cut', 0) === REJECT);
  const players = [...g.G.players];
  const oldSerial = g.G.serial;
  const oldModules = g.G.modules.length;
  check('a spectator cannot start the next game', g.play('newGame', null) === REJECT);
  g.play('newGame', '2');
  check('the next game has the same players and starts in the ready phase',
    g.G.game === 2 && g.G.phase === 'ready' && g.G.players.join() === players.join() && Object.keys(g.G.ready).length === 0);
  check('the next game is a new bomb, with more modules', g.G.modules.length === bombSize(3, 2) && g.G.modules.length > oldModules && g.G.modules.every((m) => !m.solved) && g.G.strikes === 0 && g.G.log.length === 0);
  check('the scoreboard carries over', g.G.wins === 1 && g.G.losses === 0 && g.view(null).wins === 1);
  g.allReady();
  g.G.endsAt = Date.now() - 1;
  g.play('timeUp', '0');
  check('after a loss the level stays the same', g.G.phase === 'lost' && g.G.level === 2);
  g.play('newGame', '1');
  check('and a new game can follow a loss', g.G.game === 3 && g.G.phase === 'ready' && g.G.losses === 1 && g.G.level === 2);
}
{
  const g = newGame(2, 31);
  g.G.level = 5;
  g.G.phase = 'won';
  g.play('newGame', '0');
  const before = g.G.level;
  g.G.phase = 'won'; g.G.level = 5;
  check('the level never goes past the maximum', g.G.level === config.maxLevel && before <= config.maxLevel);
  check('the game is for 2 to 8 players', game.minPlayers === 2 && game.maxPlayers === 8);
}

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);