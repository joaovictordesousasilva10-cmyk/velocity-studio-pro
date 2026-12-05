/*!
 * Velocity Studio Pro — player 2D e compositor WebGL2 multipass.
 * O canvas 2D desenha cada camada; o WebGL aplica efeitos, LUTs e transições.
 */
(function () {
  'use strict';
  const VS=window.VS,Store=VS.Store,{sourceTimeAt}=VS.clipMath,{SpeedMath}=VS;
  const canvas=document.getElementById('gl-canvas'),gpu=VS.WebGLEngine&&VS.WebGLEngine.available;
  const fallback=gpu?null:canvas.getContext('2d',{alpha:false});
  const layerCanvases=new Map(),media=new Map(),textureImages=new Map(),temp=document.createElement('canvas'),tempCtx=temp.getContext('2d');
  const BLEND={normal:'source-over',add:'lighter',screen:'screen',multiply:'multiply',overlay:'overlay','soft-light':'soft-light',lighten:'lighten',darken:'darken',difference:'difference'};
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const width=()=>canvas.width,height=()=>canvas.height;
  function layerFor(id){let entry=layerCanvases.get(id);if(!entry){const c=document.createElement('canvas');entry={canvas:c,ctx:c.getContext('2d')};layerCanvases.set(id,entry);}if(entry.canvas.width!==width()||entry.canvas.height!==height()){entry.canvas.width=width();entry.canvas.height=height();}return entry;}
  function getMedia(clip){const url=Store.getAssetUrl(clip.assetId);if(!url)return null;let entry=media.get(clip.id);if(entry&&entry.url===url)return entry;if(entry)dispose(clip.id);
    const asset=Store.project.assets[clip.assetId]||{};let element;if(asset.kind==='image'){element=new Image();element.onload=requestDraw;element.src=url;}else{element=document.createElement(clip.type==='audio'?'audio':'video');element.preload='auto';element.playsInline=true;element.src=url;element.addEventListener('loadeddata',requestDraw);element.addEventListener('seeked',requestDraw);}
    entry={element,url,kind:asset.kind,last:performance.now()};media.set(clip.id,entry);return entry;}
  function dispose(id){const item=media.get(id);if(!item)return;try{if(VS.AudioEngine)VS.AudioEngine.forget(item.element);if(item.element.pause)item.element.pause();item.element.removeAttribute('src');if(item.element.load)item.element.load();}catch(e){}media.delete(id);layerCanvases.delete(id);}
  const isReady=(item)=>item&&(item.kind==='image'?item.element.complete&&item.element.naturalWidth>0:item.element.readyState>=2);
  function anySolo(){return Store.project.tracks.some(t=>t.solo);}
  function audioGain(clip,local){const track=Store.getTrack(clip.trackId)||{};if(track.muted||(anySolo()&&!track.solo)||clip.audio.muted)return 0;let gain=Store.getAnimated(clip,'audio.volume',local)/100;const a=clip.audio;if(a.fadeIn>0)gain*=clamp(local/a.fadeIn,0,1);if(a.fadeOut>0)gain*=clamp((clip.duration-local)/a.fadeOut,0,1);return clamp(gain*(+document.getElementById('master-volume').value/100),0,2);}
  function syncMedia(playing){const t=Store.ui.playhead,active=new Set(Store.getClipsAt(t).map(c=>c.id)),now=performance.now();
    for(const clip of Store.allClips()){
      if(clip.type!=='video'&&clip.type!=='audio')continue;
      if(!active.has(clip.id)){const item=media.get(clip.id);if(item){if(item.element.pause&&!item.element.paused)item.element.pause();if(now-item.last>4000)dispose(clip.id);}continue;}
      const item=getMedia(clip);if(!item)continue;item.last=now;const local=t-clip.start,element=item.element,target=sourceTimeAt(clip,local);
      if(item.kind==='image')continue;
      const muted=clip.type==='video'&&clip.audio.muted;element.muted=muted;
      const volume=muted?0:audioGain(clip,local);if(VS.AudioEngine&&VS.AudioEngine.configure(element,clip,volume))element.volume=1;else element.volume=clamp(volume,0,1);
      const curve=clip.speed.mode==='curve',rate=curve?SpeedMath.valueAt(SpeedMath.normalize(clip.speed.curve),local/clip.duration):clip.speed.value;
      const pitch=clip.speed.preservePitch!==false;try{if('preservesPitch'in element)element.preservesPitch=pitch;if('mozPreservesPitch'in element)element.mozPreservesPitch=pitch;if('webkitPreservesPitch'in element)element.webkitPreservesPitch=pitch;}catch(e){}
      const free=playing&&!clip.reverse&&clip.freeze==null;
      if(free){element.playbackRate=clamp(rate,0.0625,16);if(element.paused){if(Math.abs(element.currentTime-target)>0.05)element.currentTime=target;const promise=element.play();if(promise&&promise.catch)promise.catch(()=>{});}else if(Math.abs(element.currentTime-target)>(curve?0.12:0.3))element.currentTime=target;}
      else{if(!element.paused)element.pause();if(Math.abs(element.currentTime-target)>1/(Store.project.settings.fps*2)){try{element.currentTime=target;}catch(e){}}}
    }
    for(const id of [...media.keys()])if(!Store.getClip(id))dispose(id);
  }
  const animated=(clip,path,local)=>Store.getAnimated(clip,path,local);
  function colorFilter(clip,local){const color=clip.color||{};const exposure=animated(clip,'color.exposure',local),contrast=animated(clip,'color.contrast',local),saturation=animated(clip,'color.saturation',local),vibrance=animated(clip,'color.vibrance',local),temperature=animated(clip,'color.temperature',local),filters=[];
    if(exposure)filters.push(`brightness(${(1+exposure/100).toFixed(3)})`);if(contrast)filters.push(`contrast(${(1+contrast/100).toFixed(3)})`);if(saturation||vibrance)filters.push(`saturate(${Math.max(0,1+(saturation+vibrance*.5)/100).toFixed(3)})`);if(temperature)filters.push(`sepia(${Math.min(1,Math.abs(temperature)/250)}) hue-rotate(${temperature>0?-8:170}deg)`);if(color.fade)filters.push(`opacity(${Math.max(.01,1-color.fade/300)})`);return filters.join(' ')||'none';}
  function drawVideo(clip,time,ctx){const item=getMedia(clip);if(!isReady(item))return;const element=item.element,vw=element.videoWidth||element.naturalWidth,vh=element.videoHeight||element.naturalHeight;if(!vw||!vh)return;
    const W=width(),H=height(),local=time-clip.start,tr=clip.transform,scale=animated(clip,'transform.scale',local)/100,rotation=animated(clip,'transform.rotation',local)*Math.PI/180;
    const x=W/2+W*animated(clip,'transform.x',local)/100,y=H/2+H*animated(clip,'transform.y',local)/100;let w,h;
    if(tr.fit==='stretch'){w=W;h=H;}else{const s=tr.fit==='fill'?Math.max(W/vw,H/vh):Math.min(W/vw,H/vh);w=vw*s;h=vh*s;}
    ctx.save();ctx.translate(x,y);ctx.rotate(rotation);ctx.scale(scale*(tr.flipH?-1:1),scale*(tr.flipV?-1:1));ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';ctx.filter=gpu?'none':colorFilter(clip,local);ctx.drawImage(element,-w/2,-h/2,w,h);ctx.restore();}
  const rgba=(hex,alpha)=>{const m=/^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(hex||'#000');const [r,g,b]=m?[parseInt(m[1],16),parseInt(m[2],16),parseInt(m[3],16)]:[0,0,0];return`rgba(${r},${g},${b},${alpha})`;};
  const fontsAsked=new Set();function ensureFont(text){const key=text.weight+' '+text.font;if(fontsAsked.has(key))return;fontsAsked.add(key);if(document.fonts&&document.fonts.load)document.fonts.load(`${text.weight} 40px "${text.font}"`).then(requestDraw).catch(()=>{});}
  function drawText(clip,time,ctx){const tx=clip.text,local=time-clip.start;ensureFont(tx);const W=width(),H=height(),ref=Math.min(W,H)/1080,anim=VS.TextEngine?VS.TextEngine.stateFor(clip,local,(tx.content||'').length):{opacity:1,scale:1,x:0,y:0,blur:0,reveal:(tx.content||'').length};
    const scale=animated(clip,'transform.scale',local)/100,animScale=anim.scale||1,px=Math.max(4,tx.size*ref*scale),x=W/2+W*animated(clip,'transform.x',local)/100+W*(anim.x||0)/100,y=H/2+H*animated(clip,'transform.y',local)/100+H*(anim.y||0)/100;
    let txt=tx.content||'';if(tx.case==='upper')txt=txt.toUpperCase();else if(tx.case==='lower')txt=txt.toLowerCase();const charCount=Array.from(txt).length;let visible=clamp(anim.reveal==null?charCount:anim.reveal,0,charCount);
    if(anim.revealWords){const words=txt.split(/(\s+)/),meaningful=words.filter(w=>w.trim()).length,shown=Math.ceil(meaningful*clamp(anim.progress||0,0,1));let seen=0;txt=words.filter(w=>!w.trim()||seen++<shown).join('');visible=Array.from(txt).length;}else if(visible<charCount)txt=Array.from(txt).slice(0,visible).join('');
    const lines=txt.split('\n'),lineHeight=px*tx.lineHeight;ctx.save();ctx.translate(x,y);ctx.rotate(animated(clip,'transform.rotation',local)*Math.PI/180);ctx.scale(animScale,animScale);ctx.globalAlpha=clamp(anim.opacity==null?1:anim.opacity,0,1);ctx.filter=anim.blur>0?`blur(${anim.blur*ref}px)`:'none';
    ctx.font=`${tx.weight} ${px}px "${tx.font}", "Montserrat", "Inter", sans-serif`;ctx.textBaseline='middle';ctx.textAlign=tx.align||'center';if('letterSpacing'in ctx)ctx.letterSpacing=(tx.letterSpacing*ref*scale)+'px';
    const maxWidth=Math.max(0,...lines.map(l=>ctx.measureText(l).width)),totalHeight=lineHeight*lines.length;
    if(tx.bg.on){const padX=tx.bg.padX*ref*scale,padY=tx.bg.padY*ref*scale,alignX=tx.align==='left'?0:tx.align==='right'?-maxWidth:-maxWidth/2;ctx.fillStyle=rgba(tx.bg.color,tx.bg.opacity/100);ctx.beginPath();if(ctx.roundRect)ctx.roundRect(alignX-padX,-totalHeight/2-padY,maxWidth+padX*2,totalHeight+padY*2,Math.min(tx.bg.radius*ref*scale,(totalHeight+padY*2)/2));else ctx.rect(alignX-padX,-totalHeight/2-padY,maxWidth+padX*2,totalHeight+padY*2);ctx.fill();}
    let fill=tx.fill.c1;if(tx.fill.type==='texture'&&tx.fill.textureId){let image=textureImages.get(tx.fill.textureId);if(!image){const url=Store.getAssetUrl(tx.fill.textureId);if(url){image=new Image();image.onload=requestDraw;image.src=url;textureImages.set(tx.fill.textureId,image);}}if(image&&image.complete&&image.naturalWidth){const pattern=ctx.createPattern(image,'repeat');if(pattern&&pattern.setTransform&&window.DOMMatrix)pattern.setTransform(new DOMMatrix().scale((+tx.fill.textureScale||100)/100));if(pattern)fill=pattern;}}
    if(tx.fill.type==='linear'||tx.fill.type==='radial'){let gradient;if(tx.fill.type==='linear'){const a=(tx.fill.angle-90)*Math.PI/180,r=Math.max(maxWidth,totalHeight)/2;gradient=ctx.createLinearGradient(-Math.cos(a)*r,-Math.sin(a)*r,Math.cos(a)*r,Math.sin(a)*r);}else gradient=ctx.createRadialGradient(0,0,0,0,0,Math.max(maxWidth,totalHeight)/2);gradient.addColorStop(0,tx.fill.c1);if(tx.fill.use3)gradient.addColorStop(.5,tx.fill.c3);gradient.addColorStop(1,tx.fill.c2);fill=gradient;}
    const drawGlyph=(glyph,gx,gy,phase)=>{ctx.textAlign='center';ctx.lineJoin='round';ctx.miterLimit=2;
      if(tx.glow.opacity>0&&tx.glow.blur>0){ctx.save();ctx.shadowColor=rgba(tx.glow.color,tx.glow.opacity/100);ctx.shadowBlur=tx.glow.blur*ref*scale;ctx.fillStyle=tx.glow.color;ctx.fillText(glyph,gx,gy);ctx.fillText(glyph,gx,gy);ctx.restore();}
      if(tx.shadow.opacity>0&&(tx.shadow.distance>0||tx.shadow.blur>0)){ctx.save();const angle=tx.shadow.angle*Math.PI/180,d=tx.shadow.distance*ref*scale;ctx.shadowColor=rgba(tx.shadow.color,tx.shadow.opacity/100);ctx.shadowBlur=tx.shadow.blur*ref*scale;ctx.shadowOffsetX=Math.cos(angle)*d;ctx.shadowOffsetY=Math.sin(angle)*d;ctx.fillStyle=tx.shadow.color;if(tx.stroke.width>0){ctx.strokeStyle=tx.shadow.color;ctx.lineWidth=tx.stroke.width*2*ref*scale;ctx.strokeText(glyph,gx,gy);}ctx.fillText(glyph,gx,gy);ctx.restore();}
      if(tx.stroke2.width>0){ctx.save();ctx.globalAlpha*=tx.stroke2.opacity/100;ctx.strokeStyle=tx.stroke2.color;ctx.lineWidth=tx.stroke2.width*2*ref*scale;ctx.strokeText(glyph,gx,gy);ctx.restore();}
      if(tx.stroke.width>0){ctx.save();ctx.globalAlpha*=tx.stroke.opacity/100;ctx.strokeStyle=tx.stroke.color;ctx.lineWidth=tx.stroke.width*2*ref*scale;ctx.strokeText(glyph,gx,gy);ctx.restore();}
      if(!tx.hollow){ctx.save();if(anim.shine){const shine=(anim.shine+phase*.015)%1;const g=ctx.createLinearGradient(gx-px,gy,gx+px,gy);g.addColorStop(0,tx.fill.c1);g.addColorStop(clamp(shine,0,1),tx.fill.c2);g.addColorStop(1,tx.fill.c1);ctx.fillStyle=g;}else ctx.fillStyle=fill;ctx.fillText(glyph,gx,gy);ctx.restore();}};
    const unit=tx.anim&&tx.anim.unit||'letter';let glyphIndex=0;
    lines.forEach((line,lineIndex)=>{const yy=-totalHeight/2+lineHeight*(lineIndex+.5);if(tx.anim&&tx.anim.in==='wave'||tx.anim&&tx.anim.in==='glitch-in'){
        const chars=Array.from(line),widths=chars.map(ch=>ctx.measureText(ch).width),tracking=('letterSpacing'in ctx?parseFloat(ctx.letterSpacing)||0:tx.letterSpacing*ref*scale),lineW=widths.reduce((a,b)=>a+b,0)+Math.max(0,chars.length-1)*tracking;let gx=tx.align==='left'?0:tx.align==='right'?-lineW:-lineW/2;
        chars.forEach((ch,i)=>{const w=widths[i],index=glyphIndex++,wave=tx.anim.in==='wave'?Math.sin(local*7-index*.55)*px*.14*(anim.wave||0):0,jitter=tx.anim.in==='glitch-in'?(Math.sin(index*17+local*120)*anim.glitch||0):0;drawGlyph(ch,gx+w/2+jitter,yy+wave,index);gx+=w+tracking;});
      }else{const lineW=ctx.measureText(line).width,gx=tx.align==='left'?lineW/2:tx.align==='right'?-lineW/2:0;drawGlyph(line,gx,yy,lineIndex);}});
    ctx.restore();}
  function clipEffects(clip,local){return(clip.effects||[]).map(effect=>({type:effect.type,enabled:effect.enabled,mix:animated(clip,`effects.${effect.id}.mix`,local),params:Object.fromEntries(Object.entries(effect.params||{}).map(([key,value])=>[key,animated(clip,`effects.${effect.id}.params.${key}`,local)]))}));}
  function animatedColor(clip,local){const color=JSON.parse(JSON.stringify(clip.color||{}));for(const key of ['exposure','contrast','highlights','shadows','whites','blacks','saturation','vibrance','temperature','tint','sharpen','fade'])color[key]=animated(clip,'color.'+key,local);for(const group of ['vignette','grain'])for(const key of Object.keys(color[group]||{}))if(typeof color[group][key]==='number')color[group][key]=animated(clip,`color.${group}.${key}`,local);for(const wheel of ['lift','gamma','gain'])for(const key of ['x','y','l'])color.wheels[wheel][key]=animated(clip,`color.wheels.${wheel}.${key}`,local);if(color.lut)color.lut.intensity=animated(clip,'color.lut.intensity',local);return color;}
  const LUT_CACHE=new Map();function clipLut(clip,color){const lut=color&&color.lut;if(!lut||!lut.id)return null;const asset=Store.project.assets[lut.id];if(asset&&asset.cube&&VS.WebGLEngine){let parsed=LUT_CACHE.get(asset.id);if(!parsed){try{parsed=VS.WebGLEngine.parseCube(asset.cube);VS.WebGLEngine.registerLut(asset.id,parsed);LUT_CACHE.set(asset.id,parsed);}catch(error){console.error('[VS] LUT:',error);return null;}}return Object.assign({id:asset.id,intensity:lut.intensity==null?100:lut.intensity},parsed);}return{id:lut.id,intensity:lut.intensity==null?100:lut.intensity};}
  function transitionFor(clip,time){const tr=clip.transitionIn;if(!tr||!tr.type||!tr.duration)return null;const local=time-clip.start;if(local<0||local>=tr.duration)return null;return{type:tr.type,progress:clamp(local/tr.duration,0,1)};}
  function fallbackAdjust(clip,time){const ctx=fallback,W=width(),H=height(),local=time-clip.start,color=clip.color||{};temp.width=W;temp.height=H;tempCtx.clearRect(0,0,W,H);tempCtx.drawImage(canvas,0,0);const filters=colorFilter(clip,local);if(filters!=='none'){ctx.save();ctx.filter=filters;ctx.drawImage(temp,0,0);ctx.restore();}const amount=animated(clip,'color.vignette.amount',local);if(amount>0){const radius=Math.hypot(W,H)/2,g=ctx.createRadialGradient(W/2,H/2,radius*.28,W/2,H/2,radius);g.addColorStop(0,'rgba(0,0,0,0)');g.addColorStop(1,`rgba(0,0,0,${amount/120})`);ctx.fillStyle=g;ctx.fillRect(0,0,W,H);}}
  function draw(){if(!Store.project)return;const time=Store.ui.playhead,W=width(),H=height(),active=Store.getClipsAt(time);syncMedia(Store.ui.playing);
    const used=new Set();if(gpu){const layers=[];for(const clip of active){const local=time-clip.start;if(clip.type==='adjustment'){const color=animatedColor(clip,local);layers.push({type:'adjustment',color,effects:clipEffects(clip,local),lut:clipLut(clip,color),time:local});continue;}if(clip.type!=='video'&&clip.type!=='text')continue;
        const entry=layerFor(clip.id),color=animatedColor(clip,local);used.add(clip.id);const ctx=entry.ctx;ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,W,H);if(clip.type==='video')drawVideo(clip,time,ctx);else drawText(clip,time,ctx);
        layers.push({type:'visual',canvas:entry.canvas,effects:clipEffects(clip,local),color,opacity:animated(clip,'transform.opacity',local)/100,blend:clip.transform.blend,lut:clipLut(clip,color),time:local,transition:transitionFor(clip,time)});}
      VS.WebGLEngine.renderLayers({width:W,height:H,background:Store.project.settings.background||'#000000',layers});
    }else{fallback.setTransform(1,0,0,1,0,0);fallback.globalAlpha=1;fallback.globalCompositeOperation='source-over';fallback.filter='none';fallback.fillStyle=Store.project.settings.background||'#000';fallback.fillRect(0,0,W,H);
      for(const clip of active){const local=time-clip.start;if(clip.type==='adjustment'){fallbackAdjust(clip,time);continue;}if(clip.type!=='video'&&clip.type!=='text')continue;const entry=layerFor(clip.id);used.add(clip.id);entry.ctx.setTransform(1,0,0,1,0,0);entry.ctx.clearRect(0,0,W,H);if(clip.type==='video')drawVideo(clip,time,entry.ctx);else drawText(clip,time,entry.ctx);fallback.save();fallback.globalAlpha=animated(clip,'transform.opacity',local)/100;fallback.globalCompositeOperation=BLEND[clip.transform.blend]||'source-over';fallback.drawImage(entry.canvas,0,0);fallback.restore();}}
    for(const id of [...layerCanvases.keys()])if(!used.has(id)&&!Store.getClip(id))layerCanvases.delete(id);
  }
  let queued=false,frames=0,fpsTime=performance.now();
  async function renderAt(time){
    Store.setPlayhead(time);
    const waits=[];
    for(const clip of Store.getClipsAt(time)){
      if(clip.type!=='video'||!clip.assetId)continue;
      const item=getMedia(clip);if(!item||item.kind==='image')continue;
      const video=item.element;
      if(video.readyState<2)await new Promise((resolve,reject)=>{const done=()=>{clearTimeout(timer);video.removeEventListener('loadeddata',done);video.removeEventListener('error',fail);resolve();},fail=()=>{clearTimeout(timer);video.removeEventListener('loadeddata',done);video.removeEventListener('error',fail);reject(new Error('Não foi possível decodificar '+clip.name+'.'));},timer=setTimeout(()=>{video.removeEventListener('loadeddata',done);video.removeEventListener('error',fail);reject(new Error('Tempo esgotado ao abrir '+clip.name+'.'));},20000);video.addEventListener('loadeddata',done,{once:true});video.addEventListener('error',fail,{once:true});});
      const target=sourceTimeAt(clip,time-clip.start);
      if(Math.abs(video.currentTime-target)>0.001)await new Promise((resolve,reject)=>{const done=()=>{clearTimeout(timer);resolve();},fail=()=>{clearTimeout(timer);reject(new Error('Não foi possível buscar o quadro de '+clip.name+'.'));},timer=setTimeout(()=>{video.removeEventListener('seeked',done);reject(new Error('Tempo esgotado ao buscar '+clip.name+'.'));},12000);video.addEventListener('seeked',done,{once:true});try{video.currentTime=target;}catch(error){clearTimeout(timer);video.removeEventListener('seeked',done);reject(error);}});
    }
    if(document.fonts&&document.fonts.ready)await document.fonts.ready;
    draw();await new Promise(resolve=>requestAnimationFrame(()=>resolve()));return canvas;
  }
  function requestDraw(){if(queued||Store.ui.playing)return;queued=true;requestAnimationFrame(()=>{queued=false;if(Store.project)draw();});}
  function loop(){if(!Store.ui.playing){document.getElementById('fps-meter').textContent='— FPS';return;}draw();frames++;const now=performance.now();if(now-fpsTime>500){document.getElementById('fps-meter').textContent=Math.round(frames*1000/(now-fpsTime))+' FPS';frames=0;fpsTime=now;}requestAnimationFrame(loop);}
  Store.on('playback',playing=>{if(playing){syncMedia(true);requestAnimationFrame(loop);}else{Store.allClips().forEach(c=>{const item=media.get(c.id);if(item&&item.element.pause)item.element.pause();});requestDraw();}});
  Store.on(['playhead','project','clips','settings','tracks','assets','history'],requestDraw);Store.on('*',(_,topic)=>{if(topic&&topic.startsWith('clip:'))requestDraw();});
  document.getElementById('master-volume').addEventListener('input',()=>{if(Store.ui.playing)syncMedia(true);});new ResizeObserver(requestDraw).observe(canvas);document.addEventListener('studio:ready',requestDraw);
  VS.Preview={draw:requestDraw,renderNow:draw,renderAt,get canvas(){return canvas;},get webgl(){return !!gpu;}};
})();
