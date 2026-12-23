# 吃子圍棋：校園貓咪地圖

雙人連線棋盤遊戲（第 9 題）。開房方當裁判，用 PeerJS（WebRTC）讓兩台瀏覽器直接對戰。

- 作者：資通四勤 121271020 周柏睿
- 遊玩網址：https://silenfear.github.io/capture-go/

## 規則

1. 9×9 棋盤，下在交叉點上，黑方（黑貓）先下。
2. 相連的同色棋子是一塊，上下左右相鄰的空點是它的「氣」；下完一子後，對方沒有氣的棋塊全部提走。
3. 下完會讓自己那一塊沒有氣、又提不到對方子的位置不能下（禁止自殺）。
4. 先累計提掉對方 3 子的一方獲勝。
5. 輪到的人可以按「虛手」不下；雙方連續虛手時遊戲結束，提子多的獲勝，一樣多是和局。

## 架構

| 檔案 | 負責什麼 |
|---|---|
| `index.html` | 首頁、遊戲畫面、貓咪與校園地圖的 SVG、底部署名 |
| `style.css` | 版面，寬 360px 的手機也能完整顯示棋盤 |
| `game.js` | 規則。純函式：建立開局、檢查一步、套用一步、判斷勝負 |
| `net.js` | PeerJS 開房與加入、收發 JSON、心跳與離線偵測 |
| `ui.js` | 畫面更新與操作、裁判流程 |
| `test/game.test.js` | 規則測試，執行 `node --test` |

### 開房方當裁判

只有開房方執行 `game.js`。加入方點棋盤時只送出 `move` 請求，不改自己的棋盤。開房方檢查後，合法就套用並把完整狀態用 `state` 傳給加入方，不合法就回 `reject` 和中文原因。開房方不接受加入方傳來的任何棋盤。

房間代碼是 4 碼（不含 0、O、1、I），PeerJS ID 是 `jit1151-09-代碼`。連線只傳暱稱和遊戲資料。

## 訊息格式

| type | 誰送給誰 | 欄位 | 例子 |
|---|---|---|---|
| `hello` | 雙方互送 | `name` 暱稱 | `{"type":"hello","name":"橘貓隊長"}` |
| `move` | 加入方 → 開房方 | `move.action`（`place` 或 `pass`）、`move.cell`（0–80） | `{"type":"move","move":{"action":"place","cell":40}}` |
| `state` | 開房方 → 加入方 | `state` 完整狀態、`colors` 雙方顏色（1 黑 2 白）、`ready` 誰要再來一局 | `{"type":"state","state":{…},"colors":{"host":1,"guest":2},"ready":{"host":false,"guest":false}}` |
| `reject` | 開房方 → 加入方 | `reason` | `{"type":"reject","reason":"還沒輪到你"}` |
| `restart` | 加入方 → 開房方 | 無（開房方的意願放在 `state.ready`） | `{"type":"restart"}` |
| `ping` / `pong` | 雙方，每 2 秒 | `t` 時間戳 | `{"type":"ping","t":1794644863125}` |
| `bye` | 離開的一方 → 另一方 | 無 | `{"type":"bye"}` |

`state` 的內容：`board`（81 格，0 空、1 黑、2 白）、`turn`、`captures`、`passes`、`last`、`lastAction`、`removed`（剛提走的位置）、`moveNo`、`result`。

超過 6 秒沒收到訊息、連線關閉或收到 `bye`，畫面顯示「對手已離線」。

## 本機執行與測試

```bash
python3 -m http.server 8765
```

用兩個視窗打開 http://localhost:8765/ ，一邊開房、一邊加入。

已測試：13 個規則測試通過；兩個分頁連線下完一局（提子、自殺被拒、提滿 3 子獲勝）、再來一局換先手、一邊離開後顯示離線、360px 寬度顯示。
