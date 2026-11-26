import {
  makeRng, generateBomb, operatorView, renderPage, memoryAnswer, newMemoryStage,
  bombSize, timeFor, TYPES, TYPE_INFO, SIGNAL_COLORS,
} from './generate.js';

const INVALID_MOVE = 'INVALID_MOVE';

export const config = {
  maxStrikes: 3,
  penaltyMs: 20000, // every strike takes this much off the clock
  maxLevel: 5, // each win makes the next bomb a little harder, up to here
};

const seated = (G, id) => id != null && G.players.includes(id);

// Public events: the TV shows the latest few
function say(G, event) {
  G.seq += 1;
  const e = { n: G.seq, ...event };
  G.last = e;
  G.log.push(e);
  if (G.log.length > 8) G.log.shift();
}

// ---------------------------------------------------------------- a new bomb
function newBomb(G, r) {
  const bomb = generateBomb(G.players, G.level, r);
  G.bombLevel = G.level;
  G.serial = bomb.serial;
  G.manual = bomb.manual;
  G.holders = bomb.holders;
  G.modules = bomb.modules;
  G.strikes = 0;
  G.totalMs = timeFor(bomb.modules.length, G.level);
  G.endsAt = null;
  G.timeLeftAtEnd = null;
  G.reason = null;
  G.ready = {};
  G.log = [];
  G.last = null;
  G.phase = 'ready'; // everyone reads their manual, then confirms
}

function msLeft(G) {
  return G.phase === 'running' ? Math.max(0, G.endsAt - Date.now()) : G.timeLeftAtEnd;
}

function win(G) {
  G.timeLeftAtEnd = msLeft(G);
  G.phase = 'won';
  G.wins += 1;
  G.level = Math.min(config.maxLevel, G.level + 1);
  say(G, { type: 'won' });
}

function lose(G, reason) {
  G.timeLeftAtEnd = 0;
  G.phase = 'lost';
  G.reason = reason;
  G.losses += 1;
  say(G, { type: 'boom', reason });
}

function strike(G, mod, who, why) {
  G.strikes += 1;
  G.endsAt -= config.penaltyMs;
  say(G, { type: 'strike', who, module: mod.id, text: why });
  if (G.strikes >= config.maxStrikes) lose(G, 'strikes');
  else if (G.endsAt <= Date.now()) lose(G, 'time');
}

function solved(G, mod, who) {
  mod.solved = true;
  say(G, { type: 'solved', who, module: mod.id });
  if (G.modules.every((m) => m.solved)) win(G);
}

// ---------------------------------------------------------------- what each kind of module does
// A handler returns INVALID_MOVE, or { r: 'ok' | 'solved' | 'strike', why }
const HANDLERS = {
  wires(G, m, action, a) {
    if (action !== 'cut' || !Number.isInteger(a) || a < 0 || a >= m.colors.length || m.cut[a]) return INVALID_MOVE;
    if (a === m.answer) {
      m.cut[a] = true;
      return { r: 'solved' };
    }
    m.cut[a] = true;
    return { r: 'strike', why: `Wrong wire cut (${m.colors[a]})` };
  },

  symbols(G, m, action, a) {
    if (action !== 'press' || !Number.isInteger(a) || a < 0 || a > 3 || m.pressed[a]) return INVALID_MOVE;
    const next = m.pressed.filter(Boolean).length;
    if (m.shown[a] !== m.order[next]) return { r: 'strike', why: 'Wrong symbol pressed' };
    m.pressed[a] = true;
    return { r: next + 1 === m.order.length ? 'solved' : 'ok' };
  },

  memory(G, m, action, a, b, r) {
    if (action !== 'press' || !Number.isInteger(a) || a < 0 || a > 3) return INVALID_MOVE;
    const answer = memoryAnswer(G.manual.memory, m.stage, m.display, m.labels, m.history);
    if (a !== answer) return { r: 'strike', why: `Wrong button in stage ${m.stage}` };
    m.history.push({ pos: a, label: m.labels[a] });
    if (m.stage === m.stages) return { r: 'solved' };
    m.stage += 1;
    Object.assign(m, newMemoryStage(r));
    return { r: 'ok' };
  },

  password(G, m, action, a, b) {
    if (action === 'cycle') {
      if (!Number.isInteger(a) || a < 0 || a >= m.cols.length || (b !== 1 && b !== -1)) return INVALID_MOVE;
      const len = m.cols[a].length;
      m.pos[a] = (m.pos[a] + b + len) % len;
      return { r: 'ok' };
    }
    if (action === 'submit') {
      const word = m.cols.map((c, i) => c[m.pos[i]]).join('');
      return word === m.target ? { r: 'solved' } : { r: 'strike', why: 'Wrong password' };
    }
    return INVALID_MOVE;
  },

  signals(G, m, action, a) {
    if (action !== 'press' || !SIGNAL_COLORS.includes(a)) return INVALID_MOVE;
    if (a !== m.answer[m.progress]) {
      m.progress = 0; // a mistake starts the sequence again
      return { r: 'strike', why: 'Wrong colour pressed' };
    }
    m.progress += 1;
    return { r: m.progress === m.answer.length ? 'solved' : 'ok' };
  },
};

