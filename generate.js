// Procedural generation: everything about a bomb is made fresh for every game.
// All the randomness goes through makeRng(), so tests can run thousands of bombs from seeds.
import { WORDS } from './words.js';

// ---------------------------------------------------------------- randomness
export function makeRng(random) {
  const int = (n) => Math.min(n - 1, Math.floor(random.Number() * n));
  return {
    int,
    pick: (arr) => arr[int(arr.length)],
    chance: (p) => random.Number() < p,
    shuffle: (arr) => random.Shuffle([...arr]),
    sample: (arr, k) => random.Shuffle([...arr]).slice(0, k),
  };
}

// ---------------------------------------------------------------- vocabulary
export const TYPES = ['wires', 'symbols', 'memory', 'password', 'signals'];
export const TYPE_INFO = {
  wires: { name: 'Wires', icon: '✂️' },
  symbols: { name: 'Symbols', icon: '🔣' },
  memory: { name: 'Memory', icon: '🧠' },
  password: { name: 'Password', icon: '🔐' },
  signals: { name: 'Signals', icon: '🚦' },
};
export const WIRE_COLORS = ['red', 'blue', 'yellow', 'white', 'black'];
export const SIGNAL_COLORS = ['red', 'blue', 'green', 'yellow'];
export const SYMBOLS = [
  ['apple', '🍎'], ['car', '🚗'], ['moon', '🌙'], ['star', '⭐'], ['balloon', '🎈'], ['key', '🔑'], ['fish', '🐟'],
  ['music', '🎵'], ['bell', '🔔'], ['mushroom', '🍄'], ['anchor', '⚓'], ['hat', '🎩'], ['pizza', '🍕'], ['turtle', '🐢'],
  ['bike', '🚲'], ['cactus', '🌵'], ['banana', '🍌'], ['butterfly', '🦋'], ['house', '🏠'], ['dice', '🎲'],
].map(([id, g]) => ({ id, g, name: id }));
const SYM = Object.fromEntries(SYMBOLS.map((s) => [s.id, s]));
const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// ---------------------------------------------------------------- the serial number (shown on the TV)
const SERIAL_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O: they look like 1 and 0
export function makeSerial(r) {
  let s = '';
  for (const kind of 'LLDLLD') s += kind === 'L' ? SERIAL_LETTERS[r.int(SERIAL_LETTERS.length)] : String(r.int(10));
  return s;
}
export const serialInfo = (s) => ({ odd: Number(s[s.length - 1]) % 2 === 1, vowel: /[AEIOU]/.test(s) });

