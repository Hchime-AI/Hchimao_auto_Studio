/* Viewport pan/zoom, manual brush painting, watermark layers, cover composer, and ZIP export */
const pane = (() => {
  const vp = $("vp"), stage = $("stage"), barV = $("sbV"), barH = $("sbH");
  const st = { k: 1, x: 0, y: 0, fit: 1 };
  let nat = { w: 1, h: 1 };
  let touched = false;

  const VW = () => vp.clientWidth, VH = () => vp.clientHeight;

  function apply() {
    stage.style.transform = `translate3d(${st.x}px,${st.y}px,0) scale(${st.k})`;
    syncBars();
  }
  function clampXY() {
    const cw = nat.w * st.k, ch = nat.h * st.k, vw = VW(), vh = VH();
    st.x = cw <= vw ? (vw - cw) / 2 : Math.min(Math.max(st.x, vw - cw), 0);
    st.y = ch <= vh ? (vh - ch) / 2 : Math.min(Math.max(st.y, vh - ch), 0);
  }
  function fit() {
    const vw = VW(), vh = VH();
    if (!nat.w || !nat.h || vw < 2) return;
    st.fit = Math.min(vw / nat.w, vh / nat.h);
    st.k = st.fit;
    const cw = nat.w * st.k, ch = nat.h * st.k;
    st.x = (vw - cw) / 2;
    st.y = (vh - ch) / 2;
    touched = false;
    apply();
  }
  function syncBars() {
    const cw = nat.w * st.k, ch = nat.h * st.k, vw = VW(), vh = VH();
    const ovY = Math.max(0, ch - vh), ovX = Math.max(0, cw - vw);
    barV.classList.toggle("hide", ovY < 2);
    barH.classList.toggle("hide", ovX < 2);
    const trackV = vh - 8, trackH = vw - 18;
    if (ovY >= 2) {
      const th = Math.max(28, trackV * (vh / ch));
      const i = barV.firstElementChild;
      i.style.height = th + "px";
      i.style.top = ((0 - st.y) / ovY) * (trackV - th) + "px";
    }
    if (ovX >= 2) {
      const tw = Math.max(28, trackH * (vw / cw));
      const i = barH.firstElementChild;
      i.style.width = tw + "px";
      i.style.left = ((0 - st.x) / ovX) * (trackH - tw) + "px";
    }
  }
  function bindBar(bar, horiz) {
    bar.addEventListener("pointerdown", e => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      bar.setPointerCapture(e.pointerId);
      bar.classList.add("drag");
      const cw = nat.w * st.k, ch = nat.h * st.k;
      const ov = horiz ? Math.max(0, cw - VW()) : Math.max(0, ch - VH());
      const track = horiz ? VW() - 18 : VH() - 8;
      const thumb = horiz ? bar.firstElementChild.offsetWidth : bar.firstElementChild.offsetHeight;
      const span = Math.max(1, track - thumb);
      const p0 = horiz ? e.clientX : e.clientY;
      const o0 = horiz ? st.x : st.y;
      const move = ev => {
        const d = (horiz ? ev.clientX : ev.clientY) - p0;
        const v = o0 - (d / span) * ov;
        if (horiz) st.x = v; else st.y = v;
        clampXY(); apply();
      };
      const end = () => {
        bar.classList.remove("drag");
        bar.removeEventListener("pointermove", move);
        bar.removeEventListener("pointerup", end);
        bar.removeEventListener("pointercancel", end);
      };
      bar.addEventListener("pointermove", move);
      bar.addEventListener("pointerup", end);
      bar.addEventListener("pointercancel", end);
    });
  }
  bindBar(barV, false);
  bindBar(barH, true);

  function onWheel(e) {
    if ($("stage").style.display === "none") return;
    e.preventDefault();
    const r = vp.getBoundingClientRect();
    const vw = VW(), vh = VH();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    let d = e.deltaY;
    if (e.deltaMode === 1) d *= 16; else if (e.deltaMode === 2) d *= vh;

    const cw0 = nat.w * st.k, ch0 = nat.h * st.k;
    const inImage = mx >= st.x && mx <= st.x + cw0 && my >= st.y && my <= st.y + ch0;
    if (!inImage) {
      const ovY = Math.max(0, ch0 - vh);
      if (ovY < 2) return;
      st.y = Math.min(0, Math.max(vh - ch0, st.y - d));
      apply(); syncBars();
      return;
    }
    const k2 = Math.min(st.fit * 14, Math.max(st.fit * 0.12, st.k * Math.exp(-d * 0.0022)));
    if (Math.abs(k2 - st.k) < 1e-6) return;
    const cw = nat.w * k2, ch = nat.h * k2;
    const cx = v => (cw <= vw ? (vw - cw) / 2 : Math.min(Math.max(v, vw - cw), 0));
    const cy = v => (ch <= vh ? (vh - ch) / 2 : Math.min(Math.max(v, vh - ch), 0));
    const ux = (mx - st.x) / st.k, uy = (my - st.y) / st.k;
    let nx = mx - ux * k2, ny = my - uy * k2;
    if (Math.abs(cx(nx) - nx) > 2) nx = vw / 2 - ((vw / 2 - st.x) / st.k) * k2;
    if (Math.abs(cy(ny) - ny) > 2) ny = vh / 2 - ((vh / 2 - st.y) / st.k) * k2;
    st.k = k2; st.x = cx(nx); st.y = cy(ny);
    touched = true;
    apply();
  }
  $("zone").addEventListener("wheel", onWheel, { passive: false });
  new ResizeObserver(() => { if (!touched) fit(); else { clampXY(); apply(); } }).observe(vp);

  return {
    setNat(w, h) { nat = { w: Math.max(1, w), h: Math.max(1, h) }; fit(); },
    fit,
    apply,
    reset() { const s = $("stage"); if (s) s.style.display = "none"; },
    state: st,
  };
})();

const cvBase = $("cvBase"), cvPaint = $("cvPaint");
const pctx = cvPaint.getContext("2d");
let cur = null;
let baseCanvas = null;
let drawing = null;

function setBase(im) {
  const w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
  cvBase.src = im.src; cvBase.width = w; cvBase.height = h;
  cvBase.style.width = w + "px"; cvBase.style.height = h + "px";
  if (!baseCanvas) baseCanvas = document.createElement("canvas");
  baseCanvas.width = w; baseCanvas.height = h;
  baseCanvas.getContext("2d").drawImage(im, 0, 0, w, h);
  cvPaint.width = w; cvPaint.height = h;
  cvPaint.style.width = w + "px"; cvPaint.style.height = h + "px";
  if (cur) { cur.w = w; cur.h = h; }
  const _wm = $("cvWm");
  if (_wm) {
    _wm.width = w; _wm.height = h;
    _wm.style.width = w + "px"; _wm.style.height = h + "px";
  }
}

