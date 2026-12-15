/* Right studio panels for Files, Workspace, AI Edit, Manual Brush, Watermark, Cover, and Order */

function buildPanel() {
  const p = $("panel");
  if (!p) return;
  p.innerHTML = "";
  if (store.mode === "repo") { buildRepoPanel(); return; }
  if (store.mode === "work") { buildWorkPanel(p); return; }
  if (store.mode === "mark") { buildMarkPanel(p); return; }
  if (store.mode === "ai") { buildAIPanel(p); return; }
  if (store.mode === "cover") { buildCoverPanel(p); return; }
  if (store.mode === "sort") { buildSortPanel(p); return; }
  buildBrushPanel(p);
}

/* ---------------- Files (Repository) ---------------- */
async function importLocalPaths(paths, rootHint) {
  if (!paths || !paths.length) return;
  const r = await api("/api/workspace/import-paths", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ paths, root: rootHint || "" }),
  });
  const n = addItems(r.items || []);
  if (r.batch) store.enabled.add(r.batch);
  store.order = []; store.sorted = false;
  saveState();
  await loadWork(true);
  wsOpen("");
  if (isEdit(store.mode)) { await syncItems(); renderGrid(); }
  updateSelInfo();
  toast(`${tf("导入所选")}: ${r.count || (r.items || []).length}${n < (r.count || 0) ? "" : ""}`);
  return r;
}

function buildRepoPanel() {
  const p = $("panel");
  p.innerHTML = "";
  p.appendChild(el("h3", null, "仓库目录"));

  const pickRow = el("div", "btn-grid");
  const pickDirBtn = el("button", "primary", "选择本地文件夹");
  const pickImgBtn = el("button", null, "选择本地图片导入");
  pickRow.append(pickDirBtn, pickImgBtn);
  p.appendChild(pickRow);

  pickDirBtn.onclick = async () => {
    pickDirBtn.disabled = true;
    try {
      const res = await api("/api/fs/pick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "dir", initial_dir: store.browse.path || store.root || "" }),
      });
      if (!res.cancelled && res.path) {
        await openDir(res.path);
        try { localStorage.setItem("cb-root", res.path); } catch (e) {}
      }
    } catch (e) { toast(e.message, 3000); }
    finally { pickDirBtn.disabled = false; }
  };

  pickImgBtn.onclick = async () => {
    pickImgBtn.disabled = true;
    try {
      const res = await api("/api/fs/pick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "files", initial_dir: store.browse.path || store.root || "" }),
      });
      if (!res.cancelled && res.paths && res.paths.length) {
        await importLocalPaths(res.paths, res.path || "");
      }
    } catch (e) { toast(e.message, 3000); }
    finally { pickImgBtn.disabled = false; }
  };

  const inp = el("input");
  inp.type = "text";
  inp.id = "repoPath";
  inp.placeholder = tf("粘贴本地路径，如 E:\\图片\\待打码");
  inp.value = store.browse.path || store.root || "";
  p.appendChild(inp);
  inp.onkeydown = ev => { if (ev.key === "Enter") openDir(inp.value.trim()); };

  const row = el("div", "row");
  const go = el("button", null, "打开");
  const up = el("button", null, "上一级");
  const rf = el("button", null, "刷新");
  row.append(go, up, rf);
  p.appendChild(row);
  go.onclick = () => openDir(inp.value.trim());
  up.onclick = () => openDir(store.browse.parent || (store.browse.path || "").replace(/[\\/][^\\/]*$/, ""));
  rf.onclick = () => openDir(store.browse.path || inp.value.trim());

  if (store.roots && store.roots.length) {
    p.appendChild(el("div", "hint strong", "快速位置"));
    const rw = el("div", "roots-wrap");
    store.roots.forEach(rt => {
      const c = el("button", "chip" + (store.browse.path === rt.path ? " on" : ""), rt.label);
      c.title = rt.path;
      c.onclick = () => openDir(rt.path);
      rw.appendChild(c);
    });
    p.appendChild(rw);
  }

  const info = el("div", "hint");
  info.id = "repoInfo";
  p.appendChild(info);

  const all = el("button", "primary", "导入本目录全部");
  all.style.margin = "8px 0";
  all.style.width = "100%";
  all.onclick = async () => {
    const b = store.browse;
    if (!b.files.length) { toast(tf("这个文件夹里没有图片或子文件夹")); return; }
    b.sel = new Set(b.files.map(f => f.path));
    await importSelected();
  };
  p.appendChild(all);
  p.appendChild(el("div", "hint", "在左侧或下方选择本地文件夹/图片，或勾选中间网格卡片后点「导入所选」；副本进入 cache 缓存，母本文件保持不动。"));
  if (store.browse.path) renderRepoPanel({ images: store.browse.files.length, dirs: store.browse.dirs });
}

function renderRepoPanel(j) {
  const info = $("repoInfo");
  if (!info) return;
  const imgs = j.images != null ? j.images : store.browse.files.length;
  const dn = (j.dirs || []).length;
  const cn = store.browse.sel.size;
  info.textContent = `${imgs} ${tf("个图片文件")} · ${dn} ${tf("个文件夹")}${cn ? ` · ${tf("已勾选")} ${cn}` : ""}`;
}

/* ---------------- Workspace ---------------- */
async function loadWork(rebuild) {
  try {
    const j = await api("/api/workspace");
    store.work = { name: j.name || "", folder: j.folder || "", count: j.count || 0, bytes: j.bytes || 0, path: j.path || "" };
  } catch (e) {}
  if (rebuild && store.mode === "work") buildWorkPanel($("panel"));
  return store.work;
}

function buildWorkPanel(p) {
  p.innerHTML = "";
  p.appendChild(el("h3", null, "当前工作区"));
  const w = store.work || {};
  const inp = el("input");
  inp.type = "text"; inp.id = "wsName";
  inp.placeholder = tf("工作区名称（导出 zip 就用它）");
  inp.value = w.name || "";
  p.appendChild(inp);

  const row = el("div", "row");
  const rename = el("button", "primary", "重命名");
  row.appendChild(rename);
  p.appendChild(row);

  const info = el("div", "hint");
  info.textContent = `${w.count || 0} ${tf("个文件")} · ${fmtSize(w.bytes || 0)}${w.path ? "\n" + w.path : ""}`;
  info.style.whiteSpace = "pre-wrap";
  p.appendChild(info);

  const r2 = el("div", "row");
  const all = el("button", "primary", "导出所有已做更改");
  const cen = el("button", null, "只导已打码");
  r2.append(all, cen);
  p.appendChild(r2);

  const r3 = el("div", "row");
  const del = el("button", "danger", "删除工作区");
  r3.appendChild(del);
  p.appendChild(r3);
  p.appendChild(el("div", "hint", "工作区里放的是导入时复制到 cache 的副本；重命名、删除、导出都只动副本，母本文件不受影响。"));

  rename.onclick = async () => {
    const nm = inp.value.trim();
    if (!nm) return;
    try {
      const j = await api("/api/workspace/rename", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: nm }),
      });
      store.work.name = j.name;
      toast(j.name);
      buildWorkPanel(p);
    } catch (e) { toast(e.message, 3000); }
  };
  all.onclick = () => exportAll(all);
  cen.onclick = () => exportCensored(cen);
  del.onclick = async () => {
    if (!confirm(tf("删除工作区") + "?")) return;
    try {
      await api("/api/workspace/delete", { method: "POST", body: "{}" });
      store.items = []; store.sel.clear(); store.curId = 0;
      store.work = { name: store.work.name || "", count: 0, bytes: 0, path: store.work.path || "" };
      renderGrid(); updateSelInfo(); buildWorkPanel(p); updateNavBtns();
    } catch (e) { toast(e.message, 3000); }
  };
  loadWork(false).then(() => {
    if (store.mode !== "work") return;
    info.textContent = `${store.work.count || 0} ${tf("个文件")} · ${fmtSize(store.work.bytes || 0)}${store.work.path ? "\n" + store.work.path : ""}`;
    if (!inp.value && store.work.name) inp.value = store.work.name;
  });
}