// ================================================================ WIRES
// The manual is an ordered list of rules for each wire count: the first rule that applies wins.
function positional(r, n) {
  const k = r.pick(['first', 'last', 'nth']);
  return k === 'nth' ? { k, n: 2 + r.int(n - 2) } : { k };
}
function makeWireRule(r, n) {
  const c = r.pick(WIRE_COLORS);
  const d = r.pick(WIRE_COLORS.filter((x) => x !== c));
  switch (r.pick(['none', 'one', 'many', 'last', 'first', 'odd', 'even', 'vowel', 'more'])) {
    case 'none': return { cond: { k: 'none', c }, act: positional(r, n) };
    // Colour-specific actions are only offered under conditions that guarantee that colour is there
    case 'one': return { cond: { k: 'one', c }, act: r.pick([{ k: 'only', c }, positional(r, n)]) };
    case 'many': return { cond: { k: 'many', c }, act: r.pick([{ k: 'lastOf', c }, { k: 'firstOf', c }, positional(r, n)]) };
    case 'last': return { cond: { k: 'last', c }, act: positional(r, n) };
    case 'first': return { cond: { k: 'first', c }, act: positional(r, n) };
    case 'odd': return { cond: { k: 'odd' }, act: positional(r, n) };
    case 'even': return { cond: { k: 'even' }, act: positional(r, n) };
    case 'vowel': return { cond: { k: 'vowel' }, act: positional(r, n) };
    default: return { cond: { k: 'more', c, d }, act: positional(r, n) };
  }
}
const count = (wires, c) => wires.filter((w) => w === c).length;
export function condTest(c, wires, info) {
  switch (c.k) {
    case 'none': return count(wires, c.c) === 0;
    case 'one': return count(wires, c.c) === 1;
    case 'many': return count(wires, c.c) > 1;
    case 'last': return wires[wires.length - 1] === c.c;
    case 'first': return wires[0] === c.c;
    case 'odd': return info.odd;
    case 'even': return !info.odd;
    case 'vowel': return info.vowel;
    default: return count(wires, c.c) > count(wires, c.d);
  }
}
export function actIndex(a, wires) {
  switch (a.k) {
    case 'first': return 0;
    case 'last': return wires.length - 1;
    case 'nth': return a.n - 1;
    case 'only': case 'firstOf': return wires.indexOf(a.c);
    default: return wires.lastIndexOf(a.c); // lastOf
  }
}
export function solveWires(page, wires, info) {
  for (const rule of page.rules) if (condTest(rule.cond, wires, info)) return actIndex(rule.act, wires);
  return actIndex(page.otherwise, wires);
}
const condText = (c) => ({
  none: `there are no ${c.c} wires`,
  one: `there is exactly one ${c.c} wire`,
  many: `there is more than one ${c.c} wire`,
  last: `the last wire is ${c.c}`,
  first: `the first wire is ${c.c}`,
  odd: 'the last character of the serial number is an odd digit',
  even: 'the last character of the serial number is an even digit',
  vowel: 'the serial number contains a vowel (A, E, I, O or U)',
  more: `there are more ${c.c} wires than ${c.d} wires`,
}[c.k]);
const actText = (a) => ({
  first: 'cut the first wire',
  last: 'cut the last wire',
  nth: `cut the ${ORD[(a.n || 1) - 1]} wire`,
  only: `cut the ${a.c} wire`,
  firstOf: `cut the first ${a.c} wire`,
  lastOf: `cut the last ${a.c} wire`,
}[a.k]);
function makeWiresPage(r, n) {
  const rules = [];
  const seen = new Set();
  const want = n === 3 ? 3 : 4;
  for (let tries = 0; rules.length < want && tries < 100; tries++) {
    const rule = makeWireRule(r, n);
    const key = condText(rule.cond);
    if (!seen.has(key)) { seen.add(key); rules.push(rule); }
  }
  return { rules, otherwise: positional(r, n) };
}
function wireLines(page) {
  const lines = page.rules.map((rule, i) => `${i === 0 ? 'If' : 'Otherwise, if'} ${condText(rule.cond)}, ${actText(rule.act)}.`);
  lines.push(`Otherwise, ${actText(page.otherwise)}.`);
  return lines;
}
function makeWiresPuzzle(r, manual, info, level) {
  const n = 3 + r.int(level >= 2 ? 4 : 3); // 3-5 wires at first, up to 6 later
  const colors = Array.from({ length: n }, () => r.pick(WIRE_COLORS));
  return { type: 'wires', colors, cut: Array(n).fill(false), answer: solveWires(manual.wires[n], colors, info) };
}

// ================================================================ SYMBOLS
function makeSymbolsPage(r) {
  return { cols: Array.from({ length: 3 }, () => r.sample(SYMBOLS.map((s) => s.id), 7)) };
}
function makeSymbolsPuzzle(r, manual) {
  const cols = manual.symbols.cols;
  for (let tries = 0; tries < 500; tries++) {
    const c = r.int(cols.length);
    const chosen = r.sample(cols[c], 4);
    // Only one column may contain all four, or the order would be ambiguous
    if (cols.filter((col) => chosen.every((s) => col.includes(s))).length !== 1) continue;
    const order = [...chosen].sort((a, b) => cols[c].indexOf(a) - cols[c].indexOf(b));
    return { type: 'symbols', shown: r.shuffle(chosen), order, pressed: [false, false, false, false] };
  }
  throw new Error('could not make a symbols puzzle');
}