async function openSingle(id) {
  const it = store.items.find(i => i.id === id) || [...store.pool.values()].find(i => i.id === id);
  if (!it) { $("stage").style.display = "none"; return; }
  if (cur && cur.id !== it.id) { layerSel.clear(); wmEdit = null; }
  store.curId = it.id;
  cur = it;
  const src = it.baseSrc || ("/api/file?path=" + encodeURIComponent(it.path));
  await new Promise(res => {
    const im = new Image();
    im.onload = () => { setBase(im); res(); };
    im.onerror = () => { toast(tf("图片加载失败：") + it.name); res(); };
    im.src = src;
  });
  redrawPaint();
  $("stage").style.display = "block";
  $("gridWrap").style.display = "none";
  pane.setNat(it.w || cvBase.naturalWidth, it.h || cvBase.naturalHeight);
  pumpPreview();
  if (store.mode === "mark" || store.mode === "cover") {
    buildPanel();
    requestAnimationFrame(pumpPreview);
  }
  if (store.mode === "cover") requestAnimationFrame(fitWholeForCover);
  updateUndoBtns();
  updateNavBtns();
}

const _tmpA = document.createElement("canvas"), _tmpB = document.createElement("canvas");

function renderStroke(ctx, s, src, w, h) {
  if (!s || !s.pts || !s.pts.length) return;
  if (s.type === "eraser") {
    ctx.save(); ctx.globalCompositeOperation = "destination-out"; ctx.fillStyle = "#000";
    for (const p of s.pts) { ctx.beginPath(); ctx.arc(p.x, p.y, s.size / 2, 0, 7); ctx.fill(); }
    ctx.restore();
    return;
  }
  if (s.type === "color") {
    ctx.save(); ctx.fillStyle = s.color;
    for (const p of s.pts) { ctx.beginPath(); ctx.arc(p.x, p.y, s.size / 2, 0, 7); ctx.fill(); }
    ctx.restore();
    return;
  }
  if (s.type === "img") {
    const im = s.stampImg;
    if (!im) return;
    const rad = s.size / 2;
    for (const p of s.pts) {
      ctx.save(); ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, 7); ctx.clip();
      const k = Math.max((rad * 2) / im.width, (rad * 2) / im.height);
      ctx.drawImage(im, p.x - im.width * k / 2, p.y - im.height * k / 2, im.width * k, im.height * k);
      ctx.restore();
    }
    return;
  }
  if (!src) return;
  const rad = s.size / 2;
  if (s.type === "blur") {
    const pad = Math.ceil(rad) + 8;
    for (const p of s.pts) {
      const x0 = Math.max(0, Math.floor(p.x - rad - pad)), y0 = Math.max(0, Math.floor(p.y - rad - pad));
      const x1 = Math.min(w, Math.ceil(p.x + rad + pad)), y1 = Math.min(h, Math.ceil(p.y + rad + pad));
      const bw = x1 - x0, bh = y1 - y0;
      if (bw <= 0 || bh <= 0) continue;
      _tmpB.width = bw; _tmpB.height = bh;
      const c2 = _tmpB.getContext("2d");
      c2.clearRect(0, 0, bw, bh);
      c2.filter = "blur(" + Math.max(2, Math.round(s.strength / 5)) + "px)";
      c2.drawImage(src, x0, y0, bw, bh, 0, 0, bw, bh);
      c2.filter = "none";
      const g = c2.createRadialGradient(p.x - x0, p.y - y0, rad * 0.72, p.x - x0, p.y - y0, rad * 1.02);
      g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(1, "rgba(0,0,0,0)");
      c2.globalCompositeOperation = "destination-in";
      c2.fillStyle = g; c2.fillRect(0, 0, bw, bh);
      c2.globalCompositeOperation = "source-over";
      ctx.drawImage(_tmpB, x0, y0);
    }
    return;
  }
  const block = Math.max(3, Math.round(s.strength / 2.5));
  for (const p of s.pts) {
    const pad = Math.ceil(rad) + 8;
    const x0 = Math.max(0, Math.floor((p.x - rad - pad) / block) * block);
    const y0 = Math.max(0, Math.floor((p.y - rad - pad) / block) * block);
    const x1 = Math.min(w, Math.ceil((p.x + rad + pad) / block) * block);
    const y1 = Math.min(h, Math.ceil((p.y + rad + pad) / block) * block);
    const bw = x1 - x0, bh = y1 - y0;
    if (bw <= 0 || bh <= 0) continue;
    const tw = Math.max(1, Math.ceil(bw / block)), th = Math.max(1, Math.ceil(bh / block));
    _tmpA.width = tw; _tmpA.height = th;
    const c3 = _tmpA.getContext("2d");
    c3.clearRect(0, 0, tw, th);
    c3.drawImage(src, x0, y0, bw, bh, 0, 0, tw, th);
    ctx.save();
    ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, 7); ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(_tmpA, 0, 0, tw, th, x0, y0, tw * block, th * block);
    ctx.restore();
  }
}

function renderStrokes(ctx, sticks, src, w, h) {
  for (const s of sticks || []) renderStroke(ctx, s, src, w, h);
}
function drawStroke(s) {
  renderStroke(pctx, s, baseCanvas, cvPaint.width, cvPaint.height);
}
function redrawPaint() {
  pctx.setTransform(1, 0, 0, 1, 0, 0);
  pctx.clearRect(0, 0, cvPaint.width, cvPaint.height);
  if (!cur) return;
  for (const s of cur.sticks) drawStroke(s);
  cur.paintDirty = cur.sticks.length > 0;
}
function ptOf(e) {
  const r = cvPaint.getBoundingClientRect();
  return { x: (e.clientX - r.left) / (r.width / cvPaint.width), y: (e.clientY - r.top) / (r.height / cvPaint.height) };
}
function markDirty(it) {
  it.done = true;
  const card = document.querySelector(`.card[data-id="${it.id}"]`);
  if (card) card.classList.add("done");
}
function updateUndoBtns() {
  $("undoBtn").disabled = !(cur && cur.sticks.length);
  $("redoBtn").disabled = !(cur && cur.redo.length);
}

