/* Navigation, grid views, authentication gate, language switcher, and bootstrap */

function renderLangButtons(host) {
  host.innerHTML = "";
  LANG_META.forEach((L, i) => {
    const b = el("button", "lbtn" + (i === LANG ? " on" : ""));
    b.appendChild(flagEl(L.cls));
    b.appendChild(el("span", null, L.name));
    b.onclick = () => pickLang(i, b);
    host.appendChild(b);
  });
}
async function pickLang(i, fromEl) { await setLang(i, { animate: true, from: fromEl }); }
function paintSetFlag() {
  const box = $("setFlag"); if (!box) return;
  box.innerHTML = ""; box.appendChild(flagEl(LANG_META[LANG].cls));
}
async function setLang(i, opts) {
  LANG = i;
  document.documentElement.lang = LANGS[i];
  try { localStorage.setItem("cb-lang", LANGS[i]); } catch (e) {}
  paintSetFlag();
  renderLangButtons($("setLangs"));
  trSoon();
  try {
    await api("/api/auth/lang", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang: LANGS[i] }),
    });
  } catch (e) {}
  if (opts && opts.animate) await flyFlagToSettings(opts.from);
  setPath(store.root);
  renderGrid(); buildPanel(); updateSelInfo();
}

function flyFlagToSettings(fromEl) {
  return new Promise(res => {
    const target = $("setBtn"); if (!target) return res();
    const trRect = target.getBoundingClientRect();
    const src = fromEl ? fromEl.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 24, height: 16 };
    const f = flagEl(LANG_META[LANG].cls);
    f.style.cssText = `position:fixed;left:${src.left}px;top:${src.top}px;width:24px;height:16px;z-index:260;border-radius:3px;transition:none`;
    document.body.appendChild(f);
    const dx = trRect.left + 2 - src.left, dy = trRect.top + (trRect.height - 16) / 2 - src.top;
    const anim = f.animate(
      [
        { transform: "translate(0,0) scale(1)", opacity: 1 },
        { transform: `translate(${dx * 0.55}px,${dy * 0.55}px) scale(.55)`, opacity: 0.9, offset: 0.6 },
        { transform: `translate(${dx}px,${dy}px) scale(.34)`, opacity: 0 },
      ],
      { duration: 720, easing: "cubic-bezier(.5,.05,.2,1)" }
    );
    anim.onfinish = () => { f.remove(); paintSetFlag(); res(); };
  });
}

/* Auth Gate */
function showGate() {
  const w = $("gateWrap"); if (!w) return;
  w.classList.add("on");
  renderGate();
}
function hideGate() { $("gateWrap").classList.remove("on"); }

function renderGate() {
  const card = $("gateCard"); card.innerHTML = "";
  const first = !AUTH.registered;
  card.appendChild(el("h1", null, first ? "创建账号" : "登录"));
  card.appendChild(el("div", "sub", first
    ? "第一次使用请先创建账号（需要注册码），创建后再选语言。之后打开本页面会自动登录。"
    : "输入账号密码继续。账号只保存在本机程序目录里。"));
  const mk = (label, type, ph) => {
    const f = el("div", "fld");
    f.appendChild(el("label", null, label));
    const i = el("input"); i.type = type; i.placeholder = ph || "";
    f.appendChild(i); card.appendChild(f); return i;
  };
  const u = mk("用户名", "text", tf("2-24 个字符"));
  const p = mk("密码", "password", tf("至少 4 位"));
  const c = first ? mk("注册码", "text", "Hchime-ai") : null;
  const err = el("div", "gate-err"); card.appendChild(err);
  const btn = el("button", "primary", first ? "创建并进入" : "登录");
  card.appendChild(btn);
  const foot = el("div", "gate-foot");
  const a = el("a", null, first ? "已经有账号？去登录" : "创建新账号");
  a.onclick = () => { AUTH.registered = !AUTH.registered; renderGate(); };
  foot.appendChild(a); card.appendChild(foot);

  const go = async () => {
    err.textContent = "";
    const name = u.value.trim(), pwd = p.value;
    if (name.length < 2) { err.textContent = tf("用户名 2-24 个字符"); return; }
    if (pwd.length < 4) { err.textContent = tf("密码至少 4 位"); return; }
    btn.disabled = true; const old = btn.textContent; btn.textContent = "…";
    try {
      const url = first ? "/api/auth/register" : "/api/auth/login";
      const body = first ? { name, pwd, code: (c ? c.value : "").trim() } : { name, pwd };
      const j = await fetch(url, {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      }).then(r => r.json());
      if (!j.ok) throw new Error(j.error || "Failed");
      AUTH.token = j.token || ""; AUTH.user = j.user || { name };
      try { localStorage.setItem("cb-token", AUTH.token); } catch (e) {}
      AUTH.registered = true;
      hideGate();
      await enterApp(j.first === true);
    } catch (e) {
      err.textContent = e.message;
    } finally { btn.disabled = false; btn.textContent = old; }
  };
  btn.onclick = go;
  [u, p, c].forEach(i => i && (i.onkeydown = ev => { if (ev.key === "Enter") go(); }));
  setTimeout(() => u.focus(), 60);
}

