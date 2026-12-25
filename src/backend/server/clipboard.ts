import { Hono } from "hono"
import { getKvBinding } from "../internal/model/db"
import { getUserFromContext } from "./middlewares"

/**
 * 跨设备剪贴板同步
 *
 * - 页面：GET /clipboard（在 src/backend/index.ts 挂载，独立 HTML 页面）
 * - API：GET /api/clipboard 拉取 5 组文本；PUT /api/clipboard/item 保存单组
 * - 存储：复用现有 KV（ESA EdgeKV / Cloudflare KV / EdgeOne Blob），
 *   每组一个 key `openlistnext_clipboard_<n>`（EdgeKV 单值上限 1.8MB，
 *   单组文本上限 1MB UTF-8 字节，5 组拆开存避免总量超限），
 *   兼容读取旧单 key `openlistnext_clipboard`。不触碰 openlistnext_config。
 *   无 KV 时退回进程内存（重启丢失，仅开发环境）。
 * - 鉴权：复用 OpenList 登录 JWT，要求已登录且非 guest 游客，
 *   剪贴板内容敏感，不做公开读写。
 */

const CLIPBOARD_KV_KEY = "openlistnext_clipboard"
const SLOT_COUNT = 5
// 单组上限：1MB（UTF-8 字节）。EdgeKV 单值上限 1.8MB，留足 JSON 包装余量。
const MAX_TEXT_BYTES = 1000000
const slotKey = (i: number) => `${CLIPBOARD_KV_KEY}_${i}`
const textBytes = (t: string) => new TextEncoder().encode(t).length

type ClipboardData = { items: string[]; updated_at: string }

let memoryClipboard: ClipboardData | null = null

function emptyData(): ClipboardData {
  return {
    items: Array.from({ length: SLOT_COUNT }, () => ""),
    updated_at: new Date(0).toISOString(),
  }
}

function normalizeData(raw: any): ClipboardData {
  const items = Array.from({ length: SLOT_COUNT }, (_, i) =>
    typeof raw?.items?.[i] === "string" ? raw.items[i] : "",
  )
  return {
    items,
    updated_at:
      typeof raw?.updated_at === "string"
        ? raw.updated_at
        : new Date(0).toISOString(),
  }
}

async function kvGet(env: any, key: string): Promise<any> {
  const { binding, mode } = await getKvBinding(env)
  if (mode === "none" || !binding) return null
  let val: any = null
  if (mode === "blob") {
    val = await binding.get(key, { type: "json" }).catch(() => null)
    if (!val) val = await binding.get(key).catch(() => null)
  } else if (mode === "binding") {
    try { val = await binding.get(key, "text") } catch { val = await binding.get(key) }
    if (val == null) val = await binding.get(key)
  } else if (binding.type === "cf_rest") {
    const url = `https://api.cloudflare.com/client/v4/accounts/${binding.accountId}/storage/kv/namespaces/${binding.namespaceId}/values/${key}`
    const res = await fetch(url, { headers: { Authorization: `Bearer ${binding.token}` } })
    if (res.ok) val = await res.text()
  }
  if (val && typeof val.text === "function") val = await val.text()
  if (!val) return null
  return typeof val === "string" ? JSON.parse(val) : val
}

async function kvPut(env: any, key: string, data: any): Promise<void> {
  const { binding, mode } = await getKvBinding(env)
  if (mode === "none" || !binding) return
  const valStr = JSON.stringify(data)
  if (mode === "blob") {
    if (typeof binding.setJSON === "function") await binding.setJSON(key, data)
    else if (typeof binding.set === "function") await binding.set(key, valStr)
  } else if (mode === "binding") {
    if (typeof binding.put === "function") await binding.put(key, valStr)
    else if (typeof binding.set === "function") await binding.set(key, valStr)
  } else if (binding.type === "cf_rest") {
    const url = `https://api.cloudflare.com/client/v4/accounts/${binding.accountId}/storage/kv/namespaces/${binding.namespaceId}/values/${key}`
    const res = await fetch(url, {
      method: "PUT",
      headers: { Authorization: `Bearer ${binding.token}`, "Content-Type": "text/plain" },
      body: valStr,
    })
    if (!res.ok) throw new Error(`KV write failed: HTTP ${res.status}`)
  }
}