cvPaint.addEventListener("pointerdown", e => {
  if (!cur || e.button !== 0 || store.mode === "mark" || store.mode === "cover") return;
  try { cvPaint.setPointerCapture(e.pointerId); } catch (err) {}
  const s = {
    type: tool.type,
    size: +tool.size,
    strength: +tool.strength,
    color: tool.color,
    stampImg: tool.type === "img" ? tool.stampImg : null,
    pts: [ptOf(e)],
  };
  cur.sticks.push(s); cur.redo = [];
  drawing = s;
  drawStroke(s);
  markDirty(cur);
  updateUndoBtns();
});
cvPaint.addEventListener("pointermove", e => {
  if (!drawing) return;
  const p = ptOf(e);
  const last = drawing.pts[drawing.pts.length - 1];
  if (Math.hypot(p.x - last.x, p.y - last.y) < 1.2) return;
  drawing.pts.push(p);
  drawStroke({ ...drawing, pts: [p] });
});
cvPaint.addEventListener("pointerup", () => { if (drawing) { drawing = null; refreshThumb(cur); } });
cvPaint.addEventListener("pointercancel", () => { drawing = null; });

$("undoBtn").onclick = () => {
  if (!cur || !cur.sticks.length) return;
  cur.redo.push(cur.sticks.pop());
  redrawPaint(); updateUndoBtns(); refreshThumb(cur);
};
$("redoBtn").onclick = () => {
  if (!cur || !cur.redo.length) return;
  cur.sticks.push(cur.redo.pop());
  redrawPaint(); updateUndoBtns(); refreshThumb(cur);
};

function drawBaseOf(it, ctx, w, h) {
  return new Promise(res => {
    const im = new Image();
    im.onload = () => { ctx.drawImage(im, 0, 0, w, h); res(); };
    im.onerror = () => res();
    im.src = it.baseSrc || ("/api/file?path=" + encodeURIComponent(it.path));
  });
}

async function refreshThumb(it) {
  if (!it) return;
  const w = 420;
  const c = document.createElement("canvas");
  const scale = Math.min(1, w / Math.max(1, it.w || 800));
  c.width = Math.max(1, Math.round((it.w || 800) * scale));
  c.height = Math.max(1, Math.round((it.h || 600) * scale));
  const x = c.getContext("2d");
  try {
    const full = await composeCanvas(it, { noResize: true });
    x.drawImage(full, 0, 0, c.width, c.height);
    it.thumbCache = c.toDataURL("image/jpeg", 0.8);
    const img = document.querySelector(`.card[data-id="${it.id}"] img`);
    if (img) img.src = it.thumbCache;
  } catch (e) {}
}

/* Watermark layer system */
const cvWm = $("cvWm"), wctx = cvWm.getContext("2d");
const WM_FONTS = {
  hei: '"Microsoft YaHei","PingFang SC","Noto Sans SC",system-ui,sans-serif',
  song: '"SimSun","Songti SC","Noto Serif SC",serif',
  mono: '"Cascadia Mono",Consolas,"Courier New",monospace',
};
const WM_TEMPLATES = [
  { id: "corner1", name: "四角任意", hint: "任选一个角，只打一个水印，位置固定带边距" },
  { id: "tile", name: "斜侧满屏", hint: "整屏斜向平铺，可调密度与角度" },
  { id: "scroll", name: "滚动水印", hint: "横向走马灯，导出静帧取当前相位" },
  { id: "bounce", name: "弹动水印", hint: "在画面里来回弹动，导出静帧取当前相位" },
  { id: "corner", name: "单个角落", hint: "只有一个水印，可在画布上直接拖动" },
];
let wmPlay = 0;
let wmEdit = null;
const layerSel = new Set();

function wmLayers(it) {
  if (!it) return [];
  if (!Array.isArray(it.wmLayers)) it.wmLayers = [];
  return it.wmLayers;
}
function toggleWmPlay(on) {
  if (wmPlay) { cancelAnimationFrame(wmPlay); wmPlay = 0; }
  if (!on) { renderWmPreview(); return; }
  let last = performance.now();
  const step = now => {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    wm.phase = (wm.phase + dt * wm.speed) % 1;
    renderWmPreview();
    wmPlay = requestAnimationFrame(step);
  };
  wmPlay = requestAnimationFrame(step);
}
function wmFont(cfg) { return `600 ${Math.max(8, Math.round(cfg.size))}px ${WM_FONTS[cfg.font] || WM_FONTS.hei}`; }
function wmStyle(ctx, cfg, alpha) {
  ctx.font = wmFont(cfg);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.globalAlpha = alpha;
  ctx.fillStyle = cfg.color;
  if (cfg.stroke) { ctx.lineWidth = Math.max(1, cfg.size / 12); ctx.strokeStyle = cfg.strokeColor; }
}
function wmText(ctx, cfg, x, y, rot) {
  ctx.save();
  if (rot) { ctx.translate(x, y); ctx.rotate(rot); ctx.translate(-x, -y); }
  if (cfg.stroke) ctx.strokeText(cfg.text, x, y);
  ctx.fillText(cfg.text, x, y);
  ctx.restore();
}
function drawWatermark(ctx, w, h, cfg, t) {
  if (!cfg || !cfg.text) return;
  const phase = (t == null ? (cfg.phase || 0) : t) % 1;
  const short = Math.min(w, h);
  const margin = Math.max(6, Math.round(short * cfg.margin));
  ctx.save();
  wmStyle(ctx, cfg, cfg.opacity);
  const maxW = w * (cfg.template === "tile" ? 0.34 : 0.42);
  const mw = ctx.measureText(cfg.text).width;
  if (mw > maxW && mw > 0) {
    const k = maxW / mw;
    ctx.font = `600 ${Math.max(8, Math.round(cfg.size * k))}px ${WM_FONTS[cfg.font] || WM_FONTS.hei}`;
  }
  if (cfg.template === "corner1") {
    const tw = ctx.measureText(cfg.text).width, th = cfg.size;
    const pad = margin + Math.max(tw, th) / 2;
    const c = cfg.corner || "br";
    const x = (c === "tl" || c === "bl") ? pad : w - pad;
    const y = (c === "tl" || c === "tr") ? pad : h - pad;
    wmText(ctx, cfg, Math.max(pad * 0.6, Math.min(w - pad * 0.6, x)), Math.max(pad * 0.6, Math.min(h - pad * 0.6, y)), 0);
  } else if (cfg.template === "corner") {
    const tw = ctx.measureText(cfg.text).width, th = cfg.size;
    const pad = margin + Math.max(tw, th) / 2;
    wmText(ctx, cfg, Math.max(pad * 0.4, Math.min(w - pad * 0.4, cfg.x * w)), Math.max(pad * 0.4, Math.min(h - pad * 0.4, cfg.y * h)), 0);
  } else if (cfg.template === "tile") {
    const tw = ctx.measureText(cfg.text).width;
    const stepX = Math.max(60, tw + short * 0.10 * (1 / Math.max(0.4, cfg.density / 2.2)));
    const stepY = Math.max(40, cfg.size * (1.2 + 1.0 / Math.max(0.4, cfg.density)));
    const diag = Math.hypot(w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2); ctx.rotate(cfg.angle * Math.PI / 180);
    const cols = Math.ceil(diag / stepX) + 2, rows = Math.ceil(diag / stepY) + 2;
    for (let r = -rows; r <= rows; r++) {
      for (let c = -cols; c <= cols; c++) {
        const x = c * stepX + (r % 2 ? stepX / 2 : 0), y = r * stepY;
        if (Math.hypot(x, y) > diag * 0.62) continue;
        if (cfg.stroke) ctx.strokeText(cfg.text, x, y);
        ctx.fillText(cfg.text, x, y);
      }
    }
    ctx.restore();
  } else if (cfg.template === "scroll") {
    const tw = ctx.measureText(cfg.text).width + short * 0.18;
    ctx.textAlign = "left";
    const lines = Math.max(1, Math.round(cfg.density));
    for (let i = 0; i < lines; i++) {
      const y = h * (i + 1) / (lines + 1);
      let x = ((w - phase * tw * 2) % tw) - tw;
      while (x < w + tw) { wmText(ctx, cfg, x + tw / 2, y, 0); x += tw; }
    }
  } else if (cfg.template === "bounce") {
    const tw = ctx.measureText(cfg.text).width;
    const pad = margin + tw / 2;
    const spanX = Math.max(1, w - pad * 2), spanY = Math.max(1, h - pad * 2);
    const tri = v => { const m = v % 2; return m < 1 ? m : 2 - m; };
    wmText(ctx, cfg, pad + spanX * tri(phase * 2 + 0.25), pad + spanY * tri(phase * 3 + 0.6), 0);
  }
  ctx.restore();
}