async function enterApp(first) {
  if (first && !localStorage.getItem("cb-lang-done")) {
    $("langWrap").classList.add("on");
    renderLangButtons2($("langGrid"));
    return;
  }
  const saved = langIdx((AUTH.user && AUTH.user.lang) || localStorage.getItem("cb-lang") || "zh-CN");
  LANG = saved;
  document.documentElement.lang = LANGS[LANG];
  paintSetFlag(); renderLangButtons($("setLangs"));
  startApp();
  trSoon();
}
function renderLangButtons2(host) {
  host.innerHTML = "";
  LANG_META.forEach((L, i) => {
    const b = el("button", "lbtn");
    b.appendChild(flagEl(L.cls));
    b.appendChild(el("span", null, L.name));
    b.onclick = async () => {
      $("langWrap").classList.remove("on");
      try { localStorage.setItem("cb-lang-done", "1"); } catch (e) {}
      LANG = i; document.documentElement.lang = LANGS[i];
      try { localStorage.setItem("cb-lang", LANGS[i]); } catch (e) {}
      paintSetFlag(); renderLangButtons($("setLangs"));
      startApp();
      await flyFlagToSettings(b);
      trSoon();
      setPath(store.root); renderGrid(); buildPanel(); updateSelInfo();
    };
    host.appendChild(b);
  });
}

