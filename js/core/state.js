/*!
 * Velocity Studio Pro — js/core/state.js
 * Estado central reativo + Undo/Redo por snapshots + modelo de projeto + persistência (IndexedDB).
 *
 * Script clássico (sem ES modules) para funcionar abrindo direto do celular/arquivo.
 * Expõe: VS.Store, VS.Time, VS.Interp, VS.SpeedMath, VS.DB
 *
 * Convenções:
 *  - Tempos sempre em SEGUNDOS. clip.start/duration = tempo de TIMELINE; clip.in/out = tempo da FONTE.
 *  - Keyframes: clip.keyframes[path] = [{t (seg. locais do clipe), v, ease, bz}]
 *  - Efeitos: path de keyframe = "effects.<effectId>.params.<param>"
 *  - Posição X/Y em % do quadro (resolução-independente). Tamanho de texto em px de referência 1080.
 *  - Eventos (tópicos): project, settings, tracks, clips, clip:<id>, assets, markers, selection,
 *    playhead, playback, tool, zoom, history, save, duration, ui, notify, '*'
 */
(function (root) {
  'use strict';

  const VS = (root.VS = root.VS || {});

  /* ======================================================================
   * 0. UTILITÁRIOS
   * ==================================================================== */
  const EPS = 1e-6;
  const clone = (v) => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const uid = (p = 'id') => {
    const r = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
    return p + '_' + r;
  };
  const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const splitPath = (p) => (Array.isArray(p) ? p : String(p).split('.'));
  function getPath(o, p) {
    let c = o;
    for (const k of splitPath(p)) { if (c == null) return undefined; c = c[k]; }
    return c;
  }
  function setPath(o, p, v) {
    const ks = splitPath(p);
    if (ks.some((k) => BAD_KEYS.has(k))) return;
    let c = o;
    for (let i = 0; i < ks.length - 1; i++) {
      const k = ks[i];
      if (c[k] === null || typeof c[k] !== 'object') c[k] = {};
      c = c[k];
    }
    c[ks[ks.length - 1]] = v;
  }
  function deepMerge(t, s) {
    for (const k of Object.keys(s || {})) {
      if (BAD_KEYS.has(k)) continue;
      if (isObj(s[k]) && isObj(t[k])) deepMerge(t[k], s[k]);
      else t[k] = clone(s[k]);
    }
    return t;
  }
  const lsGet = (k) => { try { return root.localStorage ? root.localStorage.getItem(k) : null; } catch (e) { return null; } };
  const lsSet = (k, v) => { try { if (root.localStorage) root.localStorage.setItem(k, v); } catch (e) { /* quota/privado */ } };

  /* ======================================================================
   * 1. TEMPO / TIMECODE
   * ==================================================================== */
  const Time = {
    quantize: (t, fps) => Math.round(t * fps) / fps,
    /** HH:MM:SS:FF */
    format(t, fps = 30) {
      const f = Math.max(1, Math.round(fps));
      const frames = Math.floor(Math.max(0, t) * f + 1e-4);
      const ff = frames % f;
      const s = Math.floor(frames / f);
      const p = (n) => String(n).padStart(2, '0');
      return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}:${p(ff)}`;
    },
    /** Aceita "HH:MM:SS:FF", "MM:SS:FF", "SS:FF", ou número em segundos. */
    parse(str, fps = 30) {
      if (typeof str === 'number') return str;
      const parts = String(str).trim().split(':').map(Number);
      if (parts.some((n) => !isFinite(n))) return NaN;
      if (parts.length === 1) return parts[0];
      const ff = parts.pop() / fps;
      let secs = 0, mul = 1;
      while (parts.length) { secs += parts.pop() * mul; mul *= 60; }
      return secs + ff;
    },
  };

  /* ======================================================================
   * 2. INTERPOLAÇÃO DE KEYFRAMES (Linear, Ease, Bounce, Elastic, Bézier cúbica)
   * ==================================================================== */
  const Interp = (() => {
    function cubicBezier(x1, y1, x2, y2) {
      const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
      const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
      const sx = (t) => ((ax * t + bx) * t + cx) * t;
      const sy = (t) => ((ay * t + by) * t + cy) * t;
      const dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
      return (x) => {
        if (x <= 0) return 0;
        if (x >= 1) return 1;
        let t = x;
        for (let i = 0; i < 8; i++) {
          const e = sx(t) - x;
          if (Math.abs(e) < 1e-6) return sy(t);
          const d = dx(t);
          if (Math.abs(d) < 1e-6) break;
          t -= e / d;
        }
        let lo = 0, hi = 1; t = x;
        for (let i = 0; i < 40; i++) {
          const e = sx(t) - x;
          if (Math.abs(e) < 1e-6) break;
          if (e > 0) hi = t; else lo = t;
          t = (lo + hi) / 2;
        }
        return sy(t);
      };
    }
    const bounceOut = (x) => {
      const n = 7.5625, d = 2.75;
      if (x < 1 / d) return n * x * x;
      if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
      if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
      return n * (x -= 2.625 / d) * x + 0.984375;
    };
    const elasticOut = (x) => (x === 0 ? 0 : x === 1 ? 1 : Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1);
    const EASE = {
      linear: (x) => x,
      'ease-in': cubicBezier(0.42, 0, 1, 1),
      'ease-out': cubicBezier(0, 0, 0.58, 1),
      'ease-in-out': cubicBezier(0.42, 0, 0.58, 1),
      bounce: bounceOut,
      elastic: elasticOut,
      hold: (x) => (x >= 1 ? 1 : 0),
    };
    const easeFn = (kf) => (kf.ease === 'bezier' && Array.isArray(kf.bz) ? cubicBezier(...kf.bz) : EASE[kf.ease] || EASE.linear);
    function lerpValue(a, b, e) {
      if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * e;
      if (isObj(a) && isObj(b)) {
        const o = {};
        for (const k of Object.keys(a)) o[k] = lerpValue(a[k], b[k], e);
        return o;
      }
      return e >= 1 ? b : a;
    }
    /** kfs ordenados por t. Retorna fallback se vazio. */
    function evalKeyframes(kfs, t, fallback) {
      if (!kfs || !kfs.length) return fallback;
      if (t <= kfs[0].t) return kfs[0].v;
      const last = kfs[kfs.length - 1];
      if (t >= last.t) return last.v;
      let i = 0;
      while (i < kfs.length - 2 && t >= kfs[i + 1].t) i++;
      const a = kfs[i], b = kfs[i + 1];
      const p = (t - a.t) / (b.t - a.t || 1);
      return lerpValue(a.v, b.v, easeFn(a)(p));
    }
    return { cubicBezier, EASE, evalKeyframes, lerpValue, names: Object.keys(EASE) };
  })();

  /* ======================================================================
   * 3. MATEMÁTICA DE VELOCIDADE (curva de velocity)
   *    Curva = polilinha [{u:0..1 (tempo normalizado do clipe), v: multiplicador}]
   *    Duração = (out-in) / média(curva).  Fonte(t) = in + D * ∫0^(t/D) v(u) du
   * ==================================================================== */
  const SPEED_MIN = 0.1, SPEED_MAX = 16;
  const SpeedMath = {
    SPEED_MIN, SPEED_MAX,
    normalize(points) {
      let pts = (points || []).map((p) => ({ u: clamp(+p.u, 0, 1), v: clamp(+p.v, SPEED_MIN, SPEED_MAX) }))
        .filter((p) => isFinite(p.u) && isFinite(p.v)).sort((a, b) => a.u - b.u);
      if (!pts.length) pts = [{ u: 0, v: 1 }, { u: 1, v: 1 }];
      if (pts[0].u > 0) pts.unshift({ u: 0, v: pts[0].v });
      if (pts[pts.length - 1].u < 1) pts.push({ u: 1, v: pts[pts.length - 1].v });
      const out = [pts[0]];
      for (let i = 1; i < pts.length; i++) if (pts[i].u - out[out.length - 1].u > EPS) out.push(pts[i]);
      if (out.length < 2) out.push({ u: 1, v: out[0].v });
      return out;
    },
    valueAt(curve, u) {
      u = clamp(u, 0, 1);
      for (let i = 0; i < curve.length - 1; i++) {
        const a = curve[i], b = curve[i + 1];
        if (u <= b.u) return a.v + (b.v - a.v) * ((u - a.u) / (b.u - a.u || 1));
      }
      return curve[curve.length - 1].v;
    },
    /** ∫0^u v(s) ds (exato para polilinha) */
    integral(curve, u) {
      u = clamp(u, 0, 1);
      let acc = 0;
      for (let i = 0; i < curve.length - 1; i++) {
        const a = curve[i], b = curve[i + 1];
        if (u <= a.u) break;
        const x1 = Math.min(u, b.u);
        const vb = a.v + (b.v - a.v) * ((x1 - a.u) / (b.u - a.u || 1));
        acc += ((x1 - a.u) * (a.v + vb)) / 2;
        if (u <= b.u) break;
      }
      return acc;
    },
    mean(curve) { return this.integral(curve, 1); },
    /** Recorta a curva em [u0,u1] e renormaliza para 0..1 */
    slice(curve, u0, u1) {
      const pts = [{ u: 0, v: this.valueAt(curve, u0) }];
      for (const p of curve) if (p.u > u0 + EPS && p.u < u1 - EPS) pts.push({ u: (p.u - u0) / (u1 - u0), v: p.v });
      pts.push({ u: 1, v: this.valueAt(curve, u1) });
      return pts;
    },
  };

  /* ---------- funções de tempo de um clipe ---------- */
  const isMediaClip = (c) => c.type === 'video' || c.type === 'audio';
  function mediaDuration(c) {
    const span = Math.max(0, c.out - c.in);
    const sp = c.speed || {};
    const mean = sp.mode === 'curve' ? SpeedMath.mean(SpeedMath.normalize(sp.curve)) : clamp(sp.value || 1, SPEED_MIN, SPEED_MAX);
    return span / mean;
  }
  /** tl = segundos desde o início do clipe (timeline) -> segundos na fonte */
  function sourceTimeAt(c, tl) {
    if (c.freeze != null) return c.freeze;
    const D = c.duration;
    const sp = c.speed || {};
    let s;
    if (sp.mode === 'curve') s = D * SpeedMath.integral(SpeedMath.normalize(sp.curve), clamp(tl / D, 0, 1));
    else s = tl * clamp(sp.value || 1, SPEED_MIN, SPEED_MAX);
    s = clamp(s, 0, Math.max(0, c.out - c.in));
    return c.reverse ? c.out - s : c.in + s;
  }
  VS.SpeedMath = SpeedMath; VS.Time = Time; VS.Interp = Interp;
  VS.clipMath = { mediaDuration, sourceTimeAt };

  /* ======================================================================
   * 4. MODELO DE PROJETO
   * ==================================================================== */
  const SCHEMA_VERSION = 1;
  const ASPECTS = { '9:16': [9, 16], '16:9': [16, 9], '1:1': [1, 1], '4:5': [4, 5], '21:9': [21, 9] };
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  /** `res` = lado menor (1080 => 1080x1920 em 9:16 e 1920x1080 em 16:9) */
  function frameSize(aspect, res) {
    const [aw, ah] = ASPECTS[aspect] || ASPECTS['9:16'];
    return aw <= ah ? { width: even(res), height: even((res * ah) / aw) } : { width: even((res * aw) / ah), height: even(res) };
  }
  const DEFAULT_TRACKS = [
    { id: 't2', type: 'text', name: 'Texto 2', badge: 'T2' },
    { id: 't1', type: 'text', name: 'Texto 1', badge: 'T1' },
    { id: 'adj', type: 'adjustment', name: 'Camada de Ajuste', badge: 'ADJ' },
    { id: 'v3', type: 'overlay', name: 'Vídeo 3', badge: 'V3' },
    { id: 'v2', type: 'overlay', name: 'Vídeo 2', badge: 'V2' },
    { id: 'v1', type: 'video', name: 'Vídeo Principal', badge: 'V1' },
    { id: 'a1', type: 'audio', name: 'Áudio 1', badge: 'A1' },
    { id: 'a2', type: 'audio', name: 'Áudio 2', badge: 'A2' },
  ];
  const TRACK_ACCEPTS = { video: ['video'], overlay: ['video'], adjustment: ['adjustment'], text: ['text'], audio: ['audio'] };

  function createProject(name = 'Novo projeto') {
    const now = Date.now();
    return {
      schema: SCHEMA_VERSION,
      meta: { id: uid('proj'), name, createdAt: now, updatedAt: now },
      settings: { aspect: '9:16', fps: 30, background: '#000000', sampleRate: 48000 },
      export: { resolution: 1080, fps: 30, bitrate: 25, format: 'mp4', audio: true, frameBlend: false },
      tracks: DEFAULT_TRACKS.map((t) => ({ ...t, hidden: false, locked: false, muted: false, solo: false })),
      assets: {}, clips: {}, markers: [],
    };
  }
  function defaultColor() {
    return {
      exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, saturation: 0, vibrance: 0,
      temperature: 0, tint: 0, sharpen: 0, fade: 0,
      vignette: { amount: 0, size: 50, softness: 50, roundness: 0 },
      grain: { amount: 0, size: 30, type: '35mm' },
      wheels: { lift: { x: 0, y: 0, l: 0 }, gamma: { x: 0, y: 0, l: 0 }, gain: { x: 0, y: 0, l: 0 } },
      lut: { id: null, name: null, intensity: 100 },
    };
  }
  function defaultText() {
    return {
      content: 'Seu texto aqui', style: 'default', font: 'Montserrat', size: 96, weight: 900,
      letterSpacing: 0, lineHeight: 1.1, align: 'center', case: 'none',
      fill: { type: 'solid', c1: '#FFFFFF', c2: '#FFD400', c3: '#FF3D00', use3: false, angle: 90, textureId: null, textureScale: 100 },
      stroke: { width: 0, color: '#000000', opacity: 100 },
      stroke2: { width: 0, color: '#000000', opacity: 100 },
      shadow: { color: '#000000', blur: 0, distance: 0, angle: 45, opacity: 0 },
      glow: { color: '#00E5FF', blur: 0, opacity: 0 },
      bg: { on: false, color: '#000000', opacity: 60, padX: 24, padY: 12, radius: 16 },
      anim: { in: 'none', inDur: 0.4, unit: 'letter', loop: 'none', out: 'none', outDur: 0.4 },
    };
  }
  function makeClip(type, props) {
    const base = {
      id: uid('clip'), type, trackId: null, assetId: null, name: '', start: 0, duration: 1, in: 0, out: 1,
      speed: { mode: 'constant', value: 1, curve: [{ u: 0, v: 1 }, { u: 1, v: 1 }], preservePitch: true, smooth: 0, preset: null },
      reverse: false, freeze: null, link: null,
      transform: { x: 0, y: 0, scale: 100, rotation: 0, opacity: 100, flipH: false, flipV: false, fit: 'fit', blend: 'normal' },
      color: defaultColor(), effects: [], keyframes: {}, transitionIn: null,
      audio: {
        volume: 100, fadeIn: 0, fadeOut: 0, muted: false, pitch: 0,
        eq: { low: 0, mid: 0, high: 0 }, compressor: { on: false, threshold: -24, ratio: 4 }, noise: { on: false, amount: 50 },
      },
      text: type === 'text' ? defaultText() : null,
    };
    return deepMerge(base, props || {});
  }
  function migrate(data) {
    const p = clone(data);
    p.schema = SCHEMA_VERSION;
    const base = createProject(p.meta && p.meta.name);
    p.settings = { ...base.settings, ...(p.settings || {}) };
    p.export = { ...base.export, ...(p.export || {}) };
    p.tracks = p.tracks && p.tracks.length ? p.tracks : base.tracks;
    p.assets = p.assets || {}; p.clips = p.clips || {}; p.markers = p.markers || [];
    return p;
  }

  /* ======================================================================
   * 5. PERSISTÊNCIA (IndexedDB, com fallback em memória)
   * ==================================================================== */
  const DB = (() => {
    const NAME = 'velocity-studio-pro';
    let db = null, mode = 'memory';
    const mem = { projects: new Map(), media: new Map() };
    const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const os = (n, rw = 'readonly') => db.transaction(n, rw).objectStore(n);
    async function open() {
      if (db || !root.indexedDB) return;
      try {
        db = await new Promise((res, rej) => {
          const r = root.indexedDB.open(NAME, 1);
          r.onupgradeneeded = () => {
            const d = r.result;
            if (!d.objectStoreNames.contains('projects')) d.createObjectStore('projects', { keyPath: 'id' });
            if (!d.objectStoreNames.contains('media')) d.createObjectStore('media', { keyPath: 'key' }).createIndex('projectId', 'projectId');
          };
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
          r.onblocked = () => rej(new Error('IndexedDB bloqueado'));
        });
        mode = 'idb';
      } catch (e) { console.warn('[VS] IndexedDB indisponível, usando memória:', e); db = null; mode = 'memory'; }
    }
    const keyOf = (n, v) => (n === 'media' ? v.key : v.id);
    return {
      get mode() { return mode; }, open,
      async put(n, v) { if (db) return req(os(n, 'readwrite').put(v)); mem[n].set(keyOf(n, v), v); },
      async get(n, k) { if (db) return req(os(n).get(k)); return mem[n].get(k); },
      async del(n, k) { if (db) return req(os(n, 'readwrite').delete(k)); mem[n].delete(k); },
      async all(n) { if (db) return req(os(n).getAll()); return [...mem[n].values()]; },
      async mediaOf(pid) { if (db) return req(os('media').index('projectId').getAll(pid)); return [...mem.media.values()].filter((m) => m.projectId === pid); },
    };
  })();
  VS.DB = DB;

  /* ======================================================================
   * 6. STORE
   * ==================================================================== */
  const Store = {
    project: null,
    media: new Map(), // assetId -> { blob, url }
    rev: 0,
    duration: 0,
    saveState: { status: 'saved', time: null, error: null },
    ui: {
      selection: { ids: [], primary: null },
      playhead: 0, playing: false, loop: false, tool: 'select', zoom: 80, snapping: true,
      guides: { grid: false, safe: false, center: true }, leftTab: 'media', inspTab: 'transform', selectedKeyframe: null,
    },
    ASPECTS, frameSize,
  };
  const P = () => Store.project;

  /* ---------- eventos ---------- */
  const listeners = new Map();
  Store.on = (topics, fn) => {
    const arr = Array.isArray(topics) ? topics : [topics];
    arr.forEach((t) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); });
    return () => arr.forEach((t) => listeners.get(t) && listeners.get(t).delete(fn));
  };
  function emit(topic, payload) {
    const run = (set) => set && [...set].forEach((fn) => { try { fn(payload, topic); } catch (e) { console.error('[VS] listener', topic, e); } });
    run(listeners.get(topic)); run(listeners.get('*'));
  }
  Store.emit = emit;
  const notify = (type, message) => emit('notify', { type, message });

  /* ---------- histórico (snapshots) ---------- */
  const HISTORY_LIMIT = 200, COALESCE_MS = 700, AUTOSAVE_MS = 1200;
  const H = { stack: [], index: -1, key: null, time: 0, batch: 0, dirty: false, label: null, bkey: null };
  function histInfo() {
    return {
      canUndo: H.index > 0, canRedo: H.index < H.stack.length - 1,
      undoLabel: H.index > 0 ? H.stack[H.index].label : null,
      redoLabel: H.index < H.stack.length - 1 ? H.stack[H.index + 1].label : null,
    };
  }
  Store.historyInfo = histInfo;
  function resetHistory() {
    H.stack = [{ label: 'Abrir projeto', data: clone(P()) }]; H.index = 0; H.key = null; H.batch = 0; H.dirty = false;
    emit('history', histInfo());
  }
  function pushHistory(label, key) {
    const now = Date.now();
    if (key && key === H.key && now - H.time < COALESCE_MS && H.index === H.stack.length - 1 && H.index > 0) {
      H.stack[H.index].data = clone(P()); H.time = now;
    } else {
      H.stack.length = H.index + 1;
      H.stack.push({ label, data: clone(P()) });
      if (H.stack.length > HISTORY_LIMIT) H.stack.shift();
      H.index = H.stack.length - 1; H.key = key || null; H.time = now;
    }
    emit('history', histInfo());
  }
  function recalcDuration() {
    let d = 0;
    for (const c of Object.values(P().clips)) d = Math.max(d, c.start + c.duration);
    if (Math.abs(d - Store.duration) > EPS) { Store.duration = d; emit('duration', d); }
  }
  function finalize(label, key) {
    recalcDuration(); pushHistory(label, key); markDirty(); emit('project:changed', { label });
  }
  function commit(label, opts = {}) {
    Store.rev++;
    (opts.topics || ['clips']).forEach((t) => emit(t));
    if (H.batch > 0) { H.dirty = true; H.label = H.label || label; if (H.bkey == null) H.bkey = opts.key || null; return; }
    finalize(label, opts.key);
  }
  /** Agrupa várias mudanças (ou um gesto de arrastar) em UMA entrada de histórico. */
  Store.beginBatch = (label) => { if (H.batch === 0) { H.dirty = false; H.label = label || null; H.bkey = null; } H.batch++; };
  Store.endBatch = () => {
    if (H.batch === 0) return;
    H.batch--;
    if (H.batch === 0 && H.dirty) { const l = H.label || 'Editar', k = H.bkey; H.dirty = false; H.label = null; H.bkey = null; finalize(l, k); }
  };
  Store.transaction = (label, fn) => { Store.beginBatch(label); try { return fn(); } finally { Store.endBatch(); } };
  function restore(snapshot) {
    Store.project = clone(snapshot);
    Store.rev++;
    const ids = Store.ui.selection.ids.filter((id) => P().clips[id]);
    Store.ui.selection = { ids, primary: ids.includes(Store.ui.selection.primary) ? Store.ui.selection.primary : ids[0] || null };
    Store.ui.selectedKeyframe = null; H.key = null;
    recalcDuration(); markDirty();
    ['project', 'settings', 'tracks', 'clips', 'assets', 'markers', 'selection'].forEach((t) => emit(t));
    emit('history', histInfo());
  }
  Store.undo = () => { if (H.index > 0) { const l = H.stack[H.index].label; H.index--; restore(H.stack[H.index].data); notify('info', 'Desfeito: ' + l); return true; } return false; };
  Store.redo = () => { if (H.index < H.stack.length - 1) { H.index++; restore(H.stack[H.index].data); notify('info', 'Refeito: ' + H.stack[H.index].label); return true; } return false; };

  /* ---------- autosave ---------- */
  let saveTimer = null, saving = false, dirty = false;
  function setSave(status, error) {
    Store.saveState = { status, time: Date.now(), error: error ? String(error.message || error) : null };
    emit('save', Store.saveState);
  }
  function markDirty() { dirty = true; setSave('dirty'); clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, AUTOSAVE_MS); }
  function firstThumb(p) { const a = Object.values(p.assets).find((x) => x.thumb); return a ? a.thumb : null; }
  async function saveNow() {
    clearTimeout(saveTimer);
    if (!P()) return;
    if (saving) return;
    saving = true; dirty = false; setSave('saving');
    try {
      await DB.open();
      const p = P(); p.meta.updatedAt = Date.now();
      await DB.put('projects', { id: p.meta.id, name: p.meta.name, updatedAt: p.meta.updatedAt, thumb: firstThumb(p), duration: Store.duration, data: clone(p) });
      lsSet('vs.lastProject', p.meta.id);
      setSave(dirty ? 'dirty' : 'saved');
    } catch (e) { console.error('[VS] autosave', e); setSave('error', e); }
    finally { saving = false; if (dirty) saveTimer = setTimeout(saveNow, AUTOSAVE_MS); }
  }
  Store.saveNow = saveNow;
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && dirty) saveNow(); });
    root.addEventListener('pagehide', () => { if (dirty) saveNow(); });
  }

  /* ---------- ciclo de vida do projeto ---------- */
  function revokeMedia() { Store.media.forEach((m) => { try { URL.revokeObjectURL(m.url); } catch (e) { /* noop */ } }); Store.media.clear(); }
  function afterLoad() {
    Store.ui.selection = { ids: [], primary: null }; Store.ui.playhead = 0; Store.ui.playing = false; Store.ui.selectedKeyframe = null;
    Store.rev++; Store.duration = 0; recalcDuration(); resetHistory();
    ['project', 'settings', 'tracks', 'clips', 'assets', 'markers', 'selection', 'playhead', 'playback'].forEach((t) => emit(t));
    setSave('saved');
  }
  Store.newProject = async (name) => {
    if (dirty) await saveNow();
    revokeMedia(); Store.project = createProject(name || 'Meu Projeto'); afterLoad(); await saveNow();
  };
  Store.loadProject = async (id) => {
    await DB.open();
    const rec = await DB.get('projects', id);
    if (!rec) throw new Error('Projeto não encontrado');
    if (dirty) await saveNow();
    revokeMedia();
    Store.project = migrate(rec.data);
    const medias = await DB.mediaOf(id);
    for (const m of medias) Store.media.set(m.assetId, { blob: m.blob, url: URL.createObjectURL(m.blob) });
    Object.values(P().assets).forEach((a) => { a.missing = !Store.media.has(a.id); });
    lsSet('vs.lastProject', id); afterLoad();
  };
  Store.listProjects = async () => {
    await DB.open();
    return (await DB.all('projects')).map((r) => ({ id: r.id, name: r.name, updatedAt: r.updatedAt, thumb: r.thumb, duration: r.duration }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  };
  Store.deleteProject = async (id) => {
    await DB.open();
    for (const m of await DB.mediaOf(id)) await DB.del('media', m.key);
    await DB.del('projects', id);
    if (P() && P().meta.id === id) {
      const rest = await Store.listProjects();
      if (rest.length) await Store.loadProject(rest[0].id); else await Store.newProject();
    }
  };
  Store.duplicateProject = async () => {
    await saveNow();
    const src = P(), srcId = src.meta.id;
    const copy = clone(src); copy.meta = { ...copy.meta, id: uid('proj'), name: src.meta.name + ' (cópia)', createdAt: Date.now() };
    for (const m of await DB.mediaOf(srcId)) await DB.put('media', { ...m, key: copy.meta.id + '/' + m.assetId, projectId: copy.meta.id });
    await DB.put('projects', { id: copy.meta.id, name: copy.meta.name, updatedAt: Date.now(), thumb: firstThumb(copy), duration: Store.duration, data: copy });
    await Store.loadProject(copy.meta.id);
  };
  Store.renameProject = (name) => {
    name = String(name || '').trim().slice(0, 80) || 'Sem título';
    P().meta.name = name; commit('Renomear projeto', { topics: ['settings'], key: 'rename' });
  };
  Store.exportProjectFile = () => new Blob([JSON.stringify({ format: 'velocity-studio-project', schema: SCHEMA_VERSION, project: P() })], { type: 'application/json' });
  Store.importProjectFile = async (file) => {
    const json = JSON.parse(await file.text());
    if (json.format !== 'velocity-studio-project' || !json.project) throw new Error('Arquivo de projeto inválido');
    const p = migrate(json.project); p.meta.id = uid('proj'); p.meta.name += ' (importado)';
    Object.values(p.assets).forEach((a) => { a.missing = true; });
    await DB.open();
    await DB.put('projects', { id: p.meta.id, name: p.meta.name, updatedAt: Date.now(), thumb: firstThumb(p), duration: 0, data: p });
    await Store.loadProject(p.meta.id);
    notify('warn', 'Projeto importado. Reimporte as mídias originais (os vídeos não vão dentro do arquivo).');
  };
  Store.init = async () => {
    loadUiPrefs();
    await DB.open();
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* noop */ }
    const last = lsGet('vs.lastProject');
    if (last) { try { await Store.loadProject(last); return Store; } catch (e) { console.warn('[VS] último projeto indisponível', e); } }
    Store.project = createProject('Meu Projeto'); afterLoad(); await saveNow();
    return Store;
  };
  /** Para testes / uso sem DOM: cria projeto em memória sem tocar no DB */
  Store.initEphemeral = () => { Store.project = createProject('Teste'); Store.ui.selection = { ids: [], primary: null }; Store.ui.playhead = 0; Store.rev++; Store.duration = 0; resetHistory(); return Store; };

  /* ---------- prefs de UI (não entram no histórico) ---------- */
  function loadUiPrefs() {
    try { const o = JSON.parse(lsGet('vs.ui') || '{}'); ['zoom', 'snapping', 'guides', 'tool', 'leftTab'].forEach((k) => { if (o[k] !== undefined) Store.ui[k] = o[k]; }); } catch (e) { /* noop */ }
  }
  const saveUiPrefs = () => { const u = Store.ui; lsSet('vs.ui', JSON.stringify({ zoom: u.zoom, snapping: u.snapping, guides: u.guides, tool: u.tool, leftTab: u.leftTab })); };

  /* ======================================================================
   * 7. CONFIGURAÇÕES, UI, SELEÇÃO, PLAYHEAD
   * ==================================================================== */
  Store.getFrameSize = (res) => frameSize(P().settings.aspect, res || P().export.resolution);
  Store.setSetting = (key, value) => {
    const s = P().settings;
    if (key === 'aspect' && !ASPECTS[value]) return;
    if (key === 'fps') value = clamp(Math.round(+value) || 30, 1, 240);
    if (s[key] === value) return;
    s[key] = value; commit('Alterar ' + key, { topics: ['settings'], key: 'set:' + key });
  };
  Store.setExport = (key, value) => {
    const e = P().export;
    if (e[key] === value) return;
    e[key] = value; commit('Alterar exportação', { topics: ['settings'], key: 'exp:' + key });
  };
  Store.frame = () => 1 / P().settings.fps;
  Store.setPlayhead = (t, o = {}) => {
    t = Math.max(0, +t || 0);
    if (o.quantize) t = Time.quantize(t, P().settings.fps);
    if (t === Store.ui.playhead) return;
    Store.ui.playhead = t; emit('playhead', t);
  };
  Store.setPlaying = (v) => { v = !!v; if (Store.ui.playing !== v) { Store.ui.playing = v; emit('playback', v); } };
  Store.setTool = (tool) => { Store.ui.tool = tool; saveUiPrefs(); emit('tool', tool); };
  Store.setZoom = (z) => { Store.ui.zoom = clamp(+z || 80, 4, 800); saveUiPrefs(); emit('zoom', Store.ui.zoom); };
  Store.setSnapping = (v) => { Store.ui.snapping = !!v; saveUiPrefs(); emit('ui', 'snapping'); };
  Store.setGuide = (k, v) => { Store.ui.guides[k] = !!v; saveUiPrefs(); emit('ui', 'guides'); };
  Store.setLeftTab = (t) => { Store.ui.leftTab = t; saveUiPrefs(); emit('ui', 'leftTab'); };
  Store.select = (ids, o = {}) => {
    ids = (Array.isArray(ids) ? ids : ids ? [ids] : []).filter((id) => P().clips[id]);
    let cur = Store.ui.selection.ids;
    if (o.toggle) { const s = new Set(cur); ids.forEach((i) => (s.has(i) ? s.delete(i) : s.add(i))); ids = [...s]; }
    else if (o.additive) ids = [...new Set([...cur, ...ids])];
    Store.ui.selection = { ids, primary: ids.includes(Store.ui.selection.primary) ? Store.ui.selection.primary : ids[ids.length - 1] || null };
    emit('selection', Store.ui.selection);
  };
  Store.clearSelection = () => Store.select([]);
  Store.getSelectedClips = () => Store.ui.selection.ids.map((id) => P().clips[id]).filter(Boolean);
  Store.getPrimaryClip = () => (Store.ui.selection.primary ? P().clips[Store.ui.selection.primary] || null : null);

  /* ======================================================================
   * 8. ASSETS (mídia)
   * ==================================================================== */
  const EXT_KIND = { mp4: 'video', mov: 'video', m4v: 'video', webm: 'video', mkv: 'video', avi: 'video', '3gp': 'video',
    mp3: 'audio', wav: 'audio', aac: 'audio', m4a: 'audio', ogg: 'audio', flac: 'audio', opus: 'audio',
    png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', avif: 'image' };
  function kindOf(file) {
    if (file.type.startsWith('video/')) return 'video';
    if (file.type.startsWith('audio/')) return 'audio';
    if (file.type.startsWith('image/')) return 'image';
    return EXT_KIND[(file.name.split('.').pop() || '').toLowerCase()] || null;
  }
  const waitEvent = (el, ok, ms, what) => new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('Tempo esgotado ao ler ' + what)), ms);
    el.addEventListener(ok, () => { clearTimeout(t); res(); }, { once: true });
    el.addEventListener('error', () => { clearTimeout(t); rej(new Error('Formato não suportado por este navegador: ' + what)); }, { once: true });
  });
  function drawThumb(src, w, h) {
    const max = 240, sc = Math.min(1, max / Math.max(w, h));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc));
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7);
  }
  async function videoHasAudio(file, video) {
    if (video.audioTracks) return video.audioTracks.length > 0;
    if (video.mozHasAudio !== undefined) return !!video.mozHasAudio;
    if (!/mp4|quicktime/i.test(file.type) && !/\.(mp4|m4v|mov)$/i.test(file.name)) return false;
    const span = 2 * 1024 * 1024, parts = [file.slice(0, span)];
    if (file.size > span) parts.push(file.slice(Math.max(span, file.size - span)));
    for (const part of parts) {
      const bytes = new Uint8Array(await part.arrayBuffer());
      for (let i = 0; i + 3 < bytes.length; i++) if (bytes[i] === 115 && bytes[i + 1] === 111 && bytes[i + 2] === 117 && bytes[i + 3] === 110) return true;
    }
    return false;
  }
  async function probeFile(file, kind, url) {
    const info = { kind, duration: 5, width: 0, height: 0, thumb: null, hasAudio: false };
    if (kind === 'image') {
      const img = new Image(); img.src = url; await waitEvent(img, 'load', 15000, file.name);
      info.width = img.naturalWidth; info.height = img.naturalHeight; info.thumb = drawThumb(img, info.width, info.height);
    } else if (kind === 'video') {
      const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
      await waitEvent(v, 'loadedmetadata', 20000, file.name);
      info.duration = v.duration; info.width = v.videoWidth; info.height = v.videoHeight;
      info.hasAudio = await videoHasAudio(file, v);
      try { v.currentTime = Math.min(1, v.duration * 0.1); await waitEvent(v, 'seeked', 8000, 'miniatura'); info.thumb = drawThumb(v, info.width, info.height); } catch (e) { /* sem miniatura */ }
    } else {
      const a = document.createElement('audio'); a.preload = 'metadata'; a.src = url;
      await waitEvent(a, 'loadedmetadata', 15000, file.name); info.duration = a.duration; info.hasAudio = true;
    }
    if (!isFinite(info.duration) || info.duration <= 0) throw new Error('Não consegui ler a duração de ' + file.name);
    return info;
  }
  Store.addAssetFromFile = async (file) => {
    const kind = kindOf(file);
    if (!kind) throw new Error('Tipo de arquivo não suportado: ' + file.name);
    const url = URL.createObjectURL(file);
    let info;
    try { info = await probeFile(file, kind, url); } catch (e) { URL.revokeObjectURL(url); throw e; }
    const asset = { id: uid('asset'), name: file.name, size: file.size, mime: file.type, addedAt: Date.now(), missing: false, ...info };
    Store.media.set(asset.id, { blob: file, url });
    P().assets[asset.id] = asset;
    commit('Importar ' + file.name, { topics: ['assets'] });
    try { await DB.open(); await DB.put('media', { key: P().meta.id + '/' + asset.id, projectId: P().meta.id, assetId: asset.id, blob: file, name: file.name, mime: file.type }); }
    catch (e) { notify('warn', 'Mídia importada, mas não consegui guardá-la no armazenamento do navegador (espaço insuficiente?).'); }
    return asset;
  };
  /** Guarda fontes próprias no mesmo armazenamento local das mídias e no projeto. */
  Store.addFontFromFile = async (file) => {
    if (!file || !/\.(ttf|otf|woff2?)$/i.test(file.name)) throw new Error('Escolha uma fonte .ttf, .otf, .woff ou .woff2.');
    const id = uid('font'), family = 'Velocity_' + file.name.replace(/\.[^.]+$/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 36) + '_' + id.slice(-5);
    const asset = { id, name: file.name, kind: 'font', fontFamily: family, mime: file.type || 'font/otf', size: file.size, addedAt: Date.now(), missing: false };
    Store.media.set(id, { blob: file, url: URL.createObjectURL(file) }); P().assets[id] = asset;
    commit('Importar fonte', { topics: ['assets'] });
    try { await DB.open(); await DB.put('media', { key: P().meta.id + '/' + id, projectId: P().meta.id, assetId: id, blob: file, name: file.name, mime: asset.mime }); }
    catch (e) { notify('warn', 'Fonte adicionada ao projeto, mas não consegui guardá-la no armazenamento local.'); }
    return asset;
  };
  /** Armazena o texto validado de uma LUT .cube dentro do projeto. */
  Store.addLutAssetFromFile = async (file, cubeText, parsed) => {
    if (!file || !parsed || !parsed.values) throw new Error('A LUT precisa ser validada antes de ser adicionada.');
    const id = uid('lut'), asset = { id, name: file.name, kind: 'lut', lutId: id, cube: String(cubeText), size: parsed.size, title: parsed.title || file.name.replace(/\.cube$/i, ''), addedAt: Date.now(), missing: false };
    P().assets[id] = asset; commit('Importar LUT', { topics: ['assets'] }); return asset;
  };
  Store.getAssetUrl = (id) => (Store.media.get(id) || {}).url || null;
  Store.relinkAsset = async (assetId, file) => {
    const a = P().assets[assetId]; if (!a) return;
    const url = URL.createObjectURL(file);
    const old = Store.media.get(assetId); if (old) URL.revokeObjectURL(old.url);
    Store.media.set(assetId, { blob: file, url }); a.missing = false;
    await DB.put('media', { key: P().meta.id + '/' + assetId, projectId: P().meta.id, assetId, blob: file, name: file.name, mime: file.type });
    commit('Reconectar mídia', { topics: ['assets', 'clips'] });
  };
  Store.removeAsset = (assetId) => {
    Store.transaction('Remover mídia', () => {
      const ids = Object.values(P().clips).filter((c) => c.assetId === assetId).map((c) => c.id);
      if (ids.length) Store.deleteClips(ids);
      delete P().assets[assetId];
      commit('Remover mídia', { topics: ['assets'] });
    });
  };

  /* ======================================================================
   * 9. TRILHAS
   * ==================================================================== */
  const trackById = (id) => P().tracks.find((t) => t.id === id);
  Store.getTrack = trackById;
  Store.trackZ = (id) => P().tracks.length - P().tracks.findIndex((t) => t.id === id);
  Store.accepts = (trackId, clipType) => { const t = trackById(trackId); return !!t && TRACK_ACCEPTS[t.type].includes(clipType); };
  Store.setTrackFlag = (id, flag, value) => {
    const t = trackById(id);
    if (!t || !['hidden', 'locked', 'muted', 'solo'].includes(flag)) return;
    t[flag] = value === undefined ? !t[flag] : !!value;
    commit('Trilha ' + t.badge + ': ' + flag, { topics: ['tracks'] });
  };
  Store.addTrack = (type) => {
    const tr = P().tracks;
    const n = tr.filter((t) => t.type === type).length + 1;
    const badge = { video: 'V', overlay: 'V', adjustment: 'ADJ', text: 'T', audio: 'A' }[type] + (type === 'adjustment' ? '' : (type === 'overlay' ? tr.filter((t) => t.type !== 'text' && t.type !== 'audio' && t.type !== 'adjustment').length + 1 : n));
    const names = { video: 'Vídeo', overlay: 'Vídeo', adjustment: 'Camada de Ajuste', text: 'Texto', audio: 'Áudio' };
    const t = { id: uid('trk'), type, name: names[type] + (type === 'adjustment' ? '' : ' ' + (type === 'overlay' ? badge.slice(1) : n)), badge, hidden: false, locked: false, muted: false, solo: false };
    let idx;
    if (type === 'audio') idx = tr.length;
    else if (type === 'text') idx = Math.max(0, tr.findIndex((x) => x.type === 'text'));
    else if (type === 'adjustment') idx = Math.max(0, tr.findIndex((x) => x.type === 'adjustment'));
    else idx = Math.max(0, tr.findIndex((x) => x.type === 'overlay' || x.type === 'video'));
    tr.splice(idx, 0, t); commit('Adicionar trilha', { topics: ['tracks'] }); return t;
  };
  Store.removeTrack = (id) => {
    const t = trackById(id);
    if (!t || id === 'v1' || Object.values(P().clips).some((c) => c.trackId === id)) return false;
    P().tracks = P().tracks.filter((x) => x.id !== id); commit('Remover trilha', { topics: ['tracks'] }); return true;
  };

  /* ======================================================================
   * 10. CLIPES — consulta / posicionamento
   * ==================================================================== */
  Store.getClip = (id) => P().clips[id] || null;
  Store.getClipEnd = (c) => c.start + c.duration;
  Store.clipsOnTrack = (id) => Object.values(P().clips).filter((c) => c.trackId === id).sort((a, b) => a.start - b.start);
  Store.allClips = () => Object.values(P().clips);
  Store.linkedGroup = (c) => (c.link ? Object.values(P().clips).filter((x) => x.link === c.link) : [c]);
  /** Clipes ativos no tempo t (trilhas visíveis), do fundo para o topo — usado pelo renderizador. */
  Store.getClipsAt = (t) => Object.values(P().clips)
    .filter((c) => t >= c.start - EPS && t < c.start + c.duration - EPS && !(trackById(c.trackId) || {}).hidden)
    .sort((a, b) => Store.trackZ(a.trackId) - Store.trackZ(b.trackId));
  const overlaps = (a0, a1, b0, b1) => a0 < b1 - EPS && b0 < a1 - EPS;
  Store.canPlace = (trackId, start, duration, ignore = new Set()) =>
    start >= -EPS && Store.clipsOnTrack(trackId).every((c) => ignore.has(c.id) || !overlaps(start, start + duration, c.start, c.start + c.duration));
  Store.findFreeStart = (trackId, start, duration, ignore = new Set()) => {
    let s = Math.max(0, start);
    for (const c of Store.clipsOnTrack(trackId)) { if (ignore.has(c.id)) continue; if (overlaps(s, s + duration, c.start, c.start + c.duration)) s = c.start + c.duration; }
    return s;
  };
  function neighborBounds(c) {
    let prevEnd = 0, nextStart = Infinity;
    for (const o of Store.clipsOnTrack(c.trackId)) {
      if (o.id === c.id) continue;
      if (o.start + o.duration <= c.start + EPS) prevEnd = Math.max(prevEnd, o.start + o.duration);
      else if (o.start >= c.start + c.duration - EPS) nextStart = Math.min(nextStart, o.start);
    }
    return { prevEnd, nextStart };
  }
  const isStill = (c) => c.freeze != null || (c.assetId && (P().assets[c.assetId] || {}).kind === 'image');

  function addClip(spec) {
    const c = makeClip(spec.type, spec.props);
    c.trackId = spec.trackId; c.assetId = spec.assetId || null; c.name = spec.name || '';
    c.in = spec.in || 0; c.out = spec.out != null ? spec.out : c.in + (spec.duration || 1);
    c.duration = spec.duration != null ? spec.duration : mediaDuration(c);
    c.start = spec.exact ? spec.start : Store.findFreeStart(spec.trackId, spec.start != null ? spec.start : Store.ui.playhead, c.duration);
    if (spec.link) c.link = spec.link;
    P().clips[c.id] = c; return c;
  }
  Store.addClip = (spec) => {
    if (!Store.accepts(spec.trackId, spec.type)) return null;
    const c = addClip(spec); commit('Adicionar clipe', { topics: ['clips'] }); return c;
  };
  Store.addClipFromAsset = (assetId, o = {}) => {
    const a = P().assets[assetId]; if (!a) return [];
    const out = [];
    Store.transaction('Adicionar à timeline', () => {
      const start = o.start != null ? o.start : Store.ui.playhead;
      if (a.kind === 'audio') {
        const tid = o.trackId || (['a1', 'a2'].find((id) => Store.canPlace(id, start, a.duration)) || 'a1');
        out.push(addClip({ type: 'audio', trackId: tid, assetId, name: a.name, start, in: 0, out: a.duration }));
      } else {
        const tid = o.trackId || 'v1';
        const still = a.kind === 'image';
        const dur = still ? o.duration || 5 : a.duration;
        const v = addClip({ type: 'video', trackId: tid, assetId, name: a.name, start, in: 0, out: dur, duration: dur });
        out.push(v);
        if (!still && a.hasAudio && o.withAudio !== false) {
          const aid = ['a1', 'a2'].find((id) => Store.canPlace(id, v.start, v.duration)) || 'a1';
          const au = addClip({ type: 'audio', trackId: aid, assetId, name: a.name, start: v.start, in: 0, out: a.duration, exact: Store.canPlace(aid, v.start, v.duration) });
          v.link = au.link = uid('lnk'); v.audio.muted = true; out.push(au);
        }
      }
      commit('Adicionar à timeline', { topics: ['clips'] });
    });
    if (out.length) Store.select([out[0].id]);
    return out;
  };
  Store.addTextClip = (o = {}) => {
    const styles = VS.textStyles || {};
    const props = { transform: { y: 25 }, text: deepMerge(defaultText(), { ...(styles[o.styleId] || {}), style: o.styleId || 'default', ...(o.text || {}) }) };
    const trackId = o.trackId || 't1';
    const c = Store.addClip({ type: 'text', trackId, start: o.start, duration: o.duration || 3, exact: !!o.exact, props, name: props.text.content });
    if (c) Store.select([c.id]); return c;
  };
  Store.addAdjustmentClip = (o = {}) => {
    const c = Store.addClip({ type: 'adjustment', trackId: o.trackId || 'adj', start: o.start, duration: o.duration || 5, name: 'Camada de Ajuste' });
    if (c) Store.select([c.id]); return c;
  };

  /* ======================================================================
   * 11. CLIPES — edição (mover, aparar, dividir, apagar, duplicar...)
   * ==================================================================== */
  function expandIds(ids) {
    const set = new Set();
    (Array.isArray(ids) ? ids : [ids]).forEach((id) => { const c = P().clips[id]; if (c) Store.linkedGroup(c).forEach((x) => set.add(x.id)); });
    return set;
  }
  Store.expandIds = expandIds;

  /** Move clipes (e seus vinculados) por `delta` segundos. `toTrackId` só vale com um único clipe. */
  Store.moveClips = (ids, delta, o = {}) => {
    const set = expandIds(ids), list = [...set].map((id) => P().clips[id]);
    if (!list.length) return false;
    if (list.some((c) => (trackById(c.trackId) || {}).locked)) return false;
    const minStart = Math.min(...list.map((c) => c.start));
    delta = Math.max(delta, -minStart);
    const toTrack = list.length === 1 && o.toTrackId ? o.toTrackId : null;
    if (toTrack && (!Store.accepts(toTrack, list[0].type) || trackById(toTrack).locked)) return false;
    if (!o.allowOverlap) {
      for (const c of list) {
        const tid = toTrack || c.trackId;
        if (!Store.canPlace(tid, c.start + delta, c.duration, set)) return false;
      }
    }
    if (Math.abs(delta) < EPS && !toTrack) return true;
    list.forEach((c) => { c.start = Math.max(0, c.start + delta); if (toTrack) c.trackId = toTrack; });
    commit('Mover clipe', { topics: ['clips'], key: 'move:' + [...set].join() });
    return true;
  };
  Store.moveClip = (id, { start, trackId }, o = {}) => {
    const c = P().clips[id]; if (!c) return false;
    return Store.moveClips([id], (start != null ? start : c.start) - c.start, { ...o, toTrackId: trackId && trackId !== c.trackId ? trackId : null });
  };

  /* ---------- snapping magnético ---------- */
  let snapCache = { rev: -1, pts: [] };
  Store.getSnapPoints = (exclude = new Set()) => {
    const pts = [0];
    for (const c of Object.values(P().clips)) { if (exclude.has(c.id)) continue; pts.push(c.start, c.start + c.duration); }
    for (const m of P().markers) pts.push(m.time);
    return pts;
  };
  /** threshold em segundos (ex.: 8px / zoom). Retorna {time, snapped, point}. */
  Store.snapTime = (t, threshold, exclude) => {
    if (!Store.ui.snapping) return { time: t, snapped: false, point: null };
    const pts = Store.getSnapPoints(exclude).concat([Store.ui.playhead]);
    let best = null, bd = threshold;
    for (const p of pts) { const d = Math.abs(p - t); if (d <= bd) { bd = d; best = p; } }
    return best == null ? { time: t, snapped: false, point: null } : { time: best, snapped: true, point: best };
  };
  /** Ajusta `delta` para que a borda inicial OU final do grupo cole num ponto magnético. */
  Store.snapMoveDelta = (ids, delta, threshold) => {
    const set = expandIds(ids);
    if (!Store.ui.snapping || !set.size) return { delta, snapped: false, point: null };
    const list = [...set].map((id) => P().clips[id]);
    const pts = Store.getSnapPoints(set).concat([Store.ui.playhead]);
    let best = null, bd = threshold;
    for (const c of list) for (const edge of [c.start + delta, c.start + c.duration + delta]) for (const p of pts) {
      const d = Math.abs(p - edge); if (d <= bd) { bd = d; best = { adj: p - edge, point: p }; }
    }
    return best ? { delta: delta + best.adj, snapped: true, point: best.point } : { delta, snapped: false, point: null };
  };

  /* ---------- ripple ---------- */
  function ripple(trackId, fromTime, delta, ignore = new Set()) {
    for (const c of Store.clipsOnTrack(trackId)) if (!ignore.has(c.id) && c.start >= fromTime - EPS) c.start = Math.max(0, c.start + delta);
  }

  /* ---------- aparar (trim) ---------- */
  /** side: 'start' | 'end'; time = novo tempo de TIMELINE da borda. */
  Store.trimClip = (id, side, time, o = {}) => {
    const c = P().clips[id]; if (!c || (trackById(c.trackId) || {}).locked) return false;
    const minDur = Store.frame();
    const { prevEnd, nextStart } = neighborBounds(c);
    const oldStart = c.start, oldEnd = c.start + c.duration, oldDur = c.duration;
    const media = isMediaClip(c) && !isStill(c);
    const asset = c.assetId ? P().assets[c.assetId] : null;
    const srcMax = asset && media ? asset.duration : Infinity;
    const curve = c.speed.mode === 'curve' ? SpeedMath.normalize(c.speed.curve) : null;
    const sp = clamp(c.speed.value || 1, SPEED_MIN, SPEED_MAX);
    if (side === 'start') {
      let t = clamp(time, o.ripple ? 0 : prevEnd, oldEnd - minDur);
      if (media) {
        if (curve) t = Math.max(t, oldStart); // em modo curva não dá para estender
        else {
          // quanto de fonte ainda existe antes do início atual
          const room = c.reverse ? (srcMax - c.out) : c.in; // segundos de fonte disponíveis
          t = Math.max(t, oldStart - room / sp);
        }
        const u0 = (t - oldStart) / oldDur;
        const s = curve ? oldDur * SpeedMath.integral(curve, Math.max(0, u0)) : (t - oldStart) * sp; // pode ser negativo (estender)
        if (c.reverse) c.out = c.out - s; else c.in = c.in + s;
        if (curve) c.speed.curve = SpeedMath.slice(curve, Math.max(0, u0), 1);
        c.start = t; c.duration = mediaDuration(c);
      } else { c.start = t; c.duration = oldEnd - t; }
      if (o.ripple) { // clipe volta para o ponto de origem; seguintes acompanham
        const delta = c.duration - oldDur; c.start = oldStart; ripple(c.trackId, oldEnd, delta, new Set([c.id]));
      }
    } else {
      let t = clamp(time, oldStart + minDur, o.ripple ? Infinity : nextStart);
      if (media) {
        if (curve) t = Math.min(t, oldEnd);
        else { const room = c.reverse ? c.in : srcMax - c.out; t = Math.min(t, oldEnd + room / sp); }
        const u1 = (t - oldStart) / oldDur;
        const s = curve ? oldDur * SpeedMath.integral(curve, Math.min(1, u1)) : (t - oldStart) * sp;
        const span = curve ? s : s;
        if (c.reverse) c.in = c.out - span; else c.out = c.in + span;
        if (curve) c.speed.curve = SpeedMath.slice(curve, 0, Math.min(1, u1));
        c.duration = mediaDuration(c);
      } else c.duration = t - oldStart;
      if (o.ripple) ripple(c.trackId, oldEnd, c.duration - oldDur, new Set([c.id]));
    }
    commit('Aparar clipe', { topics: ['clips'], key: 'trim:' + id + side });
    return true;
  };
  Store.deleteLeftOfPlayhead = (id, t = Store.ui.playhead, ripple_ = true) => {
    const c = P().clips[id]; if (!c || t <= c.start + EPS || t >= c.start + c.duration - EPS) return false;
    return Store.trimClip(id, 'start', t, { ripple: ripple_ });
  };
  Store.deleteRightOfPlayhead = (id, t = Store.ui.playhead) => {
    const c = P().clips[id]; if (!c || t <= c.start + EPS || t >= c.start + c.duration - EPS) return false;
    return Store.trimClip(id, 'end', t);
  };

  /* ---------- dividir ---------- */
  function splitOne(c, t, linkId) {
    const local = t - c.start, minDur = Store.frame();
    if (local < minDur - EPS || local > c.duration - minDur + EPS) return null;
    const right = clone(c);
    right.id = uid('clip'); right.link = linkId || null; right.transitionIn = null;
    // novos ids de efeito + remapeamento das chaves de keyframe
    const map = {};
    right.effects.forEach((e) => { const nid = uid('fx'); map[e.id] = nid; e.id = nid; });
    const remap = (path) => path.replace(/^effects\.([^.]+)\./, (m, id) => (map[id] ? 'effects.' + map[id] + '.' : m));
    // mídia
    if (isMediaClip(c) && !isStill(c)) {
      const D = c.duration, u = local / D;
      const curve = c.speed.mode === 'curve' ? SpeedMath.normalize(c.speed.curve) : null;
      const s = curve ? D * SpeedMath.integral(curve, u) : local * clamp(c.speed.value || 1, SPEED_MIN, SPEED_MAX);
      if (!c.reverse) { right.in = c.in + s; c.out = c.in + s; } else { right.out = c.out - s; c.in = c.out - s; }
      if (curve) { c.speed.curve = SpeedMath.slice(curve, 0, u); right.speed.curve = SpeedMath.slice(curve, u, 1); }
    }
    right.start = t; right.duration = c.duration - local; c.duration = local;
    // keyframes
    right.keyframes = {};
    for (const path of Object.keys(c.keyframes)) {
      const kfs = c.keyframes[path];
      const val = Interp.evalKeyframes(kfs, local);
      const L = kfs.filter((k) => k.t < local - EPS).concat([{ t: local, v: clone(val), ease: 'linear' }]);
      const R = [{ t: 0, v: clone(val), ease: 'linear' }].concat(kfs.filter((k) => k.t > local + EPS).map((k) => ({ ...clone(k), t: k.t - local })));
      c.keyframes[path] = L; right.keyframes[remap(path)] = R;
    }
    if (c.text) { c.text.anim.out = 'none'; right.text.anim.in = 'none'; }
    if (c.type === 'audio' || c.audio) { right.audio.fadeIn = 0; c.audio.fadeOut = 0; }
    P().clips[right.id] = right;
    return right;
  }
  Store.splitClip = (id, t) => {
    const c = P().clips[id]; if (!c || (trackById(c.trackId) || {}).locked) return [];
    const group = Store.linkedGroup(c), newLink = c.link ? uid('lnk') : null, out = [];
    Store.transaction('Dividir clipe', () => {
      group.forEach((g) => { const r = splitOne(g, t, newLink); if (r) out.push(r); });
      if (out.length) commit('Dividir clipe', { topics: ['clips'] });
    });
    return out;
  };
  /** Divide todos os clipes selecionados (ou os que estão sob o playhead) no playhead. */
  Store.splitAtPlayhead = () => {
    const t = Store.ui.playhead;
    let targets = Store.getSelectedClips().filter((c) => t > c.start && t < c.start + c.duration);
    if (!targets.length) targets = Store.allClips().filter((c) => t > c.start && t < c.start + c.duration && !(trackById(c.trackId) || {}).locked);
    const created = [];
    Store.transaction('Dividir clipe', () => {
      const done = new Set();
      targets.forEach((c) => { if (done.has(c.id)) return; Store.linkedGroup(c).forEach((g) => done.add(g.id)); created.push(...Store.splitClip(c.id, t)); });
    });
    return created;
  };

  /* ---------- apagar / duplicar ---------- */
  Store.deleteClips = (ids, o = {}) => {
    const set = expandIds(ids); if (!set.size) return false;
    const list = [...set].map((id) => P().clips[id]).filter((c) => !(trackById(c.trackId) || {}).locked);
    if (!list.length) return false;
    if (o.ripple) {
      const byTrack = {};
      list.forEach((c) => (byTrack[c.trackId] = byTrack[c.trackId] || []).push(c));
      const del = new Set(list.map((c) => c.id));
      for (const [tid, arr] of Object.entries(byTrack)) {
        arr.sort((a, b) => a.start - b.start);
        for (const c of Store.clipsOnTrack(tid)) {
          if (del.has(c.id)) continue;
          const shift = arr.filter((d) => d.start + d.duration <= c.start + EPS).reduce((s, d) => s + d.duration, 0);
          if (shift) c.start = Math.max(0, c.start - shift);
        }
      }
    }
    list.forEach((c) => delete P().clips[c.id]);
    Store.ui.selection = { ids: Store.ui.selection.ids.filter((i) => P().clips[i]), primary: null };
    emit('selection', Store.ui.selection);
    commit('Excluir clipe', { topics: ['clips'] });
    return true;
  };
  Store.duplicateClips = (ids) => {
    const set = expandIds(ids), list = [...set].map((i) => P().clips[i]); if (!list.length) return [];
    const shift = Math.max(...list.map((c) => c.start + c.duration)) - Math.min(...list.map((c) => c.start));
    const linkMap = {}, out = [];
    Store.transaction('Duplicar clipe', () => {
      list.forEach((c) => {
        const n = clone(c); n.id = uid('clip');
        const map = {}; n.effects.forEach((e) => { const nid = uid('fx'); map[e.id] = nid; e.id = nid; });
        n.keyframes = {}; Object.keys(c.keyframes).forEach((p) => { n.keyframes[p.replace(/^effects\.([^.]+)\./, (m, id) => (map[id] ? 'effects.' + map[id] + '.' : m))] = clone(c.keyframes[p]); });
        if (c.link) n.link = linkMap[c.link] = linkMap[c.link] || uid('lnk');
        n.start = Store.canPlace(c.trackId, c.start + shift, c.duration, new Set()) ? c.start + shift : Store.findFreeStart(c.trackId, c.start + shift, c.duration);
        P().clips[n.id] = n; out.push(n);
      });
      commit('Duplicar clipe', { topics: ['clips'] });
    });
    Store.select(out.map((c) => c.id));
    return out;
  };

  /** Insere `dur` segundos de espaço em t, em todas as trilhas não bloqueadas. */
  function insertTime(t, dur, skip = new Set()) {
    for (const c of Object.values(P().clips)) if (!skip.has(c.id) && c.start >= t - EPS && !(trackById(c.trackId) || {}).locked) c.start += dur;
  }
  Store.freezeFrame = (id, t = Store.ui.playhead, dur = 2) => {
    const c = P().clips[id]; if (!c || c.type !== 'video' || isStill(c)) return null;
    let freeze = null;
    Store.transaction('Congelar frame', () => {
      const srcT = sourceTimeAt(c, clamp(t - c.start, 0, c.duration));
      const parts = Store.splitClip(id, t); // [direita(s)]
      const rightIds = new Set(parts.map((p) => p.id));
      insertTime(t, dur, new Set());
      freeze = makeClip('video', { speed: clone(c.speed) });
      Object.assign(freeze, { trackId: c.trackId, assetId: c.assetId, name: c.name + ' (congelado)', start: t, duration: dur, in: srcT, out: srcT, freeze: srcT });
      freeze.speed = { mode: 'constant', value: 1, curve: [{ u: 0, v: 1 }, { u: 1, v: 1 }], preservePitch: true, smooth: 0, preset: null };
      freeze.audio.muted = true; freeze.transform = clone(c.transform); freeze.color = clone(c.color);
      P().clips[freeze.id] = freeze;
      void rightIds;
      commit('Congelar frame', { topics: ['clips'] });
    });
    return freeze;
  };
  Store.toggleReverse = (ids) => {
    const set = expandIds(ids);
    set.forEach((id) => { const c = P().clips[id]; if (c && isMediaClip(c)) c.reverse = !c.reverse; });
    commit('Inverter clipe', { topics: ['clips'] });
  };
  /** Desvincula o áudio; se não houver clipe de áudio vinculado, extrai o áudio do vídeo para uma trilha A. */
  Store.detachAudio = (id) => {
    const c = P().clips[id]; if (!c) return null;
    let created = null;
    Store.transaction('Desvincular áudio', () => {
      if (c.link) { Store.linkedGroup(c).forEach((g) => (g.link = null)); }
      else if (c.type === 'video' && c.assetId && P().assets[c.assetId].hasAudio) {
        const aid = ['a1', 'a2'].find((t) => Store.canPlace(t, c.start, c.duration)) || 'a1';
        created = addClip({ type: 'audio', trackId: aid, assetId: c.assetId, name: c.name, start: c.start, in: c.in, out: c.out, exact: Store.canPlace(aid, c.start, c.duration), props: { speed: clone(c.speed), reverse: c.reverse } });
        created.duration = c.duration; c.audio.muted = true;
      }
      commit('Desvincular áudio', { topics: ['clips'] });
    });
    return created;
  };

  /* ======================================================================
   * 12. PROPRIEDADES, KEYFRAMES, EFEITOS, TRANSIÇÕES
   * ==================================================================== */
  /** Paths "effects.<id>.x" apontam para o efeito pelo id (estável mesmo com reordenação). */
  function resolveRoot(c, path) {
    const m = /^effects\.([^.]+)\.(.+)$/.exec(path);
    if (m) { const fx = c.effects.find((e) => e.id === m[1]); return fx ? { obj: fx, path: m[2] } : null; }
    return { obj: c, path };
  }
  Store.getProp = (clip, path) => { const r = resolveRoot(clip, path); return r ? getPath(r.obj, r.path) : undefined; };
  /** Valor no tempo local `t` (considera keyframes). */
  Store.getAnimated = (clip, path, t) => {
    const kfs = clip.keyframes[path];
    const base = Store.getProp(clip, path);
    return kfs && kfs.length ? Interp.evalKeyframes(kfs, t, base) : base;
  };
  const DURATION_PATHS = /^(speed\.|reverse$|in$|out$)/;
  /**
   * Altera propriedade(s). ids = id | [ids]. opts.time (seg. locais) + autoKey: se a propriedade já
   * tem keyframes, grava/atualiza um keyframe no tempo em vez do valor estático.
   */
  Store.setClipProp = (ids, path, value, o = {}) => {
    const set = o.noLink ? new Set([].concat(ids)) : (/^(speed\.|reverse$)/.test(path) ? expandIds(ids) : new Set([].concat(ids)));
    let layout = false, any = false;
    set.forEach((id) => {
      const c = P().clips[id]; if (!c) return;
      const r = resolveRoot(c, path); if (!r) return;
      const kfs = c.keyframes[path];
      if (o.autoKey !== false && o.time != null && kfs && kfs.length) { writeKeyframe(c, path, o.time, clone(value)); any = true; return; }
      if (path === 'speed.value') value = clamp(+value || 1, SPEED_MIN, SPEED_MAX);
      if (path === 'speed.curve') value = SpeedMath.normalize(value);
      setPath(r.obj, r.path, clone(value)); any = true;
      if (DURATION_PATHS.test(path) && isMediaClip(c) && !isStill(c)) {
        const oldDur = c.duration; c.duration = mediaDuration(c);
        if (Math.abs(c.duration - oldDur) > EPS) { ripple(c.trackId, c.start + oldDur, c.duration - oldDur, new Set([c.id])); layout = true; }
      }
    });
    if (!any) return false;
    const topics = [...set].map((id) => 'clip:' + id);
    if (layout) topics.push('clips');
    commit(o.label || 'Editar ' + path, { topics, key: o.key || 'prop:' + path + ':' + [...set].join() });
    return true;
  };
  Store.setClipsProps = (ids, patch, o = {}) => Store.transaction(o.label || 'Editar clipe', () => Object.entries(patch).forEach(([p, v]) => Store.setClipProp(ids, p, v, { ...o, key: o.key })));

  function writeKeyframe(c, path, t, v, ease) {
    const arr = (c.keyframes[path] = c.keyframes[path] || []);
    t = clamp(Time.quantize(t, P().settings.fps), 0, c.duration);
    const tol = 0.5 / P().settings.fps;
    const ex = arr.find((k) => Math.abs(k.t - t) < tol);
    if (ex) { ex.v = v; if (ease) ex.ease = ease; }
    else { arr.push({ t, v, ease: ease || 'ease-in-out' }); arr.sort((a, b) => a.t - b.t); }
  }
  Store.getKeyframes = (clip, path) => clip.keyframes[path] || [];
  Store.keyframeIndexAt = (clip, path, t) => {
    const tol = 0.5 / P().settings.fps; const arr = clip.keyframes[path] || [];
    return arr.findIndex((k) => Math.abs(k.t - t) < tol);
  };
  Store.setKeyframe = (id, path, t, value, ease) => {
    const c = P().clips[id]; if (!c || !resolveRoot(c, path)) return false;
    writeKeyframe(c, path, t, clone(value), ease);
    commit('Keyframe', { topics: ['clip:' + id], key: 'kf:' + id + path }); return true;
  };
  Store.removeKeyframe = (id, path, index) => {
    const c = P().clips[id]; if (!c || !c.keyframes[path]) return false;
    c.keyframes[path].splice(index, 1);
    if (!c.keyframes[path].length) delete c.keyframes[path];
    commit('Remover keyframe', { topics: ['clip:' + id] }); return true;
  };
  /** Botão de diamante: cria o keyframe no playhead (ou remove se já existir). */
  Store.toggleKeyframe = (id, path, t, currentValue) => {
    const c = P().clips[id]; if (!c) return false;
    const i = Store.keyframeIndexAt(c, path, t);
    if (i >= 0) return Store.removeKeyframe(id, path, i);
    return Store.setKeyframe(id, path, t, currentValue !== undefined ? currentValue : Store.getProp(c, path));
  };
  Store.clearKeyframes = (id, path) => { const c = P().clips[id]; if (!c) return; delete c.keyframes[path]; commit('Limpar keyframes', { topics: ['clip:' + id] }); };
  Store.moveKeyframe = (id, path, index, t) => {
    const c = P().clips[id]; const arr = c && c.keyframes[path]; if (!arr || !arr[index]) return false;
    const k = arr[index]; k.t = clamp(Time.quantize(t, P().settings.fps), 0, c.duration);
    arr.sort((a, b) => a.t - b.t); commit('Mover keyframe', { topics: ['clip:' + id], key: 'kfm:' + id + path }); return true;
  };
  Store.setKeyframeEase = (id, path, index, ease, bz) => {
    const c = P().clips[id]; const k = c && c.keyframes[path] && c.keyframes[path][index]; if (!k) return false;
    if (!Interp.EASE[ease] && ease !== 'bezier') return false;
    k.ease = ease; if (ease === 'bezier') k.bz = (bz || k.bz || [0.25, 0.1, 0.25, 1]).map((n, i) => (i % 2 ? +n : clamp(+n, 0, 1)));
    commit('Interpolação do keyframe', { topics: ['clip:' + id], key: 'kfe:' + id + path }); return true;
  };

  /* ---------- efeitos ---------- */
  VS.effectDefaults = VS.effectDefaults || {}; // a Entrega 2 (effects-library.js) preenche os parâmetros padrão
  Store.addEffect = (clipId, type, o = {}) => {
    const c = P().clips[clipId]; if (!c || c.type === 'audio') return null;
    const fx = { id: uid('fx'), type, enabled: true, mix: 100, params: deepMerge(clone(VS.effectDefaults[type] || {}), o.params || {}) };
    const idx = o.index != null ? clamp(o.index, 0, c.effects.length) : c.effects.length;
    c.effects.splice(idx, 0, fx);
    commit('Adicionar efeito', { topics: ['clip:' + clipId] }); return fx;
  };
  Store.removeEffect = (clipId, fxId) => {
    const c = P().clips[clipId]; if (!c) return false;
    const n = c.effects.length; c.effects = c.effects.filter((e) => e.id !== fxId);
    Object.keys(c.keyframes).forEach((p) => { if (p.startsWith('effects.' + fxId + '.')) delete c.keyframes[p]; });
    if (c.effects.length === n) return false;
    commit('Remover efeito', { topics: ['clip:' + clipId] }); return true;
  };
  Store.moveEffect = (clipId, fxId, newIndex) => {
    const c = P().clips[clipId]; if (!c) return false;
    const i = c.effects.findIndex((e) => e.id === fxId); if (i < 0) return false;
    const [fx] = c.effects.splice(i, 1); c.effects.splice(clamp(newIndex, 0, c.effects.length), 0, fx);
    commit('Reordenar efeito', { topics: ['clip:' + clipId] }); return true;
  };
  Store.setEffectProp = (clipId, fxId, path, value, o = {}) => Store.setClipProp(clipId, 'effects.' + fxId + '.' + path, value, o);

  /* ---------- transições / velocity / LUT ---------- */
  Store.setTransition = (clipId, tr) => {
    const c = P().clips[clipId]; if (!c) return false;
    if (!tr) c.transitionIn = null;
    else {
      const prev = Store.getPrevClip(c);
      const maxD = Math.max(0.1, Math.min(c.duration, prev ? prev.duration : c.duration) - Store.frame());
      c.transitionIn = { type: tr.type, duration: clamp(+tr.duration || 0.5, 0.1, maxD), params: clone(tr.params || {}) };
    }
    commit('Transição', { topics: ['clip:' + clipId, 'clips'] }); return true;
  };
  Store.getPrevClip = (c) => { let best = null; for (const o of Store.clipsOnTrack(c.trackId)) if (o.id !== c.id && o.start + o.duration <= c.start + 0.05 && (!best || o.start > best.start)) best = o; return best; };
  Store.setSpeedCurve = (ids, points, preset) => Store.transaction('Curva de velocidade', () => {
    Store.setClipProp(ids, 'speed.mode', 'curve'); Store.setClipProp(ids, 'speed.curve', points); Store.setClipProp(ids, 'speed.preset', preset || null);
  });
  Store.setLut = (ids, lut) => Store.setClipProp(ids, 'color.lut', lut ? { id: lut.id, name: lut.name || lut.id, intensity: lut.intensity != null ? lut.intensity : 100 } : { id: null, name: null, intensity: 100 }, { label: 'LUT' });

  /* ======================================================================
   * 13. MARCADORES / BATIDAS
   * ==================================================================== */
  Store.addMarker = (time, o = {}) => {
    const m = { id: uid('mk'), time: Math.max(0, time), kind: o.kind || 'manual', label: o.label || '', color: o.color || '#FFD60A', src: o.src || null };
    P().markers.push(m); P().markers.sort((a, b) => a.time - b.time);
    commit('Adicionar marcador', { topics: ['markers'] }); return m;
  };
  Store.removeMarker = (id) => { P().markers = P().markers.filter((m) => m.id !== id); commit('Remover marcador', { topics: ['markers'] }); };
  /** Substitui as batidas de uma fonte (clipe de áudio). `times` em tempo de TIMELINE. */
  Store.setBeatMarkers = (srcClipId, times, bpm) => {
    P().markers = P().markers.filter((m) => !(m.kind === 'beat' && m.src === srcClipId));
    times.forEach((t) => P().markers.push({ id: uid('mk'), time: t, kind: 'beat', label: '', color: '#00E5FF', src: srcClipId }));
    P().markers.sort((a, b) => a.time - b.time);
    if (bpm && P().clips[srcClipId]) P().clips[srcClipId].bpm = bpm;
    commit('Detectar batidas', { topics: ['markers'] });
  };
  Store.clearBeatMarkers = (srcClipId) => { P().markers = P().markers.filter((m) => !(m.kind === 'beat' && (!srcClipId || m.src === srcClipId))); commit('Limpar batidas', { topics: ['markers'] }); };

  /* ---------- exporta ---------- */
  VS.Store = Store;
  if (typeof module !== 'undefined' && module.exports) module.exports = VS;
})(typeof window !== 'undefined' ? window : globalThis);
