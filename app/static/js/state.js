/* Shared application state, API helper, and workspace snapshot stack */
const BOOT = window.__BOOT__ || {};
const ALL_CLASSES = BOOT.allClasses || [];
const DEF_CLASSES = BOOT.defaultClasses || [];

const $ = id => document.getElementById(id);
const el = (tag, cls, txt) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt != null) n.textContent = txt;
  return n;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

window.addEventListener("error", e => {
  try { toast("Script error: " + (e.message || e), 5000); } catch (_) {}
});
window.addEventListener("unhandledrejection", e => {
  const r = e && e.reason;
  try { toast("Request error: " + ((r && r.message) || r), 5000); } catch (_) {}
});

const AUTH = { token: localStorage.getItem("cb-token") || "", user: null, registered: false };
const EDIT_MODES = ["ai", "manual", "mark", "cover", "sort"];

const store = {
  work: { name: "", count: 0, bytes: 0, path: "", folder: "", enabled: [], order: [], sorted: false },
  wsb: { path: "", rel: "", parent: "", dirs: [], files: [] },
  mode: "repo",
  layout: "all",
  root: "",
  roots: [],
  items: [],
  pool: new Map(),
  enabled: new Set(),
  order: [],
  sorted: false,
  pkg: "",
  curId: null,
  sel: new Set(),
  anchor: null,
  seq: 0,
  browse: { path: "", parent: "", dirs: [], files: [], sel: new Set(), anchor: null },
};

const tool = {
  type: "color",
  size: 36,
  strength: 35,
  color: "#ff3b30",
  stampId: "",
  stampImg: null,
  stampName: "",
};

const ai = {
  mode: "mosaic",
  strength: 35,
  margin: 15,
  conf: 0.25,
  res: "640",
  asset: "",
  assetName: "",
  assetW: 0,
  assetH: 0,
  classes: DEF_CLASSES.slice(),
  engine: "local",
  localModel: "hybrid",
  customModel: "",
  prompt: "",
  apiPreset: "openai",
  apiBase: "https://api.openai.com/v1",
  apiModel: "gpt-4o-mini",
  apiKey: "",
  apiKeySet: false,
  apiKeyHint: "",
  coordFormat: "auto",
  catalog: { local_presets: [], api_presets: [], yolo_world_ready: false, custom_models: [] },
};

const wm = {
  template: "corner1",
  text: "CONFIDENTIAL",
  font: "hei",
  size: 34,
  color: "#ffffff",
  opacity: 0.35,
  density: 2.2,
  angle: -28,
  margin: 0.045,
  corner: "br",
  x: 0.78,
  y: 0.86,
  speed: 0.18,
  phase: 0,
  stroke: false,
  strokeColor: "#000000",
};

const cover = {
  title: "",
  sub: "",
  showTitle: true,
  titleStyle: "editorial",
  font: "hei",
  size: 0.075,
  color: "#ffffff",
  align: "left",
  pos: "bottom",
  filter: "none",
  dim: 0.28,
  badges: [],
  badgePos: "tr",
  badgeSize: 0.085,
  badgeLayout: "v",
  badgeStyle: "official",
  link: "",
};

const wU = { stack: [], redo: [] };

function isEdit(m) {
  return EDIT_MODES.includes(m || store.mode);
}

let _saveT = 0;
function saveState() {
  clearTimeout(_saveT);
  _saveT = setTimeout(() => {
    api("/api/workspace/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        enabled: [...store.enabled],
        order: store.order || [],
        sorted: !!store.sorted,
        pkg: store.pkg || "",
      }),
    }).catch(() => {});
  }, 260);
}

let _vSaveT = 0;
function saveVisionConfig(immediate) {
  const send = () => {
    const patch = {
      engine: ai.engine,
      local_model: ai.localModel,
      custom_model: ai.customModel,
      api_preset: ai.apiPreset,
      api_base: ai.apiBase,
      api_model: ai.apiModel,
      coord_format: ai.coordFormat,
      prompt: ai.prompt,
      api_key: ai.apiKey ? ai.apiKey : (ai.apiKeySet ? "__KEEP__" : ""),
    };
    return api("/api/vision/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }).then(j => {
      if (j && j.config) applyVisionConfig(j.config);
      return j;
    }).catch(() => {});
  };
  clearTimeout(_vSaveT);
  if (immediate) return send();
  _vSaveT = setTimeout(send, 350);
  return Promise.resolve();
}

function applyVisionConfig(cfg) {
  if (!cfg) return;
  if (cfg.engine) ai.engine = cfg.engine;
  if (cfg.local_model) ai.localModel = cfg.local_model;
  if (cfg.custom_model != null) ai.customModel = cfg.custom_model;
  if (cfg.api_preset) ai.apiPreset = cfg.api_preset;
  if (cfg.api_base != null) ai.apiBase = cfg.api_base;
  if (cfg.api_model != null) ai.apiModel = cfg.api_model;
  if (cfg.coord_format) ai.coordFormat = cfg.coord_format;
  if (cfg.prompt != null) ai.prompt = cfg.prompt;
  ai.apiKeySet = !!cfg.api_key_set;
  ai.apiKeyHint = cfg.api_key_hint || "";
}

function toast(msg, ms = 2200) {
  const t = $("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("on"), ms);
}

function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem("cb-theme", t); } catch (e) {}
}
applyTheme(localStorage.getItem("cb-theme") || "dark");

async function api(url, opt) {
  opt = opt || {};
  opt.credentials = "same-origin";
  opt.headers = Object.assign({ "X-Auth-Token": (window.AUTH && AUTH.token) || "" }, opt.headers || {});
  const r = await fetch(url, opt);
  if (r.status === 401) {
    try { if (typeof showGate === "function") showGate(); } catch (e) {}
  }
  const ct = r.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    const j = await r.json();
    if (j.error) throw new Error(j.error);
    return j;
  }
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r;
}

function safeName(s) { return String(s).replace(/[\\/:*?"<>|]/g, "_"); }
function stripSeq(stem) { return String(stem).replace(/_\d{2,4}$/, ""); }
function fmtSize(n) {
  if (!n) return "0 B";
  const u = ["B", "KB", "MB", "GB"];
  let i = 0, v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return v.toFixed(v < 10 && i ? 1 : 0) + " " + u[i];
}
function zipFileName(suffix) {
  const w = store.work || {};
  let nm = store.pkg || w.name || w.folder || "";
  if (!nm) {
    nm = (store.root || "workspace").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "workspace";
  }
  nm = safeName(nm);
  return (suffix ? nm + safeName(suffix) : nm) + ".zip";
}

function pushW(op) {
  wU.stack.push(op);
  if (wU.stack.length > 80) wU.stack.shift();
  wU.redo.length = 0;
  syncWU();
}
function syncWU() {
  const a = $("wUndo"), b = $("wRedo");
  if (a) a.disabled = !wU.stack.length;
  if (b) b.disabled = !wU.redo.length;
}
function snapKey(s) { return s && s.list ? s.list.map(x => x.name).join("|") : ""; }
function snap() { return { list: store.items.map(i => ({ uid: i.uid, rel: i.rel, name: i.name })) }; }