export const game = {
  name: 'defuse',
  minPlayers: 2,
  maxPlayers: 8,

  setup: ({ ctx, random }) => {
    const G = {
      players: Array.from({ length: ctx.numPlayers }, (_, i) => String(i)), // fixed for the whole match
      game: 1,
      level: 1,
      wins: 0,
      losses: 0,
      seq: 0,
    };
    newBomb(G, makeRng(random));
    return G;
  },

  turn: { activePlayers: { all: null } },

  moves: {
    // Everyone has read their manual: the clock starts when the last person is ready
    ready: {
      client: false,
      move: ({ G, playerID }) => {
        if (G.phase !== 'ready' || !seated(G, playerID) || G.ready[playerID]) return INVALID_MOVE;
        G.ready[playerID] = true;
        if (G.players.every((id) => G.ready[id])) {
          G.phase = 'running';
          G.endsAt = Date.now() + G.totalMs;
          say(G, { type: 'start' });
        }
      },
    },

    // Do something on one of your own modules
    act: {
      client: false,
      move: ({ G, playerID, random }, id, action, a, b) => {
        if (G.phase !== 'running' || !seated(G, playerID)) return INVALID_MOVE;
        if (!Number.isInteger(id) || id < 0 || id >= G.modules.length) return INVALID_MOVE;
        const mod = G.modules[id];
        if (mod.operator !== playerID || mod.solved) return INVALID_MOVE;
        if (Date.now() >= G.endsAt) {
          lose(G, 'time');
          return;
        }
        const out = HANDLERS[mod.type](G, mod, action, a, b, makeRng(random));
        if (out === INVALID_MOVE) return INVALID_MOVE;
        if (out.r === 'strike') strike(G, mod, playerID, out.why);
        else if (out.r === 'solved') solved(G, mod, playerID);
      },
    },

    // The clock has run out (the phones notice and ask; the server checks its own clock)
    timeUp: {
      client: false,
      move: ({ G, playerID }) => {
        if (G.phase !== 'running' || !seated(G, playerID) || Date.now() < G.endsAt) return INVALID_MOVE;
        lose(G, 'time');
      },
    },

    // Same players, a brand new bomb
    newGame: {
      client: false,
      move: ({ G, playerID, random }) => {
        if ((G.phase !== 'won' && G.phase !== 'lost') || !seated(G, playerID)) return INVALID_MOVE;
        G.game += 1;
        newBomb(G, makeRng(random));
      },
    },
  },

  // The TV and spectators only get the outside of the bomb. A phone also gets its own modules
  // and its own manual pages. Answers are never sent to anyone.
  playerView: ({ G, playerID }) => {
    const isPlayer = seated(G, playerID);
    const started = G.phase !== 'ready';
    return {
      phase: G.phase,
      game: G.game,
      level: G.bombLevel,
      nextLevel: G.level,
      wins: G.wins,
      losses: G.losses,
      players: G.players,
      role: isPlayer ? 'player' : 'spectator',
      strikes: G.strikes,
      maxStrikes: config.maxStrikes,
      penaltyMs: config.penaltyMs,
      timeLeft: G.phase === 'ready' ? G.totalMs : msLeft(G),
      totalMs: G.totalMs,
      serial: started ? G.serial : null,
      ready: G.ready,
      reason: G.reason,
      last: G.last,
      log: G.log,
      directory: TYPES.map((t) => ({ type: t, title: TYPE_INFO[t].name, icon: TYPE_INFO[t].icon, holders: G.holders[t] })),
      modules: G.modules.map((m) => ({ id: m.id, type: m.type, operator: m.operator, solved: m.solved })),
      pages: isPlayer
        ? TYPES.filter((t) => G.holders[t].includes(playerID)).map((t) => ({
            type: t, title: TYPE_INFO[t].name, icon: TYPE_INFO[t].icon, blocks: renderPage(t, G.manual),
          }))
        : [],
      mine:
        isPlayer && G.phase === 'running'
          ? G.modules.filter((m) => m.operator === playerID).map((m) => ({
              id: m.id, type: m.type, solved: m.solved, face: m.solved ? null : operatorView(m),
            }))
          : [],
    };
  },
};

export { bombSize };