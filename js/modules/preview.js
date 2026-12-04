/*!
 * Velocity Studio Pro — js/modules/preview.js
 * Player: compõe os clipes ativos num canvas 2D (vídeo/foto com transformação, opacidade, mesclagem,
 * cor básica, camadas de ajuste, texto estilizado) e sincroniza áudio/vídeo na reprodução.
 * OBS: na Entrega 2 este canvas é trocado pelo pipeline WebGL (efeitos, LUTs e transições reais).
 */
(function () {
  'use strict';
  const VS = window.VS, Store = VS.Store, Interp = VS.Interp;
  const { sourceTimeAt } = VS.clipMath, { SpeedMath } = VS;
  const cv = document.getElementById('gl-canvas');
  const ctx = cv.getContext('2d', { alpha: false });
  const tmp = document.createElement('canvas'), tctx = tmp.getContext('2d');
  const HAS_FILTER = 'filter' in ctx;
  const BLEND = { normal: 'source-over', add: 'lighter', screen: 'screen', multiply: 'multiply', overlay: 'overlay', 'soft-light': 'soft-light', lighten: 'lighten', darken: 'darken', difference: 'difference' };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* ---------- mídia (um elemento por clipe ativo, criado sob demanda) ---------- */
  const media = new Map();
  function getMedia(c) {
    const url = Store.getAssetUrl(c.assetId); if (!url) return null;
    let m = media.get(c.id);
    if (m && m.url === url) return m;
    if (m) dispose(c.id);
    const asset = Store.project.assets[c.assetId] || {};
    let el;
    if (asset.kind === 'image') { el = new Image(); el.onload = requestDraw; el.src = url; }
    else {
      el = document.createElement(c.type === 'audio' ? 'audio' : 'video'); el.preload = 'auto'; el.playsInline = true; el.src = url;
      el.addEventListener('loadeddata', requestDraw); el.addEventListener('seeked', requestDraw);
    }
    m = { el, url, kind: asset.kind, last: performance.now() }; media.set(c.id, m); return m;
  }
  function dispose(id) { const m = media.get(id); if (!m) return; try { if (m.el.pause) m.el.pause(); m.el.removeAttribute('src'); if (m.el.load) m.el.load(); } catch (e) { /* noop */ } media.delete(id); }
  const ready = (m) => m && (m.kind === 'image' ? m.el.complete && m.el.naturalWidth > 0 : m.el.readyState >= 2);

  const anyIsSolo = () => Store.project.tracks.some((t) => t.solo);
  function audioGain(c, lt) {
    const t = Store.getTrack(c.trackId) || {};
    if (t.muted || (anyIsSolo() && !t.solo)) return 0;
    let g = Store.getAnimated(c, 'audio.volume', lt) / 100;
    const a = c.audio; if (a.fadeIn > 0) g *= clamp(lt / a.fadeIn, 0, 1); if (a.fadeOut > 0) g *= clamp((c.duration - lt) / a.fadeOut, 0, 1);
    return clamp(g * master(), 0, 1);
  }
  const master = () => clamp(+document.getElementById('master-volume').value / 100, 0, 1);

  function syncMedia(playing) {
    const t = Store.ui.playhead, active = new Set(Store.getClipsAt(t).map((c) => c.id)), now = performance.now();
    for (const c of Store.allClips()) {
      if (c.type !== 'video' && c.type !== 'audio') continue;
      if (!active.has(c.id)) { const m = media.get(c.id); if (m) { if (m.el.pause && !m.el.paused) m.el.pause(); if (now - m.last > 4000) dispose(c.id); } continue; }
      const m = getMedia(c); if (!m) continue; m.last = now;
      const lt = t - c.start, target = sourceTimeAt(c, lt), el = m.el;
      if (m.kind === 'image') continue;
      const muted = c.type === 'video' ? !!c.audio.muted : false;
      el.muted = muted; el.volume = muted ? 0 : audioGain(c, lt);
      const curve = c.speed.mode === 'curve';
      const rate = curve ? SpeedMath.valueAt(SpeedMath.normalize(c.speed.curve), lt / c.duration) : c.speed.value;
      const free = playing && !c.reverse && c.freeze == null;
      if (free) {
        el.playbackRate = clamp(rate, 0.0625, 16);
        if (el.paused) { if (Math.abs(el.currentTime - target) > 0.05) el.currentTime = target; const p = el.play(); if (p && p.catch) p.catch(() => {}); }
        else if (Math.abs(el.currentTime - target) > (curve ? 0.12 : 0.3)) el.currentTime = target;
      } else {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - target) > 1 / (Store.project.settings.fps * 2)) { try { el.currentTime = target; } catch (e) { /* ainda carregando */ } }
      }
    }
    for (const id of [...media.keys()]) if (!Store.getClip(id)) dispose(id);
  }

  /* ---------- desenho ---------- */
  const v = (c, p, lt) => Store.getAnimated(c, p, lt);
  function colorFilter(c, lt) {
    if (!HAS_FILTER) return 'none';
    const k = c.color; if (!k) return 'none';
    const exp = v(c, 'color.exposure', lt), con = v(c, 'color.contrast', lt), sat = v(c, 'color.saturation', lt), vib = v(c, 'color.vibrance', lt), temp = v(c, 'color.temperature', lt);
    const f = [];
    if (exp) f.push(`brightness(${(1 + exp / 100).toFixed(3)})`);
    if (con) f.push(`contrast(${(1 + con / 100).toFixed(3)})`);
    if (sat || vib) f.push(`saturate(${Math.max(0, 1 + (sat + vib * 0.5) / 100).toFixed(3)})`);
    if (temp) f.push(`sepia(${Math.min(1, Math.abs(temp) / 250)}) hue-rotate(${temp > 0 ? -8 : 170}deg)`);
    return f.length ? f.join(' ') : 'none';
  }
  function drawVideo(c, t) {
    const lt = t - c.start, m = getMedia(c); if (!ready(m)) return;
    const el = m.el, vw = el.videoWidth || el.naturalWidth, vh = el.videoHeight || el.naturalHeight; if (!vw || !vh) return;
    const W = cv.width, H = cv.height, tr = c.transform;
    const sc = v(c, 'transform.scale', lt) / 100, rot = (v(c, 'transform.rotation', lt) * Math.PI) / 180, op = clamp(v(c, 'transform.opacity', lt) / 100, 0, 1);
    const x = W / 2 + (W * v(c, 'transform.x', lt)) / 100, y = H / 2 + (H * v(c, 'transform.y', lt)) / 100;
    let w, h;
    if (tr.fit === 'stretch') { w = W; h = H; } else { const s = tr.fit === 'fill' ? Math.max(W / vw, H / vh) : Math.min(W / vw, H / vh); w = vw * s; h = vh * s; }
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(sc * (tr.flipH ? -1 : 1), sc * (tr.flipV ? -1 : 1));
    ctx.globalAlpha = op; ctx.globalCompositeOperation = BLEND[tr.blend] || 'source-over'; ctx.filter = colorFilter(c, lt);
    ctx.drawImage(el, -w / 2, -h / 2, w, h); ctx.restore();
    const vg = v(c, 'color.vignette.amount', lt);
    if (vg > 0) {
      ctx.save(); const r = Math.hypot(W, H) / 2, g = ctx.createRadialGradient(W / 2, H / 2, r * (0.25 + c.color.vignette.size / 250), W / 2, H / 2, r);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${(vg / 100) * 0.85})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore();
    }
  }
  function drawAdjustment(c, t) {
    const lt = t - c.start, f = colorFilter(c, lt), vg = v(c, 'color.vignette.amount', lt);
    if (f !== 'none') { tmp.width = cv.width; tmp.height = cv.height; tctx.drawImage(cv, 0, 0); ctx.save(); ctx.filter = f; ctx.drawImage(tmp, 0, 0); ctx.restore(); }
    if (vg > 0) { const W = cv.width, H = cv.height, r = Math.hypot(W, H) / 2, g = ctx.createRadialGradient(W / 2, H / 2, r * 0.3, W / 2, H / 2, r); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${(vg / 100) * 0.85})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
  }

  const rgba = (hex, a) => { const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(hex || '#000'); const [r, g, b] = m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 0, 0]; return `rgba(${r},${g},${b},${a})`; };
  const fontsAsked = new Set();
  function ensureFont(tx) { const key = tx.weight + ' ' + tx.font; if (fontsAsked.has(key)) return; fontsAsked.add(key); if (document.fonts && document.fonts.load) document.fonts.load(`${tx.weight} 40px "${tx.font}"`).then(requestDraw).catch(() => {}); }
  function drawText(c, t) {
    const tx = c.text, lt = t - c.start; ensureFont(tx);
    const W = cv.width, H = cv.height, ref = Math.min(W, H) / 1080;
    const s = v(c, 'transform.scale', lt) / 100, px = Math.max(4, tx.size * ref * s);
    const x = W / 2 + (W * v(c, 'transform.x', lt)) / 100, y = H / 2 + (H * v(c, 'transform.y', lt)) / 100;
    let txt = tx.content || ''; if (tx.case === 'upper') txt = txt.toUpperCase(); else if (tx.case === 'lower') txt = txt.toLowerCase();
    const lines = txt.split('\n');
    ctx.save(); ctx.translate(x, y); ctx.rotate((v(c, 'transform.rotation', lt) * Math.PI) / 180);
    ctx.globalAlpha = clamp(v(c, 'transform.opacity', lt) / 100, 0, 1);
    ctx.font = `${tx.weight} ${px}px "${tx.font}", "Montserrat", "Inter", sans-serif`; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    if ('letterSpacing' in ctx) ctx.letterSpacing = tx.letterSpacing * ref * s + 'px';
    const wmax = Math.max(...lines.map((l) => ctx.measureText(l).width)), lh = px * tx.lineHeight, th = lh * lines.length;
    if (tx.bg.on) {
      const pw = tx.bg.padX * ref * s, ph = tx.bg.padY * ref * s;
      ctx.fillStyle = rgba(tx.bg.color, tx.bg.opacity / 100); ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(-wmax / 2 - pw, -th / 2 - ph, wmax + pw * 2, th + ph * 2, Math.min(tx.bg.radius * ref * s, (th + ph * 2) / 2)); else ctx.rect(-wmax / 2 - pw, -th / 2 - ph, wmax + pw * 2, th + ph * 2);
      ctx.fill();
    }
    let fill = tx.fill.c1;
    if (tx.fill.type === 'linear' || tx.fill.type === 'radial') {
      let g;
      if (tx.fill.type === 'linear') { const a = ((tx.fill.angle - 90) * Math.PI) / 180, r = Math.max(wmax, th) / 2; g = ctx.createLinearGradient(-Math.cos(a) * r, -Math.sin(a) * r, Math.cos(a) * r, Math.sin(a) * r); }
      else g = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(wmax, th) / 2);
      g.addColorStop(0, tx.fill.c1); if (tx.fill.use3) { g.addColorStop(0.5, tx.fill.c3); } g.addColorStop(1, tx.fill.c2); fill = g;
    }
    lines.forEach((ln, i) => {
      const yy = -th / 2 + lh * (i + 0.5);
      ctx.lineJoin = 'round'; ctx.miterLimit = 2;
      if (tx.glow.opacity > 0 && tx.glow.blur > 0) { ctx.save(); ctx.shadowColor = rgba(tx.glow.color, tx.glow.opacity / 100); ctx.shadowBlur = tx.glow.blur * ref * s; ctx.fillStyle = tx.glow.color; ctx.fillText(ln, 0, yy); ctx.fillText(ln, 0, yy); ctx.restore(); }
      if (tx.shadow.opacity > 0 && (tx.shadow.distance > 0 || tx.shadow.blur > 0)) {
        ctx.save(); const a = (tx.shadow.angle * Math.PI) / 180, d = tx.shadow.distance * ref * s;
        ctx.shadowColor = rgba(tx.shadow.color, tx.shadow.opacity / 100); ctx.shadowBlur = tx.shadow.blur * ref * s; ctx.shadowOffsetX = Math.cos(a) * d; ctx.shadowOffsetY = Math.sin(a) * d;
        ctx.fillStyle = tx.shadow.color; if (tx.stroke.width > 0) { ctx.strokeStyle = tx.shadow.color; ctx.lineWidth = tx.stroke.width * 2 * ref * s; ctx.strokeText(ln, 0, yy); } ctx.fillText(ln, 0, yy); ctx.restore();
      }
      if (tx.stroke2.width > 0) { ctx.save(); ctx.globalAlpha *= tx.stroke2.opacity / 100; ctx.strokeStyle = tx.stroke2.color; ctx.lineWidth = tx.stroke2.width * 2 * ref * s; ctx.strokeText(ln, 0, yy); ctx.restore(); }
      if (tx.stroke.width > 0) { ctx.save(); ctx.globalAlpha *= tx.stroke.opacity / 100; ctx.strokeStyle = tx.stroke.color; ctx.lineWidth = tx.stroke.width * 2 * ref * s; ctx.strokeText(ln, 0, yy); ctx.restore(); }
      if (!tx.hollow) { ctx.fillStyle = fill; ctx.fillText(ln, 0, yy); }
    });
    ctx.restore();
  }

  function draw() {
    const W = cv.width, H = cv.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.filter = 'none';
    ctx.fillStyle = Store.project.settings.background || '#000'; ctx.fillRect(0, 0, W, H);
    const t = Store.ui.playhead;
    for (const c of Store.getClipsAt(t)) {
      if (c.type === 'video') drawVideo(c, t); else if (c.type === 'text') drawText(c, t); else if (c.type === 'adjustment') drawAdjustment(c, t);
    }
  }

  /* ---------- loop ---------- */
  let queued = false, frames = 0, fpsT = performance.now();
  function requestDraw() {
    if (queued || Store.ui.playing) return; queued = true;
    requestAnimationFrame(() => { queued = false; if (!Store.project) return; draw(); syncMedia(false); });
  }
  function loop() {
    if (!Store.ui.playing) { document.getElementById('fps-meter').textContent = '— FPS'; return; }
    draw(); syncMedia(true); frames++;
    const now = performance.now(); if (now - fpsT > 500) { document.getElementById('fps-meter').textContent = Math.round((frames * 1000) / (now - fpsT)) + ' FPS'; frames = 0; fpsT = now; }
    requestAnimationFrame(loop);
  }
  Store.on('playback', (p) => { if (p) { syncMedia(true); requestAnimationFrame(loop); } else { Store.allClips().forEach((c) => { const m = media.get(c.id); if (m && m.el.pause) m.el.pause(); }); requestDraw(); } });
  Store.on(['playhead', 'project', 'clips', 'settings', 'tracks', 'assets', 'history'], requestDraw);
  Store.on('*', (_, topic) => { if (topic && topic.startsWith('clip:')) requestDraw(); });
  document.getElementById('master-volume').addEventListener('input', () => { if (!Store.ui.playing) return; syncMedia(true); });
  new ResizeObserver(requestDraw).observe(cv);
  document.addEventListener('studio:ready', requestDraw);
  VS.Preview = { draw: requestDraw };
})();