async function readClipboard(env: any): Promise<ClipboardData> {
  try {
    const slots = await Promise.all(
      Array.from({ length: SLOT_COUNT }, (_, i) => kvGet(env, slotKey(i)).catch(() => null)),
    )
    if (slots.some((v) => v && typeof v.text === "string")) {
      const items = slots.map((v) => (v && typeof v.text === "string" ? v.text : ""))
      const updated = slots.map((v) => v?.updated_at || "").sort().pop() || new Date(0).toISOString()
      const data = { items, updated_at: updated }
      memoryClipboard = data
      return data
    }
    // 兼容旧版单 key
    const legacy = await kvGet(env, CLIPBOARD_KV_KEY).catch(() => null)
    if (legacy) return normalizeData(legacy)
    return memoryClipboard ?? emptyData()
  } catch (err) {
    console.error("[Clipboard] read failed:", err)
    return memoryClipboard ?? emptyData()
  }
}

async function writeSlot(env: any, index: number, text: string, updated_at: string): Promise<void> {
  if (!memoryClipboard) memoryClipboard = emptyData()
  memoryClipboard.items[index] = text
  memoryClipboard.updated_at = updated_at
  await kvPut(env, slotKey(index), { text, updated_at })
}

async function requireLogin(c: any): Promise<boolean> {
  const user = await getUserFromContext(c)
  return !!user && !user.disabled && user.username !== "guest"
}

export const clipboardRouter = new Hono()

clipboardRouter.get("/", async (c) => {
  if (!(await requireLogin(c))) {
    return c.json({ code: 401, message: "请先登录", data: null }, 401)
  }
  const data = await readClipboard(c.env)
  return c.json({ code: 200, message: "success", data })
})

clipboardRouter.put("/item", async (c) => {
  if (!(await requireLogin(c))) {
    return c.json({ code: 401, message: "请先登录", data: null }, 401)
  }
  let body: any = null
  try {
    body = await c.req.json()
  } catch {
    return c.json({ code: 400, message: "请求体不是合法 JSON", data: null }, 400)
  }
  const index = body?.index
  const text = body?.text
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= SLOT_COUNT ||
    typeof text !== "string"
  ) {
    return c.json({ code: 400, message: "参数不合法", data: null }, 400)
  }
  const bytes = textBytes(text)
  if (bytes > MAX_TEXT_BYTES) {
    return c.json(
      {
        code: 400,
        message: `单组文本超限：当前 ${(bytes / 1024).toFixed(0)}KB / ${text.length} 字，上限 1MB（约 100 万字节），未保存`,
        data: null,
      },
      400,
    )
  }
  const updated_at = new Date().toISOString()
  try {
    await writeSlot(c.env, index, text, updated_at)
  } catch (err: any) {
    return c.json(
      { code: 500, message: `保存失败: ${err?.message || err}`, data: null },
      500,
    )
  }
  return c.json({ code: 200, message: "success", data: { index, updated_at } })
})