// ================================================================ MEMORY
export const MEMORY_STAGES = 3;
function makeMemoryPage(r) {
  const stages = [];
  for (let s = 1; s <= MEMORY_STAGES; s++) {
    const row = {};
    for (let d = 1; d <= 4; d++) {
      const options = [{ k: 'pos', p: 1 + r.int(4) }, { k: 'label', l: 1 + r.int(4) }];
      if (s > 1) {
        const j = 1 + r.int(s - 1); // earlier stages only
        options.push({ k: 'samePos', j }, { k: 'sameLabel', j });
      }
      row[d] = r.pick(options);
    }
    stages.push(row);
  }
  return { stages };
}
const memText = (a) => ({
  pos: `press the button in the ${ORD[(a.p || 1) - 1]} position`,
  label: `press the button labelled ${a.l}`,
  samePos: `press the button in the same position as the one you pressed in stage ${a.j}`,
  sameLabel: `press the button with the same label as the one you pressed in stage ${a.j}`,
}[a.k]);
// Returns the position (0-3) to press
export function memoryAnswer(page, stage, display, labels, history) {
  const a = page.stages[stage - 1][display];
  switch (a.k) {
    case 'pos': return a.p - 1;
    case 'label': return labels.indexOf(a.l);
    case 'samePos': return history[a.j - 1].pos;
    default: return labels.indexOf(history[a.j - 1].label); // sameLabel
  }
}
export function newMemoryStage(r) {
  return { display: 1 + r.int(4), labels: r.shuffle([1, 2, 3, 4]) };
}
function makeMemoryPuzzle(r) {
  return { type: 'memory', stage: 1, stages: MEMORY_STAGES, history: [], ...newMemoryStage(r) };
}

// ================================================================ PASSWORD
function makePasswordPage(r) {
  return { words: r.sample(WORDS, 16).sort() };
}
function makePasswordPuzzle(r, manual) {
  const words = manual.password.words;
  for (let tries = 0; tries < 500; tries++) {
    const target = r.pick(words);
    const cols = [0, 1, 2, 3, 4].map((i) => {
      const letters = new Set([target[i]]);
      while (letters.size < 6) letters.add(ALPHA[r.int(26)]);
      return r.shuffle([...letters]);
    });
    // Exactly one word in the manual may fit all five columns
    if (words.filter((w) => [...w].every((ch, i) => cols[i].includes(ch))).length !== 1) continue;
    return { type: 'password', cols, pos: cols.map(() => r.int(6)), target };
  }
  throw new Error('could not make a password puzzle');
}

// ================================================================ SIGNALS
function makeSignalsPage(r) {
  const table = () => {
    const to = r.shuffle(SIGNAL_COLORS);
    return Object.fromEntries(SIGNAL_COLORS.map((c, i) => [c, to[i]]));
  };
  const vowel = table();
  let none = table();
  while (SIGNAL_COLORS.every((c) => vowel[c] === none[c])) none = table();
  return { vowel, none };
}
export function signalsAnswer(page, sequence, info) {
  const t = info.vowel ? page.vowel : page.none;
  return sequence.map((c) => t[c]);
}
function makeSignalsPuzzle(r, manual, info, level) {
  const length = 3 + Math.min(level - 1, 2); // 3 flashes, up to 5
  const sequence = Array.from({ length }, () => r.pick(SIGNAL_COLORS));
  return { type: 'signals', sequence, answer: signalsAnswer(manual.signals, sequence, info), progress: 0 };
}

// ================================================================ the whole bomb
function makePuzzle(type, manual, info, level, r) {
  switch (type) {
    case 'wires': return makeWiresPuzzle(r, manual, info, level);
    case 'symbols': return makeSymbolsPuzzle(r, manual);
    case 'memory': return makeMemoryPuzzle(r);
    case 'password': return makePasswordPuzzle(r, manual);
    default: return makeSignalsPuzzle(r, manual, info, level);
  }
}

export const bombSize = (players, level) => Math.min(3 * players, 12, players + level);
export const timeFor = (modules, level) => 60000 + modules * Math.max(50000, 80000 - 6000 * (level - 1));