/* ---------------- Shared Slider Helper ---------------- */
function sliderRow(label, id, obj, key, min, max, step, val, onchange) {
  const row = el("div", "row");
  row.appendChild(el("label", null, label));
  const inp = el("input");
  inp.type = key === "color" ? "color" : "range";
  inp.id = id;
  if (key !== "color") { inp.min = min; inp.max = max; inp.step = step; }
  inp.value = val;
  const v = el("div", "val", key === "color" ? "" : String(val));
  inp.oninput = () => {
    obj[key] = key === "color" ? inp.value : +inp.value;
    if (key !== "color") v.textContent = inp.value;
    if (onchange) onchange(obj[key]);
  };
  row.append(inp, v);
  return row;
}

/* ---------------- AI Edit (Local Models + Vision API + Prompt Censoring) ---------------- */
async function loadVisionCatalog() {
  try {
    const j = await api("/api/vision/catalog");
    ai.catalog = j;
    if (j.config) applyVisionConfig(j.config);
    if (store.mode === "ai") buildPanel();
  } catch (e) {}
}

function _localPresetLabel(id) {
  const mp = {
    hybrid: ["NudeNet + YOLO-World（混合推荐）", "类别勾选与提示词可同时生效"],
    nudenet: ["NudeNet 640m（内置敏感检测）", "18 类人体部位离线快速识别"],
    yolo_world: ["YOLO-World v2-s（本地提示词）", "纯按下方提示词识别任意目标区域"],
    custom_onnx: ["自定义本地 ONNX 模型", "导入任意 .onnx 检测模型并立即应用"],
  };
  const pair = mp[id];
  return pair ? [tf(pair[0]), tf(pair[1])] : [id, ""];
}

const PROMPT_QUICK_TAGS = [
  ["face", "人脸"],
  ["eyes", "眼睛"],
  ["watermark", "水印"],
  ["text", "文字"],
  ["tattoo", "纹身"],
  ["qr code", "二维码"],
  ["license plate", "车牌"],
  ["underwear", "内衣"],
];

