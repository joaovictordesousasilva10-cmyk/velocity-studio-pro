/*!
 * Velocity Studio Pro — js/modules/timeline-ui.js
 * Timeline multi-track interativa: desenha os clipes, seleção (Shift/Ctrl), arrastar com ímã,
 * trocar de trilha, aparar nas bordas, ferramenta navalha, auto-scroll e atalhos de teclado.
 */
(function () {
  'use strict';
  const VS = window.VS, Store = VS.Store;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const scroll = $('#tl-scroll'), ruler = $('#tl-ruler'), canvasEl = $('#tl-canvas'), snapLine = $('#snap-line');
  let drag = null;

  const timeFromX = (x) => (x - ruler.getBoundingClientRect().left) / Store.ui.zoom;
  const thr = () => 10 / Store.ui.zoom;
  const laneOf = (id) => $(`.lane[data-lane="${id}"]`);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- desenho dos clipes ---------- */
  function label(c) {
    if (c.type === 'text') return (c.text.content || 'Texto').replace(/\n/g, ' ');
    if (c.type === 'adjustment') return 'Camada de ajuste';
    return c.name || 'Clipe';
  }
  function badge(c) {
    if (c.freeze != null) return 'FREEZE';
    if (c.speed.mode === 'curve') return 'VEL';
    if (c.reverse) return 'REV';
    return Math.abs(c.speed.value - 1) > 0.001 ? (+c.speed.value.toFixed(2)) + 'x' : '';
  }
  function buildClip(c, sel) {
    const z = Store.ui.zoom, trk = Store.getTrack(c.trackId) || {};
    const d = document.createElement('div');
    d.className = 'clip' + (sel.has(c.id) ? ' selected' : '') + (trk.locked ? ' is-locked' : '') + (drag && drag.moved && drag.ids && drag.ids.has(c.id) ? ' dragging' : '');
    d.dataset.id = c.id;
    d.style.setProperty('--x', c.start * z + 'px'); d.style.setProperty('--w', Math.max(6, c.duration * z) + 'px');
    const asset = c.assetId ? Store.project.assets[c.assetId] : null;
    let html = '';
    if (c.type === 'video' && asset && asset.thumb) html += `<span class="clip-thumbs" style="background-image:url(${asset.thumb})"></span>`;
    if (c.type === 'audio') html += '<span class="clip-wave" style="background:repeating-linear-gradient(90deg,rgba(16,185,129,.55) 0 2px,transparent 2px 5px);-webkit-mask:linear-gradient(0deg,transparent 12%,#000 40%,#000 60%,transparent 88%);mask:linear-gradient(0deg,transparent 12%,#000 40%,#000 60%,transparent 88%)"></span>';
    if (c.transitionIn) html += `<span class="clip-trans" style="--tw:${Math.max(8, c.transitionIn.duration * z)}px"></span>`;
    if (c.type === 'audio') {
      if (c.audio.fadeIn > 0) html += `<span class="clip-fade in" style="--fw:${c.audio.fadeIn * z}px"></span>`;
      if (c.audio.fadeOut > 0) html += `<span class="clip-fade out" style="--fw:${c.audio.fadeOut * z}px"></span>`;
    }
    const kts = new Set(); Object.values(c.keyframes).forEach((a) => a.forEach((k) => kts.add(k.t)));
    if (kts.size) html += '<span class="clip-kfs">' + [...kts].map((t) => `<i class="clip-kf" style="left:${t * z}px"></i>`).join('') + '</span>';
    const b = badge(c); if (b) html += `<span class="clip-badge">${b}</span>`;
    html += `<span class="clip-label">${esc(label(c))}</span><i class="clip-handle l"></i><i class="clip-handle r"></i>`;
    d.innerHTML = html;
    return d;
  }
  function render() {
    $$('.lane .clip').forEach((n) => n.remove());
    const sel = new Set(Store.ui.selection.ids);
    Store.allClips().forEach((c) => { const l = laneOf(c.trackId); if (l) l.appendChild(buildClip(c, sel)); });
  }
  function renderOne(id) {
    const old = $(`.clip[data-id="${id}"]`), c = Store.getClip(id); if (!old || !c) return;
    old.replaceWith(buildClip(c, new Set(Store.ui.selection.ids)));
  }
  function markSelection() { const s = new Set(Store.ui.selection.ids); $$('.lane .clip').forEach((n) => n.classList.toggle('selected', s.has(n.dataset.id))); }

  /* ---------- interação ---------- */
  function showSnap(t) {
    if (t == null) { snapLine.hidden = true; return; }
    snapLine.hidden = false; snapLine.style.left = `calc(var(--th-w) + ${t * Store.ui.zoom}px)`;
  }
  const mod = (e) => e.shiftKey || e.ctrlKey || e.metaKey;

  canvasEl.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    const clipEl = e.target.closest('.clip'); if (!clipEl) return;
    const c = Store.getClip(clipEl.dataset.id); if (!c) return;
    if (Store.ui.tool === 'razor') {
      const t = Store.ui.snapping ? Store.snapTime(timeFromX(e.clientX), thr(), new Set()).time : timeFromX(e.clientX);
      if (!Store.splitClip(c.id, Store.ui.snapping ? t : Math.round(t * Store.project.settings.fps) / Store.project.settings.fps).length) VS.toast('Clique no meio do clipe para cortar.', 'warn', 1800);
      return;
    }
    const wasSelected = Store.ui.selection.ids.includes(c.id);
    if (mod(e)) { Store.select([c.id], { toggle: true }); return; }
    if (!wasSelected) Store.select([c.id]);
    const trk = Store.getTrack(c.trackId); if (trk && trk.locked) return;
    const handle = e.target.closest('.clip-handle');
    if (handle) { startTrim(e, c, handle.classList.contains('l') ? 'start' : 'end'); return; }
    startMove(e, c, wasSelected);
  });

  function bindDrag(onMove, onUp) {
    const up = (ev) => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); onUp(ev); };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  }
  function startMove(e, c, wasSelected) {
    const base = Store.ui.selection.ids.length ? Store.ui.selection.ids : [c.id];
    drag = { kind: 'move', sx: e.clientX, sy: e.clientY, ids: Store.expandIds(base), clipId: c.id, applied: 0, moved: false, wasSelected, multi: base.length > 1 };
    bindDrag(onMove, onMoveEnd);
  }
  function onMove(e) {
    const d = drag; if (!d) return;
    if (!d.moved) { if (Math.abs(e.clientX - d.sx) < 4 && Math.abs(e.clientY - d.sy) < 4) return; d.moved = true; Store.beginBatch('Mover clipe'); }
    let delta = (e.clientX - d.sx) / Store.ui.zoom;
    const s = Store.snapMoveDelta([...d.ids], delta, thr()); delta = s.delta; showSnap(s.snapped ? s.point : null);
    let toTrack = null;
    if (d.ids.size === 1) {
      const under = document.elementFromPoint(e.clientX, e.clientY), lane = under && under.closest && under.closest('.lane'), c = Store.getClip(d.clipId);
      if (lane && c && lane.dataset.lane !== c.trackId && Store.accepts(lane.dataset.lane, c.type)) toTrack = lane.dataset.lane;
    }
    const prim = Store.getClip(d.clipId); if (!prim) return;
    const before = prim.start;
    if (Math.abs(delta - d.applied) > 1e-9 || toTrack) {
      if (Store.moveClips([...d.ids], delta - d.applied, { toTrackId: toTrack })) { const after = Store.getClip(d.clipId); d.applied += after.start - before; }
    }
  }
  function onMoveEnd() {
    const d = drag; drag = null; showSnap(null); if (!d) return;
    if (d.moved) { Store.endBatch(); render(); }
    else if (d.multi && d.wasSelected) Store.select([d.clipId]);
  }
  function startTrim(e, c, side) {
    drag = { kind: 'trim', id: c.id, side, moved: true };
    Store.beginBatch('Aparar clipe');
    bindDrag((ev) => {
      let t = timeFromX(ev.clientX); const s = Store.snapTime(t, thr(), new Set([c.id])); t = s.time; showSnap(s.snapped ? s.point : null);
      Store.trimClip(c.id, side, t);
    }, () => { drag = null; showSnap(null); Store.endBatch(); render(); });
  }

  // clique em área vazia da lane: desmarca e move o playhead
  canvasEl.addEventListener('click', (e) => {
    if (e.target.closest('.clip') || e.target.closest('.th') || e.target.closest('.tl-ruler') || e.target.closest('.ph-head')) return;
    if (!e.target.closest('.lane')) return;
    if (!mod(e)) Store.clearSelection();
    Store.setPlayhead(timeFromX(e.clientX), { quantize: true });
  });

  /* ---------- auto-scroll do playhead ---------- */
  Store.on('playhead', () => {
    if (!Store.ui.playing) return;
    const th = $('.th') ? $('.th').offsetWidth : 148, x = Store.ui.playhead * Store.ui.zoom;
    if (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth - th - 40) scroll.scrollLeft = Math.max(0, x - 80);
  });

  /* ---------- atalhos ---------- */
  const click = (sel) => { const b = $(sel); b && b.click(); };
  document.addEventListener('keydown', (e) => {
    const t = e.target, typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && t.type !== 'range' && t.type !== 'checkbox';
    if (typing || document.querySelector('.modal-backdrop:not([hidden])')) return;
    const m = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), fr = Store.frame(), sel = Store.ui.selection.ids;
    const go = (d) => { Store.setPlaying(false); Store.setPlayhead(Store.ui.playhead + d, { quantize: true }); };
    if (e.key === ' ') { e.preventDefault(); click('#t-play'); }
    else if (k === 'k' && !m) Store.setPlaying(false);
    else if (k === 'l' && !m) { if (!Store.ui.playing) click('#t-play'); }
    else if (k === 'j' && !m) go(-1);
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(e.shiftKey ? -1 : -fr); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); go(e.shiftKey ? 1 : fr); }
    else if (e.key === 'Home') { e.preventDefault(); Store.setPlayhead(0); }
    else if (e.key === 'End') { e.preventDefault(); Store.setPlayhead(Store.duration); }
    else if ((k === 's' && !m) || (m && k === 'b')) { e.preventDefault(); click('[data-tl="split"]'); }
    else if (k === 'q' && !m) click('[data-tl="trim-left"]');
    else if (k === 'w' && !m) click('[data-tl="trim-right"]');
    else if (m && k === 'd') { e.preventDefault(); click('[data-tl="duplicate"]'); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { if (sel.length) { e.preventDefault(); Store.deleteClips(sel, { ripple: e.shiftKey }); } }
    else if (k === 'm' && !m) Store.addMarker(Store.ui.playhead);
    else if (m && k === 'a') { e.preventDefault(); Store.select(Store.allClips().map((c) => c.id)); }
    else if (e.key === '+' || e.key === '=') Store.setZoom(Store.ui.zoom * 1.25);
    else if (e.key === '-') Store.setZoom(Store.ui.zoom / 1.25);
    else if (k === 'f' && !m) click('#t-full');
  });

  /* ---------- ligação com o Store ---------- */
  const applyTool = () => scroll.classList.toggle('tool-razor', Store.ui.tool === 'razor');
  Store.on(['project', 'clips', 'zoom', 'tracks'], render);
  Store.on('selection', markSelection);
  Store.on('tool', applyTool);
  Store.on('*', (_, topic) => { if (topic && topic.startsWith('clip:') && !(drag && drag.moved)) renderOne(topic.slice(5)); });
  if (Store.project) { render(); applyTool(); }
  document.addEventListener('studio:ready', () => { render(); applyTool(); });
  VS.TimelineUI = { render };
})();