/* Settings Popover */
let _lanEnabled = false;
async function refreshSetStatus() {
  try {
    const h = await api("/api/health");
    _lanEnabled = !!h.lan;
    $("lanState").textContent = tf(_lanEnabled ? "已开放" : "仅本机");
    $("lanToggle").textContent = tf(_lanEnabled ? "关闭" : "开启");
    $("lanUrl").textContent = (_lanEnabled && h.ips && h.ips.length)
      ? h.ips.map(ip => `http://${ip}:${h.port}`).join("  |  ")
      : `http://127.0.0.1:${h.port}`;
    const modeTag = h.frozen ? "EXE" : "PY";
    const modelTag = h.model_ready ? h.model_name : "No model";
    const ffTag = h.ffmpeg ? "FFmpeg OK" : "No FFmpeg";
    $("sysHealth").textContent = `V${h.version} · ${modeTag} · ${modelTag} · ${ffTag}`;
  } catch (e) {}
}
function openSetPop(on) {
  const p = $("setPop");
  const isOn = on == null ? !p.classList.contains("on") : on;
  p.classList.toggle("on", isOn);
  if (isOn) {
    $("setUser").textContent = (AUTH.user && AUTH.user.name) || "—";
    renderLangButtons($("setLangs"));
    paintThemeSeg();
    refreshSetStatus();
  }
}
$("lanToggle").onclick = async () => {
  const next = _lanEnabled ? "off" : "on";
  $("lanToggle").disabled = true;
  toast(tf("正在切换并重启服务…"), 3500);
  try { await api("/lan?mode=" + next, { method: "POST" }); } catch (e) {}
  setTimeout(async () => {
    for (let i = 0; i < 20; i++) {
      try {
        const r = await fetch("/api/auth/state", { credentials: "same-origin" });
        if (r.ok) { location.reload(); return; }
      } catch (e) {}
      await sleep(350);
    }
    $("lanToggle").disabled = false;
  }, 500);
};
function paintThemeSeg() {
  const curTheme = document.documentElement.dataset.theme || "dark";
  document.querySelectorAll("#themeSeg button").forEach(b => b.classList.toggle("primary", b.dataset.theme === curTheme));
}
$("setBtn").onclick = () => openSetPop();
$("setLogout").onclick = async () => {
  try { await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }); } catch (e) {}
  AUTH.token = ""; AUTH.user = null;
  try { localStorage.removeItem("cb-token"); } catch (e) {}
  openSetPop(false);
  showGate();
};
document.querySelectorAll("#themeSeg button").forEach(b => {
  b.onclick = () => { applyTheme(b.dataset.theme); paintThemeSeg(); };
});
document.addEventListener("click", ev => {
  const p = $("setPop");
  if (!p.classList.contains("on")) return;
  if (p.contains(ev.target) || ev.target.closest("#setBtn")) return;
  openSetPop(false);
});
document.addEventListener("keydown", ev => {
  if (ev.key === "Escape") openSetPop(false);
  if (store.layout === "single" && $("stage").style.display !== "none" && !ev.ctrlKey && !ev.metaKey) {
    if (ev.key === "ArrowLeft") { ev.preventDefault(); stepImage(-1); return; }
    if (ev.key === "ArrowRight") { ev.preventDefault(); stepImage(1); return; }
  }
  if ((ev.ctrlKey || ev.metaKey) && String(ev.key).toLowerCase() === "z" && store.mode === "sort") {
    ev.preventDefault(); ev.shiftKey ? redoWork() : undoWork(); return;
  }
  if (!(ev.ctrlKey || ev.metaKey) || $("stage").style.display === "none") return;
  if (ev.key.toLowerCase() === "z") { ev.preventDefault(); ev.shiftKey ? $("redoBtn").click() : $("undoBtn").click(); }
  if (ev.key.toLowerCase() === "y") { ev.preventDefault(); $("redoBtn").click(); }
});

/* Mode & Layout switching */
function setMode(m) {
  store.mode = m;
  if ((m === "repo" || m === "sort") && store.layout === "single") setLayout("all");
  document.querySelectorAll("#rail .rail-btn[data-mode]").forEach(b => b.classList.toggle("on", b.dataset.mode === m));
  document.body.classList.toggle("ai", EDIT_MODES.includes(m) || m === "work");
  document.body.classList.toggle("mark", m === "mark");
  document.body.classList.toggle("sort", m === "sort");
  applyCoverPreviewFilter();
  if (m === "mark") {
    if (!store.enabled.size) toast(tf("先在工作区勾选文件夹，再来加水印"));
    setTimeout(pumpPreview, 60);
  } else if (wmPlay) { toggleWmPlay(false); }
  if (m === "work") {
    loadWork();
    if (!store.wsb || !store.wsb.path) wsOpen(""); else wsOpen(store.wsb.path);
  }
  if (EDIT_MODES.includes(m)) {
    syncItems().then(() => {
      if (store.mode !== m) return;
      buildPanel(); renderGrid(); updateSelInfo(); pumpPreview();
      if (m === "cover") requestAnimationFrame(fitWholeForCover);
    });
    return;
  }
  buildPanel(); renderGrid(); updateSelInfo();
}
document.querySelectorAll("#rail .rail-btn[data-mode]").forEach(b => b.onclick = () => setMode(b.dataset.mode));

function setLayout(l) {
  if (l === "single" && (store.mode === "repo" || store.mode === "sort")) l = "all";
  store.layout = l;
  document.querySelectorAll("#viewseg button").forEach(b => b.classList.toggle("on", b.dataset.layout === l));
  const single = l === "single";
  $("stage").style.display = single ? "block" : "none";
  $("gridWrap").style.display = single ? "none" : "block";
  const dl = $("dlOneBtn");
  if (dl) dl.style.display = (single && store.mode !== "repo") ? "" : "none";
  if (single) openSingle(store.curId || (store.items[0] && store.items[0].id));
  else { pane.reset(); renderGrid(); }
  updateNavBtns();
}
document.querySelectorAll("#viewseg button").forEach(b => b.onclick = () => setLayout(b.dataset.layout));