function pumpPreview() {
  if (store.mode === "cover") { renderCoverPreview(); return; }
  renderWmPreview();
}
function renderWmPreview() {
  if (!cur || !cvWm) return;
  const w = cvPaint.width, h = cvPaint.height;
  if (!w || !h) return;
  cvWm.width = w; cvWm.height = h;
  cvWm.style.width = w + "px"; cvWm.style.height = h + "px";
  wctx.clearRect(0, 0, w, h);
  const layers = wmLayers(cur);
  const editing = wmEdit && wmEdit.itemId === cur.id ? wmEdit.index : -1;
  layers.forEach((cfg, i) => { if (i !== editing) drawWatermark(wctx, w, h, cfg, cfg.phase || 0); });
  if (store.mode === "mark" && wm.text.trim()) drawWatermark(wctx, w, h, wm, wm.phase || 0);
}

let wmDrag = null;
function wmPointOf(e) {
  const r = cvPaint.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
}
$("cvPaint").addEventListener("pointerdown", e => {
  if (store.mode !== "mark" || e.button !== 0) return;
  if (wm.template !== "corner") { toast(tf("只有一个水印，可在画布上直接拖动"), 2000); return; }
  wmDrag = wmPointOf(e);
}, true);
$("cvPaint").addEventListener("pointermove", e => {
  if (!wmDrag || store.mode !== "mark") return;
  const p = wmPointOf(e);
  if (Math.hypot(p.x - wmDrag.x, p.y - wmDrag.y) < 0.004) return;
  wm.x = Math.min(0.97, Math.max(0.03, p.x));
  wm.y = Math.min(0.97, Math.max(0.03, p.y));
  wmDrag = p;
  renderWmPreview();
});
$("cvPaint").addEventListener("pointerup", () => { wmDrag = null; });

/* Cover composer */
const PLATFORMS = [
  { id: "patreon", name: "Patreon", word: "Patreon", mark: "P", color: "#F96854", kind: "sponsor" },
  { id: "fanbox", name: "FANBOX", word: "FANBOX", mark: "F", color: "#0096FA", kind: "sponsor" },
  { id: "fantia", name: "Fantia", word: "Fantia", mark: "Fa", color: "#F0527A", kind: "sponsor" },
  { id: "kofi", name: "Ko-fi", word: "Ko-fi", mark: "K", color: "#FF5E5B", kind: "sponsor" },
  { id: "substar", name: "SubscribeStar", word: "SubStar", mark: "S", color: "#0F6BFF", kind: "sponsor" },
  { id: "boosty", name: "Boosty", word: "Boosty", mark: "Bo", color: "#FF4D2D", kind: "sponsor" },
  { id: "gumroad", name: "Gumroad", word: "Gumroad", mark: "G", color: "#FF90E8", kind: "sponsor" },
  { id: "pixiv", name: "pixiv", word: "pixiv", mark: "p", color: "#0096FA", kind: "art" },
  { id: "dlsite", name: "DLsite", word: "DLsite", mark: "DL", color: "#E4007F", kind: "art" },
  { id: "booth", name: "BOOTH", word: "BOOTH", mark: "B", color: "#FC4F4F", kind: "art" },
  { id: "e621", name: "e621", word: "e621", mark: "e6", color: "#FFCB0B", kind: "booru" },
  { id: "rule34", name: "rule34", word: "rule34", mark: "r34", color: "#006FF9", kind: "booru" },
  { id: "fa", name: "FurAffinity", word: "FurAffinity", mark: "FA", color: "#FF7A00", kind: "booru" },
  { id: "da", name: "DeviantArt", word: "DeviantArt", mark: "DA", color: "#05CC47", kind: "art" },
  { id: "x", name: "X", word: "X", mark: "X", color: "#0B0B0B", kind: "social" },
  { id: "bsky", name: "Bluesky", word: "Bluesky", mark: "bs", color: "#0085FF", kind: "social" },
  { id: "ins", name: "Instagram", word: "Instagram", mark: "IG", color: "#C13584", kind: "social" },
  { id: "youtube", name: "YouTube", word: "YouTube", mark: "YT", color: "#FF0000", kind: "social" },
  { id: "bili", name: "bilibili", word: "bilibili", mark: "b", color: "#FB7299", kind: "social" },
  { id: "douyin", name: "抖音", word: "抖音", mark: "抖", color: "#161823", kind: "social" },
  { id: "xhs", name: "小红书", word: "小红书", mark: "红", color: "#FF2442", kind: "social" },
  { id: "kuaishou", name: "快手", word: "快手", mark: "快", color: "#FF4906", kind: "social" },
  { id: "weibo", name: "微博", word: "微博", mark: "微", color: "#E6162D", kind: "social" },
];
const BADGE_STYLES = [
  { id: "official", name: "官方牌" },
  { id: "outline", name: "细描边" },
  { id: "plate", name: "色块印" },
  { id: "minimal", name: "极简字" },
  { id: "sticker", name: "贴纸" },
];
const COVER_TITLE_STYLES = [
  { id: "editorial", name: "刊头" },
  { id: "minimal", name: "极简" },
  { id: "outline", name: "空心" },
  { id: "stamp", name: "印章" },
  { id: "vertical", name: "竖排" },
  { id: "classic", name: "经典" },
];
const COVER_TEXTS = ["必看", "精选合集", "高清无水印", "完整版", "新作上线", "私藏推荐"];
const COVER_FILTERS = [
  { id: "none", name: "原图" },
  { id: "warm", name: "暖调" },
  { id: "cool", name: "冷调" },
  { id: "mono", name: "黑白" },
  { id: "vivid", name: "浓郁" },
  { id: "film", name: "胶片" },
  { id: "blur", name: "轻虚化底" },
];

