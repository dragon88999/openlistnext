import { Hono } from "hono"
import { getKvBinding } from "../internal/model/db"
import { getUserFromContext } from "./middlewares"

/**
 * 跨设备剪贴板同步
 *
 * - 页面：GET /clipboard（在 src/backend/index.ts 挂载，独立 HTML 页面）
 * - API：GET /api/clipboard 拉取 5 组文本；PUT /api/clipboard/item 保存单组
 * - 存储：复用现有 KV（ESA EdgeKV / Cloudflare KV / EdgeOne Blob），
 *   独立 key `openlistnext_clipboard`，不触碰 openlistnext_config 配置数据。
 *   无 KV 时退回进程内存（重启丢失，仅开发环境）。
 * - 鉴权：复用 OpenList 登录 JWT，要求已登录且非 guest 游客，
 *   剪贴板内容敏感，不做公开读写。
 */

const CLIPBOARD_KV_KEY = "openlistnext_clipboard"
const SLOT_COUNT = 5
const MAX_TEXT_LENGTH = 20000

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
    typeof raw?.items?.[i] === "string"
      ? raw.items[i].slice(0, MAX_TEXT_LENGTH)
      : "",
  )
  return {
    items,
    updated_at:
      typeof raw?.updated_at === "string"
        ? raw.updated_at
        : new Date(0).toISOString(),
  }
}