function buildAIPanel(p) {
  p.appendChild(el("h3", null, "本地模型与 API"));

  const engSeg = el("div", "seg2");
  [["local", "本地模型"], ["api", "视觉 API"]].forEach(([k, label]) => {
    const b = el("button", ai.engine === k ? "on" : "", label);
    b.onclick = () => { ai.engine = k; saveVisionConfig(false); buildPanel(); };
    engSeg.appendChild(b);
  });
  p.appendChild(engSeg);

  if (ai.engine === "local") {
    const gL = el("div", "grp");
    gL.appendChild(el("div", "hint strong", "推荐本地模型"));
    const list = el("div", "model-list");
    const ywReady = !!ai.catalog.yolo_world_ready;
    const customs = ai.catalog.custom_models || [];

    ["hybrid", "nudenet", "yolo_world", "custom_onnx"].forEach(id => {
      const [title, sub] = _localPresetLabel(id);
      const card = el("div", "model-card" + (ai.localModel === id ? " on" : ""));
      const hd = el("div", "mhd");
      hd.appendChild(el("span", null, title));
      let statusTxt = tf("已就绪");
      let ok = true;
      if (id === "yolo_world" || id === "hybrid") {
        statusTxt = ywReady ? tf("已就绪") : tf("未下载");
        ok = id === "hybrid" ? true : ywReady;
      } else if (id === "custom_onnx") {
        statusTxt = customs.length ? `${customs.length}` : tf("未下载");
        ok = customs.length > 0;
      }
      hd.appendChild(el("span", "pill-tag" + (ok ? " ok" : ""), statusTxt));
      card.appendChild(hd);
      card.appendChild(el("div", "msub", sub));
      card.onclick = () => { ai.localModel = id; saveVisionConfig(false); buildPanel(); };
      list.appendChild(card);
    });
    gL.appendChild(list);

    const actRow = el("div", "row");
    const dlYw = el("button", ywReady ? "" : "primary", "下载 YOLO-World");
    dlYw.onclick = async () => {
      dlYw.disabled = true;
      dlYw.textContent = tf("生成中…");
      try {
        const res = await api("/api/vision/prepare", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "yolo_world" }),
        });
        if (res.catalog) ai.catalog = res.catalog;
        toast(tf("已就绪") + ": YOLO-World");
        buildPanel();
      } catch (e) { toast(e.message, 3500); }
      finally { dlYw.disabled = false; }
    };
    const impBtn = el("button", null, "导入 .onnx 模型");
    impBtn.onclick = async () => {
      impBtn.disabled = true;
      try {
        const res = await api("/api/vision/prepare", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "import_onnx" }),
        });
        if (res.catalog) ai.catalog = res.catalog;
        if (res.imported) {
          ai.localModel = "custom_onnx";
          ai.customModel = res.imported.name;
          toast(`${tf("已就绪")}: ${res.imported.name}`);
          buildPanel();
        }
      } catch (e) { toast(e.message, 3500); }
      finally { impBtn.disabled = false; }
    };
    actRow.append(dlYw, impBtn);
    gL.appendChild(actRow);

    if (ai.localModel === "custom_onnx" && customs.length) {
      const crow = el("div", "row");
      crow.appendChild(el("label", null, "ONNX"));
      const cs = el("select");
      customs.forEach(m => {
        const o = el("option", null, `${m.name} (${m.size_mb} MB)`);
        o.value = m.name;
        if (ai.customModel === m.name) o.selected = true;
        cs.appendChild(o);
      });
      if (!ai.customModel && customs[0]) ai.customModel = customs[0].name;
      cs.onchange = () => { ai.customModel = cs.value; saveVisionConfig(false); };
      crow.appendChild(cs);
      gL.appendChild(crow);
    }
    p.appendChild(gL);
  } else {
    const gA = el("div", "grp");
    gA.appendChild(el("div", "hint strong", "推荐视觉 API 适配"));
    const presets = ai.catalog.api_presets || [];
    const pc = el("div", "chips small");
    presets.forEach(pr => {
      const chip = el("button", "chip" + (ai.apiPreset === pr.id ? " on" : ""), pr.name.split(" ")[0]);
      chip.title = pr.name + (pr.note ? " — " + pr.note : "");
      chip.onclick = () => {
        ai.apiPreset = pr.id;
        ai.apiBase = pr.base_url;
        ai.apiModel = pr.default_model;
        ai.coordFormat = pr.coord_format || "auto";
        saveVisionConfig(true);
        buildPanel();
      };
      pc.appendChild(chip);
    });
    gA.appendChild(pc);

    const activePreset = presets.find(x => x.id === ai.apiPreset);
    const urlInp = el("input");
    urlInp.type = "text"; urlInp.value = ai.apiBase; urlInp.placeholder = "https://api.openai.com/v1";
    urlInp.style.marginTop = "8px";
    urlInp.oninput = () => { ai.apiBase = urlInp.value; };
    gA.appendChild(urlInp);

    const mRow = el("div", "row");
    const modInp = el("input");
    modInp.type = "text"; modInp.value = ai.apiModel; modInp.placeholder = "Model ID (e.g. gpt-4o-mini)";
    modInp.oninput = () => { ai.apiModel = modInp.value; };
    mRow.appendChild(modInp);
    gA.appendChild(mRow);

    if (activePreset && activePreset.models && activePreset.models.length) {
      const mChips = el("div", "chips small");
      activePreset.models.forEach(m => {
        const b = el("button", "chip" + (ai.apiModel === m ? " on" : ""), m);
        b.onclick = () => { ai.apiModel = m; modInp.value = m; saveVisionConfig(false); buildPanel(); };
        mChips.appendChild(b);
      });
      gA.appendChild(mChips);
    }

    const kInp = el("input");
    kInp.type = "password";
    kInp.style.marginTop = "8px";
    kInp.value = ai.apiKey || "";
    kInp.placeholder = ai.apiKeySet ? `API Key (${ai.apiKeyHint})` : "API Key (Ollama optional)";
    kInp.oninput = () => { ai.apiKey = kInp.value; };
    gA.appendChild(kInp);

    const cRow = el("div", "row");
    cRow.appendChild(el("label", null, "坐标格式"));
    const cSel = el("select");
    [["auto", "Auto"], ["norm_1000", "0-1000 Norm"], ["norm_1", "0-1 Norm"], ["pixel", "Pixels"]].forEach(([k, v]) => {
      const o = el("option", null, v); o.value = k; if (ai.coordFormat === k) o.selected = true; cSel.appendChild(o);
    });
    cSel.onchange = () => { ai.coordFormat = cSel.value; saveVisionConfig(false); };
    cRow.appendChild(cSel);
    gA.appendChild(cRow);

    const apiAct = el("div", "row");
    const saveBtn = el("button", null, "保存 API 配置");
    saveBtn.onclick = async () => { await saveVisionConfig(true); toast("API config saved"); buildPanel(); };
    const testBtn = el("button", "primary", "测试连接");
    testBtn.onclick = async () => {
      testBtn.disabled = true;
      try {
        await saveVisionConfig(true);
        const r = await api("/api/vision/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
        toast(`OK (${r.elapsed_ms}ms): ${r.reply || "connected"}`, 3000);
      } catch (e) { toast(e.message, 3500); }
      finally { testBtn.disabled = false; }
    };
    apiAct.append(saveBtn, testBtn);
    gA.appendChild(apiAct);
    p.appendChild(gA);
  }

  /* Prompt textbox drives prompt-based region censoring directly */
  const gP = el("div", "grp");
  gP.appendChild(el("div", "hint strong", "提示词区域打码"));
  const pBox = el("textarea", "prompt-box");
  pBox.id = "aiPrompt";
  pBox.value = ai.prompt || "";
  pBox.placeholder = tf("输入要用马赛克糊住的目标（支持中英文、逗号分隔），例如：face, tattoo, watermark, 人脸, 车牌, 二维码");
  pBox.oninput = () => { ai.prompt = pBox.value; saveVisionConfig(false); };
  gP.appendChild(pBox);

  const qTags = el("div", "chips small");
  qTags.style.marginTop = "6px";
  const isZh = LANG === 0 || LANG === 1;
  PROMPT_QUICK_TAGS.forEach(([enTerm, zhTerm]) => {
    const label = isZh ? zhTerm : enTerm;
    const chip = el("button", "chip", "+ " + label);
    chip.onclick = () => {
      const curParts = String(pBox.value || "").split(/[,，、;\n]+/).map(s => s.trim()).filter(Boolean);
      const token = isZh ? zhTerm : enTerm;
      if (!curParts.includes(token) && !curParts.includes(enTerm)) curParts.push(token);
      pBox.value = curParts.join(", ");
      ai.prompt = pBox.value;
      saveVisionConfig(false);
    };
    qTags.appendChild(chip);
  });
  gP.appendChild(qTags);
  p.appendChild(gP);

  /* Censor Style & Detection Parameters */
  p.appendChild(el("h3", null, "识别与打码"));
  const seg = el("div", "seg2");
  [["mosaic", "马赛克"], ["blur", "高斯模糊"], ["solid", "纯色"], ["img", "图片"]].forEach(([k, t]) => {
    const b = el("button", ai.mode === k ? "on" : "", t);
    b.onclick = () => { ai.mode = k; buildPanel(); };
    seg.appendChild(b);
  });
  p.appendChild(seg);

  const g = el("div", "grp");
  if (ai.mode === "img") {
    const lab = el("div", "row");
    lab.appendChild(el("label", null, "遮挡图片"));
    const btn = el("button", null, "选择图片…");
    lab.appendChild(btn);
    g.appendChild(lab);
    const inp = el("input"); inp.type = "file"; inp.accept = "image/*"; inp.style.display = "none";
    inp.onchange = () => uploadAsset(inp.files && inp.files[0]);
    btn.onclick = () => inp.click();
    g.appendChild(inp);
    if (ai.asset) {
      const pv = el("div", "row");
      const im = el("img"); im.src = "/asset/" + ai.asset;
      im.style.cssText = "width:54px;height:54px;object-fit:contain;border-radius:8px;border:1px solid var(--line2);background:#0002";
      pv.appendChild(im);
      const tx = el("div", "hint", `${ai.assetName} (${ai.assetW}×${ai.assetH})`);
      tx.style.cssText = "flex:1;min-width:0";
      pv.appendChild(tx);
      g.appendChild(pv);
    } else {
      g.appendChild(el("div", "hint", "还没选遮挡图：先在上一行选一张图（PNG/JPG），否则只会退化成纯色块。"));
    }
  } else {
    g.appendChild(sliderRow("强度", "aiStrength", ai, "strength", 1, 100, 1, ai.strength));
  }
  g.appendChild(sliderRow("边缘外扩", "aiMargin", ai, "margin", 0, 60, 1, ai.margin));
  if (ai.engine === "local") {
    g.appendChild(sliderRow("阈值", "aiConf", ai, "conf", 0.05, 0.9, 0.05, ai.conf));
    const rr = el("div", "row");
    rr.appendChild(el("label", null, "分辨率"));
    const sel = el("select");
    ["320", "640", "960", "1280"].forEach(v => {
      const o = el("option", null, v); o.value = v; if (+ai.res === +v) o.selected = true; sel.appendChild(o);
    });
    sel.onchange = () => { ai.res = sel.value; };
    rr.appendChild(sel);
    g.appendChild(rr);
  }
  p.appendChild(g);

  if (ai.engine === "local" && (ai.localModel === "hybrid" || ai.localModel === "nudenet")) {
    p.appendChild(el("h3", null, "打码类别"));
    const chips = el("div", "chips");
    for (const k of ALL_CLASSES) {
      const on = ai.classes.includes(k);
      const c = el("div", "chip" + (on ? " on" : ""), classLabel(k));
      c.onclick = () => {
        const i = ai.classes.indexOf(k);
        if (i >= 0) ai.classes.splice(i, 1); else ai.classes.push(k);
        c.classList.toggle("on");
      };
      chips.appendChild(c);
    }
    p.appendChild(chips);
  }

  const run = el("button", "primary", "开始打码");
  run.style.width = "100%"; run.style.marginTop = "12px"; run.id = "runAI";
  p.appendChild(run);
  const prog = el("div"); prog.id = "prog"; prog.appendChild(el("i")); p.appendChild(prog);
  const st = el("div", "hint"); st.id = "aiStatus"; st.style.marginTop = "8px";
  st.textContent = store.sel.size ? `${tf("已选")} ${store.sel.size} ${tf("张")}` : tf("未勾选时对全部图片执行");
  p.appendChild(st);
  run.onclick = startAI;
}

function loadBrushStamp(file) {
  if (!file) return;
  const fr = new FileReader();
  fr.onload = () => {
    const im = new Image();
    im.onload = () => { tool.stampImg = im; tool.stampName = file.name; buildPanel(); toast(file.name); };
    im.onerror = () => toast(tf("图片加载失败：") + file.name, 3000);
    im.src = fr.result;
  };
  fr.readAsDataURL(file);
}

async function uploadAsset(file) {
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) { toast("Max 8MB"); return; }
  try {
    const r = await fetch("/asset", { method: "POST", credentials: "same-origin", headers: { "X-Auth-Token": AUTH.token || "" }, body: file });
    const j = await r.json();
    if (!r.ok || j.error) throw new Error(j.error || ("HTTP " + r.status));
    ai.asset = j.id; ai.assetName = file.name; ai.assetW = j.w; ai.assetH = j.h;
    toast(file.name);
    buildPanel();
  } catch (e) { toast(e.message, 3000); }
}