const _badgeMsr = document.createElement("canvas").getContext("2d");
function hexRGB(hex) {
  const s = String(hex || "#ffffff").replace("#", "");
  const n = s.length === 3 ? s.split("").map(c => c + c).join("") : (s + "000000").slice(0, 6);
  const v = parseInt(n, 16) || 0;
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}
function withA(hex, a) { const c = hexRGB(hex); return `rgba(${c.r},${c.g},${c.b},${a})`; }
function inkFor(hex) { const c = hexRGB(hex); return ((0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255) > 0.62 ? "#111111" : "#ffffff"; }
function coverFam() { return WM_FONTS[cover.font] || WM_FONTS.hei; }
function platformOf(b) { const id = typeof b === "string" ? b : (b && b.id); return PLATFORMS.find(v => v.id === id) || null; }
function normBadges() {
  const arr = cover.badges || [];
  for (let i = 0; i < arr.length; i++) {
    const b = arr[i];
    if (typeof b === "string") arr[i] = { id: b, style: "", tag: "", link: "" };
    else if (b) { b.style = b.style || ""; b.tag = b.tag || ""; b.link = b.link || ""; }
  }
  cover.badges = arr;
  return arr;
}
function coverAccent() { const p = platformOf((cover.badges || [])[0]); return p ? p.color : "#ffffff"; }
function applyCoverFilter(ctx, w, h, id) {
  if (id === "warm") { ctx.fillStyle = "rgba(255,150,60,.16)"; ctx.fillRect(0, 0, w, h); }
  else if (id === "cool") { ctx.fillStyle = "rgba(60,150,255,.16)"; ctx.fillRect(0, 0, w, h); }
  else if (id === "mono") { ctx.fillStyle = "rgba(0,0,0,.10)"; ctx.fillRect(0, 0, w, h); }
  else if (id === "vivid") { ctx.fillStyle = "rgba(255,60,120,.10)"; ctx.fillRect(0, 0, w, h); ctx.fillStyle = "rgba(60,220,255,.10)"; ctx.fillRect(0, 0, w, h); }
  else if (id === "film") { ctx.fillStyle = "rgba(20,10,0,.16)"; ctx.fillRect(0, 0, w, h); ctx.fillStyle = "rgba(255,240,200,.08)"; ctx.fillRect(0, 0, w, h); }
  else if (id === "blur") { ctx.fillStyle = "rgba(0,0,0,.18)"; ctx.fillRect(0, 0, w, h); }
}
function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
function coverWrap(ctx, text, maxW) {
  const out = []; let line = "";
  for (const ch of String(text)) {
    if (ch === "\n") { out.push(line); line = ""; continue; }
    const t = line + ch;
    if (ctx.measureText(t).width > maxW && line) { out.push(line); line = ch; } else line = t;
  }
  if (line) out.push(line);
  return out.slice(0, 4);
}
function drawCoverDeco(ctx, w, h) {
  if (cover.dim <= 0.001) return;
  const g = ctx.createLinearGradient(0, cover.pos === "top" ? 0 : h, 0, h * 0.5);
  if (cover.pos === "bottom") { g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0," + cover.dim + ")"); }
  else if (cover.pos === "top") { g.addColorStop(0, "rgba(0,0,0," + cover.dim + ")"); g.addColorStop(1, "rgba(0,0,0,0)"); }
  else { g.addColorStop(0, "rgba(0,0,0," + (cover.dim * 0.85) + ")"); g.addColorStop(1, "rgba(0,0,0," + (cover.dim * 0.85) + ")"); }
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}
function titleFont(style, px) {
  const fam = coverFam();
  if (style === "minimal") return "600 " + px + "px " + fam;
  if (style === "classic") return "700 " + px + "px " + fam;
  return "800 " + px + "px " + fam;
}
function drawCoverText(ctx, w, h) {
  const fam = coverFam();
  const px = Math.max(10, Math.round(h * cover.size));
  const pad = Math.round(w * 0.055);
  const style = cover.titleStyle || "editorial";
  const accent = coverAccent();
  const align = cover.align === "center" ? "center" : cover.align === "right" ? "right" : "left";
  const x = align === "center" ? w / 2 : align === "right" ? w - pad : pad;
  const maxW = w - pad * 2;
  const top = cover.pos !== "bottom";
  const title = cover.showTitle ? String(cover.title || "").trim() : "";
  const sub = String(cover.sub || "").trim();
  ctx.save(); ctx.textBaseline = "alphabetic"; ctx.textAlign = align;
  if (style === "vertical") {
    const chars = Array.from(title).filter(c => c !== "\n").slice(0, 16);
    const vpx = Math.round(px * 0.96), step = Math.round(vpx * 1.12), totalH = chars.length * step;
    const vx = align === "center" ? w / 2 : align === "right" ? w - pad - vpx * 0.5 : pad + vpx * 0.5;
    const yTop = top ? pad : h - pad - totalH;
    ctx.font = "700 " + vpx + "px " + fam;
    ctx.shadowColor = "rgba(0,0,0,.55)"; ctx.shadowBlur = vpx * 0.16;
    chars.forEach((ch, i) => { ctx.fillStyle = cover.color; ctx.fillText(ch, vx, yTop + i * step + vpx * 0.84); });
    ctx.shadowBlur = 0;
    const lx = align === "right" ? vx - vpx * 0.78 : vx + vpx * 0.78;
    ctx.fillStyle = withA(accent, 0.9);
    ctx.fillRect(lx, yTop, Math.max(2, Math.round(vpx * 0.06)), totalH);
    if (sub) {
      const spx2 = Math.max(9, Math.round(px * 0.32));
      ctx.font = "500 " + spx2 + "px " + fam;
      ctx.fillStyle = "rgba(255,255,255,.86)";
      ctx.fillText(sub.slice(0, 40), vx, top ? yTop + totalH + spx2 * 1.8 : yTop - spx2 * 1.1);
    }
    ctx.restore();
    return;
  }
  const lines = title ? (ctx.font = titleFont(style, px), coverWrap(ctx, title, maxW)) : [];
  const lh = Math.round(px * (style === "editorial" ? 1.10 : 1.2));
  const subPx = Math.max(9, Math.round(px * 0.36));
  const blockH = lines.length ? lines.length * lh : 0;
  const total = blockH + (sub ? subPx * 1.9 + px * 0.14 : 0) + (style === "stamp" ? px * 0.18 : 0);
  const y0 = cover.pos === "top" ? pad : cover.pos === "center" ? Math.max(pad, (h - total) / 2) : h - pad - total;
  const one = (text, yy) => {
    if (style === "outline") {
      ctx.font = titleFont(style, px); ctx.lineWidth = Math.max(2, px * 0.05); ctx.strokeStyle = cover.color;
      ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = px * 0.16; ctx.strokeText(text, x, yy);
      ctx.shadowBlur = 0; ctx.lineWidth = Math.max(1, px * 0.014); ctx.strokeStyle = withA(accent, 0.9); ctx.strokeText(text, x, yy);
    } else if (style === "stamp") {
      ctx.font = titleFont(style, px); ctx.save(); ctx.textAlign = "left";
      const tw = ctx.measureText(text).width, bw = tw + px * 0.62, bh = px * 1.16;
      const bx = align === "center" ? x - bw / 2 : align === "right" ? x - bw : x;
      ctx.strokeStyle = cover.color; ctx.lineWidth = Math.max(2, px * 0.05);
      ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = px * 0.12;
      roundRect(ctx, bx, yy - px * 0.92, bw, bh, px * 0.08); ctx.stroke();
      ctx.shadowBlur = 0; ctx.fillStyle = cover.color; ctx.fillText(text, bx + px * 0.31, yy);
      ctx.restore();
    } else {
      ctx.font = titleFont(style, px); ctx.fillStyle = cover.color;
      ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = px * (style === "minimal" ? 0.1 : 0.18);
      ctx.fillText(text, x, yy); ctx.shadowBlur = 0;
    }
  };
  lines.forEach((ln, i) => one(ln, y0 + px * 0.86 + i * lh));
  if (blockH && (style === "editorial" || style === "minimal")) {
    const rw = Math.min(maxW, Math.max(px * 2.2, px * 0.35 * Math.min(6, title.length)));
    const rx = align === "center" ? x - rw / 2 : align === "right" ? x - rw : x;
    ctx.fillStyle = withA(accent, 0.95);
    ctx.fillRect(rx, y0 + blockH + px * 0.10, rw, Math.max(2, Math.round(px * 0.075)));
  }
  if (sub) {
    ctx.font = "500 " + subPx + "px " + fam; ctx.fillStyle = "rgba(255,255,255,.9)";
    ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = subPx * 0.9;
    ctx.fillText(sub.slice(0, 64), x, y0 + blockH + subPx * 1.55 + px * 0.12); ctx.shadowBlur = 0;
  }
  ctx.restore();
}
function badgeTag(b) { const t = String(b.tag || "").trim(); return !t ? "" : (/^[@＠]/.test(t) ? t : "@" + t); }
function badgeGeo(p, b, bh) {
  const fam = coverFam(), style = b.style || cover.badgeStyle || "official", tag = badgeTag(b);
  const fs = Math.max(7, Math.round(bh * 0.40)), padx = bh * 0.48, gap = bh * 0.30;
  _badgeMsr.font = "700 " + fs + "px " + fam;
  const wordW = _badgeMsr.measureText(p.word).width;
  _badgeMsr.font = "500 " + Math.round(fs * 0.84) + "px " + fam;
  const tagW = tag ? _badgeMsr.measureText(tag).width : 0;
  let w = 0, boxH = bh, mk = 0;
  if (style === "official") w = padx * 2 + wordW + (tag ? gap * 1.1 + tagW : 0);
  else if (style === "outline") w = padx * 2.1 + wordW + (tag ? gap + tagW : 0);
  else if (style === "plate") { w = padx * 2 + Math.max(wordW, tagW); boxH = Math.round(bh * 1.34); }
  else if (style === "minimal") { mk = bh * 0.82; w = mk + bh * 0.30 + wordW + (tag ? gap + tagW : 0); }
  else { mk = bh * 0.62; w = bh * 0.22 + mk + bh * 0.18 + wordW + (tag ? gap + tagW : 0) + bh * 0.26; boxH = Math.round(bh * 1.04); }
  const link = String(b.link || "").trim();
  let linkH = 0;
  if (link) {
    _badgeMsr.font = "500 " + Math.round(bh * 0.30) + "px " + (WM_FONTS.mono || fam);
    linkH = Math.round(bh * 0.46);
    w = Math.max(w, _badgeMsr.measureText(link).width);
  }
  return { style, tag, fs, w: Math.ceil(w), boxH, h: boxH + linkH, wordW, tagW, padx, gap, mk, link };
}
function drawBadge(ctx, p, b, g, x, y) {
  const fam = coverFam(), ink = inkFor(p.color), boxH = g.boxH;
  ctx.save();
  if (g.style === "official") {
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.38)"; ctx.shadowBlur = boxH * 0.26; ctx.shadowOffsetY = boxH * 0.08;
    ctx.fillStyle = p.color; roundRect(ctx, x, y, g.w, boxH, boxH * 0.24); ctx.fill(); ctx.restore();
    ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillStyle = ink;
    ctx.font = "700 " + g.fs + "px " + fam; ctx.fillText(p.word, x + g.padx, y + boxH / 2 + 1);
    if (g.tag) {
      const sx = x + g.padx + g.wordW + g.gap * 0.55;
      ctx.globalAlpha = 0.42; ctx.fillRect(sx, y + boxH * 0.26, Math.max(1, Math.round(boxH * 0.03)), boxH * 0.48);
      ctx.globalAlpha = 0.92; ctx.font = "500 " + Math.round(g.fs * 0.84) + "px " + fam;
      ctx.fillText(g.tag, sx + g.gap * 0.6, y + boxH / 2 + 1); ctx.globalAlpha = 1;
    }
  } else if (g.style === "outline") {
    ctx.lineWidth = Math.max(1.5, boxH * 0.055); ctx.strokeStyle = p.color;
    ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = boxH * 0.22;
    roundRect(ctx, x, y, g.w, boxH, boxH * 0.3); ctx.stroke(); ctx.shadowBlur = 0;
    ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillStyle = p.color;
    ctx.font = "600 " + g.fs + "px " + fam; ctx.fillText(p.word, x + g.padx, y + boxH / 2 + 1);
    if (g.tag) { ctx.globalAlpha = 0.85; ctx.font = "400 " + Math.round(g.fs * 0.82) + "px " + fam; ctx.fillText(g.tag, x + g.padx + g.wordW + g.gap * 0.8, y + boxH / 2 + 1); ctx.globalAlpha = 1; }
  } else if (g.style === "plate") {
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.4)"; ctx.shadowBlur = boxH * 0.22; ctx.shadowOffsetY = boxH * 0.07;
    ctx.fillStyle = p.color; roundRect(ctx, x, y, g.w, boxH, boxH * 0.14); ctx.fill(); ctx.restore();
    ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillStyle = ink;
    ctx.font = "800 " + g.fs + "px " + fam; ctx.fillText(p.word, x + g.padx, y + boxH * 0.38);
    ctx.globalAlpha = 0.8; ctx.font = "600 " + Math.round(g.fs * 0.58) + "px " + fam;
    ctx.fillText(g.tag || "★", x + g.padx, y + boxH * 0.70); ctx.globalAlpha = 1;
  } else if (g.style === "minimal") {
    const mk = g.mk; ctx.fillStyle = p.color; roundRect(ctx, x, y + (boxH - mk) / 2, mk, mk, mk * 0.28); ctx.fill();
    ctx.fillStyle = inkFor(p.color); ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = "800 " + Math.round(mk * 0.58) + "px " + fam; ctx.fillText(p.mark, x + mk / 2, y + boxH / 2 + 1);
    ctx.textAlign = "left"; const tx = x + mk + boxH * 0.30;
    ctx.fillStyle = "#ffffff"; ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = boxH * 0.18;
    ctx.font = "700 " + g.fs + "px " + fam; ctx.fillText(p.word, tx, y + boxH / 2 + 1); ctx.shadowBlur = 0;
    if (g.tag) { ctx.font = "400 " + Math.round(g.fs * 0.8) + "px " + fam; ctx.fillStyle = "rgba(255,255,255,.75)"; ctx.fillText(g.tag, tx + g.wordW + g.gap * 0.55, y + boxH / 2 + 1); }
    ctx.fillStyle = withA(p.color, 0.95); ctx.fillRect(x, y + boxH + Math.round(boxH * 0.10), g.w, Math.max(1, Math.round(boxH * 0.05)));
  } else {
    ctx.save(); ctx.translate(x + g.w / 2, y + boxH / 2); ctx.rotate(-0.045);
    ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = boxH * 0.3; ctx.shadowOffsetY = boxH * 0.1;
    ctx.fillStyle = "rgba(255,255,255,.96)"; roundRect(ctx, -g.w / 2, -boxH / 2, g.w, boxH, boxH * 0.34); ctx.fill();
    ctx.shadowBlur = 0; ctx.strokeStyle = withA(p.color, 0.5); ctx.lineWidth = Math.max(1, boxH * 0.03);
    roundRect(ctx, -g.w / 2, -boxH / 2, g.w, boxH, boxH * 0.34); ctx.stroke();
    const mk = boxH * 0.6; ctx.fillStyle = p.color; roundRect(ctx, -g.w / 2 + boxH * 0.24, -mk / 2, mk, mk, mk * 0.3); ctx.fill();
    ctx.fillStyle = inkFor(p.color); ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = "800 " + Math.round(mk * 0.58) + "px " + fam; ctx.fillText(p.mark, -g.w / 2 + boxH * 0.24 + mk / 2, 1);
    ctx.textAlign = "left"; const tx0 = -g.w / 2 + boxH * 0.24 + mk + boxH * 0.16;
    ctx.fillStyle = "#141414"; ctx.font = "800 " + g.fs + "px " + fam; ctx.fillText(p.word, tx0, 1);
    if (g.tag) { ctx.font = "500 " + Math.round(g.fs * 0.8) + "px " + fam; ctx.fillStyle = withA(p.color, 0.95); ctx.fillText(g.tag, tx0 + g.wordW + g.gap * 0.5, 1); }
    ctx.restore();
  }
  if (g.link) {
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.font = "500 " + Math.round(boxH * 0.30) + "px " + (WM_FONTS.mono || fam);
    ctx.fillStyle = "rgba(255,255,255,.8)"; ctx.shadowColor = "rgba(0,0,0,.55)"; ctx.shadowBlur = boxH * 0.22;
    ctx.fillText(g.link, x, y + boxH + Math.round(boxH * 0.42)); ctx.shadowBlur = 0;
  }
  ctx.restore();
}
function drawCoverBadges(ctx, w, h) {
  const list = normBadges().filter(b => platformOf(b));
  if (!list.length) return;
  const bh = Math.max(8, Math.round(h * cover.badgeSize)), pad = Math.round(w * 0.035), gap = Math.round(bh * 0.30);
  const right = cover.badgePos === "tr" || cover.badgePos === "br";
  const bottom = cover.badgePos === "bl" || cover.badgePos === "br";
  const blocks = list.map(b => { const p = platformOf(b); return { b, p, g: badgeGeo(p, b, bh) }; });
  ctx.save();
  if (cover.badgeLayout === "h") {
    const totalW = blocks.reduce((a, v) => a + v.g.w + gap, -gap);
    let x = right ? w - pad - totalW : pad;
    const maxH = Math.max.apply(null, blocks.map(v => v.g.h));
    const y = bottom ? h - pad - maxH : pad;
    blocks.forEach(v => { drawBadge(ctx, v.p, v.b, v.g, x, y + (maxH - v.g.h) / 2); x += v.g.w + gap; });
  } else {
    const totalH = blocks.reduce((a, v) => a + v.g.h + gap, -gap);
    let y = bottom ? h - pad - totalH : pad;
    blocks.forEach(v => { drawBadge(ctx, v.p, v.b, v.g, right ? w - pad - v.g.w : pad, y); y += v.g.h + gap; });
  }
  ctx.restore();
}
function drawCoverLink(ctx, w, h) {
  const txt = String(cover.link || "").trim();
  if (!txt) return;
  const pad = Math.round(w * 0.035), fs = Math.max(10, Math.round(h * 0.022));
  const rightSide = cover.badgePos === "tr" || cover.badgePos === "br";
  ctx.save();
  ctx.font = "500 " + fs + "px " + (WM_FONTS.mono || coverFam());
  ctx.fillStyle = "rgba(255,255,255,.82)"; ctx.shadowColor = "rgba(0,0,0,.55)"; ctx.shadowBlur = fs * 0.6;
  ctx.textBaseline = "alphabetic"; ctx.textAlign = rightSide ? "left" : "right";
  ctx.fillText(txt, rightSide ? pad : w - pad, h - pad);
  ctx.restore();
}
function drawCover(ctx, w, h) {
  applyCoverFilter(ctx, w, h, cover.filter);
  drawCoverDeco(ctx, w, h);
  drawCoverText(ctx, w, h);
  drawCoverBadges(ctx, w, h);
  drawCoverLink(ctx, w, h);
}
function fitWholeForCover() {
  const vp = $("vp"); if (!vp || !cur) return;
  const vw = vp.clientWidth, vh = vp.clientHeight;
  const w = cvPaint.width || cur.w || 0, h = cvPaint.height || cur.h || 0;
  if (!vw || !vh || !w || !h) return;
  const k = Math.min(vw / w, vh / h);
  if (!isFinite(k) || k <= 0) return;
  pane.state.k = k; pane.state.x = (vw - w * k) / 2; pane.state.y = (vh - h * k) / 2;
  pane.apply();
}
function renderCoverPreview() {
  if (!cur || !cvWm) return;
  const w = cvPaint.width, h = cvPaint.height;
  if (!w || !h) return;
  cvWm.width = w; cvWm.height = h; cvWm.style.width = w + "px"; cvWm.style.height = h + "px";
  wctx.clearRect(0, 0, w, h);
  if (store.mode !== "cover") return;
  wmLayers(cur).forEach(cfg => drawWatermark(wctx, w, h, cfg, cfg.phase || 0));
  drawCover(wctx, w, h);
}
function applyCoverPreviewFilter() { document.body.classList.toggle("cover", store.mode === "cover"); }

