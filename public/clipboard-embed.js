// OpenListNext 跨设备剪贴板嵌入组件：挂在每个页面左侧栏，竖排按钮点开展开
// 数据走 /api/clipboard（EdgeKV），顶部上传/下载走原 /api/fs 接口，需登录
(function(){
  if(window.__olclipMounted)return;window.__olclipMounted=true;
  function mount(){
    var host=document.createElement("div");host.id="olclip-host";
    document.body.appendChild(host);
    var root=host.attachShadow({mode:"open"});
    root.innerHTML="<style>"+"\n  * { box-sizing: border-box; }\n  html, body { overflow-x: hidden; }\n   .olclip-panel { font-family: system-ui, -apple-system, \"PingFang SC\", \"Microsoft YaHei\", sans-serif; margin: 0; padding: 10px 12px 16px; background:#f5f6f8; color: #222; -webkit-text-size-adjust: 100%; }\n  .wrap { width:100%; }\n  h1 { font-size: 20px; margin: 4px 0 4px; }\n  .sub { color: #666; font-size: 13px; margin-bottom: 14px; }\n  .count { color: #999; font-size: 12px; margin-top: 4px; text-align: right; }\n  .count.over { color: #d4380d; font-weight: 600; }\n  .slot { background: #fff; border: 1px solid #e3e5e8; border-radius: 10px; padding: 12px; margin-bottom: 12px; }\n  .slot-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }\n  .slot-title { font-weight: 600; font-size: 14px; }\n  .slot-state { color: #888; font-size: 12px; }\n  textarea { width: 100%; min-height: 96px; max-height: 50vh; resize: vertical; overflow-y: auto; -webkit-overflow-scrolling: touch; border: 1px solid #d7dae0; border-radius: 8px; padding: 10px; font-size: 16px; line-height: 1.55; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }\n  textarea:focus { outline: 2px solid #1890ff33; border-color: #1890ff; }\n  .btns { display: flex; gap: 8px; margin-top: 8px; }\n  .btns button { min-width: 0; }\n  button { flex: 1 1 0; min-height: 48px; padding: 12px 4px; border: 1px solid #d7dae0; background: #fff; border-radius: 10px; font-size: 16px; cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent; transition: background .15s, color .15s, border-color .15s; }\n  button:active { background: #eef4ff; }\n  .primary { background: #1890ff; border-color: #1890ff; color: #fff; }\n  button.done { background: #52c41a; border-color: #52c41a; color: #fff; }\n  button.fail { background: #fff1f0; border-color: #ff4d4f; color: #d4380d; }\n  #toast { position: fixed; left: 50%; bottom: calc(20px + env(safe-area-inset-bottom)); transform: translateX(-50%) translateY(16px); background: rgba(0,0,0,.82); color: #fff; font-size: 15px; padding: 10px 20px; border-radius: 999px; opacity: 0; pointer-events: none; transition: opacity .2s, transform .2s; z-index: 99; max-width: 86vw; text-align: center; }\n  #toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }\n  #toast.err { background: rgba(180,30,10,.92); }\n  #status { font-size: 13px; color: #555; min-height: 18px; margin: 6px 0 12px; }\n  #status.err { color: #d4380d; }\n  a { color: #1890ff; }\n  .topbar { position: sticky; top: 0; z-index: 50; background: #f5f6f8; padding: 10px 0 10px; margin-bottom: 4px; }\n  .topbar .row { display: flex; gap: 8px; }\n  .topbar .row + .row { margin-top: 8px; }\n  .seg button { min-height: 44px; padding: 8px 4px; font-size: 15px; }\n  .seg button.active { background: #1890ff; border-color: #1890ff; color: #fff; font-weight: 600; }\n  .topbar .big button { min-height: 52px; font-size: 17px; font-weight: 600; }\n  .topbar-label { font-size: 13px; color: #666; margin-bottom: 6px; }\n  .dirrow { display: flex; gap: 8px; }\n  .dirrow input { flex: 1 1 auto; min-width: 0; min-height: 48px; padding: 10px; border: 1px solid #d7dae0; border-radius: 10px; font-size: 16px; background: #fff; }\n  .dirrow button { flex: 0 0 76px; }\n  #file-panel { background: #fff; border: 1px solid #e3e5e8; border-radius: 10px; margin-top: 8px; overflow: hidden; display: none; }\n  #file-panel.open { display: block; }\n  .fp-head { display: flex; gap: 8px; align-items: center; padding: 10px 12px; border-bottom: 1px solid #eef0f2; font-size: 14px; }\n  .fp-head .path { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }\n  .fp-head button { flex: 0 0 auto; min-height: 40px; padding: 6px 14px; font-size: 14px; }\n  .fp-item { display: flex; gap: 10px; align-items: center; width: 100%; min-height: 52px; padding: 10px 12px; border: 0; border-bottom: 1px solid #f2f3f5; border-radius: 0; background: #fff; text-align: left; font-size: 15px; }\n  .fp-item .nm { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n  .fp-item .sz { flex: 0 0 auto; color: #999; font-size: 12px; }\n  .fp-empty { padding: 16px 12px; color: #888; font-size: 14px; }\n  .progress { height: 6px; background: #eef0f2; border-radius: 3px; margin-top: 8px; overflow: hidden; display: none; }\n  .progress > div { height: 100%; width: 0; background: #1890ff; transition: width .2s; }\n  .btns.small button { min-height: 42px; font-size: 14px; }\n\n.olclip-bar{position:fixed;left:0;top:50%;transform:translateY(-50%);z-index:99990;background:#1890ff;color:#fff;text-align:center;padding:14px 6px;font-size:15px;font-weight:600;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;box-shadow:2px 0 10px rgba(0,0,0,.18);writing-mode:vertical-rl;letter-spacing:2px;border-radius:0 10px 10px 0;max-height:60vh}\n.olclip-panel{position:fixed;left:0;top:0;bottom:0;width:min(520px,100vw);z-index:99989;overflow-y:auto;-webkit-overflow-scrolling:touch;display:none;box-shadow:4px 0 18px rgba(0,0,0,.22)}\n.olclip-panel.open{display:block}\n#toast{z-index:99999}\n"+"</style>"
      +'<div class="olclip-panel" id="olclip-panel"><div class="wrap">\n  <h1>剪贴板同步</h1>\n  <div class="sub">5 组文本跨设备同步，单组上限 1MB（约 33 万汉字）。输入后自动保存，其他设备打开本页即可看到；每 5 秒自动拉取最新。</div>\n  <div class="topbar">\n    <div class="topbar-label">文件上传 / 下载（OpenList 原接口，目录默认根目录 /，可改）：</div>\n    <div class="row dirrow">\n      <input id="dir-input" type="text" value="/" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="目标目录，如 / 或 /lo">\n      <button id="btn-refresh" title="刷新文件列表">刷新</button>\n    </div>\n    <div class="row big">\n      <button class="primary" id="btn-upload">⬆ 上传文件</button>\n      <button id="btn-download">⬇ 下载文件</button>\n    </div>\n    <div class="progress" id="upload-progress"><div></div></div>\n    <div id="file-panel"></div>\n    <input type="file" id="file-input" multiple style="display:none">\n    <input type="file" id="text-file-input" accept=".txt,.md,.json,.log,.csv,.xml,.html,.htm,.js,.ts,.css,.ini,.yaml,.yml,.toml,text/plain" style="display:none">\n  </div>\n  <div id="status">加载中…</div>\n  <div id="slots"></div>\n</div>\n<div id="toast"></div></div>'
      +'<div class="olclip-bar" id="olclip-bar">📋 剪贴板</div>';
    var panel=root.getElementById("olclip-panel");
    var bar=root.getElementById("olclip-bar");
    bar.addEventListener("click",function(){
      var open=panel.classList.toggle("open");
      bar.textContent=open?"📋 收起":"📋 剪贴板";
      if(open&&window.__olclipStart)window.__olclipStart();
    });
    
(function () {
  var SLOT_COUNT = 5;
  var token = sessionStorage.getItem("token") || localStorage.getItem("token") || "";
  var statusEl = root.getElementById("status");
  var slotsEl = root.getElementById("slots");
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
  var toastEl = root.getElementById("toast");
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
    statusEl.innerHTML = '文件上传/下载需先 <a href="/@login">登录 OpenList</a>；剪贴板文本框不登录可用。';
  }

  // ---- 顶部文件上传/下载：调用 OpenList 原接口 ----
  // 上传 PUT /api/fs/put（File-Path 头）；列表 POST /api/fs/list；
  // 下载 GET /d/<path>?sign=..&token=..（原 raw 下载路由）
  var dirInput = root.getElementById("dir-input");
  var fileInput = root.getElementById("file-input");
  var textFileInput = root.getElementById("text-file-input");
  var uploadBtn = root.getElementById("btn-upload");
  var downloadBtn = root.getElementById("btn-download");
  var refreshBtn = root.getElementById("btn-refresh");
  var panelEl = root.getElementById("file-panel");
  var progressEl = root.getElementById("upload-progress");
  var progressBar = progressEl.querySelector("div");
  var curDir = localStorage.getItem("clipboard_dir") || "/";
  dirInput.value = curDir;
  var panelOpen = false;
  var textImportSlot = 0;

  function normDir(d) {
    d = String(d || "/").trim();
    if (!d) d = "/";
    if (d.charAt(0) !== "/") d = "/" + d;
    if (d.length > 1) d = d.replace(/\/+$/, "");
    return d;
  }
  function joinPath(dir, name) {
    return (dir === "/" ? "" : dir) + "/" + name;
  }
  function setDir(d, reload) {
    curDir = normDir(d);
    dirInput.value = curDir;
    localStorage.setItem("clipboard_dir", curDir);
    if (reload && panelOpen) loadFileList();
  }
  dirInput.addEventListener("change", function () { setDir(dirInput.value, true); });

  function apiPost(path, body) {
    return fetch(path, { method: "POST", headers: authHeaders(), body: JSON.stringify(body) })
      .then(function (r) { return r.json(); });
  }

  // 上传：任意文件，可多选，逐个 PUT /api/fs/put，带进度
  uploadBtn.addEventListener("click", function () { fileInput.click(); });
  fileInput.addEventListener("change", function () {
    var files = Array.prototype.slice.call(fileInput.files || []);
    fileInput.value = "";
    if (!files.length) return;
    setDir(dirInput.value, false);
    uploadFiles(files, 0, 0);
  });
  function uploadFiles(files, idx, okCount) {
    if (idx >= files.length) {
      progressEl.style.display = "none";
      if (okCount === files.length) {
        flashBtn(uploadBtn, "✓ 已上传", true);
        showToast(okCount + " 个文件已上传到 " + curDir);
        setStatus(okCount + " 个文件已上传到 " + curDir);
      } else {
        flashBtn(uploadBtn, "部分失败", false);
        showToast("上传完成：" + okCount + "/" + files.length + " 成功", okCount === 0);
        setStatus("上传完成：" + okCount + "/" + files.length + " 成功", okCount === 0);
      }
      if (panelOpen) loadFileList();
      return;
    }
    var file = files[idx];
    var target = joinPath(curDir, file.name);
    progressEl.style.display = "block";
    progressBar.style.width = "0%";
    setStatus("上传中 " + (idx + 1) + "/" + files.length + "：" + file.name + "（" + fmtSize(file.size) + "）→ " + curDir);
    var xhr = new XMLHttpRequest();
    xhr.open("PUT", "/api/fs/put", true);
    xhr.setRequestHeader("Authorization", token);
    xhr.setRequestHeader("File-Path", encodeURIComponent(target));
    xhr.upload.onprogress = function (e) {
      if (e.lengthComputable) progressBar.style.width = Math.round(e.loaded / e.total * 100) + "%";
    };
    xhr.onload = function () {
      var resp = null;
      try { resp = JSON.parse(xhr.responseText); } catch (e) {}
      if (resp && resp.code === 200) {
        uploadFiles(files, idx + 1, okCount + 1);
      } else if (resp && (resp.code === 401 || resp.code === 403)) {
        progressEl.style.display = "none";
        flashBtn(uploadBtn, "上传失败", false);
        showToast("无上传权限，请确认已登录且账号可写", true);
        setStatus("上传失败：无权限（" + (resp.message || resp.code) + "）", true);
      } else {
        showToast("「" + file.name + "」上传失败：" + ((resp && resp.message) || ("HTTP " + xhr.status)), true);
        uploadFiles(files, idx + 1, okCount);
      }
    };
    xhr.onerror = function () {
      showToast("「" + file.name + "」上传网络错误", true);
      uploadFiles(files, idx + 1, okCount);
    };
    xhr.send(file);
  }

  // 下载：展开文件列表，点目录进入，点文件下载
  downloadBtn.addEventListener("click", function () {
    panelOpen = !panelOpen;
    panelEl.className = panelOpen ? "open" : "";
    if (panelOpen) { setDir(dirInput.value, false); loadFileList(); }
  });
  refreshBtn.addEventListener("click", function () {
    setDir(dirInput.value, false);
    if (!panelOpen) { panelOpen = true; panelEl.className = "open"; }
    loadFileList();
    flashBtn(refreshBtn, "✓ 已刷新", true);
  });
  function loadFileList() {
    panelEl.innerHTML = '<div class="fp-empty">加载 ' + curDir + ' …</div>';
    apiPost("/api/fs/list", { path: curDir, page: 1, per_page: 0, refresh: false })
      .then(function (resp) {
        if (resp.code === 401) { needLogin(); return; }
        if (resp.code !== 200) {
          panelEl.innerHTML = '<div class="fp-empty">列表失败：' + (resp.message || resp.code) + '（确认目录存在且已挂载存储）</div>';
          return;
        }
        var items = (resp.data && resp.data.content) || [];
        items.sort(function (a, b) {
          if (!!a.is_dir !== !!b.is_dir) return a.is_dir ? -1 : 1;
          return String(a.name).localeCompare(String(b.name));
        });
        var html = '<div class="fp-head">' +
          (curDir !== "/" ? '<button id="fp-up">⬆ 上级</button>' : "") +
          '<span class="path">' + curDir + '</span>' +
          '<span class="sz">' + items.length + ' 项</span></div>';
        if (!items.length) html += '<div class="fp-empty">此目录为空</div>';
        panelEl.innerHTML = html;
        var up = root.getElementById("fp-up");
        if (up) up.addEventListener("click", function () {
          var parent = curDir.replace(/\/[^\/]*$/, "") || "/";
          setDir(parent, true);
        });
        items.forEach(function (item) {
          var b = document.createElement("button");
          b.className = "fp-item";
          b.innerHTML = '<span>' + (item.is_dir ? "📁" : "📄") + '</span>' +
            '<span class="nm"></span>' +
            '<span class="sz">' + (item.is_dir ? "" : fmtSize(item.size || 0)) + '</span>';
          b.querySelector(".nm").textContent = item.name;
          b.addEventListener("click", function () {
            var full = joinPath(curDir, item.name);
            if (item.is_dir) { setDir(full, true); return; }
            downloadFile(full, item);
          });
          panelEl.appendChild(b);
        });
      })
      .catch(function (e) {
        panelEl.innerHTML = '<div class="fp-empty">列表失败：' + e.message + '</div>';
      });
  }
  function downloadFile(fullPath, item) {
    // 原下载路由 /d/<path>，带列表返回的 sign（启用签名时必需）和登录 token
    var url = "/d" + fullPath.split("/").map(encodeURIComponent).join("/");
    var qs = [];
    if (item && item.sign) qs.push("sign=" + encodeURIComponent(item.sign));
    if (token) qs.push("token=" + encodeURIComponent(token));
    if (qs.length) url += "?" + qs.join("&");
    var a = document.createElement("a");
    a.href = url;
    a.download = item ? item.name : "";
    document.body.appendChild(a);
    a.click();
    a.remove();
    flashBtn(downloadBtn, "✓ 已下载", true);
    showToast("开始下载「" + (item ? item.name : fullPath) + "」");
    setStatus("开始下载 " + fullPath);
  }

  // 组文本导入/导出（保留上一版功能，移到每组小按钮）
  function importTextFile(idx, btn) {
    textImportSlot = idx;
    textFileInput.click();
  }
  textFileInput.addEventListener("change", function () {
    var file = textFileInput.files && textFileInput.files[0];
    textFileInput.value = "";
    if (!file) return;
    var idx = textImportSlot;
    if (file.size > MAX_BYTES) {
      showToast("文件 " + fmtSize(file.size) + " 超过单组 1MB 上限，未导入", true);
      return;
    }
    if (areas[idx].value && !confirm("文本 " + (idx + 1) + " 已有内容，导入将覆盖，确定吗？")) return;
    function onText(text) {
      areas[idx].value = text;
      updateCount(idx); autoGrow(idx);
      dirty[idx] = true;
      if (overLimit(idx)) return;
      save(idx);
      showToast("已导入到文本 " + (idx + 1) + " 并同步");
    }
    if (file.text) file.text().then(onText, function (e) { showToast("读取失败：" + e.message, true); });
    else {
      var reader = new FileReader();
      reader.onload = function () { onText(String(reader.result || "")); };
      reader.readAsText(file);
    }
  });
  function exportTextFile(idx, btn) {
    var text = areas[idx].value;
    if (!text) { flashBtn(btn, "无内容", false); showToast("文本 " + (idx + 1) + " 是空的", true); return; }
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
    flashBtn(btn, "✓ 已导出", true);
    showToast("文本 " + (idx + 1) + " 已导出");
  }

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
        '<button data-act="clear">清除</button></div>' +
        '<div class="btns small">' +
        '<button data-act="import">导入文本文件</button>' +
         '<button data-act="export">导出为 txt</button>' +
        '<button data-act="restore">恢复上一版</button></div>';
      slotsEl.appendChild(slot);
      var area = slot.querySelector("textarea");
      areas[idx] = area;
      states[idx] = slot.querySelector(".slot-state");
      counts[idx] = slot.querySelector(".count");
      dirty[idx] = false;

      area.addEventListener("input", function () {
        dirty[idx] = true;
        states[idx].textContent = "未保存…";
        updateCount(idx); autoGrow(idx);
        clearTimeout(saveTimers[idx]);
        var delay = area.value.length > 50000 ? 1500 : 800;
        saveTimers[idx] = setTimeout(function () { save(idx); }, delay);
      });

      slot.querySelector('[data-act="copy"]').addEventListener("click", function () { copySlot(idx, this); });
      slot.querySelector('[data-act="import"]').addEventListener("click", function () { importTextFile(idx, this); });
      slot.querySelector('[data-act="export"]').addEventListener("click", function () { exportTextFile(idx, this); });
      slot.querySelector('[data-act="restore"]').addEventListener("click", function () { restoreSlot(idx, this); });
      slot.querySelector('[data-act="paste"]').addEventListener("click", function () { pasteSlot(idx, this); });
      (function (clearBtn) {
        var pressTimer = null, longPressed = false;
        function cancelPress() {
          if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
          if (!longPressed && clearBtn.textContent === "长按彻底删除…") clearBtn.textContent = "清除";
        }
        clearBtn.addEventListener("pointerdown", function () {
          longPressed = false;
          clearBtn.textContent = "长按彻底删除…";
          pressTimer = setTimeout(function () {
            pressTimer = null; longPressed = true;
            purgeSlot(idx, clearBtn);
          }, 800);
        });
        clearBtn.addEventListener("pointerup", cancelPress);
        clearBtn.addEventListener("pointerleave", cancelPress);
        clearBtn.addEventListener("pointercancel", cancelPress);
        clearBtn.addEventListener("contextmenu", function (e) { e.preventDefault(); });
        clearBtn.addEventListener("click", function () {
          if (longPressed) { longPressed = false; return; }
          area.value = "";
          updateCount(idx); autoGrow(idx);
          dirty[idx] = true;
          save(idx);
          flashBtn(clearBtn, "✓ 已清除", true);
          showToast("文本 " + (idx + 1) + " 已清除（长按清除可彻底删除）");
          area.focus();
        });
      })(slot.querySelector('[data-act="clear"]'));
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


  function purgeSlot(idx, btn) {
    fetch("/api/clipboard/purge", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ index: idx })
    }).then(function (r) { return r.json(); }).then(function (resp) {
      if (resp.code === 200) {
        areas[idx].value = ""; dirty[idx] = false;
        clearTimeout(saveTimers[idx]);
        updateCount(idx); autoGrow(idx);
        states[idx].textContent = "已彻底删除 " + new Date().toLocaleTimeString();
        flashBtn(btn, "✓ 已彻底删除", true);
        showToast("文本 " + (idx + 1) + " 已彻底删除，上一版也已抹掉");
      } else {
        flashBtn(btn, "删除失败", false);
        showToast(resp.message || "彻底删除失败", true);
      }
    }).catch(function (e) {
      flashBtn(btn, "删除失败", false);
      showToast("彻底删除失败：" + e.message, true);
    });
  }

  function restoreSlot(idx, btn) {
    fetch("/api/clipboard/restore", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ index: idx })
    }).then(function (r) { return r.json(); }).then(function (resp) {
      if (resp.code === 200 && resp.data) {
        areas[idx].value = resp.data.text || "";
        dirty[idx] = false;
        updateCount(idx); autoGrow(idx);
        states[idx].textContent = "已恢复 " + new Date().toLocaleTimeString();
        flashBtn(btn, "✓ 已恢复", true);
        showToast("文本 " + (idx + 1) + " 已恢复上一版");
      } else {
        flashBtn(btn, resp.code === 404 ? "无上一版" : "恢复失败", false);
        showToast(resp.message || "恢复失败", true);
      }
    }).catch(function (e) {
      flashBtn(btn, "恢复失败", false);
      showToast("恢复失败：" + e.message, true);
    });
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
        if (resp.code !== 200) {
          setStatus("加载失败：" + (resp.message || resp.code), true);
          return;
        }
        var items = (resp.data && resp.data.items) || [];
        for (var i = 0; i < SLOT_COUNT; i++) {
          // 正在编辑/未保存的组不被轮询覆盖
          if (dirty[i] || saving[i] || root.activeElement === areas[i]) continue;
          if (areas[i].value !== (items[i] || "")) { areas[i].value = items[i] || ""; updateCount(i); autoGrow(i); }
        }
        if (first) setStatus("已加载，输入即自动同步");
      })
      .catch(function (e) {
        if (first) setStatus("加载失败：" + e.message, true);
      });
  }

  var started=false;
  window.__olclipStart=function(){
    token=sessionStorage.getItem("token")||localStorage.getItem("token")||"";
    if(!started){started=true;load(true);setInterval(function(){load(false);},5000);}
    else load(false);
  };
})();

  }
  if(document.body)mount();else document.addEventListener("DOMContentLoaded",mount);
})();
