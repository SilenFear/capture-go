// 畫面與操作。連線時只有開房方呼叫 Game.applyMove，加入方只送請求、只畫裁判傳回來的狀態。
(() => {
  const $ = (id) => document.getElementById(id);
  const NS = "http://www.w3.org/2000/svg";
  const { SIZE, CELLS, GOAL, BLACK, WHITE, other } = Game;
  const CAT = { [BLACK]: "黑貓", [WHITE]: "白貓" };

  let mode = null; // "local" | "host" | "guest"
  let state = null;
  let myColor = BLACK;
  let names = { host: "開房方", guest: "加入方" };
  let ready = { host: false, guest: false }; // 誰按了「再來一局」
  let connected = false;
  let offline = false;
  let drawnMove = -1;
  let noticeTimer = 0;

  const nickname = () => $("nick").value.trim().slice(0, 12);
  const clean = (name, fallback) => (typeof name === "string" && name.trim().slice(0, 12)) || fallback;

  function el(tag, attrs, parent) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    parent.appendChild(node);
    return node;
  }

  const xy = (cell) => ({ x: 50 + (cell % SIZE) * 100, y: 50 + Math.floor(cell / SIZE) * 100 });

  function buildBoard() {
    let d = "";
    for (let i = 0; i < SIZE; i++) d += `M50 ${50 + i * 100}H850M${50 + i * 100} 50V850`;
    $("grid").setAttribute("d", d);
    for (const cell of [20, 24, 40, 56, 60]) {
      const { x, y } = xy(cell);
      el("circle", { cx: x, cy: y, r: 8 }, $("stars"));
    }
    for (let cell = 0; cell < CELLS; cell++) {
      const { x, y } = xy(cell);
      const hit = el("rect", {
        class: "hit", x: x - 50, y: y - 50, width: 100, height: 100, tabindex: 0, role: "button",
        "data-cell": cell,
        "aria-label": `第 ${Math.floor(cell / SIZE) + 1} 列第 ${(cell % SIZE) + 1} 欄`,
      }, $("hits"));
      hit.addEventListener("click", () => act({ action: "place", cell }));
      hit.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); act({ action: "place", cell }); }
      });
    }
  }

  function notice(text) {
    clearTimeout(noticeTimer);
    $("notice").textContent = text;
    if (text) noticeTimer = setTimeout(() => { $("notice").textContent = ""; }, 3500);
  }

  function renderStones() {
    const layer = $("stones");
    layer.textContent = "";
    state.board.forEach((color, cell) => {
      if (!color) return;
      const { x, y } = xy(cell);
      el("use", { href: color === BLACK ? "#cat-black" : "#cat-white", transform: `translate(${x} ${y})` }, layer);
      if (cell === state.last) el("circle", { cx: x, cy: y + 33, r: 8, fill: "#e5532f", stroke: "#fff", "stroke-width": 2 }, layer);
    });
    for (const cell of state.removed) {
      const { x, y } = xy(cell);
      el("text", { class: "gone", x, y: y + 20 }, layer).textContent = "🐾";
    }
  }

  function statusText() {
    if (offline) return "對手已離線";
    if (!state) return mode === "host" ? "等待對手加入…" : "連線中…";
    const r = state.result;
    if (r) {
      const score = `${state.captures[BLACK]}：${state.captures[WHITE]}`;
      const why = r.reason === "capture" ? `提滿 ${GOAL} 子` : `雙方虛手，提子 ${score}`;
      if (!r.winner) return `和局（${why}）`;
      const who = mode === "local" ? `${CAT[r.winner]}獲勝` : r.winner === myColor ? "你贏了" : "你輸了";
      return `${who}！（${CAT[r.winner]}・${why}）`;
    }
    const passed = state.lastAction && state.lastAction.type === "pass" ? `${CAT[state.lastAction.color]}虛手。` : "";
    if (mode === "local") return `${passed}輪到${CAT[state.turn]}`;
    return `${passed}${state.turn === myColor ? "輪到你" : "輪到對手"}（${CAT[state.turn]}）`;
  }

  function renderPlayers() {
    const meRole = mode === "guest" ? "guest" : "host";
    const list = mode === "local"
      ? [{ color: BLACK, name: "黑貓" }, { color: WHITE, name: "白貓" }]
      : [
          { color: myColor, name: `${names[meRole]}（你）` },
          { color: other(myColor), name: names[meRole === "host" ? "guest" : "host"] },
        ].sort((a, b) => a.color - b.color);
    list.forEach((p, i) => {
      const box = $(i === 0 ? "p1" : "p2");
      box.querySelector(".name").textContent = p.name;
      box.querySelector(".count").textContent = `${CAT[p.color]}・提子 ${state ? state.captures[p.color] : 0}/${GOAL}`;
      box.classList.toggle("active", !!state && !state.result && !offline && state.turn === p.color);
    });
  }

  function render() {
    if (!mode) return;
    renderPlayers();
    $("status").textContent = statusText();
    if (state) {
      if (state.moveNo !== drawnMove) { drawnMove = state.moveNo; renderStones(); }
    } else {
      $("stones").textContent = "";
    }
    const over = !!(state && state.result);
    $("btn-pass").hidden = over || offline;
    $("btn-pass").disabled = !state || (mode !== "local" && state.turn !== myColor);
    const mine = mode === "guest" ? ready.guest : ready.host;
    const theirs = mode === "guest" ? ready.host : ready.guest;
    $("btn-restart").hidden = !over || offline;
    $("btn-restart").disabled = mode !== "local" && mine;
    $("btn-restart").textContent = mode !== "local" && mine ? "等待對手同意…"
      : mode !== "local" && theirs ? "對手想再來一局，按我開始" : "再來一局";
  }

  function newGame(color) {
    state = Game.createState();
    myColor = color;
    ready = { host: false, guest: false };
    drawnMove = -1;
    notice("");
  }

  // 開房方把裁判算好的完整狀態傳給加入方，自己也重畫
  function broadcast() {
    Net.send({ type: "state", state, colors: { host: myColor, guest: other(myColor) }, ready });
    render();
  }

  function act(move) {
    if (!mode || offline) return;
    if (!state) return notice("對手還沒加入");
    if (mode === "guest") return void Net.send({ type: "move", move });
    const color = mode === "local" ? state.turn : myColor;
    const result = Game.applyMove(state, color, move);
    if (!result.ok) return notice(result.reason);
    state = result.state;
    notice("");
    if (mode === "host") broadcast();
    else render();
  }

  function startIfBothReady() {
    if (ready.host && ready.guest) newGame(other(myColor)); // 先手輪流換
    broadcast();
  }

  function restart() {
    if (!state || !state.result || offline) return;
    if (mode === "local") { newGame(BLACK); return render(); }
    if (mode === "guest") {
      ready.guest = true;
      Net.send({ type: "restart" });
      return render();
    }
    ready.host = true;
    startIfBothReady();
  }

  // 開房方只接受 hello、move、restart；加入方送來的棋盤一律不採用
  function hostMessage(msg) {
    if (msg.type === "hello" && !connected) {
      connected = true;
      names.guest = clean(msg.name, "加入方");
      $("invite").hidden = true;
      Net.send({ type: "hello", name: names.host });
      newGame(BLACK);
      broadcast();
    } else if (msg.type === "move" && connected) {
      const result = Game.applyMove(state, other(myColor), msg.move);
      if (!result.ok) return void Net.send({ type: "reject", reason: result.reason });
      state = result.state;
      broadcast();
    } else if (msg.type === "restart" && connected && state.result) {
      ready.guest = true;
      startIfBothReady();
    }
  }

  function guestMessage(msg) {
    if (msg.type === "hello") {
      names.host = clean(msg.name, "開房方");
    } else if (msg.type === "state") {
      if (state && msg.state.moveNo !== state.moveNo) notice(""); // 棋局前進了，舊的提示清掉
      if (state && msg.state.moveNo < state.moveNo) drawnMove = -1; // 新的一局
      state = msg.state;
      myColor = msg.colors.guest;
      ready = msg.ready;
      connected = true;
    } else if (msg.type === "reject") {
      if (!connected) { showHome(); return notice(msg.reason); }
      notice(msg.reason);
    }
    render();
  }

  function showGame(nextMode) {
    mode = nextMode;
    state = null;
    connected = false;
    offline = false;
    ready = { host: false, guest: false };
    myColor = BLACK;
    names = { host: "開房方", guest: "加入方" };
    drawnMove = -1;
    $("home").hidden = true;
    $("game").hidden = false;
    $("invite").hidden = true;
    notice("");
  }

  function showHome() {
    mode = null;
    Net.close();
    $("game").hidden = true;
    $("home").hidden = false;
    document.querySelector("header").after($("notice"));
    notice("");
    history.replaceState(null, "", location.pathname);
  }

  // #notice 首頁和遊戲畫面共用，進遊戲時移回狀態列下面
  const placeNotice = () => $("status").after($("notice"));

  const handlers = (onMessage) => ({
    message: onMessage,
    offline: () => {
      offline = true;
      $("invite").hidden = true;
      render();
    },
    error: (text) => {
      showHome();
      notice(text);
    },
  });

  function hostRoom() {
    showGame("host");
    placeNotice();
    names.host = nickname() || "開房方";
    render();
    Net.host(handlers(hostMessage), (code) => {
      if (mode !== "host" || connected) return;
      $("room-code").textContent = code;
      $("invite-link").value = `${location.origin}${location.pathname}?room=${code}`;
      $("invite").hidden = false;
    });
  }

  function joinRoom(code) {
    code = code.trim().toUpperCase();
    if (!/^[A-HJ-NP-Z2-9]{4}$/.test(code)) return notice("請輸入 4 碼房間代碼（不含 0、O、1、I）");
    showGame("guest");
    placeNotice();
    names.guest = nickname() || "加入方";
    render();
    Net.join(code, handlers(guestMessage), () => Net.send({ type: "hello", name: names.guest }));
  }

  $("btn-host").addEventListener("click", hostRoom);
  $("btn-join").addEventListener("click", () => joinRoom($("code").value));
  $("code").addEventListener("keydown", (e) => e.key === "Enter" && joinRoom($("code").value));
  $("btn-local").addEventListener("click", () => {
    Net.close();
    showGame("local");
    placeNotice();
    newGame(BLACK);
    render();
  });
  $("btn-pass").addEventListener("click", () => act({ action: "pass" }));
  $("btn-restart").addEventListener("click", restart);
  $("btn-home").addEventListener("click", showHome);
  $("btn-copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("invite-link").value);
      notice("已複製邀請連結");
    } catch {
      $("invite-link").select();
      notice("請按 Ctrl+C（Mac 是 ⌘C）複製");
    }
  });

  buildBoard();
  document.querySelector("header").after($("notice"));
  const room = new URLSearchParams(location.search).get("room");
  if (room) joinRoom(room);
})();