async function composeCanvas(it, opts) {
  opts = opts || {};
  const w = Math.max(1, it.w || 800), h = Math.max(1, it.h || 600);
  const baseC = document.createElement("canvas"); baseC.width = w; baseC.height = h;
  await drawBaseOf(it, baseC.getContext("2d"), w, h);
  const paintC = document.createElement("canvas"); paintC.width = w; paintC.height = h;
  const pc = paintC.getContext("2d");
  if (it.id === store.curId && cvPaint.width === w && cvPaint.height === h && !(it.sticks || []).length) {
    pc.drawImage(cvPaint, 0, 0);
  } else {
    renderStrokes(pc, it.sticks, baseC, w, h);
  }
  const out = document.createElement("canvas"); out.width = w; out.height = h;
  const ox = out.getContext("2d");
  ox.drawImage(baseC, 0, 0);
  ox.drawImage(paintC, 0, 0);
  if (opts.wm !== false) {
    const layers = wmLayers(it);
    for (const cfg of layers) drawWatermark(ox, w, h, cfg, cfg.phase || 0);
    if (store.mode === "mark" && it.id === store.curId && wm.text.trim() && !wmEdit) {
      drawWatermark(ox, w, h, wm, wm.phase || 0);
    }
  }
  if (opts.cover) drawCover(ox, w, h);
  return out;
}

