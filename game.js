/* 2048: the rules, and working out which way to slide.

   A board is 16 numbers, row by row from the top left: 0 for an empty square, otherwise the power of 2 on
   the tile (1 for a 2, 2 for a 4, 11 for 2048). For speed, the search packs each row into one 16-bit
   number, four bits a square, and looks up what a slide does to it in a table. Four bits stop at 32768,
   so two 32768s don't join here.

   The search takes every direction in turn, then every square a new tile could land on (a 2 nine times in
   ten, a 4 otherwise), then every reply, and so on, and averages what it finds: an "expectimax". Boards at
   the end of a line are judged by their rows and columns: empty squares and pairs are good, and so are
   tiles that run in order, which is what keeps the big ones out of the way in a corner. */
(function (root) {
  "use strict";

  const SIZE = 4, SQUARES = 16, BIGGEST = 15; // 2^15 = 32768
  const NAMES = ["Up", "Right", "Down", "Left"];
  const FOUR = 0.1; // how often a new tile is a 4

  /** The number on a tile, from its power: 11 gives 2048. */
  const face = (power) => (power ? 2 ** power : 0);

  /* ---------- the tables: one entry for each of the 65,536 rows ---------- */

  const LEFT = new Uint16Array(65536), RIGHT = new Uint16Array(65536);
  const POINTS = new Float64Array(65536); // what sliding the row scores; the same either way
  const WORTH = new Float64Array(65536);  // how good the row is to have

  const pack = (a, b, c, d) => (a << 12) | (b << 8) | (c << 4) | d;
  const mirror = (r) => ((r & 15) << 12) | ((r & 0xf0) << 4) | ((r >> 4) & 0xf0) | (r >> 12);

  /** Slide one row of powers to its start: { row, points, from }, where from[i] lists the squares that end up at i. */
  function slideRow(row) {
    const out = [], from = [];
    let points = 0, open = false; // could the last tile still join with one that meets it?
    row.forEach((p, i) => {
      if (!p) return;
      const last = out.length - 1;
      if (open && out[last] === p && p < BIGGEST) {
        out[last]++;
        points += face(p + 1);
        from[last].push(i);
        open = false; // a tile joins once a slide
      } else {
        out.push(p);
        from.push([i]);
        open = true;
      }
    });
    while (out.length < row.length) { out.push(0); from.push([]); }
    return { row: out, points, from };
  }

  /* How good a row is. The numbers are the well-known ones from nneonneo's 2048 AI, found there by trying
     many: a row that runs in order, with empty squares and pairs ready to join, is worth the most. */
  function worthOf(row) {
    let empty = 0, pairs = 0, sum = 0, prev = 0, run = 0;
    for (const p of row) {
      sum += p ** 3.5;
      if (!p) { empty++; continue; }
      if (p === prev) run++;
      else if (run) { pairs += 1 + run; run = 0; }
      prev = p;
    }
    if (run) pairs += 1 + run;
    let falls = 0, rises = 0;
    for (let i = 1; i < SIZE; i++) {
      const step = row[i - 1] ** 4 - row[i] ** 4;
      if (step > 0) falls += step; else rises -= step;
    }
    return 200000 + 270 * empty + 700 * pairs - 47 * Math.min(falls, rises) - 11 * sum;
  }

  for (let r = 0; r < 65536; r++) {
    const row = [r >> 12, (r >> 8) & 15, (r >> 4) & 15, r & 15];
    const slid = slideRow(row);
    LEFT[r] = pack(...slid.row);
    RIGHT[mirror(r)] = mirror(LEFT[r]);
    POINTS[r] = slid.points;
    WORTH[r] = worthOf(row);
  }

  /* ---------- the rules, on plain boards ---------- */

  /** The four lines of squares a slide moves along, each starting at the edge the tiles go to. */
  function lines(dir) {
    return [0, 1, 2, 3].map((k) => [0, 1, 2, 3].map((i) => (
      dir === 0 ? i * 4 + k : dir === 2 ? (3 - i) * 4 + k : dir === 3 ? k * 4 + i : k * 4 + 3 - i)));
  }

  /**
   * Slide a board: { board, points, moved, joins, steps }. `moved` is false when nothing can go that way,
   * so it isn't a move. `joins` lists the new tiles' powers, biggest first, and `steps` says where each
   * tile went: { from, to, power, joined }.
   */
  function slide(board, dir) {
    const next = new Array(SQUARES).fill(0), steps = [], joins = [];
    let points = 0;
    for (const line of lines(dir)) {
      const slid = slideRow(line.map((i) => board[i]));
      points += slid.points;
      slid.row.forEach((p, k) => {
        next[line[k]] = p;
        const joined = slid.from[k].length > 1;
        if (joined) joins.push(p);
        for (const i of slid.from[k]) steps.push({ from: line[i], to: line[k], power: board[line[i]], joined });
      });
    }
    joins.sort((a, b) => b - a);
    return { board: next, points, moved: steps.some((s) => s.from !== s.to), joins, steps };
  }

  const canMove = (board) => [0, 1, 2, 3].some((dir) => slide(board, dir).moved);
  const emptyIn = (board) => board.flatMap((p, i) => (p ? [] : [i]));
  const biggest = (board) => Math.max(...board);
  const isBoard = (b) => Array.isArray(b) && b.length === SQUARES && b.every((p) => Number.isInteger(p) && p >= 0 && p <= BIGGEST);

  /** Put a new tile on an empty square, as the game does: a 2 nine times in ten. */
  function addTile(board, random = Math.random) {
    const open = emptyIn(board);
    if (!open.length) return null;
    const at = open[Math.floor(random() * open.length)], power = random() < FOUR ? 2 : 1;
    return { board: board.map((p, i) => (i === at ? power : p)), at, power };
  }

  /* ---------- packed boards: four rows, [a, b, c, d] ---------- */

  const rowsOf = (board) => [0, 4, 8, 12].map((i) => pack(board[i], board[i + 1], board[i + 2], board[i + 3]));

  // The columns of the last board turned on its side, so up and down can use the row tables too.
  let ta = 0, tb = 0, tc = 0, td = 0;
  function turn(a, b, c, d) {
    ta = (a & 0xf000) | ((b & 0xf000) >> 4) | ((c & 0xf000) >> 8) | (d >> 12);
    tb = ((a & 0xf00) << 4) | (b & 0xf00) | ((c & 0xf00) >> 4) | ((d & 0xf00) >> 8);
    tc = ((a & 0xf0) << 8) | ((b & 0xf0) << 4) | (c & 0xf0) | ((d & 0xf0) >> 4);
    td = ((a & 15) << 12) | ((b & 15) << 8) | ((c & 15) << 4) | (d & 15);
  }

  function judge(a, b, c, d) {
    turn(a, b, c, d);
    return WORTH[a] + WORTH[b] + WORTH[c] + WORTH[d] + WORTH[ta] + WORTH[tb] + WORTH[tc] + WORTH[td];
  }

  const emptyInRow = (r) => (r & 0xf000 ? 0 : 1) + (r & 0xf00 ? 0 : 1) + (r & 0xf0 ? 0 : 1) + (r & 15 ? 0 : 1);

  /* ---------- the search ---------- */

  // Boards already looked at, so a board reached two ways is worked out once.
  const SLOTS = 1 << 17;
  const memoHi = new Int32Array(SLOTS), memoLo = new Int32Array(SLOTS), memoTag = new Int32Array(SLOTS), memoValue = new Float64Array(SLOTS);
  let round = 0; // changes with each search, so old answers aren't used

  const LEAST = 0.0004; // lines less likely than this aren't followed further

  class OutOfTime extends Error {}
  let ticks = 0, deadline = Infinity;

  /** The best a player can do from here with `depth` slides to look at; 0 when there's no move, a lost game. */
  function best(a, b, c, d, depth, chance) {
    let top = 0;
    const la = LEFT[a], lb = LEFT[b], lc = LEFT[c], ld = LEFT[d];
    if (la !== a || lb !== b || lc !== c || ld !== d) top = Math.max(top, after(la, lb, lc, ld, depth - 1, chance));
    const ra = RIGHT[a], rb = RIGHT[b], rc = RIGHT[c], rd = RIGHT[d];
    if (ra !== a || rb !== b || rc !== c || rd !== d) top = Math.max(top, after(ra, rb, rc, rd, depth - 1, chance));
    turn(a, b, c, d);
    const p = ta, q = tb, r = tc, s = td;
    const up = LEFT[p] !== p || LEFT[q] !== q || LEFT[r] !== r || LEFT[s] !== s;
    const down = RIGHT[p] !== p || RIGHT[q] !== q || RIGHT[r] !== r || RIGHT[s] !== s;
    if (up) { turn(LEFT[p], LEFT[q], LEFT[r], LEFT[s]); top = Math.max(top, after(ta, tb, tc, td, depth - 1, chance)); }
    if (down) { turn(RIGHT[p], RIGHT[q], RIGHT[r], RIGHT[s]); top = Math.max(top, after(ta, tb, tc, td, depth - 1, chance)); }
    return top;
  }

  /** What a board is worth just after a slide: the average over every new tile that could come. */
  function after(a, b, c, d, depth, chance) {
    if (depth <= 0 || chance < LEAST) return judge(a, b, c, d);
    if ((++ticks & 1023) === 0 && now() > deadline) throw new OutOfTime();
    const hi = (a << 16) | b, lo = (c << 16) | d, tag = round * 16 + depth;
    const slot = (Math.imul(hi, 0x9e3779b1) ^ Math.imul(lo, 0x85ebca6b) ^ (hi >>> 13) ^ (lo >>> 9)) & (SLOTS - 1);
    if (memoHi[slot] === hi && memoLo[slot] === lo && memoTag[slot] === tag) return memoValue[slot];
    const open = emptyInRow(a) + emptyInRow(b) + emptyInRow(c) + emptyInRow(d);
    const each = chance / open;
    let sum = 0;
    for (let shift = 12; shift >= 0; shift -= 4) {
      const two = 1 << shift, four = 2 << shift, mask = 15 << shift;
      if (!(a & mask)) sum += 0.9 * best(a | two, b, c, d, depth, each * 0.9) + 0.1 * best(a | four, b, c, d, depth, each * 0.1);
      if (!(b & mask)) sum += 0.9 * best(a, b | two, c, d, depth, each * 0.9) + 0.1 * best(a, b | four, c, d, depth, each * 0.1);
      if (!(c & mask)) sum += 0.9 * best(a, b, c | two, d, depth, each * 0.9) + 0.1 * best(a, b, c | four, d, depth, each * 0.1);
      if (!(d & mask)) sum += 0.9 * best(a, b, c, d | two, depth, each * 0.9) + 0.1 * best(a, b, c, d | four, depth, each * 0.1);
    }
    const value = sum / open;
    memoHi[slot] = hi; memoLo[slot] = lo; memoTag[slot] = tag; memoValue[slot] = value;
    return value;
  }

  const now = () => (typeof performance === "object" ? performance.now() : Date.now());

  /**
   * Every direction that moves something, best first: [{ dir, value }], and how many slides ahead it looked
   * (`depth`). It looks 2 slides ahead, then 3, then 4, as far as it gets in `ms`.
   */
  function rank(board, { ms = 150, depth: most = 8 } = {}) {
    const moves = [0, 1, 2, 3].map((dir) => ({ dir, ...slide(board, dir) })).filter((m) => m.moved);
    const until = now() + ms;
    let found = null, depth = 0;
    for (let look = Math.min(2, most); look <= most; look++) {
      deadline = found ? until : Infinity; // the first look always finishes, so there's always an answer
      round = (round + 1) & 0xffffff;
      try {
        found = moves.map((m) => ({ dir: m.dir, value: after(...rowsOf(m.board), look - 1, 1) }));
        depth = look;
      } catch (e) {
        if (!(e instanceof OutOfTime)) throw e;
        break;
      }
      if (now() - (until - ms) > ms / 4) break; // the next look takes many times longer
    }
    return { moves: (found || []).sort((x, y) => y.value - x.value || x.dir - y.dir), depth };
  }

  /* ---------- quick games, for the odds ---------- */

  /** Is this power, or a bigger one, anywhere on a packed row? */
  const holds = (r, power) => (r >> 12) >= power || ((r >> 8) & 15) >= power || ((r >> 4) & 15) >= power || (r & 15) >= power;

  /**
   * Play on from a board just after a slide, for up to `most` slides. Each slide looks one new tile and one
   * reply ahead: much quicker than the full search, and still sensible play. Returns { alive, reached, points }:
   * whether the game was still going at the end, whether the goal tile turned up, and what was scored.
   */
  function playOn(rows, goal, most = 100, random = Math.random) {
    let [a, b, c, d] = rows, points = 0;
    let reached = holds(a, goal) || holds(b, goal) || holds(c, goal) || holds(d, goal);
    deadline = Infinity;
    for (let slides = 0; ; slides++) {
      // A new tile on an empty square.
      let n = Math.floor(random() * (emptyInRow(a) + emptyInRow(b) + emptyInRow(c) + emptyInRow(d)));
      const tile = random() < FOUR ? 2 : 1;
      place: for (let row = 0; row < 4; row++) {
        const r = row === 0 ? a : row === 1 ? b : row === 2 ? c : d;
        for (let shift = 12; shift >= 0; shift -= 4) {
          if ((r >> shift) & 15 || n-- > 0) continue;
          if (row === 0) a |= tile << shift; else if (row === 1) b |= tile << shift; else if (row === 2) c |= tile << shift; else d |= tile << shift;
          break place;
        }
      }
      // The best slide, one tile and one reply ahead.
      let top = -1, na = 0, nb = 0, nc = 0, nd = 0, got = 0;
      const see = (w, x, y, z, score) => {
        const value = after(w, x, y, z, 1, 1);
        if (value > top) { top = value; na = w; nb = x; nc = y; nd = z; got = score; }
      };
      const across = POINTS[a] + POINTS[b] + POINTS[c] + POINTS[d];
      if (LEFT[a] !== a || LEFT[b] !== b || LEFT[c] !== c || LEFT[d] !== d) see(LEFT[a], LEFT[b], LEFT[c], LEFT[d], across);
      if (RIGHT[a] !== a || RIGHT[b] !== b || RIGHT[c] !== c || RIGHT[d] !== d) see(RIGHT[a], RIGHT[b], RIGHT[c], RIGHT[d], across);
      turn(a, b, c, d);
      const p = ta, q = tb, r = tc, s = td, along = POINTS[p] + POINTS[q] + POINTS[r] + POINTS[s];
      if (LEFT[p] !== p || LEFT[q] !== q || LEFT[r] !== r || LEFT[s] !== s) { turn(LEFT[p], LEFT[q], LEFT[r], LEFT[s]); see(ta, tb, tc, td, along); }
      if (RIGHT[p] !== p || RIGHT[q] !== q || RIGHT[r] !== r || RIGHT[s] !== s) { turn(RIGHT[p], RIGHT[q], RIGHT[r], RIGHT[s]); see(ta, tb, tc, td, along); }
      if (top < 0) return { alive: false, reached, points };
      if (slides >= most) return { alive: true, reached, points };
      a = na; b = nb; c = nc; d = nd;
      points += got;
      if (!reached && got) reached = holds(a, goal) || holds(b, goal) || holds(c, goal) || holds(d, goal);
    }
  }

  /**
   * A random board to play from: one big tile (128 to 1024) and seven to ten smaller ones, anywhere. It may
   * look a mess, but it's never hopeless: quick games from it usually last.
   */
  function randomBoard(random = Math.random) {
    const pick = (from, to) => from + Math.floor(random() * (to - from + 1));
    for (;;) {
      const big = pick(7, 10), tiles = [big];
      for (let n = pick(7, 10); n > 0; n--) tiles.push(Math.min(pick(1, big - 1), pick(1, big - 1))); // mostly small ones
      while (tiles.length < SQUARES) tiles.push(0);
      for (let i = SQUARES - 1; i > 0; i--) { const j = pick(0, i); [tiles[i], tiles[j]] = [tiles[j], tiles[i]]; }
      const { moves } = rank(tiles, { ms: Infinity, depth: 2 });
      if (moves.length < 2) continue; // no choice to make
      const rows = rowsOf(slide(tiles, moves[0].dir).board);
      let alive = 0;
      for (let i = 0; i < 30; i++) alive += playOn(rows, BIGGEST, 100, random).alive;
      if (alive >= 20) return tiles;
    }
  }

  /* ---------- what a slide does, in words ---------- */

  const CORNERS = [0, 3, 12, 15];
  const list = (parts) => (parts.length < 3 ? parts.join(" and ") : parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1]);

  /**
   * What to expect right after sliding this way: { points, empty, risk, text }. `empty` is the squares left
   * free, and `risk` the chance that the very next tile ends the game.
   */
  function describe(board, dir) {
    const slid = slide(board, dir);
    if (!slid.moved) return null;
    const open = emptyIn(slid.board), big = biggest(board);
    // The game can only end on the next tile when it fills the last square.
    const stuck = (at, power) => !canMove(slid.board.map((p, i) => (i === at ? power : p)));
    const risk = open.length === 1 ? (stuck(open[0], 1) ? 1 - FOUR : 0) + (stuck(open[0], 2) ? FOUR : 0) : 0;

    const say = [];
    const [first, ...rest] = slid.joins;
    if (!first) say.push("Joins nothing.");
    else say.push(`Makes ${list([first, ...rest].slice(0, 3).map((p) => "a " + face(p)).map((t) => t.replace(/^a (8|11|18)/, "an $1")))}${rest.length > 2 ? `, plus ${rest.length - 2} more` : ""}.`);
    say.push(`Leaves ${open.length} ${open.length === 1 ? "square" : "squares"} free.`);
    if (big >= 6) { // a small biggest tile can still go anywhere
      const cornered = (b, p) => CORNERS.some((i) => b[i] === p);
      const was = cornered(board, big), now2 = biggest(slid.board), is = cornered(slid.board, now2);
      if (was && !is) say.push(`Moves your ${face(big)} out of its corner.`);
      else if (!was && is) say.push(`Puts your ${face(now2)} in a corner.`);
    }
    if (risk > 0) say.push(risk > 0.99 ? "Then any new tile ends the game." : `Then a new ${risk > 0.5 ? 2 : 4} ends the game.`);
    return { points: slid.points, empty: open.length, risk, text: say.join(" ") };
  }

  const Game2048 = { describe, randomBoard, SIZE, SQUARES, BIGGEST, NAMES, FOUR, face, slide, canMove, emptyIn, biggest, isBoard, addTile, rowsOf, rank, playOn, judge };
  if (typeof module === "object" && module.exports) module.exports = Game2048;
  root.Game2048 = Game2048;
})(typeof globalThis !== "undefined" ? globalThis : this);
