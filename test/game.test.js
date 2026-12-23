// 執行：node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const G = require("../game.js");

const at = (row, col) => row * 9 + col;
const put = (row, col) => ({ action: "place", cell: at(row, col) });
const PASS = { action: "pass" };

// 依序下棋，黑白輪流；每一步都必須合法。
function play(moves, state = G.createState()) {
  for (const m of moves) {
    const r = G.applyMove(state, state.turn, m);
    assert.ok(r.ok, r.reason);
    state = r.state;
  }
  return state;
}
// 直接擺出盤面：X 黑、O 白
function setup(rows, extra = {}) {
  const s = G.createState();
  rows.forEach((line, r) => [...line].forEach((ch, c) => { s.board[at(r, c)] = ch === "X" ? 1 : ch === "O" ? 2 : 0; }));
  return { ...s, ...extra };
}

test("黑方先下，之後輪流", () => {
  const s = G.createState();
  assert.equal(s.turn, G.BLACK);
  assert.equal(play([put(4, 4)]).turn, G.WHITE);
  assert.equal(G.applyMove(s, G.WHITE, put(0, 0)).reason, "還沒輪到你");
});

test("有子的位置、棋盤外、格式錯誤都拒絕，而且狀態不變", () => {
  const s = play([put(4, 4)]);
  const before = JSON.stringify(s);
  assert.match(G.applyMove(s, G.WHITE, put(4, 4)).reason, /已經有貓/);
  for (const cell of [-1, 81, 1.5, "3", null, undefined]) {
    assert.match(G.applyMove(s, G.WHITE, { action: "place", cell }).reason, /不在棋盤上/);
  }
  assert.ok(!G.applyMove(s, G.WHITE, null).ok);
  assert.ok(!G.applyMove(s, G.WHITE, { action: "x" }).ok);
  assert.equal(JSON.stringify(s), before);
});

test("圍住單子立刻提走，提子數加一", () => {
  const s = play([put(0, 1), put(0, 0), put(1, 0)]);
  assert.equal(s.board[at(0, 0)], 0);
  assert.deepEqual(s.removed, [at(0, 0)]);
  assert.equal(s.captures[G.BLACK], 1);
  assert.equal(s.result, null);
});

test("棋塊邊緣不會跨行相連", () => {
  // (0,8) 和 (1,0) 編號相鄰但不相連
  const s = setup(["........O", "X........"]);
  assert.equal(G.groupAt(s.board, at(0, 8)).liberties, 2);
  assert.equal(G.groupAt(s.board, at(1, 0)).liberties, 3);
});

test("相連的一塊整塊提走", () => {
  const s = setup(["OO.......", "XX......."]);
  const r = G.applyMove(s, G.BLACK, put(0, 2));
  assert.deepEqual(r.state.removed.sort(), [0, 1]);
  assert.equal(r.state.captures[G.BLACK], 2);
});

test("一步同時提兩塊", () => {
  const s = setup(["O.O......", "X.X......", "........."]);
  s.board[at(0, 3)] = 1;
  const r = G.applyMove(s, G.BLACK, put(0, 1));
  assert.equal(r.state.captures[G.BLACK], 2);
});

test("禁止自殺：單子和整塊都拒絕", () => {
  const single = setup([".O.......", "O........"]);
  assert.match(G.applyMove(single, G.BLACK, put(0, 0)).reason, /自殺/);
  const block = setup(["X.O......", "OO......."]);
  assert.match(G.applyMove(block, G.BLACK, put(0, 1)).reason, /自殺/);
});

test("看起來沒有氣、但提得到對方，就可以下", () => {
  const s = setup([".OX......", "OX.......", "X........"]);
  const r = G.applyMove(s, G.BLACK, put(0, 0));
  assert.ok(r.ok);
  assert.equal(r.state.captures[G.BLACK], 2);
  assert.equal(r.state.board[0], G.BLACK);
});

test("累計提滿 3 子立刻獲勝，之後不能再下", () => {
  const s = setup(["O........", "X........"], { captures: { 1: 2, 2: 2 } });
  const r = G.applyMove(s, G.BLACK, put(0, 1));
  assert.deepEqual(r.state.result, { winner: G.BLACK, reason: "capture" });
  assert.match(G.applyMove(r.state, G.WHITE, put(5, 5)).reason, /已經結束/);
});

test("白方也能提子獲勝，一次提超過 3 子也算", () => {
  const s = setup(["XXXX.....", "OOOO....."], { turn: G.WHITE });
  const r = G.applyMove(s, G.WHITE, put(0, 4));
  assert.equal(r.state.captures[G.WHITE], 4);
  assert.equal(r.state.result.winner, G.WHITE);
});

test("雙方連續虛手：比提子數，一樣多是和局", () => {
  assert.deepEqual(play([PASS, PASS]).result, { winner: 0, reason: "passes" });
  const s = play([put(0, 1), put(0, 0), put(1, 0), PASS, PASS]);
  assert.deepEqual(s.result, { winner: G.BLACK, reason: "passes" });
});

test("虛手中間有人下子就重新計算", () => {
  const s = play([PASS, put(4, 4), PASS]);
  assert.equal(s.passes, 1);
  assert.equal(s.result, null);
});

test("不會改到傳入的狀態", () => {
  const s = setup(["O........", "X........"]);
  const before = JSON.stringify(s);
  G.applyMove(s, G.BLACK, put(0, 1));
  assert.equal(JSON.stringify(s), before);
});
