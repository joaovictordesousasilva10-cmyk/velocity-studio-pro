/*!
 * Velocity Studio Pro — editor gráfico da curva de velocidade.
 */
(function (root) {
  'use strict';
  const VS=root.VS,Store=VS.Store,canvas=document.getElementById('speed-canvas');
  if(!canvas)return;
  const ctx=canvas.getContext('2d'); const M={l:14,r:10,t:10,b:12};
  const plot=()=>({x:M.l,y:M.t,w:canvas.width-M.l-M.r,h:canvas.height-M.t-M.b});
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const selected=()=>Store.getPrimaryClip();
  function currentCurve(c){return c&&c.speed.mode==='curve'?VS.SpeedMath.normalize(c.speed.curve):[{u:0,v:+(c&&c.speed.value||1)},{u:1,v:+(c&&c.speed.value||1)}];}
  function pointXY(p,r){return{x:r.x+p.u*r.w,y:r.y+(Math.log(16)-Math.log(clamp(p.v,.1,16)))/(Math.log(16)-Math.log(.1))*r.h};}
  function fromXY(x,y,r){return{u:clamp((x-r.x)/r.w,0,1),v:clamp(Math.exp(Math.log(16)-(clamp((y-r.y)/r.h,0,1))*(Math.log(16)-Math.log(.1))),.1,16)};}
  function resize(){const rect=canvas.getBoundingClientRect(),dpr=Math.min(2,window.devicePixelRatio||1);const w=Math.max(1,Math.round(rect.width*dpr)),h=Math.max(1,Math.round(rect.height*dpr));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}draw();}
  function draw(){if(!ctx)return;const c=selected(),r=plot();ctx.clearRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#10131b';ctx.fillRect(0,0,canvas.width,canvas.height);
    const levels=[16,4,1,.25,.1];ctx.font='10px sans-serif';ctx.textBaseline='middle';
    levels.forEach(v=>{const y=pointXY({u:0,v},r).y;ctx.strokeStyle=v===1?'rgba(0,229,255,.45)':'rgba(255,255,255,.08)';ctx.beginPath();ctx.moveTo(r.x,y);ctx.lineTo(r.x+r.w,y);ctx.stroke();});
    ctx.strokeStyle='rgba(255,255,255,.08)';for(let i=1;i<4;i++){const x=r.x+r.w*i/4;ctx.beginPath();ctx.moveTo(x,r.y);ctx.lineTo(x,r.y+r.h);ctx.stroke();}
    if(!c||!['video','audio'].includes(c.type)){ctx.fillStyle='rgba(255,255,255,.45)';ctx.fillText('Selecione um clipe de mídia',r.x+5,r.y+r.h/2);return;}
    const points=currentCurve(c);ctx.lineWidth=2;ctx.strokeStyle='#08d9f3';ctx.beginPath();points.forEach((p,i)=>{const q=pointXY(p,r);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);});ctx.stroke();
    points.forEach((p,i)=>{const q=pointXY(p,r);ctx.fillStyle=i===0||i===points.length-1?'#fff':'#08d9f3';ctx.beginPath();ctx.arc(q.x,q.y,4.5,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#0a0c11';ctx.lineWidth=1.5;ctx.stroke();});
  }
  function local(event){const rect=canvas.getBoundingClientRect(),sx=canvas.width/rect.width,sy=canvas.height/rect.height;return{x:(event.clientX-rect.left)*sx,y:(event.clientY-rect.top)*sy};}
  let drag=null;
  canvas.addEventListener('pointerdown',event=>{const c=selected();if(!c||!['video','audio'].includes(c.type))return;const q=local(event),r=plot(),points=currentCurve(c);let best=-1,dist=12;
    points.forEach((p,i)=>{const xy=pointXY(p,r),d=Math.hypot(xy.x-q.x,xy.y-q.y);if(d<dist){dist=d;best=i;}});if(best<0)return;
    drag={clipId:c.id,index:best,points:points.map(p=>({...p}))};canvas.setPointerCapture(event.pointerId);Store.beginBatch('Editar curva de velocidade');event.preventDefault();});
  canvas.addEventListener('pointermove',event=>{if(!drag)return;const q=local(event),r=plot(),c=Store.getClip(drag.clipId);if(!c)return;const points=drag.points.map(p=>({...p}));const i=drag.index;
    if(i>0&&i<points.length-1){const v=fromXY(q.x,q.y,r);points[i].u=clamp(v.u,points[i-1].u+.015,points[i+1].u-.015);points[i].v=v.v;}else points[i].v=fromXY(q.x,q.y,r).v;
    Store.setSpeedCurve(c.id,points,null);draw();});
  function finish(){if(!drag)return;drag=null;Store.endBatch();}
  canvas.addEventListener('pointerup',finish);canvas.addEventListener('pointercancel',finish);
  canvas.addEventListener('dblclick',event=>{const c=selected();if(!c||!['video','audio'].includes(c.type))return;const q=local(event),r=plot(),p=fromXY(q.x,q.y,r),points=currentCurve(c);
    if(p.u<.015||p.u>.985||points.some(x=>Math.abs(x.u-p.u)<.025))return;points.push(p);points.sort((a,b)=>a.u-b.u);Store.setSpeedCurve(c.id,points,null);draw();});
  Store.on(['selection','clips','project','settings'],draw);Store.on('*',(_,topic)=>{if(topic&&topic.startsWith('clip:'))draw();});
  new ResizeObserver(resize).observe(canvas);window.addEventListener('resize',resize);document.addEventListener('studio:ready',resize);resize();
  VS.SpeedKeyframes={draw,fromXY,pointXY};
})(typeof window!=='undefined'?window:globalThis);
