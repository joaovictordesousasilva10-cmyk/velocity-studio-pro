/*!
 * Velocity Studio Pro — composição final e controles de transformação no player.
 */
(function (root) {
  'use strict';
  const VS = root.VS, Store = VS.Store, stage = document.getElementById('stage'), box = document.getElementById('tf-box');
  let drag = null;
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const selected = () => {
    const clip = Store.getPrimaryClip();
    return clip && (clip.type === 'video' || clip.type === 'text') && Store.getClipsAt(Store.ui.playhead).some(c => c.id === clip.id) ? clip : null;
  };
  function localTime(clip) { return clamp(Store.ui.playhead - clip.start, 0, clip.duration); }
  function frameRect(clip, rect) {
    const tr = clip.transform, scale = Store.getAnimated(clip, 'transform.scale', localTime(clip)) / 100;
    if (clip.type === 'text') {
      const text = clip.text, ref = Math.min(rect.width, rect.height) / 1080, px = Math.max(4, text.size * ref);
      const ctx = frameRect.ctx || (frameRect.ctx = document.createElement('canvas').getContext('2d'));
      ctx.font = `${text.weight} ${px}px "${text.font}", sans-serif`;
      const lines = (text.content || '').split('\n'), width = Math.max(24, ...lines.map(line => ctx.measureText(line).width));
      return { width: Math.max(84, width * scale + 20), height: Math.max(84, lines.length * px * text.lineHeight * scale + 20) };
    }
    const asset = Store.project.assets[clip.assetId] || {}, sourceW = asset.width || rect.width, sourceH = asset.height || rect.height;
    let w = rect.width, h = rect.height;
    if (tr.fit !== 'stretch') { const factor = tr.fit === 'fill' ? Math.max(rect.width / sourceW, rect.height / sourceH) : Math.min(rect.width / sourceW, rect.height / sourceH); w = sourceW * factor; h = sourceH * factor; }
    return { width: Math.max(84,w * scale), height: Math.max(84,h * scale) };
  }
  function syncBox() {
    if (!Store.project || VS.Exporter?.running) { box.hidden = true; return; }
    const clip = selected(); if (!clip) { box.hidden = true; return; }
    const r = stage.getBoundingClientRect(), size = frameRect(clip, r), local = localTime(clip);
    box.hidden = false; box.dataset.clip = clip.id;
    const handleSize=Math.min(40,Math.max(18,Math.min(size.width,size.height)*.48));
    box.style.setProperty('--handle-size',handleSize+'px');box.style.setProperty('--handle-inset',Math.ceil(handleSize/2)+'px');
    box.style.left = (50 + Store.getAnimated(clip, 'transform.x', local)) + '%';
    box.style.top = (50 + Store.getAnimated(clip, 'transform.y', local)) + '%';
    box.style.width = size.width + 'px'; box.style.height = size.height + 'px';
    box.style.rotate = Store.getAnimated(clip, 'transform.rotation', local) + 'deg';
    box.setAttribute('aria-label', 'Transformar ' + (clip.name || 'clipe selecionado'));
  }
  function setProp(clip, path, value) {
    Store.setClipProp(clip.id, path, value, { time: localTime(clip), key: 'transform-handle:' + clip.id + ':' + path, label: 'Transformar no player' });
  }
  function angle(point, rect) { return Math.atan2(point.y - (rect.top + rect.height / 2), point.x - (rect.left + rect.width / 2)) * 180 / Math.PI; }
  box.addEventListener('pointerdown', event => {
    const handle = event.target.closest('[data-h]'), clip = selected(); if (!handle || !clip) return;
    event.preventDefault(); event.stopPropagation(); box.setPointerCapture(event.pointerId);
    const stageRect = stage.getBoundingClientRect(), boxRect = box.getBoundingClientRect(), path = handle.dataset.h;
    drag = { id: clip.id, path, pointer: event.pointerId, x: event.clientX, y: event.clientY, stageRect, boxRect,
      baseX: Store.getAnimated(clip, 'transform.x', localTime(clip)), baseY: Store.getAnimated(clip, 'transform.y', localTime(clip)),
      baseScale: Store.getAnimated(clip, 'transform.scale', localTime(clip)), baseRotation: Store.getAnimated(clip, 'transform.rotation', localTime(clip)),
      startRadius: Math.max(1, Math.hypot(event.clientX - (boxRect.left + boxRect.width / 2), event.clientY - (boxRect.top + boxRect.height / 2))),
      startAngle: angle(event, boxRect) };
    Store.beginBatch('Transformar no player');
  });
  box.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointer) return;
    const clip = Store.getClip(drag.id); if (!clip) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (drag.path === 'move') {
      setProp(clip, 'transform.x', clamp(drag.baseX + dx / drag.stageRect.width * 100, -300, 300));
      setProp(clip, 'transform.y', clamp(drag.baseY + dy / drag.stageRect.height * 100, -300, 300));
    } else if (drag.path === 'rot') {
      setProp(clip, 'transform.rotation', drag.baseRotation + angle(event, drag.boxRect) - drag.startAngle);
    } else {
      const radius = Math.hypot(event.clientX - (drag.boxRect.left + drag.boxRect.width / 2), event.clientY - (drag.boxRect.top + drag.boxRect.height / 2));
      setProp(clip, 'transform.scale', clamp(drag.baseScale * radius / drag.startRadius, 5, 1000));
    }
  });
  function endDrag(event) { if (!drag || (event && event.pointerId !== drag.pointer)) return; drag = null; Store.endBatch(); syncBox(); }
  box.addEventListener('pointerup', endDrag); box.addEventListener('pointercancel', endDrag);
  box.addEventListener('keydown', event => {
    const clip = selected(), handle = event.target.closest('[data-h]'); if (!clip || !handle) return;
    const path = handle.dataset.h, step = event.shiftKey ? 5 : 1, local = localTime(clip); let handled = true;
    if (path === 'move' && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) {
      if (event.key === 'ArrowLeft') setProp(clip, 'transform.x', Store.getAnimated(clip, 'transform.x', local) - step);
      if (event.key === 'ArrowRight') setProp(clip, 'transform.x', Store.getAnimated(clip, 'transform.x', local) + step);
      if (event.key === 'ArrowUp') setProp(clip, 'transform.y', Store.getAnimated(clip, 'transform.y', local) - step);
      if (event.key === 'ArrowDown') setProp(clip, 'transform.y', Store.getAnimated(clip, 'transform.y', local) + step);
    } else if (path === 'rot' && ['ArrowLeft','ArrowRight'].includes(event.key)) {
      setProp(clip, 'transform.rotation', Store.getAnimated(clip, 'transform.rotation', local) + (event.key === 'ArrowLeft' ? -step : step));
    } else if (['+','='].includes(event.key) || event.key === '-') {
      setProp(clip, 'transform.scale', clamp(Store.getAnimated(clip, 'transform.scale', local) + (event.key === '-' ? -step : step), 5, 1000));
    } else handled = false;
    if (handled) { event.preventDefault(); syncBox(); }
  });
  Store.on(['selection','playhead','project','settings','clips'], syncBox);
  Store.on('*', (_, topic) => { if (topic && topic.startsWith('clip:')) syncBox(); });
  root.addEventListener('resize', syncBox); document.addEventListener('studio:ready', syncBox);
  VS.App = { syncTransformHandles: syncBox };
})(window);
