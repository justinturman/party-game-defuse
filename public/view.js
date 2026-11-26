(function () {
  const root = document.getElementById('root');

  // Anything players typed (their names) is escaped before it goes into the page
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const send = (name, ...args) => parent.postMessage({ type: 'move', name, args }, '*');
  const nm = (names, id) => esc(names[id] || `Player ${Number(id) + 1}`);
  const $ = (id) => document.getElementById(id);
  const fmt = (ms) => {
    const s = Math.ceil(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };

  let last = null; // the most recent message from the platform
  let layoutKey = null; // which screen layout is currently built
  let deadline = null; // local time at which the bomb goes off
  let tab = 'modules'; // a phone's current tab
  let nudgeAt = 0;
  let prevStrikes = 0;
  let manualSig = '';

  const isTV = (msg) => msg.view !== 'player' || msg.state.G.role === 'spectator';
  const info = (S, type) => S.directory.find((d) => d.type === type) || { title: type, icon: '❓' };

  // Builds a screen once. Updates only change the parts inside it.
  function layout(key, html) {
    if (key === layoutKey) return;
    layoutKey = key;
    prevStrikes = 0;
    manualSig = '';
    root.innerHTML = html;
  }

  // ---------------- the clock ----------------
  function remaining() {
    return deadline === null ? null : Math.max(0, deadline - Date.now());
  }
  function tick() {
    if (!last) return;
    const S = last.state.G;
    const el = $('timer') || $('clock');
    if (el) {
      let text;
      let ms;
      if (S.phase === 'running') { ms = remaining(); text = fmt(ms); }
      else { ms = S.timeLeft; text = fmt(ms); }
      el.textContent = text;
      el.classList.toggle('low', S.phase === 'running' && ms < 30000);
    }
    // The phones notice the clock running out and ask the server to confirm it
    if (!isTV(last) && S.phase === 'running' && remaining() === 0 && Date.now() >= nudgeAt) {
      nudgeAt = Date.now() + 1500 + 500 * Number(last.playerID);
      send('timeUp');
    }
  }
  setInterval(tick, 250);

  const strikeBoxes = (S) =>
    Array.from({ length: S.maxStrikes }, (_, i) => `<div class="strike${i < S.strikes ? ' on' : ''}">✖</div>`).join('');

  function eventText(S, names, e) {
    const mod = e.module !== undefined ? S.modules[e.module] : null;
    const label = mod ? `${info(S, mod.type).icon} ${info(S, mod.type).title} (module ${mod.id + 1})` : '';
    switch (e.type) {
      case 'start': return '⏱️ The clock is running!';
      case 'strike': return `❌ ${nm(names, e.who)}: ${esc(e.text)} on ${label}`;
      case 'solved': return `✅ ${nm(names, e.who)} defused ${label}`;
      case 'won': return '🎉 Bomb defused!';
      case 'boom': return e.reason === 'time' ? '💥 Out of time!' : '💥 Too many mistakes!';
      default: return '';
    }
  }

  // ---------------- the TV ----------------
  function tvScreen(S, names) {
    layout(`tv:${S.game}`, `
      <div class="tvhead">
        <div id="timer" class="timer"></div>
        <div class="side"><div id="strikes" class="strikes"></div><div id="serial"></div><div id="meta" class="meta"></div></div>
      </div>
      <div id="banner" class="banner"></div>
      <div id="modgrid" class="modgrid"></div>
      <div class="cols2"><div id="dir" class="dir"></div><div id="feed" class="feed"></div></div>`);

    $('strikes').innerHTML = strikeBoxes(S);
    $('serial').innerHTML = S.serial ? `<span class="serial">${esc(S.serial)}</span><div class="meta">serial number</div>` : '<div class="meta">The serial number appears when the clock starts</div>';
    $('meta').textContent = `Game ${S.game} · Level ${S.level} · ${S.wins} defused, ${S.losses} exploded`;

    const banner = $('banner');
    banner.className = 'banner';
    if (S.phase === 'ready') {
      const waiting = S.players.filter((id) => !S.ready[id]);
      banner.innerHTML = `Everyone: read your manual pages, then press <b>Ready</b> on your phone.<br>Waiting for: ${waiting.map((id) => nm(names, id)).join(', ') || 'nobody'}`;
    } else if (S.phase === 'won') {
      banner.className = 'banner big won';
      banner.innerHTML = `💣 DEFUSED!<div class="meta">${fmt(S.timeLeft)} to spare · press <b>Play again</b> on any phone for a harder bomb (level ${S.nextLevel})</div>`;
    } else if (S.phase === 'lost') {
      banner.className = 'banner big lost';
      banner.innerHTML = `💥 ${S.reason === 'time' ? 'OUT OF TIME' : 'BOOM'}<div class="meta">press <b>Play again</b> on any phone for a fresh bomb</div>`;
    } else {
      banner.textContent = 'Describe what you see. Nobody can solve their own module alone!';
    }

    $('modgrid').innerHTML = S.modules
      .map((m) => {
        const d = info(S, m.type);
        return `<div class="mod${m.solved ? ' done' : ''}"><div class="ico">${m.solved ? '✅' : d.icon}</div><b>${esc(d.title)}</b><div class="who">Module ${m.id + 1} · ${nm(names, m.operator)}</div></div>`;
      })
      .join('');

    $('dir').innerHTML = `<h3>Who has which manual page</h3>${S.directory
      .map((d) => `<div>${d.icon} <b>${esc(d.title)}</b>: ${d.holders.map((h) => nm(names, h)).join(', ')}</div>`)
      .join('')}`;
    $('feed').innerHTML = `<h3>What just happened</h3>${
      S.log.length
        ? [...S.log].reverse().map((e) => `<div class="ev ${e.type}">${eventText(S, names, e)}</div>`).join('')
        : '<div>Nothing yet.</div>'
    }`;
  }

  // ---------------- a phone ----------------
  function wiresHTML(m, face) {
    return `<div class="wirebox">${face.colors
      .map((c, i) =>
        face.cut[i]
          ? `<button class="wire ${c} cutwire" disabled>✂ cut</button>`
          : `<button class="wire ${c}" data-act="cut" data-m="${m.id}" data-n="${i}">${c}</button>`)
      .join('')}</div>`;
  }
  function symbolsHTML(m, face) {
    return `<div class="symgrid">${face.shown
      .map((s, i) => `<button class="sym${face.pressed[i] ? ' ok' : ''}" ${face.pressed[i] ? 'disabled' : ''} data-act="press" data-m="${m.id}" data-n="${i}"><span class="g">${s.g}</span>${esc(s.name)}</button>`)
      .join('')}</div>`;
  }
  function memoryHTML(m, face) {
    const hist = face.history.length
      ? `<div class="hist">Done so far: ${face.history.map((h, i) => `stage ${i + 1}: position ${h.pos + 1}, label ${h.label}`).join(' · ')}</div>`
      : '';
    return `<div class="meta">Stage ${face.stage} of ${face.stages}</div>
      <div class="display">${face.display}</div>
      <div class="mbtns">${face.labels.map((l, i) => `<button data-act="press" data-m="${m.id}" data-n="${i}">${l}<small>position ${i + 1}</small></button>`).join('')}</div>${hist}`;
  }
  function passwordHTML(m, face) {
    return `<div class="pw">
      ${face.cols.map((_, i) => `<button data-act="cycle" data-m="${m.id}" data-n="${i}" data-d="-1">▲</button>`).join('')}
      ${face.cols.map((l) => `<div class="l">${esc(l)}</div>`).join('')}
      ${face.cols.map((_, i) => `<button data-act="cycle" data-m="${m.id}" data-n="${i}" data-d="1">▼</button>`).join('')}
    </div><button class="big" style="width:100%" data-act="submit" data-m="${m.id}">Submit</button>`;
  }
  function signalsHTML(m, face) {
    return `<div class="seq">${face.sequence.map((c, i) => `<span class="chip ${c}${i < face.progress ? ' done' : ''}">${c}</span>`).join('')}</div>
      <div class="sigbtns">${['red', 'blue', 'green', 'yellow'].map((c) => `<button class="sig ${c}" data-act="press" data-m="${m.id}" data-s="${c}">${c}</button>`).join('')}</div>`;
  }
  const FACES = { wires: wiresHTML, symbols: symbolsHTML, memory: memoryHTML, password: passwordHTML, signals: signalsHTML };
  const HELP = {
    wires: 'Describe the wires, left to right, to whoever has the Wires manual.',
    symbols: 'Describe the four symbols to whoever has the Symbols manual.',
    memory: 'Read out the display and the buttons to whoever has the Memory manual.',
    password: 'Cycle each column and read out every letter to whoever has the Password manual.',
    signals: 'Read out the flashing colours to whoever has the Signals manual.',
  };

  function manualHTML(S, names) {
    const page = (p) => `<section class="page"><h2>${p.icon} ${esc(p.title)} manual</h2>${p.blocks
      .map((b) => {
        let html = '';
        if (b.note) html += `<p class="note">${esc(b.note)}</p>`;
        if (b.h) html += `<h3>${esc(b.h)}</h3>`;
        if (b.lines) html += `<ul>${b.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`;
        if (b.cols) html += `<div class="cols">${b.cols.map((col) => `<div class="col">${col.map((s) => `<div><span class="g">${s.g}</span>${esc(s.name)}</div>`).join('')}</div>`).join('')}</div>`;
        if (b.words) html += `<div class="words">${b.words.map((w) => `<span>${esc(w)}</span>`).join('')}</div>`;
        if (b.table) html += `<table>${b.table.map(([from, to]) => `<tr><td>${esc(from)}</td><td>→</td><td>${esc(to)}</td></tr>`).join('')}</table>`;
        return html;
      })
      .join('')}</section>`;
    const dir = `<div class="dirbox"><b>Who has which manual page</b>${S.directory
      .map((d) => `<div>${d.icon} ${esc(d.title)}: ${d.holders.map((h) => nm(names, h)).join(', ')}</div>`)
      .join('')}</div>`;
    return S.pages.length ? S.pages.map(page).join('') + dir : `<div class="empty">You have no manual pages.</div>${dir}`;
  }

  function phoneScreen(S, names, playerID) {
    layout(`ph:${S.game}:${playerID}`, `
      <div class="phead"><div id="clock" class="clock"></div><div id="pstrikes" class="strikes small"></div><div id="pmeta" class="meta"></div></div>
      <div id="banner" class="banner"></div>
      <div id="tabs" class="tabs">
        <button data-tab="modules">🧰 My modules</button><button data-tab="manual">📖 My manual</button>
      </div>
      <div class="wrap"><div id="pmods"></div><div id="pman"></div></div>`);

    $('pstrikes').innerHTML = strikeBoxes(S);
    $('pmeta').textContent = `Game ${S.game} · Level ${S.level}`;
    const banner = $('banner');
    banner.className = 'banner';
    const sig = `${S.game}:${S.pages.map((p) => p.type).join()}`;
    if (sig !== manualSig) {
      manualSig = sig;
      $('pman').innerHTML = manualHTML(S, names);
    }

    const ready = S.phase === 'ready';
    const over = S.phase === 'won' || S.phase === 'lost';
    $('tabs').hidden = !S.pages.length && !S.mine.length ? true : S.phase !== 'running';
    if (ready) tab = 'manual';
    $('pmods').hidden = !(S.phase === 'running' && tab === 'modules');
    $('pman').hidden = !((ready || S.phase === 'running') && tab === 'manual');
    for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('sel', b.dataset.tab === tab);

    if (ready) {
      banner.innerHTML = S.ready[playerID]
        ? 'Waiting for the others…'
        : 'Read your manual pages. When you are ready, press the button.<br><button class="big" data-do="ready">I’m ready!</button>';
    } else if (over) {
      banner.className = `banner ${S.phase}`;
      banner.innerHTML = `${S.phase === 'won' ? '🎉 Defused!' : S.reason === 'time' ? '💥 Out of time!' : '💥 Boom!'}<br><button class="big" data-do="newGame">Play again${S.phase === 'won' ? ` (level ${S.nextLevel})` : ''}</button>`;
    } else {
      banner.textContent = '';
    }

    if (S.phase === 'running') {
      $('pmods').innerHTML = S.mine.length
        ? S.mine
            .map((m) => {
              const d = info(S, m.type);
              return m.solved
                ? `<div class="card done"><h2>✅ ${d.icon} ${esc(d.title)} · module ${m.id + 1} defused</h2></div>`
                : `<div class="card"><h2>${d.icon} ${esc(d.title)} · module ${m.id + 1}</h2><div class="meta">${HELP[m.type]}</div>${FACES[m.type](m, m.face)}</div>`;
            })
            .join('')
        : '<div class="empty">You have no modules this time. Your manual is what the others need!</div>';
    } else {
      $('pmods').innerHTML = '';
    }
  }

  // ---------------- clicks ----------------
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.tab) {
      tab = b.dataset.tab;
      if (last) render(last);
    } else if (b.dataset.do) {
      send(b.dataset.do);
    } else if (b.dataset.act !== undefined) {
      const args = [Number(b.dataset.m), b.dataset.act];
      if (b.dataset.n !== undefined) args.push(Number(b.dataset.n));
      else if (b.dataset.s !== undefined) args.push(b.dataset.s);
      if (b.dataset.d !== undefined) args.push(Number(b.dataset.d));
      send('act', ...args);
    }
  });

  // ---------------- render ----------------
  function render(msg) {
    last = msg;
    const S = msg.state.G;
    const names = msg.names || {};
    if (S.phase === 'running') deadline = Date.now() + S.timeLeft;
    else deadline = null;
    if (isTV(msg)) tvScreen(S, names);
    else phoneScreen(S, names, msg.playerID);
    if (S.strikes > prevStrikes) {
      document.body.classList.add('flash');
      setTimeout(() => document.body.classList.remove('flash'), 700);
    }
    prevStrikes = S.strikes;
    tick();
  }

  window.addEventListener('message', (e) => {
    if (e.source === parent && e.data && e.data.type === 'state') render(e.data);
  });
  parent.postMessage({ type: 'ready' }, '*');
})();