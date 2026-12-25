/* 2048: the page. game.js has the rules, the search and the odds. */
(() => {
  "use strict";

  const G = Game2048, KEY = "2048";
  const $ = (id) => document.getElementById(id);
  const boardEl = $("board"), padEl = $("pad"), waysEl = $("ways");
  const WAYS = ["up", "right", "down", "left"];
  const KEYS = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 };
  const AHEAD = 100;      // how many slides the odds look at
  const GAMES = 600;      // quick games played for each direction
  const THINK = 80;       // milliseconds for the search: plenty, and too short to notice
  const icon = (dir) => `<svg viewBox="0 0 24 24" aria-hidden="true" style="transform: rotate(${dir * 90}deg)"><path d="M12 20V5" /><path d="M5.5 11.5L12 5l6.5 6.5" /></svg>`;

  /* ---------- the game ----------
     A turn has two halves, so there are three stages:
       "edit"   the board is being put in by hand
       "play"   it's time to slide
       "place"  the slide is done, and the new tile has to be put where it landed */

  const EMPTY = new Array(G.SQUARES).fill(0);

  function normalize(s) {
    const board = s && G.isBoard(s.board) ? s.board.slice() : EMPTY.slice();
    const stage = s && ["edit", "play", "place"].includes(s.stage) ? s.stage : "edit";
    if (!G.biggest(board)) return { board, stage: "edit" };
    return { board, stage: stage === "place" && !G.emptyIn(board).length ? "play" : stage };
  }

  const saved = Playset.store.read(KEY);
  // A first visit starts with a game to play.
  let state = normalize(saved || { board: G.addTile(G.addTile(EMPTY).board).board, stage: "play" });
  let auto = saved ? saved.auto === true : true;
  let hints = !saved || saved.hints !== false; // show the best slide, and what to expect from each
  const history = Playset.store.history(200, saved && saved.history, normalize);
  let picked = 0;      // the square being set while editing
  let typed = "";      // digits typed for it so far
  let tile = 1;        // the new tile's power: 1 for a 2, 2 for a 4
  let ranked = null;   // the search's answer for this board: { moves, depth }
  let odds = [];       // for each direction, { games, alive, reached, points }
  let work = 0;        // counts the boards thought about, so old work stops

  const save = () => Playset.store.write(KEY, { ...state, auto, hints, history: history.list });
  const goalOf = (board) => Math.min(G.biggest(board) + 1, G.BIGGEST + 1);

  /** Make a change that Undo can take back. */
  function change(next) {
    history.push(state);
    show(next);
  }

  function show(next) {
    stopMoving();
    state = normalize(next);
    typed = "";
    save();
    think();
    render();
  }

  /** Slide the tiles. `byKey` keeps a keyboard player's place, on the first square a tile can go. */
  function slide(dir, byKey) {
    if (state.stage !== "play") return;
    const slid = G.slide(state.board, dir);
    if (!slid.moved) return;
    tile = 1;
    const added = auto ? G.addTile(slid.board) : null;
    change(added ? { board: added.board, stage: "play" } : { board: slid.board, stage: "place" });
    animate(slid.steps, added ? added.at : -1);
    if (byKey && !added) squares[G.emptyIn(slid.board)[0]].focus();
  }

  /** Auto: make the best slide, again and again. It needs the new tiles put in for it. */
  const player = Playset.autoplay($("autoplay"), {
    rate: () => rate(),
    step() {
      if (!ranked) return 30; // still thinking, or waiting for a tile
      if (!ranked.moves.length) return undefined;
      slide(ranked.moves[0].dir);
      return 420 + (THINK + 30) * rate(); // (it thinks as long at any speed)
    },
    onChange(on) {
      if (on && !auto) { auto = true; save(); }
      render();
    },
  });

  /** The new tile landed here. */
  function place(at) {
    if (state.stage !== "place" || state.board[at]) return;
    const power = tile;
    tile = 1;
    change({ board: state.board.map((p, i) => (i === at ? power : p)), stage: "play" });
    pop(at, 0);
  }

  /* ---------- editing ---------- */

  /** Set the picked square. The whole edit is one step for Undo. */
  function set(power) {
    state = { ...state, board: state.board.map((p, i) => (i === picked ? power : p)) };
    save();
    render();
  }

  function pick(at, focus) {
    picked = at;
    typed = "";
    render();
    if (focus) squares[at].focus();
  }

  function editKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^\d$/.test(e.key)) {
      // "2" is a 2 already, and becomes a 256 once "56" follows.
      typed = (typed + e.key).slice(-5);
      let power = powerOf(typed);
      if (power === null && !TILES.some((p) => String(G.face(p)).startsWith(typed))) { typed = e.key; power = powerOf(typed); }
      if (power !== null) set(power);
    } else if (e.key === "Backspace" || e.key === "Delete") {
      typed = "";
      set(0);
    } else return;
    e.preventDefault();
  }

  const TILES = Array.from({ length: G.BIGGEST }, (_, i) => i + 1);
  const powerOf = (text) => (text === "0" ? 0 : TILES.find((p) => String(G.face(p)) === text) ?? null);

  /* ---------- thinking ---------- */

  function think() {
    const asked = ++work;
    ranked = null;
    odds = WAYS.map(() => ({ games: 0, alive: 0, reached: 0, points: 0 }));
    if (state.stage !== "play") return;
    const { board } = state, goal = goalOf(board);
    // After the page has drawn, so a slide shows at once.
    setTimeout(() => {
      if (asked !== work) return;
      ranked = G.rank(board, { ms: THINK });
      sortWays();
      render();
      const starts = ranked.moves.map((m) => ({ dir: m.dir, rows: G.rowsOf(G.slide(board, m.dir).board) }));
      // Then the odds, a little at a time, so taps never wait.
      let games = 0, drawn = performance.now();
      const more = () => {
        if (asked !== work || !starts.length) return;
        const until = performance.now() + 12;
        while (games < GAMES && performance.now() < until) {
          for (const { dir, rows } of starts) {
            const end = G.playOn(rows, goal, AHEAD), sum = odds[dir];
            sum.games++;
            sum.alive += end.alive;
            sum.reached += end.reached;
            sum.points += end.points;
          }
          games++;
        }
        if (games >= GAMES || performance.now() - drawn > 200) { drawn = performance.now(); renderOdds(); }
        if (games < GAMES) setTimeout(more, 0);
      };
      setTimeout(more, 0);
    }, 30);
  }

  /* ---------- drawing ---------- */

  const squares = EMPTY.map((_, i) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "ps-plain square";
    el.addEventListener("click", () => (state.stage === "edit" ? pick(i) : place(i)));
    boardEl.append(el);
    return el;
  });
  const keys = Playset.grid.keys(boardEl, { cells: () => squares, cols: 4 });

  for (const power of [0, ...TILES]) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = `ps-plain key t${power}`;
    el.dataset.power = power;
    el.textContent = power ? G.face(power) : "Empty";
    el.addEventListener("click", () => {
      set(power);
      pick((picked + 1) % G.SQUARES);
    });
    padEl.append(el);
  }

  const tileButtons = [1, 2].map((power) => {
    const el = document.createElement("button");
    el.type = "button";
    el.setAttribute("role", "radio");
    el.textContent = G.face(power);
    el.addEventListener("click", () => { tile = power; render(); });
    el.addEventListener("keydown", (e) => {
      if (!(e.key in KEYS)) return;
      e.preventDefault();
      tile = 3 - tile;
      render();
      tileButtons[tile - 1].focus();
    });
    $("tile-choice").append(el);
    return el;
  });

  const ways = WAYS.map((name, dir) => {
    const li = document.createElement("li");
    li.innerHTML = `<button type="button" class="ps-plain way">
        <span class="way__top"><span class="way__icon">${icon(dir)}</span><b>${G.NAMES[dir]}</b><span class="way__best" hidden>Best</span><span class="way__points"></span></span>
        <span class="way__text"></span>
        <span class="way__odds"><span class="odd" data-odd="alive"><span></span><b></b><i></i></span><span class="odd" data-odd="reached"><span></span><b></b><i></i></span></span>
      </button>`;
    li.firstChild.addEventListener("click", (e) => slide(dir, e.detail === 0));
    return li;
  });
  waysEl.append(...ways);

  /** Best first, or, without hints, always in the same order. */
  function sortWays() {
    const order = hints && ranked ? ranked.moves.map((m) => m.dir) : [];
    for (const dir of [...order, ...[3, 0, 2, 1].filter((d) => !order.includes(d))]) waysEl.append(ways[dir]);
  }

  const percent = (part, all) => {
    const p = (100 * part) / all;
    return p > 99 ? "over 99%" : p < 1 ? "under 1%" : Math.round(p) + "%";
  };

  function render() {
    const { board, stage } = state, editing = stage === "edit";
    const over = stage === "play" && !G.canMove(board);
    boardEl.className = "board is-" + stage;
    squares.forEach((el, i) => {
      const p = board[i], can = editing || (stage === "place" && !p);
      el.className = `ps-plain square t${p} len${String(G.face(p)).length}` + (editing && i === picked ? " is-picked" : "");
      // Only a square that changed is made again: its tile may still be moving when the suggestions arrive.
      if (el.dataset.power !== String(p)) {
        el.dataset.power = p;
        el.innerHTML = p ? `<span class="tile">${G.face(p)}</span>` : "";
      }
      el.disabled = !can;
      el.setAttribute("aria-label", `Row ${(i >> 2) + 1}, column ${(i & 3) + 1}: ${p ? G.face(p) : "empty"}${stage === "place" && !p ? `, put a ${G.face(tile)} here` : ""}`);
      if (editing) el.setAttribute("aria-pressed", i === picked); else el.removeAttribute("aria-pressed");
    });
    padEl.hidden = !editing;
    for (const el of padEl.children) el.setAttribute("aria-pressed", +el.dataset.power === board[picked]);
    $("placing").hidden = stage !== "place";
    tileButtons.forEach((el, i) => {
      el.setAttribute("aria-checked", tile === i + 1);
      el.tabIndex = tile === i + 1 ? 0 : -1;
    });

    const best = ranked && ranked.moves[0];
    $("doing").hidden = stage !== "play" || over;
    $("do-it").hidden = !hints;
    // The button keeps its place and its words until the next answer is in, so it doesn't jump about.
    if (best) $("do-it").innerHTML = `${icon(best.dir)} Slide ${WAYS[best.dir]}`;
    else if (!$("do-it").textContent) $("do-it").textContent = "Thinking…";
    $("status").setAttribute("aria-live", player.on ? "off" : "polite"); // too fast to read out
    $("status").classList.toggle("is-over", over);
    $("status").textContent = over ? `No moves left. You made it to ${G.face(G.biggest(board))}.`
      : editing ? "Put in your board"
        : player.on ? "Playing by itself"
        : stage === "place" ? "Where did the new tile land?"
          : !hints ? `Biggest tile: ${G.face(G.biggest(board))}`
          : best ? `Best: slide ${WAYS[best.dir]}` : "Thinking…";
    renderHint(over, best);

    $("undo").disabled = !history.list.length;
    $("edit").textContent = editing ? "Done" : "Edit";
    $("edit").classList.toggle("ps-btn--primary", editing);
    $("edit").disabled = editing && !G.biggest(board);
    $("start-over").disabled = editing && !G.biggest(board);
    $("auto").checked = auto;
    $("hints").checked = hints;

    waysEl.hidden = stage !== "play" || over;
    waysEl.classList.toggle("is-plain", !hints);
    $("ways-title").textContent = hints ? "What to expect" : "Slide";
    $("about").textContent = over ? "Undo a slide to try another way, or start over."
      : editing ? `Tap Done when the board ${hints ? "matches yours, and all four directions are compared here" : "is ready to play"}.`
        : stage === "place" ? `Put in the new tile${hints ? ", and all four directions are compared here" : " first"}.`
          : !hints ? "Tap one, swipe the board, or press an arrow key."
          : `The odds come from quick games, played on for ${AHEAD} slides after each choice. Tap one to slide that way.`;
    if (ranked) {
      ways.forEach((li, dir) => {
        const at = ranked.moves.findIndex((m) => m.dir === dir), say = G.describe(board, dir);
        const button = li.firstChild;
        button.disabled = at < 0;
        li.classList.toggle("is-best", hints && at === 0);
        li.querySelector(".way__best").hidden = !hints || at !== 0;
        li.querySelector(".way__points").textContent = !hints ? "" : say ? (say.points ? `+${say.points.toLocaleString("en-US")} points` : "No points") : "";
        li.querySelector(".way__text").textContent = !hints ? "" : say ? say.text : "Nothing would move.";
        li.querySelector(".way__odds").hidden = !hints || !say;
      });
      renderOdds();
    }
    keys.keep();
  }

  function renderOdds() {
    if (!ranked) return;
    const goal = goalOf(state.board);
    for (const { dir } of ranked.moves) {
      const { games, alive, reached } = odds[dir];
      const fill = (name, label, part) => {
        const el = ways[dir].querySelector(`[data-odd="${name}"]`);
        el.children[0].textContent = label;
        el.children[1].textContent = games ? percent(part, games) : "…";
        el.children[2].style.setProperty("--part", games ? part / games : 0);
      };
      fill("alive", "Still going", alive);
      fill("reached", `Makes ${G.face(goal)}`, reached);
      ways[dir].querySelector('[data-odd="reached"]').hidden = goal > G.BIGGEST;
    }
    const best = ranked.moves[0];
    if (best && odds[best.dir].games >= GAMES) renderHint(false, best);
  }

  function renderHint(over, best) {
    const { board, stage } = state;
    $("hint").textContent = over ? "Undo a slide, edit the board or start over."
      : stage === "edit" ? "Tap a square, then its tile. You can type the numbers, too."
        : stage === "place" ? "Tap its square. Most new tiles are a 2."
          : player.on ? "Making the best slide each time. Tap Auto to stop it."
          : !hints ? "Join the tiles that match, all the way to 2048."
          : best ? why(board, best) : "Looking ahead…";
  }

  /** Why the best slide is best, next to the one after it. */
  function why(board, best) {
    const { moves } = ranked, first = G.describe(board, best.dir).text;
    if (moves.length === 1) return "It's the only way anything can move. " + first;
    const a = odds[best.dir], next = moves[1], b = odds[next.dir], name = G.NAMES[next.dir];
    if (a.games < GAMES) return first;
    const more = (100 * (a.alive - b.alive)) / GAMES, goal = (100 * (a.reached - b.reached)) / GAMES;
    if (a.alive < GAMES * 0.5) return `${first} It's tight, though: the game mostly ends within ${AHEAD} slides from here.`;
    if (more >= 5) return `${first} ${name}, the next choice, lasts ${AHEAD} slides ${percent(b.alive, GAMES)} of the time.`;
    if (Math.abs(more) < 3 && Math.abs(goal) < 6) return `${first} ${name} is about as good.`;
    return first;
  }

  /* ---------- showing a slide happen ---------- */

  let moving = [], ghosts = [];
  const rate = () => window.AnimationSpeed?.rate() ?? 1;
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** Stop what's playing: the board is up to date already, so it's just drawn as it is. */
  function stopMoving() {
    moving.forEach((a) => a.cancel());
    ghosts.forEach((el) => el.remove());
    boardEl.querySelectorAll(".is-moving").forEach((el) => el.classList.remove("is-moving"));
    moving = [];
    ghosts = [];
  }

  /** Slide each tile in from the square it left. The board is already drawn as it ends up. */
  function animate(steps, added) {
    if (still()) return;
    const time = 170 / rate(), joins = new Set();
    for (const { from, to, power, joined } of steps) {
      const real = squares[to].querySelector(".tile");
      const x = squares[from].offsetLeft - squares[to].offsetLeft, y = squares[from].offsetTop - squares[to].offsetTop;
      const start = `translate(${x}px, ${y}px)`;
      if (!joined) {
        if (from === to) continue;
        real.classList.add("is-moving");
        moving.push(real.animate([{ transform: start }, { transform: "none" }], { duration: time, easing: "ease-out" }));
        continue;
      }
      // Two tiles meet, then turn into the new one. All three run on one clock, so they swap in the same frame.
      const ghost = document.createElement("span");
      ghost.className = `tile ghost is-moving t${power} len${String(G.face(power)).length}`;
      ghost.textContent = G.face(power);
      ghost.setAttribute("aria-hidden", "true");
      squares[to].append(ghost);
      ghosts.push(ghost);
      moving.push(ghost.animate([
        { transform: start, opacity: 1, easing: "ease-out" }, { transform: "none", opacity: 1, offset: 0.5 },
        { transform: "none", opacity: 0, offset: 0.5 }, { transform: "none", opacity: 0 },
      ], { duration: time * 2, fill: "forwards" }));
      if (joins.has(to)) continue;
      joins.add(to);
      moving.push(real.animate([
        { transform: "none", opacity: 0 }, { transform: "none", opacity: 0, offset: 0.5 },
        { transform: "none", opacity: 1, offset: 0.5, easing: "ease-out" }, { transform: "scale(1.1)", opacity: 1, offset: 0.7, easing: "ease-in-out" }, { transform: "none", opacity: 1 },
      ], { duration: time * 2 }));
    }
    if (added >= 0) pop(added, time);
  }

  /** A new tile grows into its square. */
  function pop(at, delay) {
    if (still()) return;
    moving.push(squares[at].querySelector(".tile").animate([{ transform: "scale(0)" }, { transform: "none" }], { duration: 150 / rate(), delay, easing: "ease-out", fill: "backwards" }));
  }

  /* ---------- controls ---------- */

  $("do-it").addEventListener("click", (e) => ranked && ranked.moves.length && slide(ranked.moves[0].dir, e.detail === 0));
  $("undo").addEventListener("click", () => { player.stop(); if (history.list.length) show(history.undo()); });
  $("random").addEventListener("click", () => {
    const added = G.addTile(state.board);
    if (!added) return;
    tile = added.power;
    place(added.at);
  });
  $("edit").addEventListener("click", () => {
    player.stop();
    if (state.stage === "edit") return change({ board: state.board, stage: "play" });
    picked = 0;
    change({ board: state.board, stage: "edit" });
  });
  $("start-over").addEventListener("click", () => {
    player.stop();
    picked = 0;
    // Playing here, a new game starts as the real one does, with two tiles.
    change(auto ? { board: G.addTile(G.addTile(EMPTY).board).board, stage: "play" } : { board: EMPTY, stage: "edit" });
  });
  $("randomize").addEventListener("click", () => {
    player.stop();
    picked = 0;
    auto = true; // a board made here is played here, so its new tiles come from here too
    change({ board: G.randomBoard(), stage: "play" });
  });
  $("hints").addEventListener("change", (e) => {
    hints = e.target.checked;
    save();
    sortWays();
    render();
  });
  $("auto").addEventListener("change", (e) => {
    auto = e.target.checked;
    if (!auto) player.stop();
    save();
    if (!auto) return;
    if (state.stage === "place") $("random").click();
    else if (!G.biggest(state.board)) $("start-over").click();
  });

  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
    if (state.stage === "edit" && (boardEl.contains(e.target) || e.target === document.body)) {
      if (e.target === document.body && e.key in KEYS) { e.preventDefault(); return squares[picked].focus(); }
      return editKey(e);
    }
    if (state.stage === "place" && (e.key === "2" || e.key === "4")) { tile = e.key === "4" ? 2 : 1; return render(); }
    if (state.stage === "play" && e.key in KEYS) {
      e.preventDefault(); // the page would scroll
      slide(KEYS[e.key], true);
    }
  });
  // Moving about the board while editing picks the square you're on.
  boardEl.addEventListener("focusin", (e) => {
    const at = squares.indexOf(e.target);
    if (state.stage === "edit" && at >= 0 && at !== picked) pick(at);
  });

  // A swipe on the board slides it.
  let start = null;
  boardEl.addEventListener("pointerdown", (e) => { start = state.stage === "play" ? { x: e.clientX, y: e.clientY } : null; });
  window.addEventListener("pointerup", (e) => {
    if (!start) return;
    const x = e.clientX - start.x, y = e.clientY - start.y;
    start = null;
    if (Math.max(Math.abs(x), Math.abs(y)) < 24) return;
    slide(Math.abs(x) > Math.abs(y) ? (x > 0 ? 1 : 3) : (y > 0 ? 2 : 0));
  });
  window.addEventListener("pointercancel", () => { start = null; });

  think();
  render();

  window.App2048 = {
    get state() { return state; },
    get ranked() { return ranked; },
    get odds() { return odds; },
    set: (board, stage = "play") => change({ board: board.map((n) => (n ? Math.log2(n) : 0)), stage }),
    slide, place,
  };
})();