async function exportZip(list, label, btn, opts) {
  opts = opts || {};
  if (!list.length) { toast(tf("没有可导出的图片")); return; }
  const old = btn ? btn.textContent : "";
  if (btn) btn.disabled = true;
  try {
    const files = [];
    for (let i = 0; i < list.length; i++) {
      if (btn) btn.textContent = `${i + 1}/${list.length}`;
      const c = await composeCanvas(list[i], opts);
      const blob = await new Promise(r => c.toBlob(r, "image/png"));
      const rel = list[i].rel;
      const dot = rel.lastIndexOf(".");
      let name;
      if (store.sorted) {
        const base = rel.slice(rel.lastIndexOf("/") + 1);
        const bd = base.lastIndexOf(".");
        const stem = stripSeq(bd > 0 ? base.slice(0, bd) : base);
        name = String(i + 1).padStart(Math.max(2, String(list.length).length), "0") + "_" + stem + ".png";
      } else {
        name = (dot > 0 ? rel.slice(0, dot) : rel) + ".png";
      }
      const j = await api("/api/put?name=" + encodeURIComponent(name), { method: "POST", body: blob });
      files.push({ id: j.id, name });
    }
    if (btn) btn.textContent = tf("打包中…");
    const nm = zipFileName(opts.suffix);
    const r = await fetch("/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Auth-Token": AUTH.token || "" },
      credentials: "same-origin",
      body: JSON.stringify({ name: nm, files }),
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const blob = await r.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nm; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(`${files.length} · ${nm}`);
  } catch (e) {
    toast(e.message, 3000);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = old || tf(label); }
  }
}