function updateNavBtns() {
  const single = store.layout === "single" && store.mode !== "repo";
  const list = single ? store.items : [];
  const i = list.findIndex(x => x.id === store.curId);
  const pv = $("navPrev"), nx = $("navNext");
  if (!pv || !nx) return;
  pv.classList.toggle("hide", !single);
  nx.classList.toggle("hide", !single);
  pv.disabled = !single || i <= 0;
  nx.disabled = !single || i < 0 || i >= list.length - 1;
  pv.style.opacity = pv.disabled ? ".28" : "";
  nx.style.opacity = nx.disabled ? ".28" : "";
}
function stepImage(dir) {
  if (store.mode === "repo") return;
  const i = store.items.findIndex(x => x.id === store.curId);
  const j = Math.min(store.items.length - 1, Math.max(0, i + dir));
  if (j === i || i < 0) return;
  store.curId = store.items[j].id;
  openSingle(store.curId);
}
$("navPrev").onclick = () => stepImage(-1);
$("navNext").onclick = () => stepImage(1);

/* Repo & Workspace Browsing */
function setPath(p) {
  store.root = p || "";
  const box = $("curPath");
  box.innerHTML = "";
  if (!p) { box.textContent = tf("未选择仓库目录"); return; }
  box.appendChild(el("b", null, p));
}

async function openDir(path) {
  try {
    const j = await api("/api/fs?path=" + encodeURIComponent(path || ""));
    setPath(j.path);
    store.browse = {
      path: j.path || "", parent: j.parent || "", dirs: j.dirs || [],
      files: (j.files || []).filter(f => f.isImage), sel: new Set(), anchor: null,
    };
    store.root = j.path || store.root;
    try { localStorage.setItem("cb-root", store.root); } catch (e) {}
    if (store.mode === "repo") { renderGrid(); buildRepoPanel(); updateSelInfo(); }
    return j;
  } catch (e) { toast(e.message, 3000); }
}

let _uidSeq = 0;
function mkItem(f) {
  const p = f.path;
  return {
    id: ++store.seq, uid: "u" + (++_uidSeq), name: f.name, rel: f.rel || f.name, path: p, src: f.src || p,
    w: f.w || 0, h: f.h || 0,
    thumb: f.thumb || ("/api/thumb?w=420&path=" + encodeURIComponent(p)),
    sticks: [], redo: [], baseSrc: null, paintDirty: false, done: false, busy: false,
    thumbCache: null, wmLayers: [],
  };
}
function dirOf(it) {
  const r = String(it.rel || "").replace(/\\/g, "/");
  const i = r.indexOf("/");
  return i < 0 ? "" : r.slice(0, i);
}
function poolItem(f) {
  let it = store.pool.get(f.path);
  if (!it) { it = mkItem(f); store.pool.set(f.path, it); }
  else { it.name = f.name || it.name; it.rel = f.rel || it.rel; it.w = f.w || it.w; it.h = f.h || it.h; }
  return it;
}
function addItems(files) {
  let added = 0;
  for (const f of files) {
    if (store.pool.has(f.path)) continue;
    store.pool.set(f.path, mkItem(f)); added++;
  }
  return added;
}
async function syncItems() {
  if (!store.enabled.size) { store.items = []; store.curId = null; cur = null; return store.items; }
  try {
    const j = await api("/api/wsfiles?dirs=" + encodeURIComponent([...store.enabled].join("|")));
    for (const f of j.files || []) poolItem(f);
  } catch (e) { toast(e.message, 3000); }
  const eds = store.enabled;
  const list = [...store.pool.values()].filter(it => eds.has(dirOf(it)));
  if (store.order && store.order.length) {
    const idx = new Map(store.order.map((p, i) => [p, i]));
    list.sort((a, b) => (idx.has(a.rel) ? idx.get(a.rel) : 1e9) - (idx.has(b.rel) ? idx.get(b.rel) : 1e9));
  } else {
    list.sort((a, b) => String(a.rel).localeCompare(String(b.rel)));
  }
  store.items = list;
  if (!store.items.some(i => i.id === store.curId)) store.curId = store.items[0] ? store.items[0].id : null;
  if (cur && !store.items.includes(cur)) cur = null;
  return store.items;
}

