"use strict";
const { check, eq, section, done } = require("./check.js").suite();
const G = require("../game.js");
const P = (list) => list.map((n) => (n ? Math.log2(n) : 0));

// Repeatable random numbers.
const seeded = (s) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
const random = seeded(2048);
const anyBoard = (full = 0.7, top = 11) => Array.from({ length: 16 }, () => (random() < full ? 1 + Math.floor(random() * top) : 0));

section("Sliding", () => {
  const row = (cells, dir) => { const b = P([...cells, ...new Array(12).fill(0)]); const s = G.slide(b, dir); return [s.board.slice(0, 4).map(G.face), s.points, s.moved]; };
  eq("tiles go to the edge", row([0, 2, 0, 4], 3), [[2, 4, 0, 0], 0, true]);
  eq("a pair joins", row([2, 0, 0, 2], 1), [[0, 0, 0, 4], 4, true]);
  eq("three in a row join at the edge they slide to", row([2, 2, 2, 0], 1), [[0, 0, 2, 4], 4, true]);
  eq("two pairs join into two tiles, not one", row([4, 4, 4, 4], 3), [[8, 8, 0, 0], 16, true]);
  eq("a new tile doesn't join again", row([4, 4, 8, 0], 3), [[8, 8, 0, 0], 8, true]);
  eq("nothing to move", row([2, 4, 8, 16], 3), [[2, 4, 8, 16], 0, false]);
  eq("two 32768s stay apart", row([32768, 32768, 0, 0], 3)[2], false);
  eq("up", G.slide(P([0, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 8]), 0).board.map(G.face), [4, 0, 0, 8, ...new Array(12).fill(0)]);
  eq("down", G.slide(P([2, 0, 0, 8, 2, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0]), 2).board.map(G.face), [0, 0, 0, 0, 0, 0, 0, 0, 4, 0, 0, 0, 4, 0, 0, 8]);
  eq("no moves left", G.canMove(P([2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2])), false);
});

section("Where each tile went", () => {
  let good = true, sums = true;
  for (let k = 0; k < 2000; k++) {
    const b = anyBoard(), dir = k % 4, s = G.slide(b, dir), sum = (x) => x.reduce((t, p) => t + G.face(p), 0);
    if (sum(b) !== sum(s.board)) sums = false;
    const seen = new Set(s.steps.map((x) => x.from));
    if (seen.size !== s.steps.length || seen.size !== b.filter(Boolean).length) good = false;
    for (const { from, to, power, joined } of s.steps) if (b[from] !== power || s.board[to] !== power + (joined ? 1 : 0)) good = false;
  }
  check("the numbers always add up to the same", sums);
  check("every tile is followed to where it ends up", good);
});

section("The search", () => {
  // The same search written the slow, plain way, on plain boards.
  const LEAST = 0.0004;
  const best = (b, depth, chance) => Math.max(0, ...[0, 1, 2, 3].map((d) => G.slide(b, d)).filter((s) => s.moved).map((s) => after(s.board, depth - 1, chance)));
  const after = (b, depth, chance) => {
    if (depth <= 0 || chance < LEAST) return G.judge(...G.rowsOf(b));
    const open = G.emptyIn(b);
    return open.reduce((sum, i) => sum + [[1, 0.9], [2, 0.1]].reduce((t, [p, w]) => t + w * best(b.map((v, k) => (k === i ? p : v)), depth, (chance / open.length) * w), 0), 0) / open.length;
  };
  let good = true, worst = 0;
  for (let k = 0; k < 60; k++) {
    const b = anyBoard(k % 2 ? 0.95 : 0.8), depth = k % 2 ? 3 : 2;
    const { moves, depth: got } = G.rank(b, { ms: Infinity, depth });
    if (moves.length && got !== depth) good = false;
    for (const m of moves) {
      const plain = after(G.slide(b, m.dir).board, depth - 1, 1);
      worst = Math.max(worst, Math.abs(plain - m.value));
    }
    if (moves.length !== [0, 1, 2, 3].filter((d) => G.slide(b, d).moved).length) good = false;
  }
  check("matches a plain search", worst < 0.01, worst);
  check("lists every direction that moves something", good);
  check("best first", G.rank(anyBoard(), { ms: 5 }).moves.every((m, i, all) => !i || all[i - 1].value >= m.value));
  eq("a stuck board has no moves", G.rank(P([2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2])).moves, []);
  // Sliding down lets any new tile end the game; right only a 4.
  eq("stays alive when it can", G.rank(P([32768, 16384, 8192, 4096, 256, 512, 1024, 2048, 128, 64, 32, 16, 2, 4, 8, 0])).moves[0].dir, 1);
});

