/**
 * TextArea Save - Content Script (Manifest V3)
 *
 * ページロード時に全textareaの内容を chrome.storage.local に保存し、
 * 画面右上の履歴パネルから過去50件を選択・復元できる。
 * (SQLite WASM → chrome.storage.local に変更)
 */

(async function () {
  "use strict";

  // textareaが存在しないページでは即終了
  const textareaList = document.querySelectorAll("textarea");
  if (textareaList.length === 0) return;

  // ========== 定数 ==========
  const STORAGE_KEY = "textarea_save_history";
  const MAX_PER_URL = 50;   // URLごとの最大履歴件数
  const MAX_TOTAL   = 1000; // 全体の最大件数

  // ========== chrome.storage.local ラッパー ==========
  function storageGet(keys) {
    return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
  }

  // エラーハンドリング付きのセット処理
  function storageSet(data) {
    return new Promise((resolve, reject) => {
      chrome.storage.local.set(data, () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve();
        }
      });
    });
  }

  // ========== 全履歴オブジェクト取得 ==========
  // 形式: { [url]: [{id, data, created_at}, ...] }
  async function getAllHistory() {
    const result = await storageGet([STORAGE_KEY]);
    return result[STORAGE_KEY] || {};
  }

  // ========== 保存 ==========
  async function saveTextareas() {
    const data = Array.from(document.querySelectorAll("textarea")).map(
      (ta, index) => ({ index, value: ta.value })
    );
    const url = location.href;
    const id = Date.now();
    const created_at = new Date().toISOString();

    const allHistory = await getAllHistory();
    const urlHistory = allHistory[url] || [];

    // 新しいエントリを先頭に追加
    urlHistory.unshift({ id, data: JSON.stringify(data), created_at });

    // URLごとの上限チェック
    if (urlHistory.length > MAX_PER_URL) {
      urlHistory.splice(MAX_PER_URL);
    }

    allHistory[url] = urlHistory;

    // 全体の上限チェック（超過分は各URLの末尾から削除）
    const totalCount = Object.values(allHistory).reduce(
      (sum, arr) => sum + arr.length, 0
    );
    if (totalCount > MAX_TOTAL) {
      let excess = totalCount - MAX_TOTAL;
      for (const u of Object.keys(allHistory)) {
        while (allHistory[u].length > 1 && excess > 0) {
          allHistory[u].pop();
          excess--;
        }
        if (excess <= 0) break;
      }
    }

    await storageSet({ [STORAGE_KEY]: allHistory });
  }

  // ========== URL履歴取得（最大50件） ==========
  async function fetchHistory() {
    const allHistory = await getAllHistory();
    return (allHistory[location.href] || []).slice(0, MAX_PER_URL);
  }

  // ========== 復元 ==========
  async function restoreHistory(id) {
    const allHistory = await getAllHistory();
    const urlHistory = allHistory[location.href] || [];
    const entry = urlHistory.find((e) => e.id === id);
    if (!entry) return;

    const items = JSON.parse(entry.data);
    const textareas = document.querySelectorAll("textarea");
    items.forEach(({ index, value }) => {
      if (textareas[index] !== undefined) {
        textareas[index].value = value;
      }
    });
  }

  // ========== JSTフォーマット ==========
  function formatJST(isoString) {
    const d = new Date(isoString);
    return new Intl.DateTimeFormat("ja-JP", {
      timeZone: "Asia/Tokyo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    })
      .format(d)
      .replace(/\//g, "/");
  }

  // ========== UI スタイル注入 ==========
  function injectStyles() {
    if (document.getElementById("__tsp-style__")) return;
    const style = document.createElement("style");
    style.id = "__tsp-style__";
    style.textContent = `
      #__textarea-save-panel__ {
        position: fixed;
        top: 16px;
        right: 16px;
        z-index: 2147483647;
        width: 290px;
        background: linear-gradient(145deg, #0f0f1a 0%, #1a1a2e 50%, #16213e 100%);
        border: 1px solid rgba(139, 92, 246, 0.35);
        border-radius: 14px;
        box-shadow:
          0 20px 60px rgba(0,0,0,0.6),
          0 0 0 1px rgba(255,255,255,0.04),
          inset 0 1px 0 rgba(255,255,255,0.08);
        font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
        font-size: 13px;
        color: #e2e8f0;
        overflow: hidden;
        transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
        backdrop-filter: blur(20px);
      }
      #__textarea-save-panel__.tsp-collapsed .tsp-body {
        display: none;
      }
      #__textarea-save-panel__ .tsp-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 11px 15px;
        background: linear-gradient(135deg,
          rgba(139,92,246,0.25) 0%,
          rgba(59,130,246,0.15) 100%);
        border-bottom: 1px solid rgba(139,92,246,0.2);
        cursor: grab;
        user-select: none;
      }
      #__textarea-save-panel__ .tsp-header:active {
        cursor: grabbing;
      }
      #__textarea-save-panel__ .tsp-title {
        font-weight: 700;
        font-size: 12.5px;
        letter-spacing: 0.5px;
        color: #c4b5fd;
        display: flex;
        align-items: center;
        gap: 6px;
      }
      #__textarea-save-panel__ .tsp-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #4ade80;
        box-shadow: 0 0 6px #4ade80;
        animation: tsp-pulse 2s ease-in-out infinite;
        flex-shrink: 0;
      }
      @keyframes tsp-pulse {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.5; transform: scale(0.8); }
      }
      #__textarea-save-panel__ .tsp-toggle {
        background: rgba(255,255,255,0.08);
        border: 1px solid rgba(255,255,255,0.1);
        color: #94a3b8;
        width: 24px;
        height: 24px;
        border-radius: 7px;
        cursor: pointer;
        font-size: 12px;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all 0.2s;
        padding: 0;
        line-height: 1;
        flex-shrink: 0;
      }
      #__textarea-save-panel__ .tsp-toggle:hover {
        background: rgba(255,255,255,0.15);
        color: #e2e8f0;
        border-color: rgba(255,255,255,0.2);
      }
      #__textarea-save-panel__ .tsp-body {
        padding: 14px 15px 15px;
      }
      #__textarea-save-panel__ .tsp-label {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.8px;
        text-transform: uppercase;
        color: #64748b;
        margin-bottom: 7px;
      }
      #__textarea-save-panel__ .tsp-select-wrap {
        position: relative;
        margin-bottom: 12px;
      }
      #__textarea-save-panel__ select {
        width: 100%;
        background: rgba(255,255,255,0.04);
        border: 1px solid rgba(139,92,246,0.25);
        border-radius: 9px;
        color: #e2e8f0;
        padding: 8px 12px;
        font-size: 12px;
        cursor: pointer;
        outline: none;
        transition: border-color 0.2s, box-shadow 0.2s;
        font-family: inherit;
        appearance: auto;
        box-sizing: border-box;
      }
      #__textarea-save-panel__ select:focus {
        border-color: rgba(139,92,246,0.6);
        box-shadow: 0 0 0 3px rgba(139,92,246,0.15);
      }
      #__textarea-save-panel__ select option {
        background: #1a1a2e;
        color: #e2e8f0;
        padding: 4px;
      }
      #__textarea-save-panel__ .tsp-actions {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-bottom: 10px;
      }
      #__textarea-save-panel__ .tsp-btn {
        padding: 9px 0;
        border: none;
        border-radius: 9px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
        letter-spacing: 0.4px;
        font-family: inherit;
        width: 100%;
        display: block;
        text-align: center;
      }
      #__textarea-save-panel__ .tsp-btn-primary {
        background: linear-gradient(135deg, #8b5cf6 0%, #6366f1 50%, #3b82f6 100%);
        color: #fff;
        box-shadow: 0 3px 12px rgba(139,92,246,0.4), inset 0 1px 0 rgba(255,255,255,0.15);
      }
      #__textarea-save-panel__ .tsp-btn-primary:hover:not(:disabled) {
        transform: translateY(-2px);
        box-shadow: 0 6px 20px rgba(139,92,246,0.6), inset 0 1px 0 rgba(255,255,255,0.15);
      }
      #__textarea-save-panel__ .tsp-btn-primary:active:not(:disabled) {
        transform: translateY(0);
        box-shadow: 0 2px 8px rgba(139,92,246,0.4);
      }
      #__textarea-save-panel__ .tsp-btn:disabled {
        opacity: 0.35;
        cursor: not-allowed;
      }
      #__textarea-save-panel__ .tsp-status {
        font-size: 11px;
        font-weight: 500;
        text-align: center;
        min-height: 14px;
        transition: all 0.3s;
      }
      #__textarea-save-panel__ .tsp-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-top: 8px;
        border-top: 1px solid rgba(255,255,255,0.05);
      }
      #__textarea-save-panel__ .tsp-count {
        font-size: 10.5px;
        color: #475569;
      }
      #__textarea-save-panel__ .tsp-version {
        font-size: 10px;
        color: #334155;
        letter-spacing: 0.3px;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // ========== パネル UI 構築 ==========
  function createPanel(rows) {
    const existing = document.getElementById("__textarea-save-panel__");
    if (existing) existing.remove();

    injectStyles();

    const panel = document.createElement("div");
    panel.id = "__textarea-save-panel__";
    panel.innerHTML = `
      <div class="tsp-header" id="tsp-header">
        <span class="tsp-title">
          <span class="tsp-dot"></span>
          TextArea Save
        </span>
        <button class="tsp-toggle" id="tsp-toggle-btn" title="パネルを閉じる">✕</button>
      </div>
      <div class="tsp-body">
        <div class="tsp-label">履歴を選択</div>
        <div class="tsp-select-wrap">
          <select id="tsp-select">
            ${
              rows.length === 0
                ? '<option value="" disabled selected>履歴がありません</option>'
                : rows
                    .map(
                      (r, i) =>
                        `<option value="${r.id}"${i === 0 ? " selected" : ""}>${formatJST(r.created_at)}</option>`
                    )
                    .join("")
            }
          </select>
        </div>
        <div class="tsp-actions">
          <button id="tsp-restore-btn" class="tsp-btn tsp-btn-primary" ${rows.length === 0 ? "disabled" : ""}>
            ↩ 復元する
          </button>
          <span id="tsp-status" class="tsp-status"></span>
        </div>
        <div class="tsp-footer">
          <span class="tsp-count">このURLの履歴: <strong>${rows.length}</strong>件</span>
          <span class="tsp-version">localStorage v4</span>
        </div>
      </div>
    `;

    document.documentElement.appendChild(panel);

    // ========== ドラッグ移動 ==========
    let isDragging = false;
    let ox = 0, oy = 0;
    const header = document.getElementById("tsp-header");

    header.addEventListener("mousedown", (e) => {
      if (e.target.id === "tsp-toggle-btn") return;
      isDragging = true;
      const rect = panel.getBoundingClientRect();
      ox = e.clientX - rect.left;
      oy = e.clientY - rect.top;
      panel.style.transition = "none";
    });

    document.addEventListener("mousemove", (e) => {
      if (!isDragging) return;
      let x = e.clientX - ox;
      let y = e.clientY - oy;
      x = Math.max(0, Math.min(window.innerWidth - panel.offsetWidth, x));
      y = Math.max(0, Math.min(window.innerHeight - panel.offsetHeight, y));
      panel.style.left = x + "px";
      panel.style.top = y + "px";
      panel.style.right = "auto";
    });

    document.addEventListener("mouseup", () => {
      if (isDragging) {
        isDragging = false;
        panel.style.transition = "";
      }
    });

    // ========== 折りたたみ ==========
    const toggleBtn = document.getElementById("tsp-toggle-btn");
    toggleBtn.addEventListener("click", () => {
      panel.classList.toggle("tsp-collapsed");
      const collapsed = panel.classList.contains("tsp-collapsed");
      toggleBtn.textContent = collapsed ? "＋" : "✕";
      toggleBtn.title = collapsed ? "パネルを開く" : "パネルを閉じる";
    });

    // ========== 復元ボタン ==========
    const restoreBtn = document.getElementById("tsp-restore-btn");
    const statusEl   = document.getElementById("tsp-status");
    const selectEl   = document.getElementById("tsp-select");

    if (restoreBtn && statusEl && selectEl) {
      restoreBtn.addEventListener("click", async () => {
        const id = parseInt(selectEl.value, 10);
        if (!id) return;

        restoreBtn.disabled = true;
        statusEl.textContent = "復元中...";
        statusEl.style.color = "#fbbf24";

        try {
          await restoreHistory(id);
          statusEl.textContent = "✓ 復元完了";
          statusEl.style.color = "#4ade80";
        } catch (e) {
          statusEl.textContent = "✗ エラー発生";
          statusEl.style.color = "#f87171";
          console.error("[TextArea Save] 復元エラー:", e);
        }

        setTimeout(() => {
          statusEl.textContent = "";
          restoreBtn.disabled = rows.length === 0;
        }, 3000);
      });
    }
  }

  // ========== メイン処理 ==========
  try {
    await saveTextareas();
    const rows = await fetchHistory();
    createPanel(rows);
  } catch (err) {
    console.error("[TextArea Save] 初期化エラー:", err);
    // エラーがあっても空のパネルを表示
    createPanel([]);
  }
})();