function renderGrid() {
  if (store.mode === "repo") { renderBrowse(); return; }
  if (store.mode === "work") { renderWork(); return; }
  document.body.classList.toggle("ai", EDIT_MODES.includes(store.mode) || store.mode === "work");
  const _sb = document.querySelector('#viewseg button[data-layout="single"]');
  if (_sb) _sb.disabled = store.mode === "sort";
  const grid = $("grid");
  grid.innerHTML = "";
  $("emptyTip").style.display = store.items.length ? "none" : "grid";
  $("emptyTip").textContent = tf(store.enabled.size
    ? "已启用的文件夹里没有图片"
    : "还没有启用任何文件夹 —— 去左侧「工作区」勾选要编辑的文件夹");
  store.items.forEach((it, idx) => {
    const c = el("div", "card");
    c.dataset.id = it.id;
    if (it.done) c.classList.add("done");
    if (it.id === store.curId) c.classList.add("cur");
    if (store.sel.has(it.id)) c.classList.add("sel");
    const box = el("div", "box");
    const img = el("img"); img.loading = "lazy"; img.src = it.thumbCache || it.thumb;
    box.appendChild(img);
    box.appendChild(el("div", "badge", tf("已打码")));
    const nw = (it.wmLayers || []).length;
    if (nw) box.appendChild(el("div", "badge wm", `${tf("水印")} ${nw}`));
    if (store.mode === "sort") box.appendChild(el("div", "seq", String(idx + 1)));
    const pick = el("div", "pick" + (store.sel.has(it.id) ? " on" : ""), store.sel.has(it.id) ? "✓" : "");
    pick.dataset.pick = it.id;
    box.appendChild(pick);
    c.appendChild(box);
    const nmEl = el("div", "nm", it.name);
    if (store.mode === "sort") nmEl.ondblclick = ev => { ev.stopPropagation(); startRename(it, nmEl); };
    c.appendChild(nmEl);
    if (store.mode === "sort") { c.draggable = true; bindSortCard(c, it); }
    c.onclick = ev => {
      if (ev.target.dataset.pick) { togglePick(+ev.target.dataset.pick, ev.shiftKey); ev.stopPropagation(); return; }
      if (store.mode === "sort") { togglePick(it.id, ev.shiftKey); return; }
      if (isEdit(store.mode) && ev.shiftKey) { togglePick(it.id, true); return; }
      store.curId = it.id; setLayout("single");
    };
    grid.appendChild(c);
  });
}

async function wsOpen(path) {
  const q = path ? "?path=" + encodeURIComponent(path) : "";
  try {
    const j = await api("/api/wsbrowse" + q);
    store.wsb = { path: j.path, rel: j.rel || "", parent: j.parent || "", dirs: j.dirs || [], files: j.files || [] };
    renderGrid(); updateSelInfo();
  } catch (e) { toast(e.message, 3000); }
}

function renderWork() {
  const grid = $("grid"), w = store.wsb;
  grid.innerHTML = "";
  const total = (w.dirs ? w.dirs.length : 0) + (w.files ? w.files.length : 0);
  $("emptyTip").style.display = total ? "none" : "grid";
  $("emptyTip").textContent = tf(w.rel
    ? "这个文件夹是空的"
    : "工作区还是空的 —— 去左侧「仓库」里选图片导入，导入会在这里生成一个批次文件夹");

  if (w.rel) {
    const up = el("div", "card dir-card");
    const box = el("div", "box", "⬆"); box.classList.add("dirbox");
    up.append(box, el("div", "nm", tf("上一级")));
    up.onclick = () => wsOpen(w.parent);
    grid.appendChild(up);
  }
  for (const d of w.dirs || []) {
    const c = el("div", "card dir-card");
    const on = store.enabled.has(d.name);
    if (on) c.classList.add("enabled");
    const box = el("div", "box", "📁"); box.classList.add("dirbox");
    const pick = el("div", "pick" + (on ? " on" : ""), on ? "✓" : "");
    pick.dataset.dirpick = d.name; pick.style.display = "grid";
    box.appendChild(pick);
    c.append(box, el("div", "nm", d.name + (on ? ` · ${tf("已启用")}` : "")));
    c.onclick = ev => {
      if (ev.target.dataset.dirpick) { toggleDir(ev.target.dataset.dirpick); ev.stopPropagation(); return; }
      wsOpen(d.path);
    };
    grid.appendChild(c);
  }
  for (const f of w.files || []) {
    const it = store.items.find(x => x.path === f.path);
    const c = el("div", "card");
    if (it) { c.dataset.id = it.id; if (it.done) c.classList.add("done"); if (it.id === store.curId) c.classList.add("cur"); }
    const box = el("div", "box");
    const img = el("img"); img.loading = "lazy";
    img.src = (it && (it.thumbCache || it.thumb)) || ("/api/thumb?w=420&path=" + encodeURIComponent(f.path));
    box.appendChild(img);
    box.appendChild(el("div", "badge", tf("已打码")));
    c.append(box, el("div", "nm", f.name));
    c.onclick = () => openWorkImage(f);
    grid.appendChild(c);
  }
}

