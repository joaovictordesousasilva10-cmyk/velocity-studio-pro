/*!
 * Velocity Studio Pro — animações de texto e fontes próprias.
 */
(function (root) {
  'use strict';
  const VS = root.VS, Store = VS.Store;
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const ease = (v) => { v=clamp(v,0,1); return v<0.5 ? 4*v*v*v : 1-Math.pow(-2*v+2,3)/2; };
  const loaded = new Map();
  async function loadFont(asset) {
    if (!asset || asset.kind !== 'font' || loaded.has(asset.id)) return loaded.get(asset && asset.id);
    const media = Store.media.get(asset.id); if (!media || !media.blob) return null;
    const face = new FontFace(asset.fontFamily, await media.blob.arrayBuffer());
    await face.load(); document.fonts.add(face); loaded.set(asset.id, face); return face;
  }
  async function loadAllFonts() {
    for (const asset of Object.values(Store.project && Store.project.assets || {})) {
      if (asset.kind === 'font') {
        try { await loadFont(asset); } catch (error) { console.warn('[VS] Fonte indisponível:', asset.name, error); }
      }
    }
  }
  function pulseAt(time) {
    const markers = Store.project && Store.project.markers || [];
    let best = Infinity;
    for (const m of markers) if (m.kind === 'beat') best = Math.min(best, Math.abs(time - m.time));
    return best < 0.2 ? 1 - best / 0.2 : Math.pow(Math.max(0, Math.sin(time * Math.PI * 4)), 8) * 0.45;
  }
  function stateFor(clip, localTime, characterCount) {
    const text = clip.text || {}, anim = text.anim || {}, total = Math.max(0.001, clip.duration);
    const t = clamp(localTime,0,total); const state = { opacity:1, scale:1, x:0, y:0, blur:0, reveal:characterCount, wave:0, glitch:0, shine:0, progress:1 };
    const entryDuration = Math.max(0.05, +anim.inDur || 0.4), entry = ease(t/entryDuration);
    state.progress = entry;
    if (anim.in === 'typewriter') state.reveal = Math.floor(characterCount*entry);
    else if (anim.in === 'pop') { state.scale = 0.62+entry*0.38+Math.sin(entry*Math.PI)*0.12; state.opacity=entry; }
    else if (anim.in === 'slide-up') { state.y = (1-entry)*10; state.opacity=entry; }
    else if (anim.in === 'fade-blur') { state.opacity=entry; state.blur=(1-entry)*14; }
    else if (anim.in === 'zoom-slam') { state.scale=0.25+entry*0.75+Math.sin(entry*Math.PI)*0.28; state.opacity=entry; }
    else if (anim.in === 'wave') { state.wave=1-entry; state.opacity=entry; }
    else if (anim.in === 'glitch-in') { state.opacity=entry; state.glitch=(1-entry)*10; state.x=(Math.sin(Math.floor(t*60))*entry)*1.5; }
    const outDuration = Math.max(0.05,+anim.outDur||0.4), remaining=total-t;
    if (anim.out !== 'none' && remaining < outDuration) {
      const out=ease(clamp(remaining/outDuration,0,1));
      if (anim.out === 'fade-out') state.opacity*=out;
      else if (anim.out === 'zoom-out') { state.opacity*=out; state.scale*=0.65+0.35*out; }
      else if (anim.out === 'slide-down') { state.opacity*=out; state.y+=(1-out)*10; }
      else if (anim.out === 'blur-out') { state.opacity*=out; state.blur+=(1-out)*16; }
    }
    const absolute=clip.start+t, phase=absolute*Math.PI*2;
    if(anim.loop==='float') state.y+=Math.sin(phase*0.65)*1.25;
    else if(anim.loop==='pulse') state.scale*=1+pulseAt(absolute)*0.08;
    else if(anim.loop==='shake'){state.x+=Math.sin(phase*9)*0.45;state.y+=Math.cos(phase*7)*0.45;}
    else if(anim.loop==='shine') state.shine=(absolute*0.55)%1;
    if(anim.unit==='word' && anim.in==='typewriter') state.revealWords=true;
    return state;
  }
  Store.on('assets', loadAllFonts); Store.on('project', loadAllFonts);
  document.addEventListener('studio:ready', loadAllFonts);
  VS.TextEngine = { stateFor, loadFont, loadAllFonts, pulseAt, hasFont: (family) => document.fonts.check('16px "'+family+'"') };
})(typeof window !== 'undefined' ? window : globalThis);