async function downloadOne() {
  if (!cur) { toast(tf("先打开一张图")); return; }
  const btn = $("dlOneBtn");
  const old = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = tf("生成中…"); }
  try {
    const c = await composeCanvas(cur);
    const blob = await new Promise(r => c.toBlob(r, "image/png"));
    const dot = cur.rel.lastIndexOf(".");
    const nm = safeName((dot > 0 ? cur.rel.slice(0, dot) : cur.rel).split("/").pop()) + ".png";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nm; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(nm);
  } catch (e) {
    toast(e.message, 3000);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = old || tf("下载这张"); }
  }
}
$("dlOneBtn").onclick = downloadOne;

function exportCensored(btn) {
  const list = store.items.filter(i => i.done);
  if (!list.length) { toast(tf("还没有打码过的图片，可点「导出所有」")); return; }
  exportZip(list, "导出打码后文件", btn || $("exportBtn"));
}
function exportEdited(btn, kind) {
  if (!store.items.length) { toast(tf("工作区里还没有图片")); return; }
  const list = store.items.filter(i => store.sel.has(i.id));
  if (!list.length) { toast(tf("先勾选要导出的图片；整包导出用顶栏的「导出所有已做更改」"), 2800); return; }
  exportZip(list, kind === "cover" ? "单独导出已做更改" : "单独导出水印图", btn, {
    wm: true,
    cover: kind === "cover",
    suffix: kind === "cover" ? "_cover" : "_mark",
  });
}
function exportAll(btn) {
  if (!store.items.length) { toast(tf("工作区里还没有图片")); return; }
  exportZip(store.items.slice(), "导出所有已做更改", btn || $("exportAllBtn"));
}
$("exportBtn").onclick = () => exportCensored($("exportBtn"));
$("exportAllBtn").onclick = () => exportAll($("exportAllBtn"));
