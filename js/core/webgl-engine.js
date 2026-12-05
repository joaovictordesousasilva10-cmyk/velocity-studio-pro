/*!
 * Velocity Studio Pro — pipeline WebGL2 de composição e pós-processamento.
 * Usa framebuffer ping-pong e aceita imagens Canvas 2D como camadas de origem.
 */
(function (root) {
  'use strict';
  const VS = (root.VS = root.VS || {});
  const canvas = document.getElementById('gl-canvas');
  let gl = null, program = null, buffer = null, locations = null, blackTexture = null, identityLut = null;
  let main = [], fx = [], transitionTarget = null, accumulator = 0, width = 0, height = 0;
  const lutCache = new Map();
  const PARAMS = ['amount', 'radius', 'size', 'speed', 'angle', 'threshold', 'frequency', 'decay', 'strength', 'scale', 'samples', 'centerX', 'centerY', 'x', 'y', 'softness', 'value', 'exposure', 'contrast', 'saturation', 'vibrance', 'temperature', 'tint', 'lift', 'gamma', 'gain', 'scanlines', 'noise', 'segments', 'focus', 'width', 'mirror', 'duty', 'duration', 'offset', 'highlights', 'shadows', 'whites', 'blacks', 'roundness', 'intensity', 'stops', 'axis', 'fade'];
  const EFFECTS = [
    'motion-blur', 'shake-impact', 'shake-handheld', 'shake-earthquake', 'motion-tile', 'zoom-punch', 'flash-strobe',
    'rgb-split', 'rgb-radial', 'echo-ghost', 'deep-glow', 'edge-glow', 'god-rays', 'lens-flare', 'halation', 'fisheye',
    'wave-warp', 'swirl', 'glitch', 'pixelate', 'mirror', 'kaleidoscope', 'gaussian-blur', 'radial-blur', 'zoom-blur',
    'directional-blur', 'tilt-shift', 'sharpen', 'chromakey', 'vhs', 'light-leak', 'color-grade', 'vignette', 'grain',
    'flash', 'strobe', 'exposure', 'contrast', 'saturation', 'vibrance', 'temperature', 'tint', 'lift', 'gamma', 'gain',
  ];
  const BLENDS = ['normal', 'add', 'screen', 'multiply', 'overlay', 'soft-light', 'lighten', 'darken', 'difference'];
  const TRANSITIONS = (VS.Effects && VS.Effects.transitions) || [];
  const FX_MODE = new Map(EFFECTS.map((name, i) => [name, i + 1]));
  const TR_MODE = new Map(TRANSITIONS.map((name, i) => [name, 101 + i]));
  const VERTEX = `#version 300 es
    in vec2 a_position; in vec2 a_uv; out vec2 v_uv;
    void main(){ v_uv=a_uv; gl_Position=vec4(a_position,0.0,1.0); }`;
  const FRAGMENT = `#version 300 es
    precision highp float; precision highp sampler3D;
    in vec2 v_uv; out vec4 outColor;
    uniform sampler2D u_source; uniform sampler2D u_destination; uniform sampler3D u_lut;
    uniform int u_mode; uniform int u_blend; uniform int u_hasLut; uniform float u_mix;
    uniform float u_time; uniform float u_progress; uniform float u_params[44]; uniform vec2 u_resolution;
    float p(int i){return u_params[i];}
    float rand(vec2 c){return fract(sin(dot(c,vec2(12.9898,78.233)))*43758.5453);}
    vec4 src(vec2 uv){return texture(u_source,clamp(uv,vec2(0.001),vec2(0.999)));}
    vec3 grade(vec3 c){
      c=max(vec3(0.0),c*exp2(p(17)));
      c=(c-0.5)*(1.0+p(18))+0.5;
      float y=dot(c,vec3(0.2126,0.7152,0.0722));
      float sat=1.0+p(19)+p(20)*(1.0-max(c.r,max(c.g,c.b))+y);
      c=mix(vec3(y),c,max(0.0,sat));
      c.r+=p(21)*0.18+p(23)*0.2+p(25)*0.05; c.b-=p(21)*0.18-p(24)*0.2-p(25)*0.05;
      c.g+=p(22)*0.16;
      c=max(vec3(0.0),c+p(23)*0.1); c=pow(c,vec3(1.0/max(0.05,1.0+p(24)))); c=max(vec3(0.0),c*(1.0+p(25)));
      c+=p(35)*0.12; c+=p(36)*0.1; c*=1.0+p(37)*0.18; c-=p(38)*0.1;
      c=mix(c,vec3(0.5),clamp(p(43),0.0,1.0)*0.25);
      return clamp(c,0.0,1.0);
    }
    vec3 blendColor(vec3 s,vec3 d){
      if(u_blend==1)return min(vec3(1.0),s+d);
      if(u_blend==2)return 1.0-(1.0-s)*(1.0-d);
      if(u_blend==3)return s*d;
      if(u_blend==4)return mix(2.0*s*d,1.0-2.0*(1.0-s)*(1.0-d),step(0.5,d));
      if(u_blend==5)return (1.0-2.0*s)*d*d+2.0*s*d;
      if(u_blend==6)return max(s,d); if(u_blend==7)return min(s,d); if(u_blend==8)return abs(d-s);
      return s;
    }
    vec4 transitionColor(float t){
      vec2 uv=v_uv; vec4 a=texture(u_destination,uv), b=texture(u_source,uv); float q=clamp(t,0.0,1.0);
      if(u_mode==101)return mix(a,b,q);
      if(u_mode==102)return q<0.5?mix(a,vec4(0.0,0.0,0.0,1.0),q*2.0):mix(vec4(0.0,0.0,0.0,1.0),b,(q-0.5)*2.0);
      if(u_mode==103)return q<0.5?mix(a,vec4(1.0),q*2.0):mix(vec4(1.0),b,(q-0.5)*2.0);
      if(u_mode>=104&&u_mode<=107){float axis=(u_mode==104||u_mode==105)?uv.x:uv.y;float dir=(u_mode==104||u_mode==106)?1.0:-1.0;float edge=q*1.25-0.125;return dir*(axis-edge)<0.0?b:a;}
      if(u_mode==108||u_mode==109){float z=1.0+(u_mode==108?1.0-q:q)*0.45;return q>0.96?b:mix(a,texture(u_source,clamp((uv-0.5)/z+0.5,0.0,1.0)),q);}
      if(u_mode==110){vec2 d=uv-0.5;float angle=(1.0-q)*6.28318;vec2 r=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*d+0.5;return mix(a,texture(u_source,clamp(r,0.0,1.0)),q);}
      if(u_mode==111){float n=rand(vec2(floor(uv.y*40.0),floor(q*12.0)));float cut=step(n,0.45+q*0.4);return mix(a,b,cut);}
      if(u_mode==112)return mix(a,b,clamp(q*2.0,0.0,1.0))+vec4(vec3(max(0.0,1.0-abs(q-0.5)*4.0)*0.3),0.0);
      if(u_mode==113){float l=dot(b.rgb,vec3(0.2126,0.7152,0.0722));float m=smoothstep(q-0.12,q+0.12,l);return mix(a,b,m);}
      if(u_mode==114){float cut=step(abs(uv.x-0.5),q*0.5);return mix(a,b,cut);}
      if(u_mode==115){float fold=uv.x-(1.0-q);return fold<0.0?b:mix(a,b,1.0-smoothstep(0.0,0.08,fold));}
      if(u_mode==116){float r=length(uv-0.5);return mix(a,b,1.0-smoothstep(q-0.015,q+0.015,r));}
      if(u_mode==117){float cut=step(uv.x,q);return mix(a,b,cut);}
      if(u_mode==118){vec2 oldUv=uv+vec2(q,0.0);vec2 newUv=uv-vec2(1.0-q,0.0);return mix(texture(u_destination,clamp(oldUv,0.0,1.0)),texture(u_source,clamp(newUv,0.0,1.0)),step(1.0-q,uv.x));}
      if(u_mode==119){vec2 oldUv=uv-vec2(q,0.0);vec2 newUv=uv+vec2(1.0-q,0.0);return mix(texture(u_destination,clamp(oldUv,0.0,1.0)),texture(u_source,clamp(newUv,0.0,1.0)),step(q,1.0-uv.x));}
      if(u_mode==120){float block=14.0+q*180.0;vec2 cell=floor(uv*block);return mix(a,b,step(rand(cell),q));}
      if(u_mode==121){float r=0.02*(1.0-q);vec4 s=src(uv+vec2(r,0.0));vec4 d=src(uv-vec2(r,0.0));return vec4(s.r,b.g,d.b,b.a);}
      float shake=sin(u_time*42.0)*0.018*(1.0-q);return q>0.85?b:mix(a,src(uv+vec2(shake,0.0)),q);
    }
    void main(){
      vec2 uv=v_uv; vec4 original=src(uv); vec4 c=original; float a=p(0); float t=u_time;
      if(u_mode==0){outColor=original;return;}
      if(u_mode==200){vec4 d=texture(u_destination,uv);float alpha=original.a*u_mix;vec3 color=blendColor(original.rgb,d.rgb);outColor=vec4(mix(d.rgb,color,alpha),alpha+d.a*(1.0-alpha));return;}
      if(u_mode>=101&&u_mode<=122){outColor=transitionColor(u_progress);return;}
      if(u_mode==32){c.rgb=grade(c.rgb);}
      else if(u_mode==37)c.rgb*=exp2(p(41)*a);
      else if(u_mode==38)c.rgb=clamp((c.rgb-0.5)*(1.0+p(16)*a)+0.5,0.0,1.0);
      else if(u_mode==39){float y=dot(c.rgb,vec3(0.2126,0.7152,0.0722));c.rgb=mix(vec3(y),c.rgb,max(0.0,1.0+p(16)*a));}
      else if(u_mode==40){float y=dot(c.rgb,vec3(0.2126,0.7152,0.0722));float sat=1.0+p(16)*a*(1.0-max(c.r,max(c.g,c.b))+y);c.rgb=mix(vec3(y),c.rgb,max(0.0,sat));}
      else if(u_mode==41){c.r+=p(16)*a*0.18;c.b-=p(16)*a*0.18;}
      else if(u_mode==42)c.g+=p(16)*a*0.16;
      else if(u_mode==43)c.rgb=max(vec3(0.0),c.rgb+p(16)*a*0.1);
      else if(u_mode==44)c.rgb=pow(max(c.rgb,vec3(0.0)),vec3(1.0/max(0.05,1.0+p(16)*a)));
      else if(u_mode==45)c.rgb=max(vec3(0.0),c.rgb*(1.0+p(16)*a));
      else if(u_mode==1){vec2 d=vec2(cos(p(4)),sin(p(4)))*p(1)*a;vec4 s=vec4(0.0);for(int i=0;i<8;i++)s+=src(uv+d*(float(i)/7.0-0.5));c=mix(c,s/8.0,clamp(a,0.0,1.0));}
      else if(u_mode==2||u_mode==3||u_mode==4){float decay=exp(-p(7)*mod(t,1.2));float f=max(1.0,p(6));float amp=p(1)*a*decay;vec2 d=vec2(sin(t*f*6.283)*amp,cos(t*f*5.2)*amp);c=src(uv+d);}
      else if(u_mode==5){vec2 z=(uv-0.5)/max(0.1,p(9))+0.5;z=abs(fract(z*0.5)*2.0-1.0);c=src(z);}
      else if(u_mode==6){float z=1.0+a*(sin(t*6.283*max(0.1,p(6)))*0.5+0.5);c=src((uv-0.5)/z+0.5);}
      else if(u_mode==7||u_mode==35||u_mode==36){float pulse=step(1.0-p(0),fract(t*max(0.1,p(6))));c.rgb=mix(c.rgb,vec3(1.0),pulse*a);}
      else if(u_mode==8||u_mode==9){vec2 d=(uv-0.5);float radial=u_mode==9?length(d):1.0;d=normalize(vec2(cos(p(4)),sin(p(4))))*p(1)*radial*a;vec4 r=src(uv+d),b=src(uv-d);c=vec4(r.r,c.g,b.b,c.a);}
      else if(u_mode==10){vec4 ghost=src(uv+vec2(p(1),0.0));c.rgb=mix(c.rgb,ghost.rgb,a*p(7));}
      else if(u_mode==11||u_mode==12||u_mode==13||u_mode==15){vec4 hi=src(uv+vec2(p(1),0.0))+src(uv-vec2(p(1),0.0))+src(uv+vec2(0.0,p(1)))+src(uv-vec2(0.0,p(1)));hi*=0.25;float l=max(max(hi.r,hi.g),hi.b);vec3 glow=max(vec3(0),hi.rgb-max(0.0,p(5)));if(u_mode==12)glow=abs(src(uv+vec2(0.002,0.0)).rgb-src(uv-vec2(0.002,0.0)).rgb)*3.0;if(u_mode==13)glow*=1.0-length(uv-vec2(p(11),p(12)));c.rgb+=glow*a;}
      else if(u_mode==14){float r=length(uv-vec2(p(11),p(12)));float f=smoothstep(p(2),0.0,r);c.rgb+=vec3(1.0,0.72,0.35)*f*a;}
      else if(u_mode==16){vec2 d=uv-0.5;float r=length(d);vec2 w=0.5+d*(1.0+a*p(8)*r*r);c=src(w);}
      else if(u_mode==17){uv.x+=sin(uv.y*p(6)+t*p(3))*p(1)*a;c=src(uv);}
      else if(u_mode==18){vec2 d=uv-0.5;float r=length(d);float ang=a*p(4)*max(0.0,1.0-r/p(1));uv=mat2(cos(ang),-sin(ang),sin(ang),cos(ang))*d+0.5;c=src(uv);}
      else if(u_mode==19){float row=floor(uv.y*24.0);float cut=step(0.68,rand(vec2(row,floor(t*p(6)))))*a*p(1);uv.x+=cut*(rand(vec2(row,t))-0.5);c=src(uv);}
      else if(u_mode==20){float n=max(8.0,p(2));c=src(floor(uv*n)/n);}
      else if(u_mode==21){uv.x=uv.x<p(42)?uv.x:1.0-uv.x;c=src(uv);}
      else if(u_mode==22){vec2 d=uv-0.5;float r=length(d),ang=atan(d.y,d.x);float n=max(2.0,p(28));ang=abs(mod(ang,6.28318/n)-3.14159/n);c=src(vec2(cos(ang),sin(ang))*r+0.5);}
      else if(u_mode==23||u_mode==26||u_mode==27){vec2 d=vec2(1.0)/u_resolution*p(1)*a;vec4 s=vec4(0.0);s+=src(uv+vec2(-d.x,-d.y));s+=src(uv+vec2(0.0,-d.y));s+=src(uv+vec2(d.x,-d.y));s+=src(uv+vec2(-d.x,0.0));s+=src(uv);s+=src(uv+vec2(d.x,0.0));s+=src(uv+vec2(-d.x,d.y));s+=src(uv+vec2(0.0,d.y));s+=src(uv+vec2(d.x,d.y));s/=9.0;if(u_mode==27)c=clamp(c+(c-s)*a*2.0,0.0,1.0);else if(u_mode==26){float focus=abs(uv.y-p(29));c=mix(c,s,smoothstep(p(30),p(30)+0.2,focus)*a);}else c=mix(c,s,a);}
      else if(u_mode==24||u_mode==25){vec2 d=uv-0.5;vec4 s=vec4(0.0);for(int i=0;i<8;i++){float q=float(i)/7.0;vec2 at=u_mode==24?uv-d*q*p(1)*a:uv+d*q*p(1)*a;s+=src(at);}c=mix(c,s/8.0,a);}
      else if(u_mode==28){vec2 d=vec2(1.0)/u_resolution*p(1);vec3 blur=src(uv+d).rgb+src(uv-d).rgb+src(uv+vec2(d.x,-d.y)).rgb+src(uv-vec2(d.x,-d.y)).rgb;c.rgb=clamp(c.rgb+(c.rgb-blur*0.25)*a,0.0,1.0);}
      else if(u_mode==29){float chroma=c.g-max(c.r,c.b);c.a*=1.0-smoothstep(p(5),p(5)+p(15),chroma)*a;}
      else if(u_mode==30){float line=0.82+0.18*sin(uv.y*u_resolution.y*3.14159);float n=(rand(vec2(floor(uv.y*230.0),floor(t*24.0)))-0.5)*p(27)*a;c.rgb*=mix(1.0,line,p(26));c.rgb+=n;c.r=src(uv+vec2(0.001*a,0.0)).r;}
      else if(u_mode==31){float leak=max(0.0,1.0-length((uv-vec2(p(11),p(12)))*vec2(1.0,1.4))/max(0.01,p(2)));c.rgb+=vec3(1.0,0.25,0.06)*leak*a;}
      else if(u_mode==33){float r=length((uv-0.5)*vec2(1.0,1.0));float v=smoothstep(p(2),p(2)+p(15),r);c.rgb*=1.0-v*a;}
      else if(u_mode==34){float n=(rand(uv*u_resolution+fract(t)*97.0)-0.5)*p(0)*a;c.rgb+=n;}
      if(u_hasLut==1)c.rgb=mix(c.rgb,texture(u_lut,clamp(c.rgb,0.0,1.0)).rgb,clamp(p(40),0.0,1.0));
      c=mix(original,c,clamp(u_mix,0.0,1.0));outColor=vec4(clamp(c.rgb,0.0,1.0),c.a);
    }`;

  function compile(type, source) {
    const shader = gl.createShader(type); gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { const error = gl.getShaderInfoLog(shader); gl.deleteShader(shader); throw new Error(error || 'Shader inválido'); }
    return shader;
  }
  function init() {
    if (!canvas) return false;
    try {
      gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true, premultipliedAlpha: false });
      if (!gl) return false;
      const p = gl.createProgram(); gl.attachShader(p, compile(gl.VERTEX_SHADER, VERTEX)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, FRAGMENT));
      gl.bindAttribLocation(p, 0, 'a_position'); gl.bindAttribLocation(p, 1, 'a_uv'); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'Não foi possível ligar os shaders');
      program = p; buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,0,0, 1,-1,1,0, -1,1,0,1, -1,1,0,1, 1,-1,1,0, 1,1,1,1]), gl.STATIC_DRAW);
      locations = {
        position: gl.getAttribLocation(program, 'a_position'), uv: gl.getAttribLocation(program, 'a_uv'),
        source: gl.getUniformLocation(program, 'u_source'), destination: gl.getUniformLocation(program, 'u_destination'),
        lut: gl.getUniformLocation(program, 'u_lut'), mode: gl.getUniformLocation(program, 'u_mode'),
        blend: gl.getUniformLocation(program, 'u_blend'), hasLut: gl.getUniformLocation(program, 'u_hasLut'),
        mix: gl.getUniformLocation(program, 'u_mix'), time: gl.getUniformLocation(program, 'u_time'),
        progress: gl.getUniformLocation(program, 'u_progress'), params: gl.getUniformLocation(program, 'u_params[0]'),
        resolution: gl.getUniformLocation(program, 'u_resolution'),
      };
      blackTexture = texture(); gl.bindTexture(gl.TEXTURE_2D, blackTexture); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
      identityLut = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D,identityLut); gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texImage3D(gl.TEXTURE_3D,0,gl.RGB8,1,1,1,0,gl.RGB,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255]));
      gl.useProgram(program); gl.enableVertexAttribArray(locations.position); gl.enableVertexAttribArray(locations.uv);
      gl.vertexAttribPointer(locations.position, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(locations.uv, 2, gl.FLOAT, false, 16, 8);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
      gl.disable(gl.BLEND); return true;
    } catch (error) { console.error('[VS] WebGL2:', error); gl = null; return false; }
  }
  function texture() {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t;
  }
  function target(w, h) {
    const tex = texture(), fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Framebuffer incompleto');
    return { tex, fbo };
  }
  function resize(w, h) {
    if (w === width && h === height) return;
    width = w; height = h; canvas.width = w; canvas.height = h;
    main = [target(w,h), target(w,h)]; fx = [target(w,h), target(w,h)]; transitionTarget = target(w,h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function usePass(mode, source, destination, options = {}) {
    gl.useProgram(program); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.vertexAttribPointer(locations.position, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(locations.uv, 2, gl.FLOAT, false, 16, 8);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, source || null); gl.uniform1i(locations.source, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, destination || blackTexture); gl.uniform1i(locations.destination, 1);
    gl.uniform1i(locations.mode, mode); gl.uniform1i(locations.blend, options.blend || 0);
    gl.uniform1f(locations.mix, options.mix == null ? 1 : options.mix); gl.uniform1f(locations.time, options.time || 0);
    gl.uniform1f(locations.progress, options.progress || 0); gl.uniform2f(locations.resolution, width, height);
    const params = options.params || new Float32Array(PARAMS.length);
    if (options.lut) params[40] = (options.lut.intensity == null ? 100 : +options.lut.intensity) / 100;
    gl.uniform1fv(locations.params, params);
    const lut = options.lut ? getLutTexture(options.lut) : null;
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_3D, lut || identityLut); gl.uniform1i(locations.lut, 2); gl.uniform1i(locations.hasLut, lut ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
  function upload(source) {
    const t = texture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source); return t;
  }
  function parameterArray(type, params, color) {
    const data = new Float32Array(PARAMS.length), defaults = (VS.effectDefaults || {})[type] || {};
    PARAMS.forEach((key, i) => { const value = params && params[key] != null ? params[key] : defaults[key]; data[i] = Number.isFinite(+value) ? +value : 0; });
    if (color) {
      data[17] = (+color.exposure || 0) / 100; data[18] = (+color.contrast || 0) / 100;
      data[19] = (+color.saturation || 0) / 100; data[20] = (+color.vibrance || 0) / 100;
      data[21] = (+color.temperature || 0) / 100; data[22] = (+color.tint || 0) / 100;
      data[43] = (+color.fade || 0) / 100;
      data[23] = (color.wheels && color.wheels.lift && +color.wheels.lift.l || 0) / 100;
      data[24] = (color.wheels && color.wheels.gamma && +color.wheels.gamma.l || 0) / 100;
      data[25] = (color.wheels && color.wheels.gain && +color.wheels.gain.l || 0) / 100;
      data[35] = (+color.highlights || 0) / 100; data[36] = (+color.whites || 0) / 100;
      data[37] = (+color.shadows || 0) / 100; data[38] = (+color.blacks || 0) / 100;
    }
    return data;
  }
  function runEffects(sourceTex, effects, time, lut) {
    let current = sourceTex, targetIndex = 0;
    for (const effect of effects || []) {
      if (!effect || effect.enabled === false || !(effect.mix > 0)) continue;
      const mode = FX_MODE.get(effect.type); if (!mode) continue;
      const out = fx[targetIndex]; gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo); gl.viewport(0, 0, width, height);
      usePass(mode, current, null, { mix: effect.mix / 100, time, params: parameterArray(effect.type, effect.params, effect.color) });
      current = out.tex; targetIndex = 1 - targetIndex;
    }
    return current;
  }
  function blendIndex(value) { const i = BLENDS.indexOf(value || 'normal'); return i < 0 ? 0 : i; }
  function applyColorToAccumulator(color, effects, lut, time) {
    const outFx = fx[0]; gl.bindFramebuffer(gl.FRAMEBUFFER, outFx.fbo); gl.viewport(0, 0, width, height);
    usePass(FX_MODE.get('color-grade'), main[accumulator].tex, null, { mix: 1, time, params: parameterArray('color-grade', {}, color), lut });
    accumulator = writeAccumulator(outFx.tex);
    const post = (effects || []).filter((e) => e && e.enabled !== false);
    if (color && +color.vignette?.amount > 0) post.push({ type: 'vignette', mix: 100, params: { amount: +color.vignette.amount / 100, size: (+color.vignette.size || 50) / 100, softness: (+color.vignette.softness || 0) / 100 } });
    if (color && +color.grain?.amount > 0) post.push({ type: 'grain', mix: 100, params: { amount: +color.grain.amount / 100, size: (+color.grain.size || 30) / 100 } });
    let current = main[accumulator].tex, idx = 0;
    for (const effect of post) {
      const mode = FX_MODE.get(effect.type); if (!mode || !(effect.mix > 0)) continue;
      const out = fx[idx]; gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo); gl.viewport(0, 0, width, height);
      usePass(mode, current, null, { mix: effect.mix / 100, time, params: parameterArray(effect.type, effect.params, effect.color) });
      current = out.tex; idx = 1 - idx;
    }
    if (current !== main[accumulator].tex) accumulator = writeAccumulator(current);
  }
  function writeAccumulator(sourceTex) {
    const next = 1 - accumulator; gl.bindFramebuffer(gl.FRAMEBUFFER, main[next].fbo); gl.viewport(0, 0, width, height);
    if (sourceTex !== main[next].tex) usePass(0, sourceTex, null, { mix: 1 }); return next;
  }
  function snapshot() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, main[accumulator].fbo); gl.bindTexture(gl.TEXTURE_2D, transitionTarget.tex);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
  }
  function transition(type, progress, time) {
    const mode = TR_MODE.get(type) || TR_MODE.get('dissolve'); const next = 1 - accumulator;
    gl.bindFramebuffer(gl.FRAMEBUFFER, main[next].fbo); gl.viewport(0, 0, width, height);
    usePass(mode, main[accumulator].tex, transitionTarget.tex, { time, progress }); accumulator = next;
  }
  function present() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, width, height);
    usePass(0, main[accumulator].tex, null, { mix: 1 });
  }
  function beginFrame(w, h, background) {
    if (!gl && !init()) return false;
    resize(w, h); const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(background || '#000000');
    const rgb = m ? [parseInt(m[1], 16)/255, parseInt(m[2], 16)/255, parseInt(m[3], 16)/255] : [0,0,0];
    accumulator = 0; gl.bindFramebuffer(gl.FRAMEBUFFER, main[accumulator].fbo); gl.viewport(0, 0, width, height);
    gl.clearColor(rgb[0], rgb[1], rgb[2], 1); gl.clear(gl.COLOR_BUFFER_BIT); return true;
  }
  function drawLayer(sourceCanvas, options = {}) {
    const source = upload(sourceCanvas), effects=(options.effects||[]).slice(),color=options.color||{};
    if(['exposure','contrast','highlights','shadows','whites','blacks','saturation','vibrance','temperature','tint','fade'].some(k=>Math.abs(+color[k]||0)>0)||['lift','gamma','gain'].some(k=>Math.abs(+(color.wheels&&color.wheels[k]&&color.wheels[k].l)||0)>0))effects.push({type:'color-grade',mix:100,color});
    if(+color.vignette?.amount>0)effects.push({type:'vignette',mix:100,params:{amount:+color.vignette.amount/100,size:(+color.vignette.size||50)/100,softness:(+color.vignette.softness||0)/100}});
    if(+color.grain?.amount>0)effects.push({type:'grain',mix:100,params:{amount:+color.grain.amount/100,size:(+color.grain.size||30)/100}});
    if(+color.sharpen>0)effects.push({type:'sharpen',mix:100,params:{amount:+color.sharpen/100,radius:1}});
    let layerTex = runEffects(source, effects, options.time || 0);
    if (options.lut) {
      const targetIndex = layerTex === fx[0].tex ? 1 : 0, lutTarget = fx[targetIndex];
      gl.bindFramebuffer(gl.FRAMEBUFFER, lutTarget.fbo); gl.viewport(0,0,width,height);
      usePass(FX_MODE.get('color-grade'), layerTex, null, { mix: 1, params: new Float32Array(PARAMS.length), lut: options.lut, time: options.time });
      layerTex = lutTarget.tex;
    }
    const previous = accumulator;
    const next = 1 - accumulator; gl.bindFramebuffer(gl.FRAMEBUFFER, main[next].fbo); gl.viewport(0, 0, width, height);
    usePass(200, layerTex, main[previous].tex, { mix: (options.opacity == null ? 1 : options.opacity), blend: blendIndex(options.blend), time: options.time });
    accumulator = next;
    gl.deleteTexture(source);
  }
  function adjustment(options = {}) { applyColorToAccumulator(options.color || {}, options.effects || [], options.lut, options.time || 0); }
  function renderLayers(options) {
    if (!beginFrame(options.width, options.height, options.background)) return false;
    for (const layer of options.layers || []) {
      if (layer.type === 'adjustment') { adjustment(layer); continue; }
      let tr = null;
      if (layer.transition && layer.transition.progress < 1) { snapshot(); tr = layer.transition; }
      drawLayer(layer.canvas, { effects: layer.effects, opacity: layer.opacity, blend: layer.blend, time: layer.time, lut: layer.lut });
      if (tr) transition(tr.type, tr.progress, layer.time);
    }
    present(); return true;
  }
  function parseCube(text) {
    const values = []; let size = 0, domainMin = [0,0,0], domainMax = [1,1,1], title = '';
    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.replace(/#.*/, '').trim(); if (!line) continue;
      let m;
      if ((m = /^TITLE\s+"?([^"\r\n]+)"?$/i.exec(line))) { title = m[1].trim(); continue; }
      if ((m = /^LUT_3D_SIZE\s+(\d+)$/i.exec(line))) { size = +m[1]; continue; }
      if ((m = /^DOMAIN_MIN\s+([\d.+-]+)\s+([\d.+-]+)\s+([\d.+-]+)$/i.exec(line))) { domainMin = m.slice(1).map(Number); continue; }
      if ((m = /^DOMAIN_MAX\s+([\d.+-]+)\s+([\d.+-]+)\s+([\d.+-]+)$/i.exec(line))) { domainMax = m.slice(1).map(Number); continue; }
      if (/^(?:LUT_1D_SIZE|#)/i.test(line)) continue;
      const triplet = line.split(/\s+/).map(Number);
      if (triplet.length === 3 && triplet.every(Number.isFinite)) values.push(...triplet);
      else throw new Error('Linha inválida no arquivo .cube: ' + line.slice(0, 48));
    }
    if (!Number.isInteger(size) || size < 2 || size > 65 || values.length !== size * size * size * 3) throw new Error('O .cube precisa conter uma LUT_3D_SIZE de 2 a 65 e exatamente size³ cores.');
    return { title, size, values: new Float32Array(values), domainMin, domainMax };
  }
  function getLutTexture(lut) {
    if (!lut) return null; const id = typeof lut === 'string' ? lut : lut.id;
    let data = typeof lut === 'object' && lut.values ? lut : lutCache.get(id);
    if (!data) data = builtInLut(id);
    if (!data) return null;
    const cacheKey = id || data.title || 'lut-' + data.size;
    let entry = lutCache.get(cacheKey);
    if (entry && entry.size === data.size) return entry.texture;
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    const bytes = new Uint8Array(data.values.length); for (let i=0;i<bytes.length;i++) bytes[i]=Math.max(0,Math.min(255,Math.round(data.values[i]*255)));
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, data.size, data.size, data.size, 0, gl.RGB, gl.UNSIGNED_BYTE, bytes);
    if (entry) gl.deleteTexture(entry.texture); entry = { texture: tex, size: data.size }; lutCache.set(cacheKey, entry); return tex;
  }
  function builtInLut(id) {
    const presets = {
      'champions-night': [0.02,0.02,0.15,1.2,0.03], '4k-crisp-dark': [0.01,0.04,0.08,1.18,0.04],
      'teal-orange': [0.03,0.12,-0.04,1.18,0.15], 'portra-400': [0.1,0.05,-0.04,0.92,0.06],
      'fuji-velvia': [0.0,0.04,0.02,1.75,0.16], cyberpunk: [0.0,0.2,0.16,1.5,0.22],
      'moody-dark': [-0.12,0.04,0.12,0.82,-0.04], 'clean-vlog': [0.08,0.03,0.0,1.12,0.04],
      'vhs-90s': [0.0,0.09,0.08,1.12,-0.12], 'warm-sunset': [0.13,0.16,-0.08,1.25,0.2],
      'matrix-green': [-0.02,0.04,0.1,0.85,-0.15], 'bleach-bypass': [-0.01,0.06,0.0,0.48,0.12],
      'film-noir': [-0.08,0.0,0.0,0.0,0.22], 'matte-fade': [0.12,0.05,0.02,0.86,0.08],
      'pastel-dream': [0.16,0.12,0.0,0.78,-0.04], 'retro-70s': [0.1,0.18,-0.12,1.3,0.16],
      'arctic-blue': [0.06,-0.02,0.15,0.82,0.02], 'crimson-night': [-0.04,0.11,-0.05,1.25,0.14],
      'emerald-forest': [0.02,-0.08,0.04,1.24,0.05], 'cross-process': [0.01,0.12,0.04,1.45,0.18],
      'sepia-classic': [0.04,0.16,-0.08,0.65,0.12], 'magenta-dusk': [0.03,0.07,-0.06,1.28,0.12],
      'doc-cool': [0.0,0.02,0.08,0.92,0.06], 'day-for-night': [-0.22,-0.05,0.16,0.76,0.03],
    };
    const p = presets[id]; if (!p) return null; const size = 17, values = new Float32Array(size*size*size*3); let k=0;
    for(let b=0;b<size;b++)for(let g=0;g<size;g++)for(let r=0;r<size;r++){
      const rgb=[r/(size-1),g/(size-1),b/(size-1)]; const y=rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
      const sat=1+p[3], contrast=p[0], warmth=p[1], cool=p[2];
      let R=(y+(rgb[0]-y)*sat-0.5)*(1+contrast)+0.5+warmth+cool*.18;
      let G=(y+(rgb[1]-y)*sat-0.5)*(1+contrast)+0.5+cool*.1;
      let B=(y+(rgb[2]-y)*sat-0.5)*(1+contrast)+0.5+cool-warmth*.12;
      if(id==='film-noir'){R=G=B=y;} if(id==='matrix-green'){R*=.38;B*=.48;}
      values[k++]=Math.max(0,Math.min(1,R));values[k++]=Math.max(0,Math.min(1,G));values[k++]=Math.max(0,Math.min(1,B));
    }
    return { size, values };
  }
  function registerLut(id, lut) { if (!id || !lut || !lut.values) throw new TypeError('LUT inválida'); lutCache.set(id, lut); if (gl) getLutTexture(id); return lut; }
  const ready = init();
  VS.WebGLEngine = { available: ready, renderLayers, parseCube, registerLut, transitions: TRANSITIONS.slice(), effects: EFFECTS.slice(), destroy() { if (!gl) return; for (const t of main.concat(fx, transitionTarget ? [transitionTarget] : [])) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); } lutCache.forEach((l) => gl.deleteTexture(l.texture)); lutCache.clear(); } };
})(typeof window !== 'undefined' ? window : globalThis);
