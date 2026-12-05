/*!
 * Velocity Studio Pro — js/ui-shell.js
 * Camada de interação do "casco" do estúdio (Entrega 1): liga o HTML ao VS.Store.
 *  - abas, bottom-sheets no celular, painéis redimensionáveis, modais, menus, toasts
 *  - inspetor: sliders (duplo clique reseta), campos numéricos, keyframes ◆, rodas de cor, pilha de efeitos
 *  - importação de mídia (botão / arrastar), biblioteca, ações da timeline e exportação
 * O app.js completa os controles de transformação no player.
 */
(function () {
  'use strict';
  const VS = window.VS;
  const Store = VS.Store;
  const { Time, SpeedMath } = VS;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isMobile = () => window.matchMedia('(max-width: 960px)').matches;
  const fps = () => Store.project.settings.fps;
  const tcFmt = (t) => Time.format(t, fps());

  const el = {
    app: $('#app'), panelLeft: $('#panel-left'), panelRight: $('#panel-right'), backdrop: $('#sheet-backdrop'),
    stage: $('#stage'), scroll: $('#tl-scroll'), canvas: $('#tl-canvas'), ruler: $('#tl-ruler'), rulerCv: $('#tl-ruler-canvas'),
    markers: $('#tl-markers'),
  };

  /* ======================================================================
   * TOASTS
   * ==================================================================== */
  function toast(message, type = 'info', ms = 3200) {
    const t = document.createElement('div');
    t.className = 'toast glass ' + type; t.textContent = message;
    $('#toasts').appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 250); }, ms);
  }
  Store.on('notify', (n) => toast(n.message, n.type === 'warn' ? 'warn' : n.type === 'error' ? 'error' : 'info'));
  VS.toast = toast;

  /* ======================================================================
   * MODAIS / MENUS
   * ==================================================================== */
  function openModal(id) { const m = $('#' + id); if (!m) return; m.hidden = false; if (id === 'modal-export') syncExport(); if (id === 'modal-projects') renderProjects(); const f = $('button, input', m); f && f.focus && f.blur && 0; }
  function closeModal(m) { m.hidden = true; }
  document.addEventListener('click', (e) => {
    const o = e.target.closest('[data-open-modal]'); if (o) { openModal(o.dataset.openModal); return; }
    if (e.target.closest('[data-close-modal]')) { closeModal(e.target.closest('.modal-backdrop')); return; }
    if (e.target.classList.contains('modal-backdrop')) closeModal(e.target);
    const menu = $('#project-menu');
    if (e.target.closest('#btn-project-menu')) { menu.hidden = !menu.hidden; $('#btn-project-menu').setAttribute('aria-expanded', String(!menu.hidden)); }
    else if (!e.target.closest('#project-menu')) { menu.hidden = true; }
    const a = e.target.closest('[data-action]'); if (a) { $('#project-menu').hidden = true; runAction(a.dataset.action); }
  });

  async function runAction(action) {
    try {
      if (action === 'project:new') { await Store.newProject('Novo projeto'); closeAllModals(); toast('Novo projeto criado.', 'success'); }
      else if (action === 'project:open') openModal('modal-projects');
      else if (action === 'project:duplicate') { await Store.duplicateProject(); toast('Projeto duplicado.', 'success'); }
      else if (action === 'project:export-file') {
        const url = URL.createObjectURL(Store.exportProjectFile());
        const a = Object.assign(document.createElement('a'), { href: url, download: (Store.project.meta.name || 'projeto').replace(/[^\w\- ]+/g, '') + '.vsp' });
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
        toast('Arquivo salvo. Ele guarda a edição, não os vídeos.', 'success');
      }
      else if (action === 'project:import-file') $('#file-project').click();
      else if (action === 'project:delete') { if (confirm('Excluir este projeto e suas mídias salvas? Não dá para desfazer.')) { await Store.deleteProject(Store.project.meta.id); toast('Projeto excluído.'); } }
    } catch (e) { console.error(e); toast(e.message || 'Algo deu errado.', 'error'); }
  }
  const closeAllModals = () => $$('.modal-backdrop').forEach((m) => (m.hidden = true));
  $('#file-project').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { await Store.importProjectFile(f); } catch (err) { toast(err.message, 'error'); }
  });

  async function renderProjects() {
    const list = await Store.listProjects(), box = $('#project-list');
    box.innerHTML = list.length ? '' : '<div class="empty"><p>Nenhum projeto salvo.</p></div>';
    list.forEach((p) => {
      const d = document.createElement('div'); d.className = 'project-item' + (p.id === Store.project.meta.id ? ' current' : '');
      d.innerHTML = `<span class="pi-thumb" style="${p.thumb ? `background-image:url(${p.thumb})` : ''}"></span><span class="pi-meta"><b>${esc(p.name)}</b><small>${new Date(p.updatedAt).toLocaleString('pt-BR')}</small></span><button class="btn-icon" data-del aria-label="Excluir"><svg class="icon"><use href="#i-trash"/></svg></button>`;
      d.addEventListener('click', async (e) => {
        if (e.target.closest('[data-del]')) { if (confirm('Excluir "' + p.name + '"?')) { await Store.deleteProject(p.id); renderProjects(); } return; }
        await Store.loadProject(p.id); closeAllModals();
      });
      box.appendChild(d);
    });
  }

  /* ======================================================================
   * ABAS ESQUERDA + BOTTOM-SHEETS (celular)
   * ==================================================================== */
  const TITLES = { media: 'Mídia', audio: 'Áudio', text: 'Texto', effects: 'Efeitos', transitions: 'Transições', color: 'Cor e LUTs', velocity: 'Velocity', adjust: 'Camada de ajuste' };
  const SEARCHABLE = new Set(['text', 'effects', 'transitions', 'color', 'velocity']);
  function closeSheets() { el.panelLeft.classList.remove('open'); el.panelRight.classList.remove('open'); el.backdrop.classList.remove('show'); }
  function openSheet(which) { closeSheets(); (which === 'left' ? el.panelLeft : el.panelRight).classList.add('open'); el.backdrop.classList.add('show'); }
  function setLeftTab(tab, { sheet = false } = {}) {
    $$('.rail-btn[data-left-tab]').forEach((b) => b.classList.toggle('active', b.dataset.leftTab === tab));
    $$('[data-left-panel]').forEach((p) => (p.hidden = p.dataset.leftPanel !== tab));
    $('#panel-left-title').textContent = TITLES[tab] || tab;
    $('#lib-search-wrap').style.display = SEARCHABLE.has(tab) ? '' : 'none';
    $('#lib-search').value = ''; filterLibrary('');
    Store.setLeftTab(tab);
    if (sheet && isMobile()) { if (el.panelLeft.classList.contains('open') && el.panelLeft.dataset.tab === tab) closeSheets(); else openSheet('left'); }
    el.panelLeft.dataset.tab = tab;
  }
  $$('.rail-btn[data-left-tab]').forEach((b) => b.addEventListener('click', () => setLeftTab(b.dataset.leftTab, { sheet: true })));
  $('#btn-open-inspector').addEventListener('click', () => (el.panelRight.classList.contains('open') ? closeSheets() : openSheet('right')));
  el.backdrop.addEventListener('click', closeSheets);
  $$('[data-sheet-close]').forEach((b) => b.addEventListener('click', closeSheets));
  document.addEventListener('click', (e) => { const t = e.target.closest('[data-left-tab-open]'); if (t) setLeftTab(t.dataset.leftTabOpen, { sheet: true }); });

  function filterLibrary(q) {
    q = q.trim().toLowerCase();
    $$('.card[data-name]').forEach((c) => c.classList.toggle('hidden-by-search', !!q && !c.dataset.name.toLowerCase().includes(q)));
  }
  $('#lib-search').addEventListener('input', (e) => filterLibrary(e.target.value));

  /* ======================================================================
   * RESIZERS (painéis + timeline) com persistência
   * ==================================================================== */
  const layout = (() => { try { return JSON.parse(localStorage.getItem('vs.layout') || '{}'); } catch (e) { return {}; } })();
  const saveLayout = () => { try { localStorage.setItem('vs.layout', JSON.stringify(layout)); } catch (e) { /* noop */ } };
  const applyLayout = () => {
    const r = document.documentElement.style;
    if (layout.left) r.setProperty('--left-w', layout.left + 'px');
    if (layout.right) r.setProperty('--right-w', layout.right + 'px');
    if (layout.tl) r.setProperty('--tl-h', layout.tl + 'px');
  };
  applyLayout();
  $$('.resizer').forEach((rz) => {
    rz.addEventListener('pointerdown', (e) => {
      e.preventDefault(); rz.setPointerCapture(e.pointerId); rz.classList.add('dragging'); document.body.classList.add('is-resizing');
      const kind = rz.dataset.resize;
      const move = (ev) => {
        if (kind === 'left') layout.left = clamp(ev.clientX - $('#rail').offsetWidth, 220, 520);
        else if (kind === 'right') layout.right = clamp(window.innerWidth - ev.clientX, 240, 560);
        else layout.tl = clamp(window.innerHeight - ev.clientY - (parseFloat(getComputedStyle(el.app).paddingBottom) || 0), 150, window.innerHeight * 0.7);
        applyLayout(); layoutTimeline();
      };
      const up = () => { rz.classList.remove('dragging'); document.body.classList.remove('is-resizing'); rz.removeEventListener('pointermove', move); rz.removeEventListener('pointerup', up); rz.removeEventListener('pointercancel', up); saveLayout(); };
      rz.addEventListener('pointermove', move); rz.addEventListener('pointerup', up); rz.addEventListener('pointercancel', up);
    });
    rz.addEventListener('dblclick', () => { delete layout[rz.dataset.resize === 'timeline' ? 'tl' : rz.dataset.resize]; document.documentElement.style.removeProperty(rz.dataset.resize === 'left' ? '--left-w' : rz.dataset.resize === 'right' ? '--right-w' : '--tl-h'); saveLayout(); layoutTimeline(); });
  });

  /* ======================================================================
   * INSPETOR — hidratação dos sliders (.ctl)
   * ==================================================================== */
  function paintSlider(inp) {
    const min = +inp.min, max = +inp.max, v = +inp.value, pct = (x) => ((x - min) / (max - min)) * 100;
    const bip = min < 0 && max > 0;
    inp.style.setProperty('--a', (bip ? pct(Math.min(0, v)) : 0) + '%');
    inp.style.setProperty('--b', (bip ? pct(Math.max(0, v)) : pct(v)) + '%');
  }
  const decimals = (step) => (String(step).split('.')[1] || '').length;
  function hydrate(root = document) {
    $$('.ctl', root).forEach((c) => {
      if (c.dataset.ready) return; c.dataset.ready = '1';
      const { min, max, step = '1', unit = '', label = '' } = c.dataset, def = c.dataset.default ?? '0';
      if (!('kf' in c.dataset)) c.classList.add('no-kf');
      c.innerHTML = `<span class="ctl-label" title="${esc(label)}">${esc(label)}</span>
        <input type="range" class="slider" min="${min}" max="${max}" step="${step}" value="${def}" aria-label="${esc(label)}">
        <label class="num-wrap"><input type="number" class="num" min="${min}" max="${max}" step="${step}" value="${def}" aria-label="${esc(label)} valor"><span class="unit">${esc(unit)}</span></label>
        ${'kf' in c.dataset ? `<button type="button" class="kf" aria-label="Keyframe: ${esc(label)}" data-tip="Keyframe ◆"><svg class="icon"><use href="#i-diamond"/></svg></button>` : ''}`;
      paintSlider($('.slider', c));
    });
  }
  const setCtl = (c, v) => {
    const s = $('.slider', c), n = $('.num', c); if (!s) return;
    const d = decimals(c.dataset.step || '1');
    s.value = v; if (document.activeElement !== n) n.value = (+v).toFixed(d); paintSlider(s);
  };
  hydrate();

  /* ---------- aplicação de valores ao(s) clipe(s) ---------- */
  const localT = (c) => clamp(Store.ui.playhead - c.start, 0, c.duration);
  const localParams = { beatSensitivity: 50 };
  function applyPath(path, value, o = {}) {
    const clips = Store.getSelectedClips(); if (!clips.length) return;
    Store.transaction(o.label || 'Editar', () => clips.forEach((c) => Store.setClipProp(c.id, path, value, { time: localT(c), key: o.key || 'ui:' + path })));
  }
  const readEl = (t) => (t.type === 'checkbox' ? t.checked : t.tagName === 'SELECT' && 'number' in t.dataset ? parseFloat(t.value) : t.value);
  const panel = el.panelRight;
  panel.addEventListener('input', (e) => {
    const t = e.target, ctl = t.closest('.ctl');
    if (ctl && t.classList.contains('slider')) {
      setCtl(ctl, t.value);
      if ('local' in ctl.dataset) localParams[ctl.dataset.path] = +t.value; else applyPath(ctl.dataset.path, +t.value);
    } else if (t.matches('textarea[data-path], input[type="color"][data-path], input[type="text"][data-path]')) applyPath(t.dataset.path, t.value);
  });
  panel.addEventListener('change', (e) => {
    const t = e.target, ctl = t.closest('.ctl');
    if (ctl && t.classList.contains('num')) {
      let v = parseFloat(t.value); if (!isFinite(v)) v = +ctl.dataset.default; v = clamp(v, +ctl.dataset.min, +ctl.dataset.max);
      setCtl(ctl, v); if ('local' in ctl.dataset) localParams[ctl.dataset.path] = v; else applyPath(ctl.dataset.path, v);
    } else if (t.matches('select[data-path], input[type="checkbox"][data-path]')) applyPath(t.dataset.path, readEl(t));
  });
  panel.addEventListener('dblclick', (e) => {
    const ctl = e.target.closest('.ctl');
    if (ctl && (e.target.classList.contains('slider') || e.target.classList.contains('ctl-label'))) {
      const v = +ctl.dataset.default; setCtl(ctl, v); if ('local' in ctl.dataset) localParams[ctl.dataset.path] = v; else applyPath(ctl.dataset.path, v, { label: 'Resetar' });
    }
  });
  panel.addEventListener('click', (e) => {
    const seg = e.target.closest('.seg[data-path] > button');
    if (seg) { const p = seg.parentElement.dataset.path; applyPath(p, seg.dataset.value); return; }
    const tg = e.target.closest('[data-toggle-path]');
    if (tg) { const c = Store.getPrimaryClip(); if (c) applyPath(tg.dataset.togglePath, !Store.getProp(c, tg.dataset.togglePath)); return; }
    const kf = e.target.closest('.kf');
    if (kf) {
      const ctl = kf.closest('.ctl'), c = Store.getPrimaryClip(); if (!c) return;
      const path = ctl.dataset.path, t = localT(c);
      Store.toggleKeyframe(c.id, path, t, Store.getAnimated(c, path, t));
    }
  });

  /* ---------- refletir o estado nos controles ---------- */
  function refreshControls() {
    const c = Store.getPrimaryClip(); if (!c) return;
    const t = localT(c);
    $$('.ctl[data-path]', panel).forEach((ctl) => {
      const p = ctl.dataset.path;
      if ('local' in ctl.dataset) { setCtl(ctl, localParams[p] ?? ctl.dataset.default); return; }
      let v = Store.getAnimated(c, p, t); if (typeof v !== 'number') v = +ctl.dataset.default;
      const act = document.activeElement; if (!(act && ctl.contains(act) && act.classList.contains('slider'))) setCtl(ctl, v);
      const kf = $('.kf', ctl);
      if (kf) { const has = (c.keyframes[p] || []).length > 0; kf.classList.toggle('has-kf', has); kf.classList.toggle('on-kf', has && Store.keyframeIndexAt(c, p, t) >= 0); }
    });
    $$('[data-path]:not(.ctl)', panel).forEach((n) => {
      if (n.closest('.ctl') || n === document.activeElement) return;
      const v = Store.getProp(c, n.dataset.path);
      if (n.classList.contains('seg')) $$('button', n).forEach((b) => b.classList.toggle('active', b.dataset.value === String(v)));
      else if (n.type === 'checkbox') n.checked = !!v;
      else if (v !== undefined && v !== null) n.value = String(v);
    });
    $$('[data-readout="clip-duration"]').forEach((r) => (r.textContent = c.duration.toFixed(2) + ' s · ' + tcFmt(c.duration)));
    $$('.wheel', panel).forEach((w) => { const v = (c.color.wheels || {})[w.dataset.wheel] || { x: 0, y: 0, l: 0 }; setPuck(w, v.x, v.y); const l = $(`[data-wheel-luma="${w.dataset.wheel}"]`, panel); if (l && l !== document.activeElement) { l.value = v.l * 100; paintSlider(l); } });
    $('#lut-name').textContent = c.color.lut && c.color.lut.name ? c.color.lut.name : 'Nenhuma';
  }

  /* ---------- tipo selecionado → abas do inspetor ---------- */
  const KIND = { video: 'Vídeo', audio: 'Áudio', text: 'Texto', adjustment: 'Camada de ajuste' };
  const KIND_ICON = { video: 'i-film', audio: 'i-music', text: 'i-type', adjustment: 'i-layers' };
  function setInspTab(tab) {
    $$('#insp-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.inspTab === tab));
    $$('.insp-pane').forEach((p) => (p.hidden = p.dataset.inspPane !== tab));
    Store.ui.inspTab = tab;
  }
  $$('#insp-tabs button').forEach((b) => b.addEventListener('click', () => setInspTab(b.dataset.inspTab)));
  function syncInspector() {
    const c = Store.getPrimaryClip(), kind = c ? c.type : 'none', n = Store.ui.selection.ids.length;
    $$('#insp-tabs button').forEach((b) => (b.hidden = !b.dataset.for.split(' ').includes(kind)));
    const head = $('.insp-head', panel); head.dataset.kind = kind;
    $('#insp-icon use').setAttribute('href', '#' + (KIND_ICON[kind] || 'i-sliders'));
    if (c) {
      const trk = Store.getTrack(c.trackId);
      $('#insp-title').textContent = (n > 1 ? n + ' clipes selecionados' : c.name || KIND[kind]);
      $('#insp-sub').textContent = `${KIND[kind]} · ${trk ? trk.badge : ''} · ${c.duration.toFixed(2)} s`;
      const visible = $$('#insp-tabs button').filter((b) => !b.hidden).map((b) => b.dataset.inspTab);
      if (!visible.includes(Store.ui.inspTab)) setInspTab(kind === 'audio' ? 'audio' : kind === 'adjustment' ? 'color' : kind === 'text' ? 'text' : 'transform');
      else setInspTab(Store.ui.inspTab);
      refreshControls(); renderFxStack();
    } else { $('#insp-title').textContent = 'Projeto'; $('#insp-sub').textContent = 'Nada selecionado'; setInspTab('project'); }
  }

  /* ---------- pilha de efeitos ---------- */
  let fxSig = '';
  function renderFxStack() {
    const c = Store.getPrimaryClip(), box = $('#fx-stack'); if (!c) return;
    const sig = c.id + '|' + c.effects.map((f) => f.id + f.type).join(',');
    $('#fx-empty').hidden = c.effects.length > 0;
    if (sig === fxSig) return; fxSig = sig;
    box.innerHTML = '';
    c.effects.forEach((fx, i) => {
      const card = $(`[data-effect="${fx.type}"]`), name = card ? card.dataset.name : fx.type;
      const d = document.createElement('div'); d.className = 'fx-item'; d.dataset.fx = fx.id;
      d.innerHTML = `<div class="fx-item-head"><input type="checkbox" class="switch" data-path="effects.${fx.id}.enabled" aria-label="Ativar ${esc(name)}"><span class="fx-name">${esc(name)}</span>
        <button class="btn-icon" data-fx-move="-1" aria-label="Subir" ${i === 0 ? 'disabled' : ''}><svg class="icon icon-sm" style="transform:rotate(180deg)"><use href="#i-chev-down"/></svg></button>
        <button class="btn-icon" data-fx-move="1" aria-label="Descer" ${i === c.effects.length - 1 ? 'disabled' : ''}><svg class="icon icon-sm"><use href="#i-chev-down"/></svg></button>
        <button class="btn-icon" data-fx-remove aria-label="Remover"><svg class="icon icon-sm"><use href="#i-trash"/></svg></button></div>
        <div class="fx-item-body"><div class="ctl" data-path="effects.${fx.id}.mix" data-label="Intensidade" data-min="0" data-max="100" data-step="1" data-default="100" data-unit="%" data-kf></div>${effectControls(fx)}</div>`;
      box.appendChild(d);
    });
    hydrate(box); refreshControls();
  }
  function effectControls(fx) {
    const defaults = VS.effectDefaults[fx.type] || {};
    const labels = { amount:'Força',radius:'Raio',size:'Tamanho',speed:'Velocidade',angle:'Ângulo',threshold:'Limiar',frequency:'Frequência',decay:'Decaimento',strength:'Intensidade',scale:'Escala',samples:'Amostras',centerX:'Centro X',centerY:'Centro Y',softness:'Suavidade',value:'Ajuste',exposure:'Exposição',contrast:'Contraste',saturation:'Saturação',vibrance:'Vibração',temperature:'Temperatura',tint:'Matiz',lift:'Lift',gamma:'Gamma',gain:'Gain',scanlines:'Linhas',noise:'Ruído',segments:'Segmentos',focus:'Foco',width:'Largura',mirror:'Espelhamento',duty:'Ciclo',duration:'Duração',offset:'Deslocamento',highlights:'Realces',shadows:'Sombras',whites:'Brancos',blacks:'Pretos',roundness:'Arredondamento',intensity:'Intensidade',stops:'Stops',axis:'Eixo' };
    return Object.entries(defaults).filter(([,v])=>typeof v==='number').map(([key,def])=>{
      let min=0,max=1,step=.01,unit='';
      if(['centerX','centerY','threshold','softness','duty','mirror','axis','focus','width'].includes(key)){min=0;max=1;step=.01;}
      else if(['temperature','tint','value'].includes(key)){min=-1;max=1;step=.01;}
      else if(key==='angle'){min=0;max=360;step=1;unit='°';}
      else if(['samples','segments','size'].includes(key)){min=1;max=key==='size'?256:64;step=1;}
      else if(key==='frequency'){min=0;max=60;step=.1;}
      else if(key==='radius'){min=0;max=def>1?Math.max(10,def*2):Math.max(.05,def*4);step=def>1?.1:.001;}
      else if(['decay','duration','speed'].includes(key)){min=0;max=Math.max(2,def*3);step=.05;unit='s';}
      else if(['exposure','contrast','saturation','vibrance','lift','gamma','gain','highlights','shadows','whites','blacks','stops'].includes(key)){min=-2;max=2;step=.01;unit=key==='stops'?'st':'';}
      else if(def>1){min=0;max=Math.max(100,def*2);step=1;}
      const value=Number.isFinite(+fx.params[key])?+fx.params[key]:def;
      return `<div class="ctl" data-path="effects.${fx.id}.params.${key}" data-label="${esc(labels[key]||key)}" data-min="${min}" data-max="${max}" data-step="${step}" data-default="${def}" data-unit="${unit}" data-kf></div>`;
    }).join('');
  }
  $('#fx-stack').addEventListener('click', (e) => {
    const item = e.target.closest('.fx-item'), c = Store.getPrimaryClip(); if (!item || !c) return;
    if (e.target.closest('[data-fx-remove]')) Store.removeEffect(c.id, item.dataset.fx);
    const mv = e.target.closest('[data-fx-move]');
    if (mv) { const i = c.effects.findIndex((f) => f.id === item.dataset.fx); Store.moveEffect(c.id, item.dataset.fx, i + +mv.dataset.fxMove); }
  });

  /* ---------- rodas de cor ---------- */
  function setPuck(w, x, y) { const p = $('.puck', w); p.style.left = 50 + x * 50 + '%'; p.style.top = 50 + y * 50 + '%'; }
  $$('.wheel', panel).forEach((w) => {
    const move = (e) => {
      const c = Store.getPrimaryClip(); if (!c) return;
      const r = w.getBoundingClientRect();
      let x = ((e.clientX - r.left) / r.width) * 2 - 1, y = ((e.clientY - r.top) / r.height) * 2 - 1; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
      const cur = (c.color.wheels || {})[w.dataset.wheel] || { l: 0 };
      setPuck(w, x, y); applyPath('color.wheels.' + w.dataset.wheel, { x, y, l: cur.l }, { key: 'wheel:' + w.dataset.wheel });
    };
    w.addEventListener('pointerdown', (e) => { w.setPointerCapture(e.pointerId); move(e); w.addEventListener('pointermove', move); const up = () => { w.removeEventListener('pointermove', move); w.removeEventListener('pointerup', up); }; w.addEventListener('pointerup', up); });
    w.addEventListener('dblclick', () => { const c = Store.getPrimaryClip(); if (!c) return; const cur = c.color.wheels[w.dataset.wheel]; applyPath('color.wheels.' + w.dataset.wheel, { x: 0, y: 0, l: cur.l }, { label: 'Resetar roda' }); });
  });
  $$('[data-wheel-luma]', panel).forEach((s) => s.addEventListener('input', () => {
    const c = Store.getPrimaryClip(); if (!c) return; paintSlider(s);
    const cur = c.color.wheels[s.dataset.wheelLuma]; applyPath('color.wheels.' + s.dataset.wheelLuma, { x: cur.x, y: cur.y, l: +s.value / 100 }, { key: 'wheelL:' + s.dataset.wheelLuma });
  }));
  $$('[data-wheel-luma]', panel).forEach(paintSlider);

  /* ---------- interpolação do keyframe selecionado ---------- */
  $('#kf-ease').addEventListener('change', (e) => {
    const k = Store.ui.selectedKeyframe, c = Store.getPrimaryClip(); if (k && c) Store.setKeyframeEase(c.id, k.path, k.index, e.target.value);
  });

  /* ======================================================================
   * CONFIGURAÇÕES DO PROJETO / EXPORTAÇÃO (data-setting / data-export)
   * ==================================================================== */
  function reflectSettings() {
    const p = Store.project, s = p.settings, e = p.export;
    $$('[data-setting]').forEach((n) => {
      const k = n.dataset.setting, v = k === 'name' ? p.meta.name : s[k];
      if (n.classList.contains('seg')) $$('button', n).forEach((b) => b.classList.toggle('active', b.dataset.value === String(v)));
      else if (n !== document.activeElement) n.value = String(v);
    });
    $$('[data-export]').forEach((n) => $$('button', n).forEach((b) => b.classList.toggle('active', b.dataset.value === String(e[n.dataset.export]))));
    $$('[data-export-check]').forEach((n) => (n.checked = !!e[n.dataset.exportCheck]));
    const fs = Store.getFrameSize(); const [aw, ah] = Store.ASPECTS[s.aspect];
    el.stage.style.setProperty('--ar-n', aw / ah); $('#export-frame').style.setProperty('--ar-n', aw / ah);
    $('#stage-aspect').textContent = s.aspect; $('#stage-res').textContent = fs.width + ' × ' + fs.height;
    const pv = Store.getFrameSize(540), cv = $('#gl-canvas'); if (cv.width !== pv.width || cv.height !== pv.height) { cv.width = pv.width; cv.height = pv.height; }
    syncExport(); layoutTimeline();
  }
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-setting]:not(.seg)')) {
      const k = t.dataset.setting;
      if (k === 'name') Store.renameProject(t.value); else Store.setSetting(k, k === 'fps' ? +t.value : t.value);
    } else if (t.matches('[data-export-check]')) Store.setExport(t.dataset.exportCheck, t.checked);
  });
  $('#project-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.seg[data-setting] > button, .seg[data-export] > button'); if (!b) return;
    const seg = b.parentElement;
    if (seg.dataset.setting) Store.setSetting(seg.dataset.setting, b.dataset.value);
    else Store.setExport(seg.dataset.export, 'number' in seg.dataset ? +b.dataset.value : b.dataset.value);
  });
  function syncExport() {
    if (!Store.project) return;
    const e = Store.project.export, fs = Store.getFrameSize(), d = Store.duration;
    $('#exp-dims').textContent = fs.width + ' × ' + fs.height; $('#exp-dur').textContent = tcFmt(d);
    const mb = ((e.bitrate + (e.audio ? 0.192 : 0)) * d) / 8;
    $('#exp-size').textContent = d > 0 ? (mb >= 1024 ? (mb / 1024).toFixed(2) + ' GB' : mb.toFixed(mb < 10 ? 1 : 0) + ' MB') : '—';
  }
  $('#exp-start').addEventListener('click', () => {
    if (!Store.duration) { toast('Adicione pelo menos um clipe antes de exportar.', 'warn'); return; }
    VS.Exporter.start();
  });

  /* ======================================================================
   * ASSETS / IMPORTAÇÃO
   * ==================================================================== */
  let assetFilter = 'all';
  const fmtDur = (s) => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function renderAssets() {
    const assets = Object.values(Store.project.assets).filter(a=>['video','audio','image'].includes(a.kind)).sort((a, b) => b.addedAt - a.addedAt);
    const mk = (a) => {
      const d = document.createElement('div'); d.className = 'card asset-card' + (a.missing ? ' missing' : ''); d.dataset.asset = a.id; d.dataset.name = a.name; d.dataset.kind = a.kind; d.tabIndex = 0;
      const th = a.kind === 'audio' ? `<span class="thumb audio"><svg class="icon icon-lg"><use href="#i-music"/></svg><span class="dur">${fmtDur(a.duration)}</span></span>`
        : `<span class="thumb" style="${a.thumb ? `background-image:url(${a.thumb})` : ''}"><svg class="icon icon-sm kind"><use href="#${a.kind === 'image' ? 'i-image' : 'i-film'}"/></svg>${a.kind === 'image' ? '' : `<span class="dur">${fmtDur(a.duration)}</span>`}</span>`;
      d.innerHTML = `${th}<span class="name">${esc(a.name)}${a.missing ? '<small>mídia ausente — reimporte</small>' : ''}</span><button class="add-btn" data-add aria-label="Adicionar à timeline"><svg class="icon icon-sm"><use href="#i-plus"/></svg></button><button class="add-btn del-btn" data-del aria-label="Remover mídia"><svg class="icon icon-sm"><use href="#i-x"/></svg></button>`;
      return d;
    };
    const grid = $('#asset-grid'), ag = $('#audio-grid'); grid.innerHTML = ''; ag.innerHTML = '';
    assets.forEach((a) => { const c = mk(a); c.classList.toggle('hidden-by-filter', assetFilter !== 'all' && a.kind !== assetFilter); grid.appendChild(c); if (a.kind === 'audio') ag.appendChild(mk(a)); });
    $('#asset-empty').hidden = assets.length > 0; $('#audio-empty').hidden = assets.some((a) => a.kind === 'audio');
  }
  $('#asset-filter').addEventListener('click', (e) => { const b = e.target.closest('.chip'); if (!b) return; assetFilter = b.dataset.filter; $$('#asset-filter .chip').forEach((c) => c.classList.toggle('active', c === b)); renderAssets(); });
  const onAssetClick = (e) => {
    const card = e.target.closest('.asset-card'); if (!card) return;
    const id = card.dataset.asset, a = Store.project.assets[id]; if (!a) return;
    if (e.target.closest('[data-del]')) { if (confirm('Remover "' + a.name + '" e os clipes que usam essa mídia?')) Store.removeAsset(id); return; }
    if (a.missing) { pickFile('#file-media', (f) => Store.relinkAsset(id, f[0])); return; }
    Store.addClipFromAsset(id); toast('Adicionado à timeline.', 'success', 1600); if (isMobile()) closeSheets();
  };
  $('#asset-grid').addEventListener('click', onAssetClick); $('#audio-grid').addEventListener('click', onAssetClick);

  function pickFile(sel, cb) { const i = $(sel); i.onchange = () => { const f = [...i.files]; i.value = ''; i.onchange = null; if (f.length) cb(f); }; i.click(); }
  function syncFontOptions() {
    const select=$('select[data-path="text.font"]'); if(!select||!Store.project)return;
    Object.values(Store.project.assets).filter(a=>a.kind==='font').forEach(asset=>{
      if(!$(`option[value="${CSS.escape(asset.fontFamily)}"]`,select)){const option=document.createElement('option');option.value=asset.fontFamily;option.textContent=asset.name;select.add(option);}
    });
  }
  function selectedTextClips(){return Store.getSelectedClips().filter(c=>c.type==='text');}
  function applyFontFile(file){const clips=selectedTextClips();if(!clips.length)return toast('Selecione uma camada de texto para usar a fonte.','warn');
    Store.addFontFromFile(file).then(asset=>{const option=document.createElement('option');option.value=asset.fontFamily;option.textContent=asset.name;const select=$('select[data-path="text.font"]');if(select&&!$(`option[value="${CSS.escape(asset.fontFamily)}"]`,select))select.add(option);
      Store.transaction('Aplicar fonte',()=>clips.forEach(c=>Store.setClipProp(c.id,'text.font',asset.fontFamily)));toast('Fonte adicionada: '+asset.name,'success');
    }).catch(error=>toast(error.message||'Não consegui carregar essa fonte.','error',4500));}
  async function applyCubeFile(file){const clips=Store.getSelectedClips().filter(c=>c.type==='video'||c.type==='adjustment');if(!clips.length)return toast('Selecione um clipe ou camada de ajuste para aplicar a LUT.','warn');
    try{const text=await file.text(),parsed=VS.WebGLEngine.parseCube(text),asset=await Store.addLutAssetFromFile(file,text,parsed);VS.WebGLEngine.registerLut(asset.id,parsed);
      Store.transaction('Aplicar LUT',()=>clips.forEach(c=>Store.setLut(c.id,{id:asset.id,name:asset.title,intensity:100})));toast('LUT importada e aplicada: '+asset.title,'success');
    }catch(error){toast(error.message||'O arquivo .cube não pôde ser lido.','error',5000);}}
  function applyTextureFile(file){const clips=selectedTextClips();if(!clips.length)return toast('Selecione uma camada de texto para usar a textura.','warn');
    Store.addAssetFromFile(file).then(asset=>{Store.transaction('Aplicar textura',()=>clips.forEach(c=>{Store.setClipProp(c.id,'text.fill.type','texture');Store.setClipProp(c.id,'text.fill.textureId',asset.id);}));toast('Textura aplicada ao texto.','success');}).catch(error=>toast(error.message||'A imagem não pôde ser carregada.','error',4500));}
  function parseTimestamp(value){const m=/^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})$/.exec(value.trim());return m?+m[1]*3600+ +m[2]*60+ +m[3]+ +m[4]/1000:NaN;}
  async function importSubtitles(file){try{const content=await file.text(),cues=[];for(const block of content.replace(/\r/g,'').split(/\n\s*\n/)){const lines=block.split('\n'),index=lines.findIndex(line=>line.includes('-->'));if(index<0)continue;const match=/([^\s]+)\s*-->\s*([^\s]+)/.exec(lines[index]);if(!match)continue;const start=parseTimestamp(match[1]),end=parseTimestamp(match[2]),text=lines.slice(index+1).join('\n').replace(/<[^>]*>/g,'').trim();if(Number.isFinite(start)&&Number.isFinite(end)&&end>start&&text)cues.push({start,end,text});}
      if(!cues.length)throw new Error('O arquivo não contém legendas SRT ou WebVTT válidas.');Store.transaction('Importar legendas',()=>cues.forEach(cue=>Store.addTextClip({trackId:'t2',start:cue.start,duration:cue.end-cue.start,exact:true,text:{content:cue.text,anim:{in:'fade-blur',out:'fade-out',unit:'word'}}})));toast(cues.length+' legendas adicionadas à timeline.','success',3500);
    }catch(error){toast(error.message||'Não foi possível importar as legendas.','error',5000);}}
  async function importFiles(files) {
    let ok = 0;
    for (const f of files) {
      try { toast('Importando ' + f.name + '…', 'info', 1500); const a = await Store.addAssetFromFile(f); ok++;
        if (!Store.allClips().length && a.kind !== 'audio') Store.addClipFromAsset(a.id);
      } catch (err) { console.error(err); toast(err.message, 'error', 5000); }
    }
    if (ok) toast(ok + (ok > 1 ? ' arquivos importados.' : ' arquivo importado.'), 'success');
  }
  const fileMedia = $('#file-media'), fileAudio = $('#file-audio');
  fileMedia.addEventListener('change', () => { const f = [...fileMedia.files]; fileMedia.value = ''; if (f.length && !fileMedia.onchange) importFiles(f); });
  fileAudio.addEventListener('change', () => { const f = [...fileAudio.files]; fileAudio.value = ''; if (f.length) importFiles(f); });
  $('#btn-import').addEventListener('click', () => fileMedia.click());
  $('#btn-import-empty').addEventListener('click', () => fileMedia.click());
  document.addEventListener('click', (e) => {
    const i = e.target.closest('[data-import]'); if (!i) return;
    if (i.dataset.import === 'audio') fileAudio.click();
    else if(i.dataset.import==='cube')pickFile('#file-cube',files=>applyCubeFile(files[0]));
    else if(i.dataset.import==='font')pickFile('#file-font',files=>applyFontFile(files[0]));
    else if(i.dataset.import==='texture')pickFile('#file-texture',files=>applyTextureFile(files[0]));
    else if(i.dataset.import==='srt')pickFile('#file-srt',files=>importSubtitles(files[0]));
  });
  ['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); $('#dropzone').classList.add('over'); } }));
  ['dragleave', 'drop'].forEach((ev) => document.addEventListener(ev, () => $('#dropzone').classList.remove('over')));
  document.addEventListener('drop', (e) => { if (e.dataTransfer?.files?.length) { e.preventDefault(); importFiles([...e.dataTransfer.files]); } });

  /* ======================================================================
   * BIBLIOTECA → AÇÕES (efeito, transição, LUT, velocity, texto)
   * ==================================================================== */
  VS.velocityPresets = VS.velocityPresets || {
    montage: [[0, 2.5], [.25, 1], [.5, .4], [.75, 1], [1, 2.5]],
    hero: [[0, 1], [.3, 1], [.45, .25], [.6, .25], [.75, 1.5], [1, 1]],
    bullet: [[0, .2], [.5, .2], [.65, 4], [1, 4]],
    'jump-cut': [[0, 1], [.2, 1], [.21, 3], [.45, 3], [.46, .6], [.7, .6], [.71, 4], [1, 4]],
    'flash-in': [[0, 8], [.25, 3], [.6, 1], [1, 1]],
    'flash-out': [[0, 1], [.5, 1], [.8, 3], [1, 10]],
    'smooth-slowmo': [[0, 1], [.2, .4], [.8, .4], [1, 1]],
    'beat-drop': [[0, 1], [.35, 1], [.45, .15], [.5, 6], [.55, .5], [.7, 1], [1, 1]],
  };
  const needClip = (types, msg) => { const cs = Store.getSelectedClips().filter((c) => types.includes(c.type)); if (!cs.length) toast(msg, 'warn'); return cs; };
  document.addEventListener('click', (e) => {
    const card = e.target.closest('[data-effect],[data-transition],[data-lut],[data-velocity],[data-text-style]'); if (!card) return;
    const d = card.dataset, name = d.name || '';
    if (d.effect) {
      const cs = needClip(['video', 'text', 'adjustment'], 'Selecione um clipe (ou camada de ajuste) na timeline primeiro.'); if (!cs.length) return;
      Store.transaction('Adicionar efeito', () => cs.forEach((c) => Store.addEffect(c.id, d.effect)));
      setInspTab('fx'); toast(name + ' adicionado.', 'success', 1600);
    } else if (d.transition) {
      const cs = needClip(['video', 'text'], 'Selecione o clipe que vem depois do corte.'); if (!cs.length) return;
      cs.forEach((c) => Store.setTransition(c.id, d.transition === 'none' ? null : { type: d.transition, duration: 0.5 }));
      toast(d.transition === 'none' ? 'Transição removida.' : name + ' aplicada.', 'success', 1600);
    } else if (d.lut) {
      const cs = needClip(['video', 'adjustment'], 'Selecione um clipe ou camada de ajuste para aplicar a cor.'); if (!cs.length) return;
      Store.transaction('LUT', () => cs.forEach((c) => Store.setLut(c.id, d.lut === 'none' ? null : { id: d.lut, name }))); toast(d.lut === 'none' ? 'LUT removida.' : name + ' aplicado.', 'success', 1600);
    } else if (d.velocity) {
      const cs = needClip(['video', 'audio'], 'Selecione um clipe de vídeo para aplicar a curva de velocidade.'); if (!cs.length) return;
      Store.transaction('Velocity', () => cs.forEach((c) => {
        if (d.velocity === 'none') { Store.setClipProp(c.id, 'speed.mode', 'constant'); Store.setClipProp(c.id, 'speed.value', 1); Store.setClipProp(c.id, 'speed.preset', null); }
        else Store.setSpeedCurve(c.id, VS.velocityPresets[d.velocity].map(([u, v]) => ({ u, v })), d.velocity);
      }));
      toast(d.velocity === 'none' ? 'Velocidade normal.' : 'Velocity: ' + (name || d.velocity), 'success', 1600);
    } else if (d.textStyle) {
      const c = Store.addTextClip({ styleId: d.textStyle }); if (c && isMobile()) closeSheets();
    }
  });
  $('#btn-add-adjustment').addEventListener('click', () => { Store.addAdjustmentClip(); toast('Camada de ajuste adicionada.', 'success', 1600); if (isMobile()) closeSheets(); });

  /* ======================================================================
   * TIMELINE — layout, régua, marcadores, ferramentas
   * ==================================================================== */
  const TH = () => (el.canvas.querySelector('.th') ? el.canvas.querySelector('.th').offsetWidth : 148);
  function layoutTimeline() {
    if (!Store.project) return;
    const z = Store.ui.zoom, viewW = Math.max(300, el.scroll.clientWidth - TH());
    const w = Math.max((Store.duration + 30) * z, viewW);
    el.canvas.style.setProperty('--tl-w', Math.round(w) + 'px');
    el.canvas.style.setProperty('--ph-x', Math.round(Store.ui.playhead * z) + 'px');
    drawRuler(w); renderMarkers();
  }
  function drawRuler(w) {
    const cv = el.rulerCv, h = el.ruler.clientHeight || 30, z = Store.ui.zoom;
    const dpr = w > 6000 ? 1 : Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.min(16000, Math.round(w * dpr)); cv.height = Math.round(h * dpr);
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const steps = [.1, .2, .5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600], step = steps.find((s) => s * z >= 78) || 600;
    g.font = '500 9.5px "JetBrains Mono", monospace'; g.textBaseline = 'top';
    const minor = step / 5, end = w / z;
    for (let t = 0; t <= end; t += minor) {
      const x = Math.round(t * z) + .5, major = Math.abs(t / step - Math.round(t / step)) < 1e-6;
      g.fillStyle = major ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.18)';
      g.fillRect(x, major ? h - 12 : h - 6, 1, major ? 12 : 6);
      if (major) { g.fillStyle = 'rgba(255,255,255,.62)'; const s = Math.round(t * 100) / 100, m = Math.floor(s / 60); g.fillText(step < 1 ? s.toFixed(1) + 's' : m + ':' + String(Math.floor(s % 60)).padStart(2, '0'), x + 4, 5); }
    }
  }
  function renderMarkers() {
    const z = Store.ui.zoom; el.markers.innerHTML = '';
    Store.project.markers.forEach((m) => { const d = document.createElement('i'); d.className = 'marker ' + m.kind; d.style.left = m.time * z + 'px'; d.style.setProperty('--mk', m.color); el.markers.appendChild(d); });
  }
  function syncTimecodes() {
    const t = Store.ui.playhead; $('#tc-current').textContent = tcFmt(t); $('#tl-timecode').textContent = tcFmt(t);
    el.canvas.style.setProperty('--ph-x', Math.round(t * Store.ui.zoom) + 'px');
  }
  function syncDuration() {
    $('#tc-total').textContent = '/ ' + tcFmt(Store.duration); $('#proj-duration').textContent = tcFmt(Store.duration);
    $('#tl-empty').hidden = Store.allClips().some((c) => c.trackId === 'v1');
    $('#stage-empty').hidden = Store.allClips().length > 0; syncExport(); layoutTimeline();
  }
  function syncTracks() {
    Store.project.tracks.forEach((t) => {
      const row = $(`.tl-row[data-track="${t.id}"]`); if (!row) return;
      row.classList.toggle('is-hidden', t.hidden); row.classList.toggle('is-locked', t.locked);
      $$('[data-track-flag]', row).forEach((b) => { const f = b.dataset.trackFlag, on = !!t[f]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); if (f === 'hidden') b.querySelector('use').setAttribute('href', on ? '#i-eye-off' : '#i-eye'); });
    });
  }
  el.canvas.addEventListener('click', (e) => { const b = e.target.closest('[data-track-flag]'); if (b) Store.setTrackFlag(b.closest('.tl-row').dataset.track, b.dataset.trackFlag); });

  // régua / playhead: arrastar para navegar
  function seekFromEvent(e) { const r = el.ruler.getBoundingClientRect(); Store.setPlayhead((e.clientX - r.left) / Store.ui.zoom, { quantize: true }); }
  const startScrub = (e) => { e.preventDefault(); Store.setPlaying(false); seekFromEvent(e); const mv = (ev) => seekFromEvent(ev); const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); }; window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); };
  el.ruler.addEventListener('pointerdown', startScrub); $('.ph-head').addEventListener('pointerdown', startScrub);

  // zoom
  const zr = $('#zoom-range');
  function syncZoom() { zr.value = Store.ui.zoom; paintSlider(zr); layoutTimeline(); }
  zr.addEventListener('input', () => Store.setZoom(+zr.value));
  $('#zoom-in').addEventListener('click', () => Store.setZoom(Store.ui.zoom * 1.3)); $('#zoom-out').addEventListener('click', () => Store.setZoom(Store.ui.zoom / 1.3));
  $('#zoom-fit').addEventListener('click', () => Store.setZoom((el.scroll.clientWidth - TH() - 40) / Math.max(5, Store.duration)));
  el.scroll.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); Store.setZoom(Store.ui.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12)); } }, { passive: false });
  window.addEventListener('resize', layoutTimeline);

  // ferramentas
  function syncTool() { $$('[data-tool]').forEach((b) => { const on = b.dataset.tool === Store.ui.tool; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); }); }
  $$('[data-tool]').forEach((b) => b.addEventListener('click', () => Store.setTool(b.dataset.tool)));
  function syncSnap() { const b = $('#btn-snap'); b.classList.toggle('active', Store.ui.snapping); b.setAttribute('aria-pressed', String(Store.ui.snapping)); }
  $('#btn-snap').addEventListener('click', () => Store.setSnapping(!Store.ui.snapping));
  $$('[data-guide]').forEach((b) => b.addEventListener('click', () => Store.setGuide(b.dataset.guide, !Store.ui.guides[b.dataset.guide])));
  function syncGuides() {
    const g = Store.ui.guides; el.stage.classList.toggle('show-grid', g.grid); el.stage.classList.toggle('show-safe', g.safe);
    $$('[data-guide]').forEach((b) => { b.classList.toggle('active', !!g[b.dataset.guide]); b.setAttribute('aria-pressed', String(!!g[b.dataset.guide])); });
  }

  // ações
  const sel = () => Store.ui.selection.ids;
  const tlActions = {
    split() { const r = Store.splitAtPlayhead(); if (!r.length) toast('Posicione o playhead dentro de um clipe para dividir.', 'warn'); },
    'trim-left'() { const c = Store.getPrimaryClip(); if (!c || !Store.deleteLeftOfPlayhead(c.id)) toast('Selecione um clipe com o playhead dentro dele.', 'warn'); },
    'trim-right'() { const c = Store.getPrimaryClip(); if (!c || !Store.deleteRightOfPlayhead(c.id)) toast('Selecione um clipe com o playhead dentro dele.', 'warn'); },
    duplicate() { if (!sel().length) return toast('Selecione um clipe.', 'warn'); Store.duplicateClips(sel()); },
    delete() { if (!sel().length) return toast('Selecione um clipe.', 'warn'); Store.deleteClips(sel()); },
    freeze() { const c = Store.getPrimaryClip(); if (!c || c.type !== 'video' || !Store.freezeFrame(c.id)) toast('Selecione um clipe de vídeo com o playhead dentro dele.', 'warn'); },
    reverse() { if (!sel().length) return toast('Selecione um clipe.', 'warn'); Store.toggleReverse(sel()); },
    detach() { const c = Store.getPrimaryClip(); if (!c) return toast('Selecione um clipe de vídeo.', 'warn'); Store.detachAudio(c.id); },
    marker() { Store.addMarker(Store.ui.playhead); },
    beats() { if (VS.AudioEngine) return VS.AudioEngine.detectBeats(); toast('O motor de áudio não está disponível neste navegador.', 'error'); },
  };
  $$('[data-tl]').forEach((b) => b.addEventListener('click', () => tlActions[b.dataset.tl]()));
  $('#btn-detect-beats').addEventListener('click', tlActions.beats);
  $('#btn-sync-beats').addEventListener('click', () => VS.AudioEngine ? VS.AudioEngine.syncCuts() : toast('O motor de áudio não está disponível neste navegador.', 'error'));
  $('#btn-clear-beats').addEventListener('click', () => { Store.clearBeatMarkers(); });

  /* ======================================================================
   * TRANSPORTE (relógio simples — o motor de render assume na Entrega 2/4)
   * ==================================================================== */
  let raf = 0, last = 0;
  function tick(now) {
    if (!Store.ui.playing) return;
    let t = Store.ui.playhead + (now - last) / 1000; last = now;
    if (t >= Store.duration) { if (Store.ui.loop && Store.duration > 0) t = 0; else { Store.setPlayhead(Store.duration); Store.setPlaying(false); return; } }
    Store.setPlayhead(t); raf = requestAnimationFrame(tick);
  }
  function togglePlay() {
    if (Store.ui.playing) return Store.setPlaying(false);
    if (!Store.duration) return toast('Adicione um clipe à timeline para reproduzir.', 'warn');
    if (Store.ui.playhead >= Store.duration - 0.001) Store.setPlayhead(0);
    Store.setPlaying(true); last = performance.now(); raf = requestAnimationFrame(tick);
  }
  $('#t-play').addEventListener('click', togglePlay);
  $('#t-start').addEventListener('click', () => Store.setPlayhead(0)); $('#t-end').addEventListener('click', () => Store.setPlayhead(Store.duration));
  $('#t-prev').addEventListener('click', () => Store.setPlayhead(Store.ui.playhead - Store.frame(), { quantize: true })); $('#t-next').addEventListener('click', () => Store.setPlayhead(Store.ui.playhead + Store.frame(), { quantize: true }));
  $('#t-loop').addEventListener('click', (e) => { Store.ui.loop = !Store.ui.loop; e.currentTarget.classList.toggle('active', Store.ui.loop); e.currentTarget.setAttribute('aria-pressed', String(Store.ui.loop)); });
  $('#t-full').addEventListener('click', () => { const s = $('.stage-viewport'); (document.fullscreenElement ? document.exitFullscreen() : s.requestFullscreen && s.requestFullscreen()); });
  $('#master-volume').addEventListener('input', (e) => paintSlider(e.target)); paintSlider($('#master-volume'));

  /* ======================================================================
   * TOPBAR: undo/redo, salvamento
   * ==================================================================== */
  $('#btn-undo').addEventListener('click', () => Store.undo()); $('#btn-redo').addEventListener('click', () => Store.redo());
  function syncHistory() {
    const h = Store.historyInfo();
    $('#btn-undo').disabled = !h.canUndo; $('#btn-redo').disabled = !h.canRedo;
    $('#btn-undo').dataset.tip = h.canUndo ? 'Desfazer: ' + h.undoLabel : 'Desfazer (Ctrl+Z)'; $('#btn-redo').dataset.tip = h.canRedo ? 'Refazer: ' + h.redoLabel : 'Refazer (Ctrl+Y)';
  }
  function syncSave() {
    const s = Store.saveState; $('#save-dot').dataset.state = s.status;
    $('#save-text').textContent = { saved: 'Salvo', saving: 'Salvando…', dirty: 'Editando…', error: 'Erro ao salvar' }[s.status] || '';
    $('#save-status').title = s.error || (Store.DBMode ? '' : '');
  }

  /* ======================================================================
   * TECLADO
   * ==================================================================== */
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox';
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (e.key === 'Escape') { closeAllModals(); closeSheets(); $('#project-menu').hidden = true; return; }
    if (typing) return;
    if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); Store.undo(); }
    else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); Store.redo(); }
    else if (!mod && k === 'v') Store.setTool('select');
    else if (!mod && k === 'c') Store.setTool('razor');
    else if (!mod && k === 'n') Store.setSnapping(!Store.ui.snapping);
    else if (e.key === '?') openModal('modal-shortcuts');
  });

  /* ======================================================================
   * LIGAÇÃO COM O STORE (eventos → UI)
   * ==================================================================== */
  const rerender = () => { renderAssets(); syncFontOptions(); syncTracks(); syncDuration(); reflectSettings(); syncInspector(); syncTimecodes(); syncZoom(); syncTool(); syncSnap(); syncGuides(); syncHistory(); syncSave(); };
  Store.on('project', rerender);
  Store.on('settings', reflectSettings);
  Store.on('assets', () => { renderAssets(); syncFontOptions(); });
  Store.on('tracks', syncTracks);
  Store.on('clips', () => { syncDuration(); const c = Store.getPrimaryClip(); if (c) { syncInspector(); } });
  Store.on('duration', syncDuration);
  Store.on('selection', syncInspector);
  Store.on('markers', renderMarkers);
  Store.on('playhead', () => { syncTimecodes(); const c = Store.getPrimaryClip(); if (c && Object.keys(c.keyframes).length) refreshControls(); });
  Store.on('playback', (p) => { $('#t-play-icon use').setAttribute('href', p ? '#i-pause' : '#i-play'); });
  Store.on('zoom', syncZoom); Store.on('tool', syncTool);
  Store.on('ui', () => { syncSnap(); syncGuides(); });
  Store.on('history', syncHistory); Store.on('save', syncSave);
  Store.on('project:changed', () => { const c = Store.getPrimaryClip(); if (c) { refreshControls(); renderFxStack(); } });
  Store.on('*', (_, topic) => { if (topic && topic.startsWith('clip:')) { const c = Store.getPrimaryClip(); if (c && topic === 'clip:' + c.id) { refreshControls(); renderFxStack(); } } });

  /* ---------- boot ---------- */
  (async function boot() {
    try { await Store.init(); }
    catch (e) { console.error(e); toast('Não consegui abrir o armazenamento do navegador. O projeto não será salvo.', 'error', 6000); Store.initEphemeral(); }
    setLeftTab(Store.ui.leftTab || 'media');
    rerender();
    window.VS.ready = true; document.dispatchEvent(new CustomEvent('studio:ready'));
  })();
})();
