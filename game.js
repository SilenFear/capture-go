// 吃子圍棋的規則。全部是純函式：不碰畫面、不碰連線，也不會改到傳進來的狀態。
// 連線對戰時只有開房方（裁判）會呼叫這個檔案的函式。
const Game = (() => {
  const SIZE = 9;
  const CELLS = SIZE * SIZE;
  const GOAL = 3;
  const EMPTY = 0;
  const BLACK = 1;
  const WHITE = 2;

  const other = (color) => (color === BLACK ? WHITE : BLACK);

  // 建立開局狀態。棋盤是長度 81 的陣列，第 row * 9 + col 格是一個交叉點。
  function createState() {
    return {
      board: new Array(CELLS).fill(EMPTY),
      turn: BLACK,
      captures: { [BLACK]: 0, [WHITE]: 0 }, // 各方提掉對方幾子
      passes: 0, // 連續虛手次數
      last: null, // 最後一子的位置；虛手時是 null
      lastAction: null, // { color, type: "place" | "pass" }
      removed: [], // 最後一步提走的位置
      moveNo: 0,
      result: null, // { winner: 1 | 2 | 0（和局）, reason: "capture" | "passes" }
    };
  }

  function neighbors(cell) {
    const row = Math.floor(cell / SIZE);
    const col = cell % SIZE;
    const list = [];
    if (row > 0) list.push(cell - SIZE);
    if (row < SIZE - 1) list.push(cell + SIZE);
    if (col > 0) list.push(cell - 1);
    if (col < SIZE - 1) list.push(cell + 1);
    return list;
  }

  // 找出 cell 所在的整塊棋，以及這塊棋有幾口氣。
  function groupAt(board, cell) {
    const color = board[cell];
    const stones = new Set([cell]);
    const liberties = new Set();
    const queue = [cell];
    while (queue.length) {
      for (const next of neighbors(queue.pop())) {
        if (board[next] === EMPTY) liberties.add(next);
        else if (board[next] === color && !stones.has(next)) {
          stones.add(next);
          queue.push(next);
        }
      }
    }
    return { stones: [...stones], liberties: liberties.size };
  }

  // 假設 color 下在 cell：先提走對方沒有氣的棋塊，再看自己有沒有氣。
  function place(board, cell, color) {
    const next = board.slice();
    next[cell] = color;
    const removed = new Set();
    for (const n of neighbors(cell)) {
      if (next[n] !== other(color) || removed.has(n)) continue;
      const group = groupAt(next, n);
      if (group.liberties === 0) group.stones.forEach((s) => removed.add(s));
    }
    removed.forEach((s) => { next[s] = EMPTY; });
    return { board: next, removed: [...removed], liberties: groupAt(next, cell).liberties };
  }

  // 檢查一步合不合法。合法回傳 null，不合法回傳中文原因。
  function checkMove(state, color, move) {
    if (state.result) return "這一局已經結束了";
    if (color !== state.turn) return "還沒輪到你";
    if (!move || (move.action !== "place" && move.action !== "pass")) return "看不懂這一步";
    if (move.action === "pass") return null;
    if (!Number.isInteger(move.cell) || move.cell < 0 || move.cell >= CELLS) return "這個位置不在棋盤上";
    if (state.board[move.cell] !== EMPTY) return "這裡已經有貓了";
    if (place(state.board, move.cell, color).liberties === 0) return "不能下在這裡：下了自己會沒有氣（禁止自殺）";
    return null;
  }

  // 判斷勝負：提滿 3 子獲勝；雙方連續虛手時比提子數，一樣多是和局。
  function judge(captures, passes) {
    for (const color of [BLACK, WHITE]) {
      if (captures[color] >= GOAL) return { winner: color, reason: "capture" };
    }
    if (passes < 2) return null;
    const diff = captures[BLACK] - captures[WHITE];
    return { winner: diff > 0 ? BLACK : diff < 0 ? WHITE : 0, reason: "passes" };
  }

  // 套用一步。回傳 { ok: true, state } 或 { ok: false, reason }。
  function applyMove(state, color, move) {
    const reason = checkMove(state, color, move);
    if (reason) return { ok: false, reason };

    const isPass = move.action === "pass";
    const played = isPass
      ? { board: state.board.slice(), removed: [] }
      : place(state.board, move.cell, color);
    const captures = { ...state.captures, [color]: state.captures[color] + played.removed.length };
    const passes = isPass ? state.passes + 1 : 0;
    return {
      ok: true,
      state: {
        board: played.board,
        turn: other(color),
        captures,
        passes,
        last: isPass ? null : move.cell,
        lastAction: { color, type: move.action },
        removed: played.removed,
        moveNo: state.moveNo + 1,
        result: judge(captures, passes),
      },
    };
  }

  return { SIZE, CELLS, GOAL, EMPTY, BLACK, WHITE, other, createState, groupAt, checkMove, applyMove };
})();

if (typeof module !== "undefined") module.exports = Game;