function toggleDir(name) {
  if (!name) return;
  if (store.enabled.has(name)) store.enabled.delete(name); else store.enabled.add(name);
  saveState(); renderWork(); updateSelInfo();
  if (isEdit(store.mode)) syncItems().then(() => { renderGrid(); updateSelInfo(); });
}

function openWorkImage(f) {
  let it = store.pool.get(f.path);
  if (!it) {
    const relRoot = store.wsb ? (store.wsb.rel ? store.wsb.rel + "/" : "") : "";
    it = mkItem({ ...f, rel: relRoot + f.name, src: "" });
    store.pool.set(it.path, it);
  }
  store.curId = it.id; setLayout("single");
}

function renderBrowse() {
  const grid = $("grid"), b = store.browse;
  grid.innerHTML = "";
  const has = b.dirs.length + b.files.length > 0;
  $("emptyTip").style.display = has ? "none" : "grid";
  $("emptyTip").textContent = tf(b.path
    ? "这个文件夹里没有图片或子文件夹"
    : "在右侧直接选择本地文件夹 / 图片，或粘贴路径后点「打开」");

  if (b.path) {
    const up = el("div", "card dir-card");
    const box = el("div", "box", "⬆"); box.classList.add("dirbox");
    up.append(box, el("div", "nm", tf(".. 上一级")));
    up.onclick = () => openDir(b.parent);
    grid.appendChild(up);
  }
  for (const d of b.dirs) {
    const c = el("div", "card dir-card");
    const box = el("div", "box", "📁"); box.classList.add("dirbox");
    c.append(box, el("div", "nm", d.name));
    c.onclick = () => openDir(d.path);
    grid.appendChild(c);
  }
  for (const f of b.files) {
    const c = el("div", "card");
    const box = el("div", "box");
    const img = el("img"); img.loading = "lazy";
    img.src = f.thumb || ("/api/thumb?w=420&path=" + encodeURIComponent(f.path));
    const on = b.sel.has(f.path);
    const pick = el("div", "pick" + (on ? " on" : ""), on ? "✓" : "");
    pick.style.display = "grid";
    box.append(img, pick);
    c.append(box, el("div", "nm", f.name));
    c.onclick = ev => toggleBrowsePick(f.path, ev.shiftKey);
    grid.appendChild(c);
  }
}

function toggleBrowsePick(path, shift) {
  const b = store.browse, list = b.files.map(f => f.path), idx = list.indexOf(path);
  if (shift && b.anchor != null) {
    const a = list.indexOf(b.anchor);
    if (a >= 0 && idx >= 0) {
      const [s, e] = a < idx ? [a, idx] : [idx, a];
      const on = !b.sel.has(path);
      for (let k = s; k <= e; k++) { if (on) b.sel.add(list[k]); else b.sel.delete(list[k]); }
    }
  } else if (b.sel.has(path)) b.sel.delete(path);
  else b.sel.add(path);
  b.anchor = path;
  renderBrowse(); updateSelInfo();
}

async function importSelected() {
  const paths = [...store.browse.sel];
  store.browse.sel = new Set();
  if (!paths.length) { toast(tf("先在「全部」里勾选要操作的图片")); return; }
  const btn = $("importBtn");
  btn.disabled = true; btn.textContent = tf("复制中…");
  try {
    await importLocalPaths(paths, store.browse.path);
    renderBrowse();
  } catch (e) {
    toast(e.message, 3000);
  } finally {
    btn.disabled = false;
    updateSelInfo();
  }
}