async function startAI() {
  if (ai.mode === "img" && !ai.asset) { toast(tf("还没选遮挡图：先在上一行选一张图（PNG/JPG），否则只会退化成纯色块。")); return; }
  if ((ai.engine === "api" || (ai.engine === "local" && ai.localModel === "yolo_world")) && !(ai.prompt || "").trim()) {
    toast(tf("输入要用马赛克糊住的目标（支持中英文、逗号分隔），例如：face, tattoo, watermark, 人脸, 车牌, 二维码"), 3000);
    const pb = $("aiPrompt");
    if (pb) pb.focus();
    return;
  }
  const targets = store.sel.size ? store.items.filter(i => store.sel.has(i.id)) : store.items.slice();
  if (!targets.length) { toast(tf("工作区里还没有图片")); return; }
  await saveVisionConfig(true);
  const prog = $("prog"), bar = prog.querySelector("i"), st = $("aiStatus"), runBtn = $("runAI");
  prog.style.display = "block";
  if (runBtn) runBtn.disabled = true;
  let ok = 0, fail = 0;
  for (let i = 0; i < targets.length; i++) {
    const it = targets[i];
    st.textContent = `${i + 1} / ${targets.length} · ${it.name}`;
    bar.style.width = Math.round((i / targets.length) * 100) + "%";
    try {
      const blob = await (await fetch("/api/file?path=" + encodeURIComponent(it.path), { credentials: "same-origin" })).blob();
      const q = new URLSearchParams({
        mode: ai.mode,
        strength: ai.strength,
        margin: ai.margin,
        color: tool.color,
        conf: ai.conf,
        res: ai.res,
        classes: ai.classes.join(","),
        fmt: "png",
        quality: 95,
        vfmt: "webm",
        asset: ai.asset || "",
        engine: ai.engine,
        local_model: ai.localModel,
        custom_model: ai.customModel || "",
        prompt: ai.prompt || "",
      });
      const r = await fetch("/infer?" + q, {
        method: "POST", credentials: "same-origin", headers: { "X-Auth-Token": AUTH.token || "" }, body: blob,
      });
      const j = await r.json();
      if (j.error) throw new Error(j.error);
      it.baseSrc = j.censored; it.done = true;
      await refreshThumb(it);
      ok++;
    } catch (e) {
      fail++; it.fail = e.message;
      if (targets.length === 1 || i === 0) toast(e.message, 3200);
    }
    bar.style.width = Math.round(((i + 1) / targets.length) * 100) + "%";
  }
  st.textContent = `OK: ${ok}${fail ? " · Fail: " + fail : ""}`;
  if (runBtn) runBtn.disabled = false;
  renderGrid();
  if (cur && store.curId) openSingle(store.curId);
  setTimeout(() => { prog.style.display = "none"; bar.style.width = "0"; }, 1200);
}

/* ---------------- Manual Brush (Clean, no duplicate export block) ---------------- */
function buildBrushPanel(p) {
  p.appendChild(el("h3", null, "画笔"));
  const seg = el("div", "seg2");
  [["color", "色彩"], ["mosaic", "马赛克"], ["blur", "模糊"], ["img", "图片"], ["eraser", "橡皮"]].forEach(([k, t]) => {
    const b = el("button", tool.type === k ? "on" : "", t);
    b.onclick = () => { tool.type = k; buildPanel(); };
    seg.appendChild(b);
  });
  p.appendChild(seg);

  const g1 = el("div", "grp");
  if (tool.type === "color") g1.appendChild(sliderRow("颜色", "colorPick", tool, "color", 1, 1, 1, tool.color));
  p.appendChild(g1);

  const g2 = el("div", "grp");
  if (tool.type === "img") {
    const row = el("div", "row");
    row.appendChild(el("label", null, "遮挡图片"));
    const btn = el("button", null, "选择图片…");
    row.appendChild(btn);
    g2.appendChild(row);
    const f = el("input"); f.type = "file"; f.accept = "image/*"; f.style.display = "none";
    f.onchange = () => loadBrushStamp(f.files && f.files[0]);
    btn.onclick = () => f.click();
    g2.appendChild(f);
    if (tool.stampImg) {
      const pv = el("div", "row");
      const im = el("img"); im.src = tool.stampImg.src;
      im.style.cssText = "width:48px;height:48px;object-fit:contain;border-radius:8px;border:1px solid var(--line2);background:#0002";
      pv.appendChild(im);
      const tx = el("div", "hint", tool.stampName);
      tx.style.cssText = "flex:1;min-width:0";
      pv.appendChild(tx);
      g2.appendChild(pv);
    } else {
      g2.appendChild(el("div", "hint", "先选一张图片作为遮挡图案，再用笔画。"));
    }
  }
  g2.appendChild(sliderRow("笔刷大小", "bSize", tool, "size", 2, 240, 1, tool.size));
  if (tool.type === "mosaic" || tool.type === "blur") {
    g2.appendChild(sliderRow("码的粗细", "bStr", tool, "strength", 1, 100, 1, tool.strength));
  }
  g2.appendChild(el("div", "hint", "码的粗细只影响马赛克块大小 / 模糊半径；橡皮只擦手动画的笔迹"));
  p.appendChild(g2);
}

/* ---------------- Batch Watermark ---------------- */
function wmSlider(label, min, max, step, val, oninput) {
  const row = el("div", "row");
  row.appendChild(el("label", null, label));
  const inp = el("input"); inp.type = "range";
  inp.min = min; inp.max = max; inp.step = step; inp.value = val;
  const v = el("div", "val", String(val));
  inp.oninput = () => { v.textContent = inp.value; oninput(inp.value); };
  row.append(inp, v);
  return row;
}

function buildMarkPanel(p) {
  p.innerHTML = "";
  p.appendChild(el("h3", null, "批量水印"));
  const seg = el("div", "seg2");
  for (const t of WM_TEMPLATES) {
    const b = el("button", wm.template === t.id ? "on" : "", t.name);
    b.title = tf(t.hint);
    b.onclick = () => {
      wm.template = t.id;
      if (wmPlay && t.id !== "scroll" && t.id !== "bounce") toggleWmPlay(false);
      renderWmPreview(); buildMarkPanel(p);
    };
    seg.appendChild(b);
  }
  p.appendChild(seg);
  const curTpl = WM_TEMPLATES.find(t => t.id === wm.template);
  if (curTpl) p.appendChild(el("div", "hint", curTpl.hint));

  if (wm.template === "corner1") {
    const cs = el("div", "seg2");
    cs.style.marginTop = "8px";
    for (const [k, nm] of [["tl", "左上"], ["tr", "右上"], ["bl", "左下"], ["br", "右下"]]) {
      const b = el("button", wm.corner === k ? "on" : "", nm);
      b.onclick = () => { wm.corner = k; renderWmPreview(); buildMarkPanel(p); };
      cs.appendChild(b);
    }
    p.appendChild(cs);
  }

  const g = el("div", "grp");
  const ti = el("input"); ti.type = "text"; ti.value = wm.text; ti.placeholder = tf("水印文字");
  ti.oninput = () => { wm.text = ti.value; renderWmPreview(); };
  g.appendChild(ti);
  p.appendChild(g);

  const g2 = el("div", "grp");
  const fr = el("div", "row");
  fr.appendChild(el("label", null, "字体"));
  const fsel = el("select");
  for (const [k, v] of [["hei", "黑体"], ["song", "宋体"], ["mono", "等宽"]]) {
    const o = el("option", null, v); o.value = k; if (wm.font === k) o.selected = true; fsel.appendChild(o);
  }
  fsel.onchange = () => { wm.font = fsel.value; renderWmPreview(); };
  fr.appendChild(fsel); g2.appendChild(fr);

  const cr = el("div", "row");
  cr.appendChild(el("label", null, "颜色"));
  const col = el("input"); col.type = "color"; col.value = wm.color;
  col.oninput = () => { wm.color = col.value; renderWmPreview(); };
  const op = el("input"); op.type = "range"; op.min = 4; op.max = 100; op.value = Math.round(wm.opacity * 100);
  const opv = el("span", "hint", op.value + "%");
  op.oninput = () => { wm.opacity = +op.value / 100; opv.textContent = op.value + "%"; renderWmPreview(); };
  cr.append(col, op, opv);
  g2.appendChild(cr);

  g2.appendChild(wmSlider("字号", 10, 140, 1, wm.size, v => { wm.size = +v; renderWmPreview(); }));
  if (wm.template === "tile") {
    g2.appendChild(wmSlider("密度", 0.5, 5, 0.1, wm.density, v => { wm.density = +v; renderWmPreview(); }));
    g2.appendChild(wmSlider("角度", -90, 90, 1, wm.angle, v => { wm.angle = +v; renderWmPreview(); }));
  }
  if (wm.template === "corner1" || wm.template === "corner") {
    g2.appendChild(wmSlider("边距", 0, 0.2, 0.005, wm.margin, v => { wm.margin = +v; renderWmPreview(); }));
  }
  if (wm.template === "scroll" || wm.template === "bounce") {
    g2.appendChild(wmSlider("条数 / 密度", 1, 6, 1, wm.density, v => { wm.density = +v; renderWmPreview(); }));
    g2.appendChild(wmSlider("速度", 0.02, 1, 0.01, wm.speed, v => { wm.speed = +v; }));
  }
  p.appendChild(g2);

  const g3 = el("div", "grp");
  const r1 = el("div", "row");
  const bSel = el("button", "primary", "固化到选中");
  const bAll = el("button", null, "固化到全部");
  r1.append(bSel, bAll); g3.appendChild(r1);
  const r2 = el("div", "row");
  const bClr = el("button", null, "清除水印");
  const bExpWm = el("button", "primary", "单独导出水印图");
  r2.append(bClr, bExpWm); g3.appendChild(r2);
  if (wm.template === "scroll" || wm.template === "bounce") {
    const bPlay = el("button", wmPlay ? "on" : "", "预览动画");
    bPlay.style.width = "100%";
    bPlay.onclick = () => { toggleWmPlay(!wmPlay); bPlay.classList.toggle("on", !!wmPlay); };
    g3.appendChild(bPlay);
  }
  p.appendChild(g3);
  p.appendChild(el("div", "hint", "切换模板会保留字体、颜色和透明度。点「固化」会把当前水印焊成独立图层，下方可逐层编辑或删除；最终全量导出也可直接使用顶栏按钮。"));

  if (wmEdit) {
    const bar = el("div", "editbar");
    bar.appendChild(el("div", "hint strong", `#${wmEdit.index + 1}`));
    const bc = el("button", null, "取消编辑");
    bc.onclick = () => { wmEdit = null; renderWmPreview(); buildPanel(); };
    bar.appendChild(bc);
    p.appendChild(bar);
  }
  p.appendChild(buildLayerList(p));

  const sel = () => store.sel.size ? store.items.filter(i => store.sel.has(i.id)) : store.items.slice();
  bSel.onclick = () => applyWm(sel(), bSel);
  bAll.onclick = () => applyWm(store.items.slice(), bAll);
  bClr.onclick = () => clearWm(sel());
  bExpWm.onclick = () => exportEdited(bExpWm, "mark");
}