export function generateBomb(players, level, r) {
  const n = players.length;
  const serial = makeSerial(r);
  const info = serialInfo(serial);
  const manual = {
    wires: Object.fromEntries([3, 4, 5, 6].map((w) => [w, makeWiresPage(r, w)])),
    symbols: makeSymbolsPage(r),
    memory: makeMemoryPage(r),
    password: makePasswordPage(r),
    signals: makeSignalsPage(r),
  };

  // Who holds which manual page. Every player holds at least one page, and with six or
  // more players every page is held by two people.
  const order = r.shuffle(players);
  const per = n <= 5 ? 1 : 2;
  const holders = {};
  TYPES.forEach((t, k) => {
    holders[t] = Array.from({ length: per }, (_, j) => order[(k * per + j) % n]);
  });

  // Each module goes to whoever has the least to do, and never to someone who holds its manual page
  const rotation = r.shuffle(TYPES);
  let next = 0;
  const load = Object.fromEntries(players.map((p) => [p, 0]));
  const modules = [];
  for (let i = 0; i < bombSize(n, level); i++) {
    const least = Math.min(...players.map((p) => load[p]));
    const operator = r.pick(players.filter((p) => load[p] === least));
    let type = null;
    for (let k = 0; k < rotation.length && !type; k++) {
      const t = rotation[(next + k) % rotation.length];
      if (!holders[t].includes(operator)) {
        type = t;
        next = (next + k + 1) % rotation.length;
      }
    }
    load[operator] += 1;
    modules.push({ id: i, operator, solved: false, ...makePuzzle(type, manual, info, level, r) });
  }
  return { serial, manual, holders, modules };
}

// ---------------------------------------------------------------- what each person is shown
// The operator's panel: only what is on the face of the module, never the answer
export function operatorView(m) {
  switch (m.type) {
    case 'wires': return { colors: m.colors, cut: m.cut };
    case 'symbols': return { shown: m.shown.map((id) => SYM[id]), pressed: m.pressed };
    case 'memory': return { stage: m.stage, stages: m.stages, display: m.display, labels: m.labels, history: m.history };
    case 'password': return { cols: m.cols.map((c, i) => c[m.pos[i]]) };
    default: return { sequence: m.sequence, progress: m.progress };
  }
}

// A manual page, as blocks the screens know how to draw
export function renderPage(type, manual) {
  switch (type) {
    case 'wires':
      return [
        { note: 'Count the wires on the module, then read the rules for that many wires from top to bottom. Use the first rule that is true. The serial number is shown on the TV.' },
        ...[3, 4, 5, 6].map((n) => ({ h: `${n} wires`, lines: wireLines(manual.wires[n]) })),
      ];
    case 'symbols':
      return [
        { note: 'Find the one column that contains all four symbols on the module. Press the symbols in the order they appear in that column, from top to bottom.' },
        { h: 'Columns', cols: manual.symbols.cols.map((col) => col.map((id) => SYM[id])) },
      ];
    case 'memory':
      return [
        { note: 'The module has several stages. Find the rule for the stage number and the number on the display. Positions are counted from the left.' },
        ...manual.memory.stages.map((row, i) => ({
          h: `Stage ${i + 1}`,
          lines: [1, 2, 3, 4].map((d) => `Display shows ${d}: ${memText(row[d])}.`),
        })),
      ];
    case 'password':
      return [
        { note: 'Each column on the module shows one letter, and the arrows cycle through six letters. Read out every letter of every column. Exactly one word below fits: each of its letters must be among that column’s six letters.' },
        { h: 'Possible passwords', words: manual.password.words },
      ];
    default:
      return [
        { note: 'The module shows a list of flashing colours. Press the colour each one turns into, in the same order. Which table to use depends on the serial number on the TV.' },
        { h: 'Serial number contains a vowel', table: SIGNAL_COLORS.map((c) => [c, manual.signals.vowel[c]]) },
        { h: 'Serial number has no vowel', table: SIGNAL_COLORS.map((c) => [c, manual.signals.none[c]]) },
      ];
  }
}