export const clipboardPageHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>剪贴板同步</title>
<style>
  * { box-sizing: border-box; }
  html, body { overflow-x: hidden; }
  body { font-family: system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; margin: 0; padding: 14px 12px calc(84px + env(safe-area-inset-bottom)); background: #f5f6f8; color: #222; -webkit-text-size-adjust: 100%; }
  .wrap { max-width: 760px; width: 100%; margin: 0 auto; }
  h1 { font-size: 20px; margin: 4px 0 4px; }
  .sub { color: #666; font-size: 13px; margin-bottom: 14px; }
  .count { color: #999; font-size: 12px; margin-top: 4px; text-align: right; }
  .count.over { color: #d4380d; font-weight: 600; }
  .slot { background: #fff; border: 1px solid #e3e5e8; border-radius: 10px; padding: 12px; margin-bottom: 12px; }
  .slot-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
  .slot-title { font-weight: 600; font-size: 14px; }
  .slot-state { color: #888; font-size: 12px; }
  textarea { width: 100%; min-height: 96px; max-height: 50vh; resize: vertical; overflow-y: auto; -webkit-overflow-scrolling: touch; border: 1px solid #d7dae0; border-radius: 8px; padding: 10px; font-size: 16px; line-height: 1.55; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  textarea:focus { outline: 2px solid #1890ff33; border-color: #1890ff; }
  .btns { display: flex; gap: 8px; margin-top: 8px; }
  .btns button { min-width: 0; }
  button { flex: 1 1 0; min-height: 48px; padding: 12px 4px; border: 1px solid #d7dae0; background: #fff; border-radius: 10px; font-size: 16px; cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent; transition: background .15s, color .15s, border-color .15s; }
  button:active { background: #eef4ff; }
  .primary { background: #1890ff; border-color: #1890ff; color: #fff; }
  button.done { background: #52c41a; border-color: #52c41a; color: #fff; }
  button.fail { background: #fff1f0; border-color: #ff4d4f; color: #d4380d; }
  #toast { position: fixed; left: 50%; bottom: calc(20px + env(safe-area-inset-bottom)); transform: translateX(-50%) translateY(16px); background: rgba(0,0,0,.82); color: #fff; font-size: 15px; padding: 10px 20px; border-radius: 999px; opacity: 0; pointer-events: none; transition: opacity .2s, transform .2s; z-index: 99; max-width: 86vw; text-align: center; }
  #toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
  #toast.err { background: rgba(180,30,10,.92); }
  #status { font-size: 13px; color: #555; min-height: 18px; margin: 6px 0 12px; }
  #status.err { color: #d4380d; }
  a { color: #1890ff; }
  .topbar { position: sticky; top: 0; z-index: 50; background: #f5f6f8; padding: 10px 0 10px; margin-bottom: 4px; }
  .topbar .row { display: flex; gap: 8px; }
  .topbar .row + .row { margin-top: 8px; }
  .seg button { min-height: 44px; padding: 8px 4px; font-size: 15px; }
  .seg button.active { background: #1890ff; border-color: #1890ff; color: #fff; font-weight: 600; }
  .topbar .big button { min-height: 52px; font-size: 17px; font-weight: 600; }
  .topbar-label { font-size: 13px; color: #666; margin-bottom: 6px; }
</style>
</head>
<body>
<div class="wrap">
  <h1>剪贴板同步</h1>
  <div class="sub">5 组文本跨设备同步，单组上限 1MB（约 33 万汉字）。输入后自动保存，其他设备打开本页即可看到；每 5 秒自动拉取最新。</div>
  <div class="topbar">
    <div class="topbar-label">上传 / 下载针对所选组（点文本框也会选中该组）：</div>
    <div class="row seg" id="seg"></div>
    <div class="row big">
      <button class="primary" id="btn-upload">⬆ 上传文件</button>
      <button id="btn-download">⬇ 下载文本</button>
    </div>
    <input type="file" id="file-input" accept=".txt,.md,.json,.log,.csv,.xml,.html,.htm,.js,.ts,.css,.ini,.yaml,.yml,.toml,text/plain" style="display:none">
  </div>
  <div id="status">加载中…</div>
  <div id="slots"></div>
</div>
<div id="toast"></div>
<script>
(function () {
  var SLOT_COUNT = 5;
  var token = sessionStorage.getItem("token") || localStorage.getItem("token") || "";
  var statusEl = document.getElementById("status");
  var slotsEl = document.getElementById("slots");
  var areas = [], states = [], counts = [], dirty = [], saveTimers = [], saving = [];
  var MAX_BYTES = 1000000;
  function byteLen(t) { return new Blob([t]).size; }
  function fmtSize(b) { return b < 1024 ? b + "B" : b < 1048576 ? (b/1024).toFixed(1) + "KB" : (b/1048576).toFixed(2) + "MB"; }
  function updateCount(idx) {
    var t = areas[idx].value, b = byteLen(t);
    counts[idx].textContent = t.length + " 字 · " + fmtSize(b) + " / 1MB";
    counts[idx].className = "count" + (b > MAX_BYTES ? " over" : "");
    return b;
  }
  function autoGrow(idx) {
    var a = areas[idx];
    a.style.height = "auto";
    a.style.height = Math.min(Math.max(a.scrollHeight, 96), Math.min(420, window.innerHeight * 0.5)) + "px";
  }
  function overLimit(idx) {
    var b = updateCount(idx);
    if (b > MAX_BYTES) {
      showToast("文本 " + (idx+1) + " 超限：" + fmtSize(b) + " / 1MB，未保存", true);
      setStatus("文本 " + (idx+1) + " 超过 1MB 上限，未保存，请删减后重试", true);
      states[idx].textContent = "超限未保存";
      return true;
    }
    return false;
  }
  var toastEl = document.getElementById("toast");
  var toastTimer = null;

  function setStatus(msg, isErr) {
    statusEl.textContent = msg;
    statusEl.className = isErr ? "err" : "";
  }
  // 底部 toast 反馈，手机上看得清；1.8 秒自动消失
  function showToast(msg, isErr) {
    toastEl.textContent = msg;
    toastEl.className = "show" + (isErr ? " err" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.className = ""; }, 1800);
  }
  // 按钮文字短暂变成结果（已复制/已粘贴/已清除/失败），1.5 秒恢复
  function flashBtn(btn, text, ok) {
    if (!btn) return;
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    clearTimeout(btn._flashTimer);
    btn.textContent = text;
    btn.classList.remove("done", "fail");
    btn.classList.add(ok ? "done" : "fail");
    btn._flashTimer = setTimeout(function () {
      btn.textContent = btn.dataset.label;
      btn.classList.remove("done", "fail");
    }, 1500);
  }
  function authHeaders() {
    return { "Content-Type": "application/json", "Authorization": token };
  }
  function needLogin() {
    setStatus("", true);
    statusEl.innerHTML = '未登录或登录已过期，请先 <a href="/@login">登录 OpenList</a> 后再打开本页。';
  }

  // 顶部上传/下载：组号选择 1-5
  var selected = 0;
  var segEl = document.getElementById("seg");
  var segBtns = [];
  function selectSlot(idx) {
    selected = idx;
    for (var j = 0; j < SLOT_COUNT; j++) {
      segBtns[j].className = j === idx ? "active" : "";
    }
  }
  for (var s = 0; s < SLOT_COUNT; s++) {
    (function (idx) {
      var b = document.createElement("button");
      b.textContent = "组 " + (idx + 1);
      b.addEventListener("click", function () { selectSlot(idx); });
      segEl.appendChild(b);
      segBtns[idx] = b;
    })(s);
  }
  selectSlot(0);

  var fileInput = document.getElementById("file-input");
  var uploadBtn = document.getElementById("btn-upload");
  var downloadBtn = document.getElementById("btn-download");

  uploadBtn.addEventListener("click", function () { fileInput.click(); });
  fileInput.addEventListener("change", function () {
    var file = fileInput.files && fileInput.files[0];
    fileInput.value = "";
    if (!file) return;
    var idx = selected;
    if (file.size > MAX_BYTES) {
      flashBtn(uploadBtn, "文件超限", false);
      showToast("文件 " + fmtSize(file.size) + " 超过单组 1MB 上限，未上传", true);
      setStatus("上传失败：文件超过 1MB 上限", true);
      return;
    }
    if (areas[idx].value && !confirm("文本 " + (idx + 1) + " 已有内容，上传将覆盖，确定吗？")) return;
    function onText(text) {
      areas[idx].value = text;
      updateCount(idx); autoGrow(idx);
      dirty[idx] = true;
      if (overLimit(idx)) { flashBtn(uploadBtn, "超限未保存", false); return; }
      save(idx);
      flashBtn(uploadBtn, "✓ 已上传", true);
      showToast("已上传到文本 " + (idx + 1) + " 并同步");
      setStatus("文件「" + file.name + "」已上传到文本 " + (idx + 1) + " 并同步");
      areas[idx].scrollIntoView({ behavior: "smooth", block: "center" });
    }
    function onErr(e) {
      flashBtn(uploadBtn, "上传失败", false);
      showToast("读取文件失败：" + (e && e.message ? e.message : e), true);
      setStatus("上传失败：无法读取该文件，请选文本类文件（.txt/.md/.json/.log 等）", true);
    }
    if (file.text) {
      file.text().then(onText, onErr);
    } else {
      var reader = new FileReader();
      reader.onload = function () { onText(String(reader.result || "")); };
      reader.onerror = function () { onErr(reader.error); };
      reader.readAsText(file);
    }
  });

  downloadBtn.addEventListener("click", function () {
    var idx = selected;
    var text = areas[idx].value;
    if (!text) {
      flashBtn(downloadBtn, "无内容", false);
      showToast("文本 " + (idx + 1) + " 是空的，无内容可下载", true);
      return;
    }
    var now = new Date();
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    var stamp = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + "-" +
      pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());
    var blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "clipboard-" + (idx + 1) + "-" + stamp + ".txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    flashBtn(downloadBtn, "✓ 已下载", true);
    showToast("文本 " + (idx + 1) + " 已下载");
    setStatus("文本 " + (idx + 1) + " 已下载为 " + a.download);
  });

  for (var i = 0; i < SLOT_COUNT; i++) {
    (function (idx) {
      var slot = document.createElement("div");
      slot.className = "slot";
      slot.innerHTML =
        '<div class="slot-head"><span class="slot-title">文本 ' + (idx + 1) + '</span>' +
        '<span class="slot-state"></span></div>' +
         '<textarea placeholder="在此输入长文本，或点「粘贴」从本机剪贴板填入"></textarea><div class="count"></div>' +
        '<div class="btns">' +
        '<button class="primary" data-act="copy">复制</button>' +
        '<button data-act="paste">粘贴</button>' +
        '<button data-act="clear">清除</button></div>';
      slotsEl.appendChild(slot);
      var area = slot.querySelector("textarea");
      areas[idx] = area;
      states[idx] = slot.querySelector(".slot-state");
      counts[idx] = slot.querySelector(".count");
      dirty[idx] = false;

      area.addEventListener("focus", function () { selectSlot(idx); });
      area.addEventListener("input", function () {
        dirty[idx] = true;
        states[idx].textContent = "未保存…";
        updateCount(idx); autoGrow(idx);
        clearTimeout(saveTimers[idx]);
        var delay = area.value.length > 50000 ? 1500 : 800;
        saveTimers[idx] = setTimeout(function () { save(idx); }, delay);
      });

      slot.querySelector('[data-act="copy"]').addEventListener("click", function () { copySlot(idx, this); });
      slot.querySelector('[data-act="paste"]').addEventListener("click", function () { pasteSlot(idx, this); });
      slot.querySelector('[data-act="clear"]').addEventListener("click", function () {
        area.value = "";
        updateCount(idx); autoGrow(idx);
        dirty[idx] = true;
        save(idx);
        flashBtn(this, "✓ 已清除", true);
        showToast("文本 " + (idx + 1) + " 已清除");
        area.focus();
      });
    })(i);
  }

  function copySlot(idx, btn) {
    var text = areas[idx].value;
    function ok() {
      flashBtn(btn, "✓ 已复制", true);
      showToast("文本 " + (idx + 1) + " 已复制");
      setStatus("文本 " + (idx + 1) + " 已复制到本机剪贴板");
    }
    function fallback() {
      areas[idx].focus();
      areas[idx].select();
      try {
        if (document.execCommand("copy")) { ok(); return; }
      } catch (e) {}
      flashBtn(btn, "复制失败", false);
      showToast("复制失败，请长按/右键手动复制", true);
      setStatus("复制失败，请长按/右键手动复制", true);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok, fallback);
    } else {
      fallback();
    }
  }

  function pasteSlot(idx, btn) {
    if (navigator.clipboard && navigator.clipboard.readText) {
      navigator.clipboard.readText().then(function (text) {
        areas[idx].value = text;
        updateCount(idx); autoGrow(idx);
        dirty[idx] = true;
        if (overLimit(idx)) { flashBtn(btn, "超限未保存", false); return; }
        save(idx);
        flashBtn(btn, "✓ 已粘贴", true);
        showToast("已粘贴到文本 " + (idx + 1) + " 并同步");
        setStatus("已粘贴到文本 " + (idx + 1) + " 并同步");
      }, function () {
        areas[idx].focus();
        flashBtn(btn, "粘贴失败", false);
        showToast("剪贴板权限被拒，请在文本框内手动粘贴", true);
        setStatus("浏览器拒绝读取剪贴板（需 HTTPS 且允许权限），请在文本框内手动粘贴（Ctrl+V / 长按）", true);
      });
    } else {
      areas[idx].focus();
      flashBtn(btn, "粘贴失败", false);
      showToast("浏览器不支持按钮粘贴，请手动粘贴", true);
      setStatus("当前浏览器不支持按钮粘贴，请在文本框内手动粘贴（Ctrl+V / 长按）", true);
    }
  }

  function save(idx) {
    if (overLimit(idx)) return;
    saving[idx] = true;
    states[idx].textContent = "保存中…";
    fetch("/api/clipboard/item", {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify({ index: idx, text: areas[idx].value })
    }).then(function (r) { return r.json(); }).then(function (resp) {
      saving[idx] = false;
      if (resp.code === 200) {
        dirty[idx] = false;
        states[idx].textContent = "已同步 " + new Date().toLocaleTimeString();
        setStatus("已同步，其他设备打开本页即可看到");
      } else if (resp.code === 401) {
        needLogin();
      } else {
        states[idx].textContent = "保存失败";
        showToast("保存失败：" + (resp.message || resp.code), true);
        setStatus("保存失败：" + (resp.message || resp.code), true);
      }
    }).catch(function (e) {
      saving[idx] = false;
      states[idx].textContent = "保存失败";
      showToast("保存失败：" + e.message, true);
      setStatus("保存失败：" + e.message, true);
    });
  }

  function load(first) {
    fetch("/api/clipboard", { headers: authHeaders() })
      .then(function (r) { return r.json(); })
      .then(function (resp) {
        if (resp.code === 401) { needLogin(); return; }
        if (resp.code !== 200) {
          setStatus("加载失败：" + (resp.message || resp.code), true);
          return;
        }
        var items = (resp.data && resp.data.items) || [];
        for (var i = 0; i < SLOT_COUNT; i++) {
          // 正在编辑/未保存的组不被轮询覆盖
          if (dirty[i] || saving[i] || document.activeElement === areas[i]) continue;
          if (areas[i].value !== (items[i] || "")) { areas[i].value = items[i] || ""; updateCount(i); autoGrow(i); }
        }
        if (first) setStatus("已加载，输入即自动同步");
      })
      .catch(function (e) {
        if (first) setStatus("加载失败：" + e.message, true);
      });
  }

  load(true);
  setInterval(function () { load(false); }, 5000);
})();
</script>
</body>
</html>`