section("Playing well", () => {
  const rand = seeded(7);
  let reached = 0;
  for (let game = 0; game < 3; game++) {
    let b = G.addTile(G.addTile(new Array(16).fill(0), rand).board, rand).board;
    for (;;) {
      const { moves } = G.rank(b, { ms: Infinity, depth: 2 });
      if (!moves.length || G.biggest(b) >= 11) break;
      b = G.addTile(G.slide(b, moves[0].dir).board, rand).board;
    }
    if (G.biggest(b) >= 11) reached++;
  }
  check("makes 2048 in at least two games of three, looking just 2 slides ahead", reached >= 2, reached);
});

section("The odds", () => {
  const rows = G.rowsOf(P([2, 4, 8, 16, 4, 8, 32, 64, 2, 16, 128, 256, 0, 0, 2, 512]));
  const run = (dir, rand) => { let alive = 0; const b = G.slide(P([2, 4, 8, 16, 4, 8, 32, 64, 2, 16, 128, 256, 0, 0, 2, 512]), dir); for (let i = 0; i < 200; i++) alive += G.playOn(G.rowsOf(b.board), 10, 100, rand).alive; return alive / 200; };
  check("keeping the big tile in its corner lasts far longer", run(2, seeded(3)) > run(3, seeded(3)) + 0.2);
  eq("a goal already on the board counts", G.playOn(rows, 9, 0, seeded(1)).reached, true);
  const dead = G.playOn(G.rowsOf(P([2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 8, 16, 0])), 10, 50, () => 0.5);
  check("a game that ends isn't counted as going", dead.alive === false && dead.points === 0, dead);
  const early = G.playOn(G.rowsOf(P([2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2])), 11, 20, seeded(5));
  check("20 slides can't make a 2048", early.alive && !early.reached && early.points > 0);
});

section("Random boards", () => {
  const rand = seeded(11), boards = Array.from({ length: 150 }, () => G.randomBoard(rand));
  check("each is a board with a choice to make", boards.every((b) => G.isBoard(b) && [0, 1, 2, 3].filter((d) => G.slide(b, d).moved).length > 1));
  check("8 to 11 tiles, the biggest from 128 to 1024", boards.every((b) => { const n = b.filter(Boolean).length; return n >= 8 && n <= 11 && G.biggest(b) >= 7 && G.biggest(b) <= 10; }));
  eq("no two the same", new Set(boards.map(String)).size, 150);
});

section("In words", () => {
  const say = (list, dir) => G.describe(P(list), dir);
  eq("nothing moves", say([2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 3), null);
  eq("a join", say([4, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 3).text, "Makes an 8. Leaves 15 squares free.");
  eq("two joins", say([4, 4, 0, 0, 16, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 3).text, "Makes a 32 and an 8. Leaves 14 squares free.");
  eq("the big tile leaves its corner", say([128, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 2], 1).text, "Makes a 4. Leaves 14 squares free. Puts your 128 in a corner.".replace(" Puts your 128 in a corner.", ""));
  eq("out of the corner", say([128, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 4, 0, 0, 0], 2).text, "Joins nothing. Leaves 13 squares free. Moves your 128 out of its corner.");
  // The risk against trying both tiles.
  let good = true, seen = 0;
  for (let k = 0; k < 4000; k++) {
    const b = anyBoard(0.95, 9), dir = k % 4, d = G.describe(b, dir);
    if (!d) continue;
    const { board } = G.slide(b, dir), open = G.emptyIn(board);
    let risk = 0;
    for (const i of open) for (const [p, w] of [[1, 0.9], [2, 0.1]]) if (!G.canMove(board.map((v, j) => (j === i ? p : v)))) risk += w / open.length;
    if (Math.abs(risk - d.risk) > 1e-9) good = false;
    if (risk) seen++;
  }
  check("the risk of the next tile ending the game is right", good && seen > 20, seen);
});
done();