async function applyWm(list, btn) {
  if (!list.length) { toast(tf("先选中要加水印的图片")); return; }
  if (!wm.text.trim()) { toast("Empty text"); return; }
  const old = btn ? btn.textContent : "";
  if (btn) btn.disabled = true;
  for (const it of list) {
    const ls = wmLayers(it);
    const cfg = JSON.parse(JSON.stringify(wm));
    if (wmEdit && wmEdit.itemId === it.id && ls[wmEdit.index]) ls[wmEdit.index] = cfg;
    else ls.push(cfg);
  }
  wmEdit = null; layerSel.clear(); renderWmPreview();
  for (let i = 0; i < list.length; i++) {
    if (btn) btn.textContent = `${i + 1}/${list.length}`;
    await refreshThumb(list[i]);
  }
  if (btn) { btn.disabled = false; btn.textContent = old; }
  renderGrid(); buildPanel(); updateSelInfo();
}

async function clearWm(list) {
  let n = 0;
  for (const it of list) {
    const ls = wmLayers(it);
    if (!ls.length) continue;
    if (layerSel.size && it.id === store.curId) {
      const keep = ls.filter((_, i) => !layerSel.has(i));
      n += ls.length - keep.length;
      it.wmLayers = keep;
    } else { n += ls.length; it.wmLayers = []; }
  }
  layerSel.clear(); wmEdit = null; renderWmPreview();
  for (const it of list) refreshThumb(it);
  renderGrid(); buildPanel();
  toast(n ? `-${n}` : tf("没有可导出的图片"));
}

function buildLayerList(host) {
  const it = cur;
  const box = el("div", "grp");
  box.appendChild(el("div", "hint strong", "这张图的水印"));
  if (!it) { box.appendChild(el("div", "hint", "先打开一张图")); return box; }
  const ls = wmLayers(it);
  layerSel.forEach(i => { if (i >= ls.length) layerSel.delete(i); });
  const wrap = el("div", "layers");
  ls.forEach((cfg, i) => {
    const row = el("div", "layer" + (layerSel.has(i) ? " on" : ""));
    const cb = el("input"); cb.type = "checkbox"; cb.checked = layerSel.has(i);
    cb.onchange = () => { cb.checked ? layerSel.add(i) : layerSel.delete(i); row.classList.toggle("on", cb.checked); };
    const tName = WM_TEMPLATES.find(x => x.id === cfg.template)?.name || cfg.template;
    const t = el("div", "lt", `#${i + 1} ${tf(tName)} · ${cfg.text}`);
    const bE = el("button", null, "编辑");
    bE.onclick = () => {
      Object.assign(wm, JSON.parse(JSON.stringify(cfg)));
      wmEdit = { itemId: it.id, index: i };
      if (wm.template === "scroll" || wm.template === "bounce") toggleWmPlay(false);
      renderWmPreview(); buildPanel();
    };
    const bD = el("button", null, "删");
    bD.onclick = async () => {
      ls.splice(i, 1); layerSel.clear(); wmEdit = null;
      await refreshThumb(it); renderWmPreview(); renderGrid(); buildPanel();
    };
    row.append(cb, t, bE, bD);
    wrap.appendChild(row);
  });
  if (!ls.length) wrap.appendChild(el("div", "hint", "还没有水印 —— 调好参数点「固化到选中 / 全部」"));
  box.appendChild(wrap);
  const row = el("div", "row");
  const bDel = el("button", null, "删除勾选");
  bDel.disabled = !layerSel.size; bDel.onclick = () => clearWm([it]);
  const bClr = el("button", null, "清空这张");
  bClr.disabled = !ls.length;
  bClr.onclick = () => { it.wmLayers = []; layerSel.clear(); wmEdit = null; renderWmPreview(); refreshThumb(it); renderGrid(); buildPanel(); };
  row.append(bDel, bClr);
  box.appendChild(row);
  return box;
}

