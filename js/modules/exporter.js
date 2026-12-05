/*!
 * Velocity Studio Pro — render offline com WebCodecs e mux MP4 próprio.
 * MediaRecorder WebM é usado quando o navegador não oferece WebCodecs.
 */
(function (root) {
  'use strict';
  const VS = root.VS, Store = VS.Store;
  const $ = (selector) => document.querySelector(selector);
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const waitFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const u32 = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n >>> 0); return b; };
  const u16 = (n) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, n); return b; };
  const str = (s) => new TextEncoder().encode(s);
  const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
  const box = (type, ...payload) => { const body = join(...payload); return join(u32(body.length + 8), str(type), body); };
  const full = (version, flags) => new Uint8Array([version, (flags >>> 16) & 255, (flags >>> 8) & 255, flags & 255]);
  let cancelled = false, running = false;

  function setProgress(done, total, start, label) {
    const ratio = total ? clamp(done / total, 0, 1) : 0;
    $('#export-progress').hidden = false; $('#export-overlay').hidden = false; $('#export-form').classList.add('locked');
    $('#export-bar').style.width = (ratio * 100) + '%'; $('#export-pct').textContent = Math.round(ratio * 100) + '%';
    const elapsed = (performance.now() - start) / 1000, remaining = done ? elapsed * (total - done) / done : 0;
    $('#export-eta').textContent = label || ('~' + Math.ceil(remaining) + ' s restantes');
    $('#export-speed').textContent = done ? (done / Math.max(elapsed, .01)).toFixed(1) + ' fps' : 'Preparando';
    $('#export-frame-label').textContent = 'Quadro ' + done + ' / ' + total;
  }
  function setBusy(on) {
    running = on; $('#exp-start').disabled = on; $('#exp-start').hidden = on;
    $('#exp-cancel-job').hidden = !on; $('#exp-cancel-job').disabled = false; $('#exp-cancel-job').textContent = 'Cancelar renderização'; $('#exp-cancel').hidden = on;
    if (!on) $('#export-form').classList.remove('locked');
  }
  function download(blob, ext) {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = (Store.project.meta.name || 'velocity-studio').replace(/[^\w\- ]+/g, '').trim() + '.' + ext;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function dtsRuns(samples, durationOf) {
    const runs = [];
    for (const sample of samples) { const d = durationOf(sample); const last = runs[runs.length - 1]; if (last && last.delta === d) last.count++; else runs.push({ count: 1, delta: d }); }
    return runs;
  }
  function descriptor(tag, bytes) {
    let n = bytes.length, head = [tag]; const groups = [n & 127];
    while ((n >>= 7) > 0) groups.unshift((n & 127) | 128);
    return join(new Uint8Array(head), new Uint8Array(groups), bytes);
  }
  function matrix() { return join(u32(0x00010000),u32(0),u32(0),u32(0),u32(0x00010000),u32(0),u32(0),u32(0),u32(0x40000000)); }
  function MP4Muxer(width, height, fps, avcC, asc, video, audio) {
    this.width = width; this.height = height; this.fps = fps; this.avcC = avcC; this.asc = asc; this.video = video; this.audio = audio;
  }
  MP4Muxer.prototype.build = function () {
    const v = this.video, a = this.audio, mediaParts = [], offsetsV = [], offsetsA = [];
    let offset = 0;
    for (const sample of v) { const bytes = sample.bytes; offsetsV.push(offset); mediaParts.push(bytes); offset += bytes.length; }
    for (const sample of a) { offsetsA.push(offset); mediaParts.push(sample.bytes); offset += sample.bytes.length; }
    const payload = join(...mediaParts), ftyp = box('ftyp', str('isom'), u32(0x200), str('isomiso2avc1mp41'));
    if(payload.length + 16 > 0xffffffff)throw new Error('O MP4 ultrapassa o limite de 4 GB desta sessão. Exporte em 1080p ou divida o projeto.');
    const largeSize=new Uint8Array(8);new DataView(largeSize.buffer).setBigUint64(0,BigInt(payload.length+16));
    const mdat = join(u32(1),str('mdat'),largeSize,payload);
    const base = ftyp.length + 16;
    const mvhd = (duration) => box('mvhd', full(0, 0), u32(0), u32(0), u32(1000), u32(Math.round(duration * 1000)), u32(0x00010000), u16(0x0100), u16(0), new Uint8Array(8), matrix(), new Uint8Array(24), u32(a.length ? 3 : 2));
    const videoTrack = (samples, offsets, duration) => this.track(1, 'vide', this.fps, samples.length, duration, this.width, this.height, box('avcC', this.avcC), offsets.map(x => x + base), true);
    const audioTrack = this.asc && a.length ? this.track(2, 'soun', 48000, a.reduce((n, s) => n + s.duration, 0), a.reduce((n, s) => n + s.duration, 0), 0, 0, box('esds', this.esds(this.asc)), offsetsA.map(x => x + base), false, a) : null;
    const movieDuration = v.length / this.fps;
    const moov = box('moov', mvhd(movieDuration), videoTrack(v, offsetsV, v.length), ...(audioTrack ? [audioTrack] : []));
    return new Blob([ftyp, mdat, moov], { type: 'video/mp4' });
  };
  MP4Muxer.prototype.esds = function (asc) {
    const decoder = descriptor(4, join(new Uint8Array([0x40, 0x15, 0, 0, 0]), u32(192000), u32(128000), descriptor(5, asc)));
    return join(full(0, 0), descriptor(3, join(u16(1), new Uint8Array([0]), decoder, descriptor(6, new Uint8Array([2])))));
  };
  MP4Muxer.prototype.track = function (id, handler, timescale, mediaDuration, movieDuration, width, height, codecBox, offsets, isVideo, audioSamples) {
    const tkhd = box('tkhd', full(0, 7), u32(0), u32(0), u32(id), u32(0), u32(Math.round(movieDuration / timescale * 1000)), new Uint8Array(8), u16(0), u16(0), u16(isVideo ? 0 : 0x0100), u16(0), matrix(), u32(width << 16), u32(height << 16));
    const mdhd = box('mdhd', full(0, 0), u32(0), u32(0), u32(timescale), u32(mediaDuration), u16(0x55c4), u16(0));
    const hdlr = box('hdlr', full(0, 0), u32(0), str(handler), new Uint8Array(12), str(isVideo ? 'Velocity Video\0' : 'Velocity Audio\0'));
    const vmhd = box('vmhd', full(0, 1), u16(0), u16(0), u16(0), u16(0)), smhd = box('smhd', full(0, 0), u16(0), u16(0));
    const dref = box('dref', full(0, 0), u32(1), box('url ', full(0, 1))), dinf = box('dinf', dref);
    let entry;
    if (isVideo) entry = box('avc1', new Uint8Array(6), u16(1), new Uint8Array(16), u16(width), u16(height), u32(0x00480000), u32(0x00480000), u32(0), u16(1), new Uint8Array([0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]), u16(0x0018), u16(0xffff), codecBox);
    else entry = box('mp4a', new Uint8Array(6), u16(1), new Uint8Array(8), u16(2), u16(16), u16(0), u16(0), u32(48000 << 16), codecBox);
    const stsd = box('stsd', full(0, 0), u32(1), entry);
    const samples = isVideo ? this.video : (audioSamples || []);
    const sampleSizes = samples.map(s => s.bytes.length);
    const durations = isVideo ? samples.map(() => 1) : samples.map(s => s.duration);
    const runs = []; for (const d of durations) { const last = runs[runs.length - 1]; if (last && last.delta === d) last.count++; else runs.push({ count: 1, delta: d }); }
    const stts = box('stts', full(0, 0), u32(runs.length), ...runs.map(r => join(u32(r.count), u32(r.delta))));
    const stsc = box('stsc', full(0, 0), u32(samples.length ? 1 : 0), ...(samples.length ? [u32(1), u32(1), u32(1)] : []));
    const stsz = box('stsz', full(0, 0), u32(0), u32(sampleSizes.length), ...sampleSizes.map(u32));
    const co64 = box('co64', full(0, 0), u32(offsets.length), ...offsets.map(x=>{const b=new Uint8Array(8);new DataView(b.buffer).setBigUint64(0,BigInt(x));return b;}));
    const stss = isVideo ? box('stss', full(0, 0), u32(samples.filter(s => s.key).length), ...samples.map((s, i) => s.key ? u32(i + 1) : null).filter(Boolean)) : null;
    const stbl = box('stbl', stsd, stts, stsc, stsz, co64, ...(stss ? [stss] : []));
    const minf = box('minf', isVideo ? vmhd : smhd, dinf, stbl);
    const mdia = box('mdia', mdhd, hdlr, minf);
    return box('trak', tkhd, mdia);
  };
  function copyChunk(chunk) { const bytes = new Uint8Array(chunk.byteLength); chunk.copyTo(bytes); return bytes; }
  function videoConfig(options, size) {
    const macroblocksPerFrame = Math.ceil(size.width / 16) * Math.ceil(size.height / 16);
    const codec = macroblocksPerFrame * options.fps > 983040 ? 'avc1.64003E' : 'avc1.640033';
    return { codec, width: size.width, height: size.height, bitrate: Math.round(options.bitrate * 1000000), framerate: options.fps, latencyMode: 'realtime', avc: { format: 'avc' } };
  }
  function makeAudioData(buffer) {
    const sampleRate = 48000, frameCount = Math.ceil(Store.duration * sampleRate), channels = [new Float32Array(frameCount), new Float32Array(frameCount)];
    const tracks = Store.project.tracks, solo = tracks.some(t => t.solo), audibles = Store.allClips().filter(c => (c.type === 'audio' || c.type === 'video') && c.assetId && !(c.type === 'video' && !Store.project.assets[c.assetId]?.hasAudio));
    const decoded = new Map();
    for (const clip of audibles) { const asset = Store.project.assets[clip.assetId]; const media = Store.media.get(clip.assetId); const track = tracks.find(t => t.id === clip.trackId); if (!media || !media.blob || track?.muted || (solo && !track?.solo) || clip.audio.muted) continue; if (asset?.kind === 'video' || asset?.kind === 'audio') decoded.set(clip.id, null); }
    return { sampleRate, frameCount, channels, audibles, decoded };
  }
  async function processAudioBuffer(buffer, clip) {
    const audio=clip.audio||{},eq=audio.eq||{},compressor=audio.compressor||{};
    if(!(+eq.low||+eq.mid||+eq.high||compressor.on))return buffer;
    const Offline=root.OfflineAudioContext||root.webkitOfflineAudioContext;if(!Offline)return buffer;
    try{
      const ctx=new Offline(buffer.numberOfChannels,buffer.length,buffer.sampleRate),source=ctx.createBufferSource(),low=ctx.createBiquadFilter(),mid=ctx.createBiquadFilter(),high=ctx.createBiquadFilter(),comp=ctx.createDynamicsCompressor();
      source.buffer=buffer;low.type='lowshelf';low.frequency.value=200;low.gain.value=+eq.low||0;mid.type='peaking';mid.frequency.value=1000;mid.Q.value=.8;mid.gain.value=+eq.mid||0;high.type='highshelf';high.frequency.value=5000;high.gain.value=+eq.high||0;
      source.connect(low);low.connect(mid);mid.connect(high);
      if(compressor.on){comp.threshold.value=clamp(+compressor.threshold||-24,-100,0);comp.ratio.value=clamp(+compressor.ratio||4,1,20);high.connect(comp);comp.connect(ctx.destination);}else high.connect(ctx.destination);
      source.start();return await ctx.startRendering();
    }catch(error){return buffer;}
  }
  async function mixAudio(mix) {
    const context = VS.AudioEngine && VS.AudioEngine.context(); if (!context) return null;
    for (const clip of mix.audibles) {
      if (!mix.decoded.has(clip.id)) continue;
      if (!mix.decoded.get(clip.id)) mix.decoded.set(clip.id, await processAudioBuffer(await VS.AudioEngine.decode(clip.assetId),clip));
    }
    const { sampleRate, frameCount, channels } = mix;
    for (const clip of mix.audibles) {
      const source = mix.decoded.get(clip.id); if (!source) continue;
      const track = Store.project.tracks.find(t => t.id === clip.trackId); if (track?.muted || (Store.project.tracks.some(t => t.solo) && !track?.solo) || clip.audio.muted) continue;
      const left = source.getChannelData(0), right = source.numberOfChannels > 1 ? source.getChannelData(1) : left;
      const from = Math.max(0, Math.ceil(clip.start * sampleRate)), to = Math.min(frameCount, Math.ceil((clip.start + clip.duration) * sampleRate));
      for (let i = from; i < to; i++) {
        const local = i / sampleRate - clip.start; let gain = Store.getAnimated(clip, 'audio.volume', local) / 100;
        if (clip.audio.fadeIn > 0) gain *= clamp(local / clip.audio.fadeIn, 0, 1);
        if (clip.audio.fadeOut > 0) gain *= clamp((clip.duration - local) / clip.audio.fadeOut, 0, 1);
        const sourceTime = VS.clipMath.sourceTimeAt(clip, local), pos = clamp(sourceTime * source.sampleRate, 0, source.length - 1), a = Math.floor(pos), b = Math.min(source.length - 1, a + 1), f = pos - a;
        const l = left[a] * (1 - f) + left[b] * f, r = right[a] * (1 - f) + right[b] * f;
        channels[0][i] += l * gain; channels[1][i] += r * gain;
        if((i-from)%48000===47999)await new Promise(resolve=>setTimeout(resolve,0));
      }
    }
    for (let c = 0; c < channels.length; c++) for (let i = 0; i < frameCount; i++) channels[c][i] = clamp(channels[c][i], -1, 1);
    return mix;
  }
  async function encodeAudio(mix, bitrate) {
    if (!mix || !mix.frameCount) return { chunks: [], asc: null };
    const chunks = []; let asc = null, failed = null;
    const encoder = new AudioEncoder({ output(chunk, metadata) { if (metadata.decoderConfig?.description) asc = new Uint8Array(metadata.decoderConfig.description); chunks.push({ bytes: copyChunk(chunk), duration: Math.max(1, Math.round((chunk.duration || 1024 / mix.sampleRate * 1e6) * mix.sampleRate / 1e6)), timestamp: chunk.timestamp }); }, error(error) { failed = error; } });
    encoder.configure({ codec: 'mp4a.40.2', sampleRate: mix.sampleRate, numberOfChannels: 2, bitrate: Math.round(bitrate) });
    const block = 1024;
    try {
      for (let at = 0; at < mix.frameCount && !cancelled; at += block) {
        const count = Math.min(block, mix.frameCount - at), data = new Float32Array(count * 2);
        data.set(mix.channels[0].subarray(at, at + count), 0); data.set(mix.channels[1].subarray(at, at + count), count);
        const frame = new AudioData({ format: 'f32-planar', sampleRate: mix.sampleRate, numberOfFrames: count, numberOfChannels: 2, timestamp: Math.round(at / mix.sampleRate * 1e6), data });
        encoder.encode(frame); frame.close(); if (encoder.encodeQueueSize > 8) await new Promise(resolve => encoder.addEventListener('dequeue', resolve, { once: true }));
      }
      if (cancelled) throw new Error('Exportação cancelada.');
      await encoder.flush();
    } finally { if(encoder.state!=='closed')encoder.close(); }
    if (failed) throw failed;
    return { chunks, asc };
  }
  async function renderWebCodecs(options, size) {
    const { width, height } = size, fps = options.fps, total = Math.ceil(Store.duration * fps), start = performance.now(), video = [];
    let avcC = null, failed = null;
    const config = videoConfig(options, size);
    const supported = await VideoEncoder.isConfigSupported(config); if (!supported.supported) throw new Error('Este aparelho não oferece o perfil H.264 necessário para exportar MP4.');
    const encoder = new VideoEncoder({ output(chunk, metadata) { if (metadata.decoderConfig?.description) avcC = new Uint8Array(metadata.decoderConfig.description); video.push({ bytes: copyChunk(chunk), key: chunk.type === 'key', timestamp: chunk.timestamp }); }, error(error) { failed = error; } });
    encoder.configure(config);
    const blendCanvas=options.frameBlend?document.createElement('canvas'):null,blendCtx=blendCanvas&&blendCanvas.getContext('2d'),previous=options.frameBlend?document.createElement('canvas'):null,previousCtx=previous&&previous.getContext('2d');
    if(blendCanvas){blendCanvas.width=previous.width=width;blendCanvas.height=previous.height=height;}
    try {
      for (let i = 0; i < total && !cancelled; i++) {
        const time = Math.min(i / fps, Math.max(0, Store.duration - 1 / fps));
        const canvas = await VS.Preview.renderAt(time);let source=canvas;
        if(blendCanvas){blendCtx.clearRect(0,0,width,height);if(i){blendCtx.globalAlpha=1;blendCtx.drawImage(previous,0,0);blendCtx.globalAlpha=0.5;blendCtx.drawImage(canvas,0,0);}else{blendCtx.globalAlpha=1;blendCtx.drawImage(canvas,0,0);}blendCtx.globalAlpha=1;previousCtx.clearRect(0,0,width,height);previousCtx.drawImage(canvas,0,0);source=blendCanvas;}
        const frame = new VideoFrame(source, { timestamp: Math.round(i / fps * 1e6), duration: Math.round(1e6 / fps) });
        encoder.encode(frame, { keyFrame: i === 0 || i % Math.max(1, fps * 2) === 0 }); frame.close();
        if (encoder.encodeQueueSize > 6) await new Promise(resolve => encoder.addEventListener('dequeue', resolve, { once: true }));
        setProgress(i + 1, total, start, 'Renderizando MP4');
      }
      if (cancelled) throw new Error('Exportação cancelada.');
      await encoder.flush();
    } finally { if(encoder.state!=='closed')encoder.close(); }
    if (failed) throw failed;
    if (!avcC || !video.length) throw new Error('O navegador não forneceu os dados de configuração H.264.');
    let audio = { chunks: [], asc: null };
    if (options.audio) { setProgress(total,total,start,'Preparando áudio'); const mixed = await mixAudio(makeAudioData()); audio = await encodeAudio(mixed, Math.min(320000, Math.max(96000,options.bitrate*8000))); }
    const a = audio.chunks.map(s => ({ ...s, duration: s.duration }));
    return new MP4Muxer(width, height, fps, avcC, audio.asc, video, a).build();
  }
  async function renderRecorder(options, size) {
    const canvas = VS.Preview.canvas, captureCanvas=options.frameBlend?document.createElement('canvas'):canvas;
    if(options.frameBlend){captureCanvas.width=canvas.width;captureCanvas.height=canvas.height;}
    const stream=captureCanvas.captureStream(0),videoTrack=stream.getVideoTracks()[0],manualCapture=!!videoTrack.requestFrame;
    if(!manualCapture){stream.getTracks().forEach(track=>track.stop());}
    const activeStream=manualCapture?stream:captureCanvas.captureStream(options.fps),activeTrack=activeStream.getVideoTracks()[0];
    const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type));
    if (!mime) throw new Error('Este navegador não oferece MediaRecorder com WebM.');
    let audioSource = null;
    if(options.audio){const mixed=await mixAudio(makeAudioData());if(mixed){const ctx=VS.AudioEngine.context(),dest=VS.AudioEngine.captureDestination(),buffer=ctx.createBuffer(2,mixed.frameCount,mixed.sampleRate);buffer.copyToChannel(mixed.channels[0],0);buffer.copyToChannel(mixed.channels[1],1);audioSource=ctx.createBufferSource();audioSource.buffer=buffer;audioSource.connect(dest);dest.stream.getAudioTracks().forEach(track=>activeStream.addTrack(track));}}
    const recorder = new MediaRecorder(activeStream, { mimeType: mime, videoBitsPerSecond: options.bitrate * 1000000, audioBitsPerSecond: 192000 });
    const parts = []; recorder.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    const stopped = new Promise((resolve, reject) => { recorder.onstop = resolve; recorder.onerror = () => reject(recorder.error || new Error('Falha no MediaRecorder.')); });
    const total = Math.ceil(Store.duration * options.fps), start = performance.now(),previous=options.frameBlend?document.createElement('canvas'):null,blendCtx=options.frameBlend?captureCanvas.getContext('2d'):null,previousCtx=previous&&previous.getContext('2d');
    if(previous){previous.width=captureCanvas.width;previous.height=captureCanvas.height;}
    recorder.start(1000);if(audioSource)audioSource.start();
    try {
      for (let i = 0; i < total && !cancelled; i++) {
        const frame=await VS.Preview.renderAt(Math.min(i / options.fps, Store.duration));
        if(options.frameBlend){blendCtx.clearRect(0,0,captureCanvas.width,captureCanvas.height);if(i){blendCtx.drawImage(previous,0,0);blendCtx.globalAlpha=.5;blendCtx.drawImage(frame,0,0);blendCtx.globalAlpha=1;}else blendCtx.drawImage(frame,0,0);previousCtx.clearRect(0,0,previous.width,previous.height);previousCtx.drawImage(frame,0,0);}
        if(manualCapture)activeTrack.requestFrame();
        const deadline=start+(i+1)*1000/options.fps,delay=deadline-performance.now();if(delay>0)await new Promise(resolve=>setTimeout(resolve,delay));
        setProgress(i + 1, total, start, 'Renderizando WebM');
      }
    } finally {
      if(recorder.state!=='inactive')recorder.stop();activeStream.getTracks().forEach(track=>track.stop());
      try{await stopped;}finally{if(audioSource)audioSource.stop();}
    }
    if (cancelled) throw new Error('Exportação cancelada.');
    return new Blob(parts, { type: mime });
  }
  async function start() {
    if (running || !Store.duration) return;
    cancelled = false; setBusy(true); $('#export-progress').hidden = false; $('#export-bar').style.width = '0%';
    const oldPlayhead = Store.ui.playhead, wasPlaying = Store.ui.playing, canvas = VS.Preview.canvas, oldWidth = canvas.width, oldHeight = canvas.height;
    Store.setPlaying(false);
    const options = { ...Store.project.export }, size = Store.getFrameSize(options.resolution);
    let audioReady=Promise.resolve();
    if(options.audio&&VS.AudioEngine){const ctx=VS.AudioEngine.context();if(ctx&&ctx.state==='suspended')audioReady=ctx.resume().catch(()=>{});}
    try {
      canvas.width = size.width; canvas.height = size.height; await audioReady; await waitFrame();
      let blob, ext = 'mp4';
      let mp4Supported = false;
      if(options.format==='mp4'&&typeof VideoEncoder==='function'&&(!options.audio||typeof AudioEncoder==='function')){
        const v=await VideoEncoder.isConfigSupported(videoConfig(options,size));
        const a=!options.audio||((await AudioEncoder.isConfigSupported({codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,bitrate:192000})).supported);
        mp4Supported=!!v.supported&&a;
      }
      if(mp4Supported)blob=await renderWebCodecs(options,size);
      else{blob=await renderRecorder(options,size);ext='webm';if(options.format==='mp4'&&VS.toast)VS.toast('H.264/AAC não está disponível nesta resolução. O arquivo foi exportado em WebM.','info',5000);}
      if (!cancelled) { download(blob, ext); if (VS.toast) VS.toast('Vídeo exportado em ' + ext.toUpperCase() + '.', 'success', 3500); }
    } catch (error) { if (VS.toast) VS.toast(error.message || 'Não foi possível exportar o vídeo.', cancelled ? 'info' : 'error', 5000); }
    finally { cancelled = false; canvas.width = oldWidth; canvas.height = oldHeight; Store.setPlayhead(oldPlayhead); Store.setPlaying(wasPlaying); setBusy(false); $('#export-overlay').hidden = true; }
  }
  function cancel() { if (running) { cancelled = true; $('#exp-cancel-job').disabled = true; $('#exp-cancel-job').textContent = 'Cancelando…'; } }
  $('#exp-cancel-job').addEventListener('click', cancel);
  Store.on('playhead', (t) => { if (!running) { const c = $('#export-preview-canvas'), src = VS.Preview.canvas; if (c && src) { c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0); } } });
  VS.Exporter = { start, cancel, get running() { return running; } };
})(window);