function togglePick(id, shift) {
  const idx = store.items.findIndex(i => i.id === id);
  if (shift && store.anchor != null) {
    const a = store.items.findIndex(i => i.id === store.anchor);
    if (a >= 0) {
      const [s, e] = a < idx ? [a, idx] : [idx, a];
      const on = !store.sel.has(id);
      for (let k = s; k <= e; k++) { if (on) store.sel.add(store.items[k].id); else store.sel.delete(store.items[k].id); }
    }
  } else {
    if (store.sel.has(id)) store.sel.delete(id); else store.sel.add(id);
  }
  store.anchor = id;
  renderGrid(); updateSelInfo();
}

function updateSelInfo() {
  const n = store.sel.size, t = store.items.length, repo = store.mode === "repo";
  const bt = store.browse.files.length;
  const bn = store.browse.files.filter(f => store.browse.sel.has(f.path)).length;
  const edit = isEdit(store.mode);
  $("selInfo").textContent = repo
    ? (bt ? (bn ? `${tf("已勾选")} ${bn} / ${bt} ${tf("个文件")}` : `${bt} ${tf("个图片文件")}`) : "")
    : (edit ? (store.enabled.size
        ? (n ? `${tf("已选")} ${n} / ${t}` : `${tf("共")} ${t} ${tf("张")} · ${tf("启用")} ${store.enabled.size} ${tf("个文件夹")}`)
        : tf("未启用文件夹")) : "");
  $("selAllBtn").style.display = (edit || repo) ? "" : "none";
  $("selAllBtn").textContent = repo
    ? (bn && bn === bt ? tf("取消全选") : tf("全选"))
    : ((n && n === t) ? tf("取消全选") : tf("全选"));
  const ib = $("importBtn");
  ib.style.display = repo ? "" : "none";
  ib.textContent = bn ? `${tf("导入所选")} (${bn})` : tf("导入所选");
  ib.disabled = !bn;
}

$("selAllBtn").onclick = () => {
  if (store.mode === "repo") {
    const b = store.browse;
    if (b.sel.size === b.files.length) b.sel.clear();
    else b.files.forEach(f => b.sel.add(f.path));
    renderBrowse(); updateSelInfo();
    return;
  }
  if (store.sel.size === store.items.length) store.sel.clear();
  else store.items.forEach(i => store.sel.add(i.id));
  renderGrid(); updateSelInfo();
};
$("importBtn").onclick = importSelected;

/* Startup */
async function bootWorkspace() {
  try {
    const j = await api("/api/workspace");
    store.work = { name: j.name || "", folder: j.folder || "", count: j.count || 0, bytes: j.bytes || 0, path: j.path || "" };
    store.enabled = new Set(j.enabled || []);
    store.order = j.order || [];
    store.sorted = !!j.sorted;
    store.pkg = j.pkg || "";
  } catch (e) {}
}
async function loadRoots() {
  try {
    const j = await api("/api/fs/roots");
    store.roots = j.roots || [];
    if (store.mode === "repo") buildRepoPanel();
  } catch (e) {}
}

let _started = false;
function startApp() {
  if (_started) return;
  _started = true;
  setMode("repo");
  setLayout("all");
  updateSelInfo();
  loadRoots();
  loadVisionCatalog();
  bootWorkspace().then(() => {
    if (store.mode === "work") buildPanel();
    const _saved = localStorage.getItem("cb-root") || "";
    if (_saved) openDir(_saved); else { renderBrowse(); updateSelInfo(); }
  });
}

(async function bootAuth() {
  try {
    const j = await fetch("/api/auth/state", { credentials: "same-origin" }).then(r => r.json());
    AUTH.registered = !!j.registered;
    AUTH.user = j.user || null;
    if (j.authed) {
      hideGate();
      const done = !!localStorage.getItem("cb-lang-done");
      AUTH.registered = true;
      enterApp(!done && !(j.user && j.user.lang));
      return;
    }
  } catch (e) {}
  showGate();
})();