/* ---------------- Cover Composer ---------------- */
function buildCoverPanel(p) {
  p.innerHTML = "";
  p.appendChild(el("h3", null, "封面工具"));
  p.appendChild(el("div", "hint", "选中一张图，在它上面叠标题、滤镜和平台标识；确认后复制出一张新图「原名_cover.png」，原图不动。"));

  const g0 = el("div", "grp");
  g0.appendChild(el("div", "hint strong", "标题"));
  const ti = el("input"); ti.type = "text"; ti.value = cover.title; ti.placeholder = tf("封面主标题");
  ti.oninput = () => { cover.title = ti.value; renderCoverPreview(); };
  g0.appendChild(ti);
  const si = el("input"); si.type = "text"; si.value = cover.sub; si.placeholder = tf("副标题 / 一行备注（可空）");
  si.oninput = () => { cover.sub = si.value; renderCoverPreview(); };
  g0.appendChild(si);
  const chips = el("div", "chips small");
  for (const t of COVER_TEXTS) {
    const c = el("button", "chip", t);
    c.onclick = () => { cover.title = tf(t); ti.value = cover.title; renderCoverPreview(); };
    chips.appendChild(c);
  }
  g0.appendChild(chips);

  g0.appendChild(el("div", "hint", "标题样式"));
  const stChips = el("div", "chips small");
  for (const st of COVER_TITLE_STYLES) {
    const c = el("button", "chip" + ((cover.titleStyle || "editorial") === st.id ? " on" : ""), st.name);
    c.onclick = () => { cover.titleStyle = st.id; renderCoverPreview(); buildPanel(); };
    stChips.appendChild(c);
  }
  g0.appendChild(stChips);

  const r1 = el("div", "row");
  const ck = el("input"); ck.type = "checkbox"; ck.checked = cover.showTitle;
  ck.onchange = () => { cover.showTitle = ck.checked; renderCoverPreview(); };
  const col = el("input"); col.type = "color"; col.value = cover.color;
  col.oninput = () => { cover.color = col.value; renderCoverPreview(); };
  r1.append(ck, el("label", null, "显示标题"), col);
  g0.appendChild(r1);

  const r2 = el("div", "row");
  r2.appendChild(el("label", null, "位置"));
  const ps = el("select");
  for (const [k, v] of [["bottom", "底部"], ["top", "顶部"], ["center", "整屏"]]) {
    const o = el("option", null, v); o.value = k; if (cover.pos === k) o.selected = true; ps.appendChild(o);
  }
  ps.onchange = () => { cover.pos = ps.value; renderCoverPreview(); };
  const al = el("select");
  for (const [k, v] of [["left", "左对齐"], ["center", "居中"], ["right", "右对齐"]]) {
    const o = el("option", null, v); o.value = k; if (cover.align === k) o.selected = true; al.appendChild(o);
  }
  al.onchange = () => { cover.align = al.value; renderCoverPreview(); };
  r2.append(ps, al);
  g0.appendChild(r2);

  g0.appendChild(wmSlider("标题大小", 0.03, 0.18, 0.005, cover.size, v => { cover.size = +v; renderCoverPreview(); }));
  g0.appendChild(wmSlider("压暗", 0, 0.8, 0.02, cover.dim, v => { cover.dim = +v; renderCoverPreview(); }));

  const r3 = el("div", "row");
  r3.appendChild(el("label", null, "滤镜"));
  const fs = el("select");
  for (const f of COVER_FILTERS) {
    const o = el("option", null, f.name); o.value = f.id; if (cover.filter === f.id) o.selected = true; fs.appendChild(o);
  }
  fs.onchange = () => { cover.filter = fs.value; renderCoverPreview(); };
  r3.appendChild(fs);
  g0.appendChild(r3);
  p.appendChild(g0);

  const g2 = el("div", "grp");
  g2.appendChild(el("div", "hint strong", "平台标识"));
  const list = normBadges();
  const chips2 = el("div", "chips small");
  for (const pf of PLATFORMS) {
    const on = list.some(b => b.id === pf.id);
    const c = el("button", "pfchip" + (on ? " on" : ""));
    const dot = el("i"); dot.style.background = pf.color;
    c.append(dot, document.createTextNode(pf.name));
    c.onclick = () => {
      const i = list.findIndex(b => b.id === pf.id);
      if (i < 0) list.push({ id: pf.id, style: "", tag: "", link: "" });
      else list.splice(i, 1);
      renderCoverPreview(); buildPanel();
    };
    chips2.appendChild(c);
  }
  g2.appendChild(chips2);

  const r4 = el("div", "row");
  r4.appendChild(el("label", null, "默认样式"));
  const bs = el("select");
  for (const st of BADGE_STYLES) {
    const o = el("option", null, st.name); o.value = st.id; if (cover.badgeStyle === st.id) o.selected = true; bs.appendChild(o);
  }
  bs.onchange = () => { cover.badgeStyle = bs.value; renderCoverPreview(); };
  r4.appendChild(bs);
  g2.appendChild(r4);

  const r5 = el("div", "row");
  const bp = el("select");
  for (const [k, v] of [["tr", "右上"], ["tl", "左上"], ["br", "右下"], ["bl", "左下"]]) {
    const o = el("option", null, v); o.value = k; if (cover.badgePos === k) o.selected = true; bp.appendChild(o);
  }
  bp.onchange = () => { cover.badgePos = bp.value; renderCoverPreview(); };
  const bl = el("select");
  for (const [k, v] of [["v", "竖排"], ["h", "横排"]]) {
    const o = el("option", null, v); o.value = k; if (cover.badgeLayout === k) o.selected = true; bl.appendChild(o);
  }
  bl.onchange = () => { cover.badgeLayout = bl.value; renderCoverPreview(); };
  r5.append(bp, bl);
  g2.appendChild(r5);
  g2.appendChild(wmSlider("标识大小", 0.03, 0.16, 0.005, cover.badgeSize, v => { cover.badgeSize = +v; renderCoverPreview(); }));

  list.forEach((b, idx) => {
    const pf = platformOf(b);
    if (!pf) return;
    const box = el("div", "pfbox"), hd = el("div", "hd");
    const dot = el("i"); dot.style.background = pf.color;
    const st = el("select");
    const o0 = el("option", null, "跟随默认"); o0.value = ""; if (!b.style) o0.selected = true; st.appendChild(o0);
    for (const sty of BADGE_STYLES) {
      const o = el("option", null, sty.name); o.value = sty.id; if (b.style === sty.id) o.selected = true; st.appendChild(o);
    }
    st.onchange = () => { b.style = st.value; renderCoverPreview(); };
    const del = el("button", "danger", "×");
    del.onclick = () => { list.splice(idx, 1); renderCoverPreview(); buildPanel(); };
    hd.append(dot, el("div", "nm", pf.name), st, del);
    const tg = el("input"); tg.type = "text"; tg.placeholder = "ID (@hchimao)"; tg.value = b.tag || "";
    tg.oninput = () => { b.tag = tg.value; renderCoverPreview(); };
    const lk = el("input"); lk.type = "text"; lk.placeholder = "Link (optional)"; lk.value = b.link || "";
    lk.oninput = () => { b.link = lk.value; renderCoverPreview(); };
    box.append(hd, tg, lk);
    g2.appendChild(box);
  });

  g2.appendChild(el("div", "hint", "整图链接行（单独显示在角落，可空）"));
  const lkAll = el("input"); lkAll.type = "text"; lkAll.placeholder = "e.g. pixiv.net/users/...";
  lkAll.value = cover.link || ""; lkAll.oninput = () => { cover.link = lkAll.value; renderCoverPreview(); };
  g2.appendChild(lkAll);
  p.appendChild(g2);

  const g3 = el("div", "grp");
  const row = el("div", "row");
  const bGo = el("button", "primary", "确认封面并复制一张");
  bGo.disabled = !cur; bGo.onclick = () => applyCover(bGo);
  const bExp = el("button", null, "单独导出已做更改");
  bExp.disabled = !store.items.length; bExp.onclick = () => exportEdited(bExp, "cover");
  row.append(bGo, bExp);
  g3.appendChild(row);
  const bRs = el("button", null, "重置封面设置");
  bRs.onclick = () => {
    Object.assign(cover, {
      title: "", sub: "", showTitle: true, titleStyle: "editorial", font: "hei",
      size: 0.075, color: "#ffffff", align: "left", pos: "bottom",
      filter: "none", dim: 0.28, badges: [], badgePos: "tr", badgeSize: 0.085,
      badgeLayout: "v", badgeStyle: "official", link: "",
    });
    renderCoverPreview(); buildPanel();
  };
  g3.appendChild(bRs);
  p.appendChild(g3);
}

async function applyCover(btn) {
  if (!cur) { toast(tf("先打开一张图")); return; }
  const it = cur;
  const old = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = tf("生成中…"); }
  try {
    const w = Math.max(1, it.w || 800), h = Math.max(1, it.h || 600);
    const out = document.createElement("canvas"); out.width = w; out.height = h;
    const ox = out.getContext("2d");
    ox.drawImage(await composeCanvas(it), 0, 0, w, h);
    drawCover(ox, w, h);
    const blob = await new Promise(r => out.toBlob(r, "image/png"));
    const dir = dirOf(it);
    const dot = it.name.lastIndexOf(".");
    const stem = dot > 0 ? it.name.slice(0, dot) : it.name;
    const j = await api(`/api/workspace/put?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(stem + "_cover.png")}`, { method: "POST", body: blob });
    if (!j.ok) throw new Error(j.error || "Write failed");
    const nit = poolItem(j.item);
    await syncItems(); renderGrid(); buildPanel(); updateSelInfo();
    toast(nit.name);
  } catch (e) { toast(e.message, 3000); }
  finally { if (btn) { btn.disabled = false; btn.textContent = old; } }
}

