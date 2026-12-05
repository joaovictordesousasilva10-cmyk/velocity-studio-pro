/*!
 * Velocity Studio Pro — Web Audio, equalizador, medidores e análise de batidas.
 */
(function (root) {
  'use strict';
  const VS=root.VS,Store=VS.Store;let audioContext=null,masterGain=null,masterAnalyserL=null,masterAnalyserR=null,masterSplit=null,masterMerge=null,meterStarted=false;
  const nodes=new WeakMap(),meterData={l:new Float32Array(512),r:new Float32Array(512)};
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  function context(){if(!audioContext){const C=root.AudioContext||root.webkitAudioContext;if(!C)return null;audioContext=new C();masterGain=audioContext.createGain();masterGain.gain.value=1;masterSplit=audioContext.createChannelSplitter(2);masterAnalyserL=audioContext.createAnalyser();masterAnalyserR=audioContext.createAnalyser();masterAnalyserL.fftSize=512;masterAnalyserR.fftSize=512;masterMerge=audioContext.createChannelMerger(2);masterGain.connect(masterSplit);masterSplit.connect(masterAnalyserL,0);masterSplit.connect(masterAnalyserR,1);masterAnalyserL.connect(masterMerge,0,0);masterAnalyserR.connect(masterMerge,0,1);masterMerge.connect(audioContext.destination);if(!meterStarted){meterStarted=true;root.requestAnimationFrame(meter);}}return audioContext;}
  function attach(element){const ctx=context();if(!ctx||!element)return false;let n=nodes.get(element);if(n){if(ctx.state==='suspended')ctx.resume().catch(()=>{});return true;}
    try{const source=ctx.createMediaElementSource(element),low=ctx.createBiquadFilter(),mid=ctx.createBiquadFilter(),high=ctx.createBiquadFilter(),gain=ctx.createGain(),compressor=ctx.createDynamicsCompressor(),split=ctx.createChannelSplitter(2),left=ctx.createAnalyser(),right=ctx.createAnalyser(),merge=ctx.createChannelMerger(2);
      low.type='lowshelf';low.frequency.value=200;mid.type='peaking';mid.frequency.value=1000;mid.Q.value=0.8;high.type='highshelf';high.frequency.value=5000;left.fftSize=512;right.fftSize=512;
      source.connect(low);low.connect(mid);mid.connect(high);high.connect(gain);gain.connect(compressor);compressor.connect(split);split.connect(left,0);split.connect(right,1);left.connect(merge,0,0);right.connect(merge,0,1);merge.connect(masterGain);
      n={source,low,mid,high,gain,compressor,left,right};nodes.set(element,n);if(ctx.state==='suspended')ctx.resume().catch(()=>{});return true;
    }catch(error){console.warn('[VS] Web Audio indisponível para esta mídia:',error);return false;}}
  function configure(element,clip,volume){if(!attach(element))return false;const n=nodes.get(element),a=clip.audio||{};n.gain.gain.setTargetAtTime(clamp(+volume||0,0,2),audioContext.currentTime,0.025);
    n.low.gain.setTargetAtTime(+a.eq?.low||0,audioContext.currentTime,0.03);n.mid.gain.setTargetAtTime(+a.eq?.mid||0,audioContext.currentTime,0.03);n.high.gain.setTargetAtTime(+a.eq?.high||0,audioContext.currentTime,0.03);
    n.compressor.threshold.setTargetAtTime(a.compressor?.on?(+a.compressor.threshold||-24):0,audioContext.currentTime,0.03);n.compressor.ratio.setTargetAtTime(a.compressor?.on?(+a.compressor.ratio||4):1,audioContext.currentTime,0.03);return true;}
  function captureDestination(){const ctx=context();if(!ctx)return null;const destination=ctx.createMediaStreamDestination();masterGain.connect(destination);return destination;}
  function forget(element){const n=nodes.get(element);if(!n)return;Object.values(n).forEach(x=>{try{x.disconnect();}catch(e){}});nodes.delete(element);}
  function meter(){if(!masterAnalyserL)return;masterAnalyserL.getFloatTimeDomainData(meterData.l);masterAnalyserR.getFloatTimeDomainData(meterData.r);const peak=data=>{let p=0;for(const x of data)p=Math.max(p,Math.abs(x));return Math.min(1,p);};
    const left=document.getElementById('meter-l'),right=document.getElementById('meter-r');if(left)left.style.height=(peak(meterData.l)*100)+'%';if(right)right.style.height=(peak(meterData.r)*100)+'%';root.requestAnimationFrame(meter);}
  function fft(re,im){const n=re.length;for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
    for(let len=2;len<=n;len<<=1){const ang=-2*Math.PI/len,wr0=Math.cos(ang),wi0=Math.sin(ang);for(let i=0;i<n;i+=len){let wr=1,wi=0;for(let j=0;j<len/2;j++){const u=i+j,v=i+j+len/2,vr=re[v]*wr-im[v]*wi,vi=re[v]*wi+im[v]*wr;re[v]=re[u]-vr;im[v]=im[u]-vi;re[u]+=vr;im[u]+=vi;const next=wr*wr0-wi*wi0;wi=wr*wi0+wi*wr0;wr=next;}}}}
  function detectOnsets(buffer,sensitivity){const n=1024,hop=512,channel=buffer.getChannelData(0),re=new Float32Array(n),im=new Float32Array(n),window=new Float32Array(n);for(let i=0;i<n;i++)window[i]=0.5-0.5*Math.cos(2*Math.PI*i/(n-1));
    const bins=Math.min(120,n/2),prev=new Float32Array(bins),flux=[],centers=[];for(let offset=0;offset+n<channel.length;offset+=hop){for(let i=0;i<n;i++){re[i]=channel[offset+i]*window[i];im[i]=0;}fft(re,im);let sum=0;for(let k=2;k<bins;k++){const mag=Math.hypot(re[k],im[k]);sum+=Math.max(0,mag-prev[k]);prev[k]=mag;}flux.push(sum);centers.push((offset+n/2)/buffer.sampleRate);}
    const avg=flux.reduce((a,b)=>a+b,0)/(flux.length||1),variance=flux.reduce((a,b)=>a+(b-avg)*(b-avg),0)/(flux.length||1),sd=Math.sqrt(variance),factor=1.35-(clamp(sensitivity,0,100)/100)*0.9,beats=[],refractory=Math.max(1,Math.round(0.18*buffer.sampleRate/hop));let last=-refractory;
    for(let i=2;i<flux.length-2;i++){if(i-last<refractory)continue;const threshold=avg+sd*factor;if(flux[i]>threshold&&flux[i]>=flux[i-1]&&flux[i]>flux[i+1]&&flux[i]>flux[i-2]){beats.push(centers[i]);last=i;}}
    return beats;}
  function sourceToTimeline(clip,sourceTime){let lo=0,hi=clip.duration;for(let i=0;i<28;i++){const mid=(lo+hi)/2,at=VS.clipMath.sourceTimeAt(clip,mid);if((!clip.reverse&&at<sourceTime)||(clip.reverse&&at>sourceTime))lo=mid;else hi=mid;}return clip.start+(lo+hi)/2;}
  function estimateBpm(times){const diffs=[];for(let i=1;i<times.length;i++){const d=times[i]-times[i-1];if(d>0.24&&d<1.6)diffs.push(d);}if(!diffs.length)return null;diffs.sort((a,b)=>a-b);let bpm=60/diffs[Math.floor(diffs.length/2)];while(bpm<60)bpm*=2;while(bpm>180)bpm/=2;return Math.round(bpm);}
  async function decode(assetId){const media=Store.media.get(assetId);if(!media||!media.blob)throw new Error('Mídia de áudio ausente. Reimporte o arquivo.');const ctx=context();if(!ctx)throw new Error('Web Audio API não está disponível neste navegador.');const bytes=await media.blob.arrayBuffer();return ctx.decodeAudioData(bytes.slice(0));}
  async function detectBeats(){const selected=Store.getSelectedClips();const clip=selected.find(c=>c.type==='audio')||selected.find(c=>c.type==='video'&&(Store.project.assets[c.assetId]||{}).hasAudio)||Store.allClips().find(c=>c.type==='audio');
    if(!clip)return VS.toast&&VS.toast('Selecione um clipe de áudio para detectar as batidas.','warn');
    try{if(VS.toast)VS.toast('Analisando o espectro do áudio…','info');const buffer=await decode(clip.assetId),sensitivity=+(document.querySelector('[data-path="beatSensitivity"] .slider')||{}).value||50;
      const sourceBeats=detectOnsets(buffer,sensitivity).filter(t=>t>=clip.in&&t<=clip.out),timeline=sourceBeats.map(t=>sourceToTimeline(clip,t)).filter(t=>t>=clip.start&&t<=clip.start+clip.duration);
      if(timeline.length<2)throw new Error('Não encontrei batidas suficientes. Tente outro áudio ou aumente a sensibilidade.');const bpm=estimateBpm(timeline);Store.setBeatMarkers(clip.id,timeline,bpm);const readout=document.getElementById('bpm-readout');if(readout)readout.textContent=bpm?bpm+' BPM':'—';
      if(VS.toast)VS.toast(timeline.length+' batidas detectadas'+(bpm?' · '+bpm+' BPM':'')+'.','success',3000);return timeline;
    }catch(error){if(VS.toast)VS.toast(error.message||'Não foi possível analisar este áudio.','error',4500);return[];}}
  function syncCuts(){const beats=Store.project.markers.filter(m=>m.kind==='beat').map(m=>m.time);if(!beats.length){if(VS.toast)VS.toast('Detecte as batidas antes de sincronizar os cortes.','warn');return 0;}
    const selected=Store.getSelectedClips(),selectedVideo=selected.filter(c=>c.type==='video'),allVideo=Store.allClips().filter(c=>c.type==='video'),selectedAudio=selected.filter(c=>c.type==='audio');const targets=selectedVideo.length?selectedVideo:allVideo.length?allVideo:selectedAudio;const unique=new Map();targets.forEach(c=>unique.set(c.link||c.id,c));let count=0;
    Store.transaction('Cortes nas batidas',()=>{for(const clip of unique.values()){const points=beats.filter(t=>t>clip.start+Store.frame()&&t<clip.start+clip.duration-Store.frame()).sort((a,b)=>b-a);for(const time of points){if(Store.splitClip(clip.id,time).length)count++;}}});
    if(VS.toast)VS.toast(count?count+' cortes sincronizados com as batidas.':'Não havia batidas dentro dos clipes selecionados.',count?'success':'info',3000);return count;}
  VS.AudioEngine={context,attach,configure,forget,detectBeats,syncCuts,decode,detectOnsets,captureDestination};
})(typeof window!=='undefined'?window:globalThis);