async function readClipboard(env: any): Promise<ClipboardData> {
  const kvInfo = await getKvBinding(env)
  const { binding, mode } = kvInfo
  if (mode === "none" || !binding) {
    return memoryClipboard ?? emptyData()
  }
  try {
    let val: any = null
    if (mode === "blob") {
      val = await binding.get(CLIPBOARD_KV_KEY, { type: "json" }).catch(() => null)
      if (!val) val = await binding.get(CLIPBOARD_KV_KEY).catch(() => null)
    } else if (mode === "binding") {
      try {
        val = await binding.get(CLIPBOARD_KV_KEY, "text")
      } catch {
        val = await binding.get(CLIPBOARD_KV_KEY)
      }
      if (val == null) val = await binding.get(CLIPBOARD_KV_KEY)
    } else if (binding.type === "cf_rest") {
      const url = `https://api.cloudflare.com/client/v4/accounts/${binding.accountId}/storage/kv/namespaces/${binding.namespaceId}/values/${CLIPBOARD_KV_KEY}`
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${binding.token}` },
      })
      if (res.ok) val = await res.text()
    }
    if (val && typeof val.text === "function") val = await val.text()
    if (!val) return emptyData()
    return normalizeData(typeof val === "string" ? JSON.parse(val) : val)
  } catch (err) {
    console.error("[Clipboard] read failed:", err)
    return memoryClipboard ?? emptyData()
  }
}

async function writeClipboard(env: any, data: ClipboardData): Promise<void> {
  memoryClipboard = data
  const kvInfo = await getKvBinding(env)
  const { binding, mode } = kvInfo
  if (mode === "none" || !binding) return
  const valStr = JSON.stringify(data)
  if (mode === "blob") {
    if (typeof binding.setJSON === "function") {
      await binding.setJSON(CLIPBOARD_KV_KEY, data)
    } else if (typeof binding.set === "function") {
      await binding.set(CLIPBOARD_KV_KEY, valStr)
    }
  } else if (mode === "binding") {
    if (typeof binding.put === "function") {
      await binding.put(CLIPBOARD_KV_KEY, valStr)
    } else if (typeof binding.set === "function") {
      await binding.set(CLIPBOARD_KV_KEY, valStr)
    }
  } else if (binding.type === "cf_rest") {
    const url = `https://api.cloudflare.com/client/v4/accounts/${binding.accountId}/storage/kv/namespaces/${binding.namespaceId}/values/${CLIPBOARD_KV_KEY}`
    const res = await fetch(url, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${binding.token}`,
        "Content-Type": "text/plain",
      },
      body: valStr,
    })
    if (!res.ok) throw new Error(`KV write failed: HTTP ${res.status}`)
  }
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
  if (text.length > MAX_TEXT_LENGTH) {
    return c.json(
      { code: 400, message: `单组文本不能超过 ${MAX_TEXT_LENGTH} 字`, data: null },
      400,
    )
  }
  const data = await readClipboard(c.env)
  data.items[index] = text
  data.updated_at = new Date().toISOString()
  try {
    await writeClipboard(c.env, data)
  } catch (err: any) {
    return c.json(
      { code: 500, message: `保存失败: ${err?.message || err}`, data: null },
      500,
    )
  }
  return c.json({ code: 200, message: "success", data })
})

export const clipboardPageHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>剪贴板同步</title>
<style>
  body { font-family: system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; margin: 0; padding: 16px; background: #f5f6f8; color: #222; }
  .wrap { max-width: 760px; margin: 0 auto; }
  h1 { font-size: 20px; margin: 4px 0 4px; }
  .sub { color: #666; font-size: 13px; margin-bottom: 14px; }
  .slot { background: #fff; border: 1px solid #e3e5e8; border-radius: 10px; padding: 12px; margin-bottom: 12px; }
  .slot-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
  .slot-title { font-weight: 600; font-size: 14px; }
  .slot-state { color: #888; font-size: 12px; }
  textarea { width: 100%; box-sizing: border-box; min-height: 84px; resize: vertical; border: 1px solid #d7dae0; border-radius: 8px; padding: 9px; font-size: 14px; line-height: 1.5; }
  textarea:focus { outline: 2px solid #1890ff33; border-color: #1890ff; }
  .btns { display: flex; gap: 8px; margin-top: 8px; }
  button { flex: 1; padding: 9px 0; border: 1px solid #d7dae0; background: #fff; border-radius: 8px; font-size: 14px; cursor: pointer; transition: background .15s, color .15s, border-color .15s; }
  button:active { background: #eef4ff; }
  .primary { background: #1890ff; border-color: #1890ff; color: #fff; }
  button.done { background: #52c41a; border-color: #52c41a; color: #fff; }
  button.fail { background: #fff1f0; border-color: #ff4d4f; color: #d4380d; }
  #toast { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%) translateY(16px); background: rgba(0,0,0,.82); color: #fff; font-size: 15px; padding: 10px 20px; border-radius: 999px; opacity: 0; pointer-events: none; transition: opacity .2s, transform .2s; z-index: 99; max-width: 86vw; text-align: center; }
  #toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
  #toast.err { background: rgba(180,30,10,.92); }
  #status { font-size: 13px; color: #555; min-height: 18px; margin: 6px 0 12px; }
  #status.err { color: #d4380d; }
  a { color: #1890ff; }
</style>
</head>
<body>
<div class="wrap">
  <h1>剪贴板同步</h1>
  <div class="sub">5 组文本跨设备同步。输入后自动保存，其他设备打开本页即可看到；每 5 秒自动拉取最新。</div>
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
  var areas = [], states = [], dirty = [], saveTimers = [];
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

  for (var i = 0; i < SLOT_COUNT; i++) {
    (function (idx) {
      var slot = document.createElement("div");
      slot.className = "slot";
      slot.innerHTML =
        '<div class="slot-head"><span class="slot-title">文本 ' + (idx + 1) + '</span>' +
        '<span class="slot-state"></span></div>' +
        '<textarea placeholder="在此输入，或点「粘贴」从本机剪贴板填入"></textarea>' +
        '<div class="btns">' +
        '<button class="primary" data-act="copy">复制</button>' +
        '<button data-act="paste">粘贴</button>' +
        '<button data-act="clear">清除</button></div>';
      slotsEl.appendChild(slot);
      var area = slot.querySelector("textarea");
      areas[idx] = area;
      states[idx] = slot.querySelector(".slot-state");
      dirty[idx] = false;

      area.addEventListener("input", function () {
        dirty[idx] = true;
        states[idx].textContent = "未保存…";
        clearTimeout(saveTimers[idx]);
        saveTimers[idx] = setTimeout(function () { save(idx); }, 800);
      });

      slot.querySelector('[data-act="copy"]').addEventListener("click", function () { copySlot(idx, this); });
      slot.querySelector('[data-act="paste"]').addEventListener("click", function () { pasteSlot(idx, this); });
      slot.querySelector('[data-act="clear"]').addEventListener("click", function () {
        area.value = "";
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
        dirty[idx] = true;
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
    states[idx].textContent = "保存中…";
    fetch("/api/clipboard/item", {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify({ index: idx, text: areas[idx].value })
    }).then(function (r) { return r.json(); }).then(function (resp) {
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
          if (dirty[i] || document.activeElement === areas[i]) continue;
          if (areas[i].value !== (items[i] || "")) areas[i].value = items[i] || "";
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