/* ---------------- Order & Cleanup (Streamlined, zero duplicate tools) ---------------- */
let sortDrag = null;
function bindSortCard(card, it) {
  card.addEventListener("dragstart", e => {
    const ids = store.sel.has(it.id) && store.sel.size ? [...store.sel] : [it.id];
    sortDrag = { ids, from: it.id };
    card.classList.add("dragging");
    try { e.dataTransfer.setData("text/plain", ids.join(",")); e.dataTransfer.effectAllowed = "move"; } catch (x) {}
  });
  card.addEventListener("dragend", () => {
    card.classList.remove("dragging");
    document.querySelectorAll(".dropbefore,.dropafter").forEach(n => n.classList.remove("dropbefore", "dropafter"));
    sortDrag = null;
  });
  card.addEventListener("dragover", e => {
    if (!sortDrag) return;
    e.preventDefault();
    const r = card.getBoundingClientRect();
    const before = (e.clientX - r.left) < r.width / 2;
    card.classList.toggle("dropbefore", before);
    card.classList.toggle("dropafter", !before);
  });
  card.addEventListener("dragleave", () => card.classList.remove("dropbefore", "dropafter"));
  card.addEventListener("drop", e => {
    if (!sortDrag) return;
    e.preventDefault(); e.stopPropagation();
    const r = card.getBoundingClientRect();
    const before = (e.clientX - r.left) < r.width / 2;
    card.classList.remove("dropbefore", "dropafter");
    dropOnCard(sortDrag.ids, it.id, before);
    sortDrag = null;
  });
}

function dropOnCard(ids, targetId, before) {
  const moving = store.items.filter(i => ids.includes(i.id));
  if (!moving.length) return;
  const rest = store.items.filter(i => !ids.includes(i.id));
  let ti = rest.findIndex(i => i.id === targetId);
  if (ti < 0) ti = rest.length; else if (!before) ti += 1;
  rest.splice(ti, 0, ...moving);
  const _sb = snap();
  store.items = rest; store.order = rest.map(i => i.rel); store.sorted = false;
  saveState(); renderGrid();
  if (store.mode === "sort") buildPanel();
  if (snapKey(_sb) !== snapKey(snap())) pushW({ t: "snap", before: _sb, after: snap() });
}

function moveSelected(where) {
  const ids = store.sel.size ? [...store.sel] : (store.curId ? [store.curId] : []);
  if (!ids.length) { toast(tf("先在「全部」里勾选要移动的图")); return; }
  const moving = store.items.filter(i => ids.includes(i.id));
  let rest = store.items.filter(i => !ids.includes(i.id));
  if (where === "top") rest = [...moving, ...rest];
  else if (where === "bottom") rest = [...rest, ...moving];
  else {
    const list = store.items.slice();
    if (where === "up") {
      for (let i = 1; i < list.length; i++) if (ids.includes(list[i].id) && !ids.includes(list[i - 1].id)) [list[i - 1], list[i]] = [list[i], list[i - 1]];
    } else {
      for (let i = list.length - 2; i >= 0; i--) if (ids.includes(list[i].id) && !ids.includes(list[i + 1].id)) [list[i + 1], list[i]] = [list[i], list[i + 1]];
    }
    rest = list;
  }
  const before = snap();
  store.items = rest; store.sorted = false; store.order = rest.map(i => i.rel);
  saveState(); renderGrid(); buildPanel();
  if (snapKey(before) !== snapKey(snap())) pushW({ t: "snap", before, after: snap() });
}

async function restoreSnap(s) {
  if (!s || !s.list) return;
  const pairs = [];
  for (const it of store.items) {
    const want = s.list.find(x => x.uid === it.uid) || s.list.find(x => x.rel === it.rel) || s.list.find(x => x.name === it.name);
    if (want && want.name && want.name !== it.name) pairs.push({ rel: it.rel, name: want.name });
  }
  if (pairs.length) await renameFiles(pairs, { push: false });
  const rank = new Map();
  s.list.forEach((x, i) => { rank.set(x.name, i); if (x.uid) rank.set("u:" + x.uid, i); });
  const key = i => rank.has("u:" + i.uid) ? rank.get("u:" + i.uid) : (rank.has(i.name) ? rank.get(i.name) : 1e9);
  store.items.sort((a, b) => key(a) - key(b));
  store.order = store.items.map(i => i.rel); store.sorted = false;
  saveState(); renderGrid(); buildPanel(); updateSelInfo();
}

async function renameFiles(pairs, opts) {
  const j = await api("/api/workspace/rename-file", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: pairs }),
  });
  if (!j.ok) throw new Error(j.error || tf("改名失败"));
  const res = j.renamed || [];
  const byRel = new Map(store.items.map(i => [i.rel, i]));
  for (const r of res) {
    const it = byRel.get(r.from);
    if (!it) continue;
    const oldPath = it.path;
    store.pool.delete(oldPath);
    if (it.src === oldPath) it.src = r.path;
    if (it.baseSrc === oldPath) it.baseSrc = r.path;
    it.path = r.path; it.rel = r.rel; it.name = r.name;
    it.thumb = "/api/thumb?w=420&path=" + encodeURIComponent(r.path);
    it.thumbCache = null;
    store.pool.set(r.path, it);
  }
  store.order = store.items.map(i => i.rel);
  saveState();
  if (!opts || opts.push !== false) pushW({ t: "snap", before: null, after: snap() });
  renderGrid(); buildPanel(); updateSelInfo();
  return res;
}

async function undoWork() {
  const op = wU.stack.pop();
  if (!op) { toast(tf("没有可撤回的操作")); return; }
  try {
    if (op.t === "snap") await restoreSnap(op.before);
    else if (op.t === "del") {
      await api("/api/workspace/restore", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: op.token }) });
      await syncItems(); await restoreSnap(op.before);
    }
    wU.redo.push(op); toast(tf("已撤回"));
  } catch (e) { toast(e.message, 3000); }
  syncWU();
}

async function redoWork() {
  const op = wU.redo.pop();
  if (!op) return;
  try {
    if (op.t === "snap") await restoreSnap(op.after);
    else if (op.t === "del") {
      const j = await api("/api/workspace/delete-files", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rels: op.rels }) });
      if (!j.ok) throw new Error(j.error || tf("删除失败"));
      const gone = new Set(op.rels);
      store.items.filter(i => gone.has(i.rel)).forEach(i => store.pool.delete(i.path));
      store.items = store.items.filter(i => !gone.has(i.rel));
      store.order = store.items.map(i => i.rel);
      saveState(); renderGrid(); buildPanel(); updateSelInfo();
    }
    wU.stack.push(op); toast(tf("已重做"));
  } catch (e) { toast(e.message, 3000); }
  syncWU();
}

function startRename(it, node) {
  node.contentEditable = "true";
  node.spellcheck = false;
  node.focus();
  try {
    const r = document.createRange(); r.selectNodeContents(node);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  } catch (e) {}
  let cancelled = false;
  node.onkeydown = ev => {
    ev.stopPropagation();
    if (ev.key === "Enter") { ev.preventDefault(); node.blur(); }
    else if (ev.key === "Escape") { ev.preventDefault(); cancelled = true; node.blur(); }
  };
  node.onblur = async () => {
    node.contentEditable = "false";
    const v = (node.textContent || "").trim();
    node.textContent = it.name;
    node.onkeydown = null; node.onblur = null;
    if (cancelled || !v || v === it.name) return;
    try {
      const before = snap();
      await renameFiles([{ rel: it.rel, name: v }], { push: false });
      pushW({ t: "snap", before, after: snap() });
      toast(tf("已改名") + ": " + v);
    } catch (e) { toast(e.message, 3000); }
  };
}

