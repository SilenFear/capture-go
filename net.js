// PeerJS 連線、訊息與心跳。這裡不判斷規則：收到的訊息交給 ui.js 處理。
const Net = (() => {
  const PREFIX = "jit1151-09-";
  const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 不用 0、O、1、I
  let session = null; // 目前這一次開房或加入；換掉之後，舊的回呼一律忽略

  const randomCode = () =>
    Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join("");

  function log(direction, msg) {
    if (msg.type !== "ping" && msg.type !== "pong") console.log(direction, JSON.stringify(msg));
  }

  function sendOn(conn, msg) {
    if (!conn || !conn.open) return;
    log("送出", msg);
    conn.send(msg);
  }

  function stop(s) {
    clearInterval(s.heartbeat);
    clearTimeout(s.timer);
  }

  function close() {
    const s = session;
    if (!s) return;
    session = null;
    stop(s);
    sendOn(s.conn, { type: "bye" });
    // 稍等一下再關，讓 bye 送得出去
    setTimeout(() => s.peer && s.peer.destroy(), 200);
  }

  function start(handlers) {
    close();
    if (typeof Peer === "undefined") {
      handlers.error("連線元件載入失敗，請檢查網路後重新整理");
      return null;
    }
    session = { peer: null, conn: null, handlers, heartbeat: 0, timer: 0, lastSeen: 0 };
    return session;
  }

  function lost(s) {
    if (session !== s) return;
    const { handlers } = s;
    close();
    handlers.offline();
  }

  function fail(s, text) {
    if (session !== s) return;
    const { handlers } = s;
    close();
    handlers.error(text);
  }

  // 把一條資料通道接上訊息處理和心跳
  function attach(s, conn) {
    s.conn = conn;
    s.lastSeen = Date.now();
    conn.on("data", (msg) => {
      if (session !== s || s.conn !== conn || !msg || typeof msg.type !== "string") return;
      s.lastSeen = Date.now();
      log("收到", msg);
      if (msg.type === "ping") sendOn(conn, { type: "pong", t: msg.t });
      else if (msg.type === "bye") lost(s);
      else if (msg.type !== "pong") s.handlers.message(msg);
    });
    conn.on("close", () => s.conn === conn && lost(s));
    conn.on("error", (err) => console.warn("資料通道錯誤", err));
    s.heartbeat = setInterval(() => {
      if (Date.now() - s.lastSeen > 6000) lost(s);
      else sendOn(conn, { type: "ping", t: Date.now() });
    }, 2000);
  }

  // 和 PeerJS 伺服器斷線：已經連上對手就不管；還在等對手才重新連線
  function watchServer(s, peer) {
    peer.on("disconnected", () => {
      if (session !== s || s.conn) return;
      setTimeout(() => session === s && !peer.destroyed && peer.disconnected && peer.reconnect(), 1500);
    });
  }

  const SERVER_ERRORS = {
    network: "連不上 PeerJS 伺服器，請檢查網路後再試",
    "server-error": "PeerJS 伺服器暫時有問題，請稍後再試",
    "browser-incompatible": "這個瀏覽器不支援 WebRTC",
  };

  // 開房。onReady(code) 在拿到房間代碼後呼叫。
  function host(handlers, onReady, tries = 0) {
    const s = start(handlers);
    if (!s) return;
    const code = randomCode();
    const peer = new Peer(PREFIX + code);
    s.peer = peer;
    watchServer(s, peer);
    peer.on("open", () => session === s && onReady(code));
    peer.on("connection", (conn) => {
      conn.on("open", () => {
        if (session !== s) return conn.close();
        if (s.conn === conn) return; // 同一條連線的 open 可能觸發兩次
        if (s.conn) {
          sendOn(conn, { type: "reject", reason: "房間已經滿了" });
          setTimeout(() => conn.close(), 500);
          return;
        }
        attach(s, conn);
      });
    });
    peer.on("error", (err) => {
      if (session !== s || s.conn) return console.warn("PeerJS", err.type);
      if (err.type === "unavailable-id" && tries < 5) return host(handlers, onReady, tries + 1);
      // 等人的時候網路閃斷：disconnected 事件會負責重連
      if (err.type === "network" && s.opened && !peer.destroyed) return;
      fail(s, SERVER_ERRORS[err.type] || `開房失敗（${err.type}）`);
    });
    peer.on("open", () => { s.opened = true; });
  }

  // 加入房間。onOpen() 在資料通道接通後呼叫。
  function join(code, handlers, onOpen) {
    const s = start(handlers);
    if (!s) return;
    const peer = new Peer();
    s.peer = peer;
    s.timer = setTimeout(() => fail(s, "連線逾時，請確認房間代碼後再試"), 20000);
    peer.on("open", () => {
      if (session !== s || s.conn || s.dialing) return;
      s.dialing = true;
      const conn = peer.connect(PREFIX + code, { reliable: true });
      conn.on("open", () => {
        if (session !== s) return conn.close();
        if (s.conn === conn) return;
        clearTimeout(s.timer);
        attach(s, conn);
        onOpen();
      });
    });
    peer.on("error", (err) => {
      if (session !== s || s.conn) return console.warn("PeerJS", err.type);
      fail(s, err.type === "peer-unavailable"
        ? "找不到這個房間，請確認代碼，或請對方重新開房"
        : SERVER_ERRORS[err.type] || `加入失敗（${err.type}）`);
    });
  }

  const send = (msg) => session && sendOn(session.conn, msg);

  window.addEventListener("pagehide", close);

  return { host, join, send, close };
})();