async function deleteChecked() {
  const sel = store.items.filter(i => store.sel.has(i.id));
  if (!sel.length) { toast(tf("先在「全部」里勾选要操作的图片")); return; }
  const before = snap(), rels = sel.map(i => i.rel);
  try {
    const j = await api("/api/workspace/delete-files", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rels }) });
    if (!j.ok) throw new Error(j.error || tf("删除失败"));
    sel.forEach(i => store.pool.delete(i.path));
    store.items = store.items.filter(i => !store.sel.has(i.id));
    store.sel.clear(); store.order = store.items.map(i => i.rel);
    saveState(); pushW({ t: "del", before, token: j.token, rels });
    renderGrid(); buildPanel(); updateSelInfo();
    toast(`${tf("已删除")} ×${(j.items || []).length}`);
  } catch (e) { toast(e.message, 3000); }
}

async function batchRename(scope) {
  const list = scope === "sel" ? store.items.filter(i => store.sel.has(i.id)) : store.items.slice();
  if (!list.length) { toast(tf("先在「全部」里勾选要操作的图片")); return; }
  const pre = ($("bnPre") || {}).value || "";
  const st = Math.max(0, parseInt(($("bnStart") || {}).value || "1", 10) || 1);
  const dg = Math.min(6, Math.max(1, parseInt(($("bnDigits") || {}).value || "2", 10) || 2));
  const before = snap();
  const pairs = list.map((it, k) => {
    const m = String(it.name).match(/\.[^.]+$/);
    return { rel: it.rel, name: pre + String(st + k).padStart(dg, "0") + (m ? m[0] : ".png") };
  });
  try {
    await renameFiles(pairs, { push: false });
    pushW({ t: "snap", before, after: snap() });
    toast(`${tf("已改名")} ×${pairs.length}`);
  } catch (e) { toast(e.message, 3000); }
}

async function confirmSort(btn) {
  if (!store.items.length) { toast(tf("没有可排序的图片")); return; }
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = tf("改名中…");
  try {
    const order = store.items.map(i => i.rel);
    const _before = snap();
    const j = await api("/api/workspace/sort-rename", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order }),
    });
    if (!j.ok) throw new Error(j.error || tf("改名失败"));
    const byRel = new Map(store.items.map(i => [i.rel, i]));
    for (const r of j.renamed || []) {
      const it = byRel.get(r.from);
      if (!it) continue;
      const oldPath = it.path;
      store.pool.delete(oldPath);
      if (it.src === oldPath) it.src = r.path;
      if (it.baseSrc === oldPath) it.baseSrc = r.path;
      it.path = r.path; it.rel = r.rel; it.name = r.name;
      it.thumb = "/api/thumb?w=420&path=" + encodeURIComponent(r.path);
      it.thumbCache = null;
      store.pool.set(r.path, it);
    }
    store.order = (j.renamed || []).map(r => r.rel);
    store.sorted = true;
    saveState();
    await syncItems(); renderGrid(); buildPanel(); updateSelInfo();
    pushW({ t: "snap", before: _before, after: snap() });
    toast(`${tf("已改名")} ×${store.order.length}`);
  } catch (e) { toast(e.message, 3000); }
  finally { btn.disabled = false; btn.textContent = old; }
}

async function exportSortedPackage(btn) {
  if (!store.items.length) { toast(tf("工作区里还没有图片")); return; }
  const pkg = String(store.pkg || store.work.name || store.work.folder || "sorted").trim() || "sorted";
  const old = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = tf("打包中…"); }
  try {
    const order = store.items.map(i => i.rel);
    const r = await fetch("/api/workspace/sort-export", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Auth-Token": AUTH.token || "" },
      credentials: "same-origin",
      body: JSON.stringify({ order, name: pkg }),
    });
    if (!r.ok) {
      let msg = "HTTP " + r.status;
      try { const j = await r.json(); if (j && j.error) msg = j.error; } catch (e) {}
      throw new Error(msg);
    }
    const blob = await r.blob();
    const nm = safeName(pkg) + ".zip";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nm; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(`${nm} · ${store.items.length}`);
  } catch (e) { toast(e.message, 3000); }
  finally { if (btn) { btn.disabled = false; btn.textContent = old || tf("导出当前排序 (ZIP)"); } }
}

function buildSortPanel(p) {
  p.innerHTML = "";
  p.appendChild(el("h3", null, "排序工具"));
  p.appendChild(el("div", "hint", "在左侧或网格拖动卡片排好顺序（勾选多张可整组拖动），双击卡片文件名可直接内联改名；确认后会将工作区副本重命名为「原名_01」格式，导出 ZIP 自动保持顺序。"));
  const info = el("div", "hint strong",
    `${tf("当前")} ${store.items.length} ${tf("张")} · ${store.sorted ? tf("已确认排序") : tf("还未确认排序")}`);
  p.appendChild(info);

  const g0 = el("div", "grp");
  const r0 = el("div", "row");
  for (const [k, v] of [["top", "置顶"], ["up", "上移"], ["down", "下移"], ["bottom", "置底"]]) {
    const b = el("button", null, v);
    b.onclick = () => moveSelected(k);
    r0.appendChild(b);
  }
  g0.appendChild(r0);
  const r0b = el("div", "row");
  const wu = el("button", null, "撤回"); wu.id = "wUndo"; wu.disabled = !wU.stack.length; wu.onclick = () => undoWork();
  const wr = el("button", null, "重做"); wr.id = "wRedo"; wr.disabled = !wU.redo.length; wr.onclick = () => redoWork();
  const dc = el("button", "danger", "删除勾选的文件"); dc.onclick = () => deleteChecked();
  r0b.append(wu, wr, dc);
  g0.appendChild(r0b);
  p.appendChild(g0);

  const g2 = el("div", "grp");
  const pk = el("input", "inp");
  pk.id = "sortPkg";
  pk.placeholder = tf("导出前缀（可选，留空按工作区名）");
  pk.value = store.pkg || "";
  pk.oninput = () => { store.pkg = pk.value; saveState(); };
  g2.appendChild(pk);
  const r2 = el("div", "row");
  const ok = el("button", "primary", "确认排序并改名"); ok.disabled = !store.items.length; ok.onclick = () => confirmSort(ok);
  const rs = el("button", null, "恢复文件名顺序");
  rs.onclick = async () => {
    const before = snap();
    store.order = []; store.sorted = false; saveState();
    await syncItems();
    pushW({ t: "snap", before, after: snap() });
    renderGrid(); buildPanel();
  };
  r2.append(ok, rs);
  g2.appendChild(r2);
  const pe = el("button", null, "导出当前排序 (ZIP)");
  pe.style.width = "100%"; pe.disabled = !store.items.length; pe.onclick = () => exportSortedPackage(pe);
  g2.appendChild(pe);
  p.appendChild(g2);

  const g3 = el("div", "grp");
  g3.appendChild(el("div", "hint strong", "批量命名"));
  const rp = el("div", "row3");
  const pre = el("input", "inp"); pre.id = "bnPre"; pre.placeholder = tf("前缀"); pre.value = "";
  const st = el("input", "inp"); st.id = "bnStart"; st.type = "number"; st.value = "1"; st.title = tf("起始号");
  const dg = el("input", "inp"); dg.id = "bnDigits"; dg.type = "number"; dg.value = "2"; dg.title = tf("位数");
  rp.append(pre, st, dg);
  g3.appendChild(rp);
  const rp2 = el("div", "row");
  const b1 = el("button", null, "应用到勾选"); b1.onclick = () => batchRename("sel");
  const b2 = el("button", null, "应用到全部"); b2.onclick = () => batchRename("all");
  rp2.append(b1, b2);
  g3.appendChild(rp2);
  g3.appendChild(el("div", "hint", "按当前顺序重命名为「前缀 + 补零序号」（可随时撤回）。需要单张改名请直接双击网格中的文件名。"));
  p.appendChild(g3);

  const g1 = el("div", "grp");
  const order = el("div", "layers");
  store.items.forEach((it, i) => {
    order.appendChild(el("div", "layer", `${String(i + 1).padStart(2, "0")} · ${dirOf(it) || "root"} / ${it.name}`));
  });
  g1.appendChild(order);
  p.appendChild(g1);
  p.appendChild(el("div", "hint", "双击卡片上的文件名可以直接改名；确认排序会将工作区副本重命名为「原名_01」格式（可撤回）。"));
}
