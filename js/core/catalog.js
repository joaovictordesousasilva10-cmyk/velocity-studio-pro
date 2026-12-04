/*!
 * Velocity Studio Pro — js/core/catalog.js
 * ---------------------------------------------------------------------------
 * CATÁLOGO / CONTRATO DE DADOS.
 * Fonte única de verdade para tudo que aparece nas bibliotecas laterais:
 *   - Efeitos WebGL (22) + schema de parâmetros (usado pelo Inspetor e pelo state.js)
 *   - Transições WebGL (25)
 *   - Estilos de texto (26) + animações de texto
 *   - Color grading: schema manual + 27 presets + metadados de LUT
 *   - Velocity presets (8) como curvas normalizadas
 *   - Fontes (Google Fonts), easings, formatos de aspecto/resolução/fps/bitrate
 *
 * Os motores das próximas entregas (webgl-engine, text-engine, speed-keyframes)
 * IMPLEMENTAM os ids definidos aqui; os nomes das chaves de `params` são os mesmos
 * nomes lidos pelos shaders (uniforms) e pelo inspetor.
 *
 * Unidades de referência: tudo que é "px" (tamanho de texto, amplitude de shake,
 * blur, etc.) é expresso para um canvas de 1080px de lado menor e é escalado
 * proporcionalmente na renderização / exportação.
 */
(function (root) {
  'use strict';
  const VS = (root.VS = root.VS || {});

  /* ----------------------------- helpers de schema ----------------------------- */
  const P = (key, label, min, max, def, step = 1, unit = '') => ({ key, label, type: 'range', min, max, def, step, unit });
  const S = (key, label, options, def) => ({ key, label, type: 'select', options, def });
  const B = (key, label, def) => ({ key, label, type: 'bool', def });
  const C = (key, label, def) => ({ key, label, type: 'color', def });
  const O = (value, label) => ({ value, label });

  /* ================================ EFEITOS ================================== */
  const EDGE_OPTS = [O('mirror', 'Espelhar bordas'), O('repeat', 'Repetir'), O('clamp', 'Esticar'), O('black', 'Preto')];

  const effects = [
    /* ---- A: Impacto & Edits de Futebol ---- */
    { id: 'motionBlur', name: 'Motion Blur Direcional', category: 'impact', preview: 'motion',
      desc: 'Desfoque de movimento estilo RSMB. Modo "Movimento" usa a diferença entre quadros.',
      params: [P('amount', 'Intensidade', 0, 100, 35, 1, '%'), P('angle', 'Ângulo', -180, 180, 0, 1, '°'),
        P('samples', 'Qualidade (amostras)', 4, 64, 24, 1), S('mode', 'Modo', [O('directional', 'Direcional fixo'), O('velocity', 'Baseado em movimento')], 'directional'),
        S('edge', 'Bordas', EDGE_OPTS, 'mirror')] },
    { id: 'cameraShake', name: 'Camera Shake Pro', category: 'impact', preview: 'shake',
      desc: 'Impact Hit, Handheld (Simplex Noise) e Earthquake. Motion Tile embutido.',
      params: [S('mode', 'Modo', [O('impact', 'Impact Hit'), O('handheld', 'Handheld'), O('earthquake', 'Earthquake')], 'impact'),
        P('intensity', 'Intensidade', 0, 100, 100, 1, '%'), P('ampX', 'Amplitude X', 0, 300, 28, 1, 'px'), P('ampY', 'Amplitude Y', 0, 300, 28, 1, 'px'),
        P('rotation', 'Rotação', 0, 15, 1.5, 0.1, '°'), P('frequency', 'Frequência', 0.5, 40, 14, 0.5, 'Hz'),
        P('decay', 'Decaimento', 0, 20, 6, 0.1), P('hitTime', 'Instante da batida', 0, 600, 0, 0.01, 's'),
        P('zoomPunch', 'Zoom punch', 0, 30, 4, 0.5, '%'), P('seed', 'Semente', 0, 100, 1, 1), B('motionTile', 'Motion Tile (sem borda preta)', true)] },
    { id: 'motionTile', name: 'Motion Tile', category: 'impact', preview: 'tile',
      desc: 'Espelha/repete os pixels da borda para zoom, rotação e shake nunca mostrarem faixa preta.',
      params: [S('mode', 'Modo', [O('mirror', 'Espelhar'), O('repeat', 'Repetir'), O('clamp', 'Esticar borda')], 'mirror'),
        P('scale', 'Escala', 50, 300, 100, 1, '%'), P('offsetX', 'Deslocar X', -100, 100, 0, 0.5, '%'), P('offsetY', 'Deslocar Y', -100, 100, 0, 0.5, '%'),
        P('rotation', 'Rotação', -180, 180, 0, 0.5, '°')] },
    { id: 'zoomPunch', name: 'Zoom Punch', category: 'impact', preview: 'zoom',
      desc: 'Pulso de escala com aberração cromática nas bordas e blur radial sincronizado.',
      params: [P('amount', 'Força do zoom', 0, 100, 30, 1, '%'), P('duration', 'Duração', 0.05, 2, 0.35, 0.01, 's'), P('hitTime', 'Instante da batida', 0, 600, 0, 0.01, 's'),
        S('easing', 'Curva', [O('out', 'Ease Out'), O('inOut', 'Ease In-Out'), O('elastic', 'Elástico')], 'out'),
        P('chroma', 'Aberração cromática', 0, 100, 40, 1, '%'), P('radialBlur', 'Blur radial', 0, 100, 35, 1, '%'),
        P('centerX', 'Centro X', 0, 100, 50, 0.5, '%'), P('centerY', 'Centro Y', 0, 100, 50, 0.5, '%')] },
    { id: 'flashStrobe', name: 'Flash / Strobe', category: 'impact', preview: 'flash',
      desc: 'Clarão com decaimento suave, estrobo ou flicker de exposição.',
      params: [S('mode', 'Modo', [O('flash', 'Flash'), O('strobe', 'Strobe'), O('flicker', 'Flicker')], 'flash'),
        C('color', 'Cor', '#ffffff'), P('intensity', 'Intensidade', 0, 100, 80, 1, '%'), P('decay', 'Decaimento', 0.5, 30, 8, 0.1),
        P('hitTime', 'Instante da batida', 0, 600, 0, 0.01, 's'), P('rate', 'Taxa (strobe/flicker)', 1, 30, 8, 0.5, 'Hz'),
        P('duty', 'Ciclo ativo', 5, 95, 30, 1, '%'), S('blend', 'Mistura', [O('add', 'Add'), O('screen', 'Screen')], 'add')] },
    { id: 'rgbSplit', name: 'RGB Split', category: 'impact', preview: 'rgb',
      desc: 'Aberração cromática direcional ou radial com distorção nas bordas da lente.',
      params: [S('mode', 'Modo', [O('directional', 'Direcional'), O('radial', 'Radial')], 'directional'),
        P('distance', 'Distância', 0, 100, 12, 0.5, 'px'), P('angle', 'Ângulo', -180, 180, 0, 1, '°'),
        P('distortion', 'Distorção de borda', 0, 100, 0, 1, '%'), P('falloff', 'Queda do centro', 0, 100, 50, 1, '%'), S('edge', 'Bordas', EDGE_OPTS, 'mirror')] },
    { id: 'echoTrail', name: 'Echo / Ghost Trail', category: 'impact', preview: 'echo',
      desc: 'Sobrepõe quadros anteriores com transparência e cor para drible e chute.',
      params: [P('echoes', 'Quantidade de ecos', 1, 12, 4, 1), P('delay', 'Atraso entre ecos', 0.01, 0.5, 0.06, 0.01, 's'),
        P('decay', 'Opacidade por eco', 10, 95, 60, 1, '%'), P('offsetX', 'Deslocar X', -100, 100, 0, 1, 'px'), P('offsetY', 'Deslocar Y', -100, 100, 0, 1, 'px'),
        C('tint', 'Cor do rastro', '#00e5ff'), P('tintAmount', 'Quantidade de cor', 0, 100, 35, 1, '%'),
        S('blend', 'Mistura', [O('screen', 'Screen'), O('add', 'Add'), O('lighten', 'Lighten')], 'screen')] },

    /* ---- B: Glow, Luz & Atmosfera ---- */
    { id: 'deepGlow', name: 'Deep Glow / Bloom', category: 'glow', preview: 'glow',
      desc: 'Extrai realces, blur gaussiano multi-escala e soma de volta (Add/Screen) com tintura.',
      params: [P('threshold', 'Limiar de realce', 0, 100, 70, 1, '%'), P('softKnee', 'Suavidade do limiar', 0, 100, 30, 1, '%'),
        P('intensity', 'Intensidade', 0, 300, 120, 1, '%'), P('radius', 'Raio', 1, 100, 40, 1, 'px'), P('passes', 'Escalas', 2, 6, 5, 1),
        C('color', 'Cor do glow', '#ffffff'), P('tint', 'Quantidade de cor', 0, 100, 0, 1, '%'),
        S('blend', 'Mistura', [O('add', 'Add'), O('screen', 'Screen')], 'add')] },
    { id: 'edgeGlow', name: 'Edge Glow / Neon', category: 'glow', preview: 'edge',
      desc: 'Detecta bordas com operador Sobel e ilumina o contorno com neon pulsante.',
      params: [P('threshold', 'Sensibilidade', 0, 100, 25, 1, '%'), P('thickness', 'Espessura', 1, 8, 2, 0.5, 'px'),
        C('color', 'Cor neon', '#00e5ff'), P('intensity', 'Intensidade', 0, 300, 150, 1, '%'), P('glowRadius', 'Raio do brilho', 0, 60, 12, 1, 'px'),
        P('pulse', 'Pulso', 0, 20, 0, 0.5, 'Hz'), P('pulseDepth', 'Profundidade do pulso', 0, 100, 50, 1, '%'), P('keepImage', 'Manter imagem', 0, 100, 70, 1, '%')] },
    { id: 'godRays', name: 'God Rays', category: 'glow', preview: 'rays',
      desc: 'Raios volumétricos saindo das áreas claras do vídeo.',
      params: [P('centerX', 'Centro X', 0, 100, 50, 0.5, '%'), P('centerY', 'Centro Y', -50, 150, 30, 0.5, '%'),
        P('threshold', 'Limiar', 0, 100, 60, 1, '%'), P('density', 'Densidade', 0, 100, 60, 1, '%'), P('decay', 'Alcance', 0, 100, 65, 1, '%'),
        P('exposure', 'Exposição', 0, 300, 100, 1, '%'), P('samples', 'Qualidade (amostras)', 16, 128, 64, 1), C('color', 'Cor', '#fff3d6')] },
    { id: 'lensFlare', name: 'Lens Flare Anamórfico', category: 'glow', preview: 'flare',
      desc: 'Reflexo horizontal estilo cinema reagindo às luzes fortes da cena.',
      params: [P('threshold', 'Limiar', 0, 100, 75, 1, '%'), P('intensity', 'Intensidade', 0, 300, 100, 1, '%'), P('streakLength', 'Comprimento do raio', 0, 100, 60, 1, '%'),
        P('streakWidth', 'Espessura do raio', 1, 20, 4, 0.5, 'px'), C('streakColor', 'Cor do raio', '#4fc3ff'), P('ghosts', 'Fantasmas de lente', 0, 8, 3, 1),
        P('angle', 'Ângulo', -90, 90, 0, 1, '°')] },
    { id: 'halation', name: 'Halation 35mm', category: 'glow', preview: 'halation',
      desc: 'Halo avermelhado de película ao redor de luzes intensas.',
      params: [P('threshold', 'Limiar', 0, 100, 70, 1, '%'), P('radius', 'Raio', 1, 100, 30, 1, 'px'), P('intensity', 'Intensidade', 0, 200, 80, 1, '%'),
        C('color', 'Cor do halo', '#ff5a2a'), P('warmth', 'Calor no halo', 0, 100, 60, 1, '%')] },

    /* ---- C: Distorção & Lentes ---- */
    { id: 'fisheye', name: 'Fisheye / Lente', category: 'distort', preview: 'fisheye',
      desc: 'Curvatura barrel/pincushion com controle de FOV.',
      params: [P('amount', 'Curvatura', -100, 100, 40, 1, '%'), P('fov', 'FOV', 30, 140, 90, 1, '°'), P('zoom', 'Compensação de zoom', 80, 150, 100, 1, '%'),
        P('centerX', 'Centro X', 0, 100, 50, 0.5, '%'), P('centerY', 'Centro Y', 0, 100, 50, 0.5, '%'), S('edge', 'Bordas', EDGE_OPTS, 'mirror')] },
    { id: 'waveWarp', name: 'Wave Warp', category: 'distort', preview: 'wave',
      desc: 'Distorção senoidal animada horizontal/vertical.',
      params: [P('amplitude', 'Altura da onda', 0, 100, 20, 0.5, 'px'), P('wavelength', 'Largura da onda', 5, 500, 80, 1, 'px'),
        P('speed', 'Velocidade', -20, 20, 3, 0.1), S('direction', 'Direção', [O('horizontal', 'Horizontal'), O('vertical', 'Vertical'), O('both', 'Ambas')], 'horizontal'),
        P('phase', 'Fase', 0, 360, 0, 1, '°'), S('edge', 'Bordas', EDGE_OPTS, 'mirror')] },
    { id: 'swirl', name: 'Swirl / Vortex', category: 'distort', preview: 'swirl',
      desc: 'Redemoinho central com raio e ângulo animáveis por keyframe.',
      params: [P('angle', 'Ângulo', -720, 720, 180, 1, '°'), P('radius', 'Raio', 5, 100, 50, 1, '%'),
        P('centerX', 'Centro X', 0, 100, 50, 0.5, '%'), P('centerY', 'Centro Y', 0, 100, 50, 0.5, '%'),
        S('falloff', 'Queda', [O('smooth', 'Suave'), O('linear', 'Linear')], 'smooth'), S('edge', 'Bordas', EDGE_OPTS, 'mirror')] },
    { id: 'glitch', name: 'Glitch Digital', category: 'distort', preview: 'glitch',
      desc: 'Blocos deslocados, scanlines VHS, ruído RGB e perda de sincronia vertical.',
      params: [P('amount', 'Intensidade', 0, 100, 50, 1, '%'), P('blockSize', 'Tamanho dos blocos', 1, 100, 20, 1, '%'),
        P('scanlines', 'Scanlines', 0, 100, 40, 1, '%'), P('rgbNoise', 'Ruído RGB', 0, 100, 30, 1, '%'),
        P('vhsJitter', 'Jitter VHS', 0, 100, 40, 1, '%'), P('syncDistortion', 'Perda de sincronia', 0, 100, 25, 1, '%'),
        P('speed', 'Velocidade', 0, 30, 10, 0.5), P('seed', 'Semente', 0, 100, 1, 1)] },
    { id: 'pixelate', name: 'Pixelate / Mosaic', category: 'distort', preview: 'pixel',
      desc: 'Pixelização progressiva para transições ou censura em região.',
      params: [P('size', 'Tamanho do pixel', 1, 200, 24, 1, 'px'), P('mix', 'Mistura', 0, 100, 100, 1, '%'),
        B('region', 'Aplicar só numa região (censura)', false), P('regionX', 'Região X', 0, 100, 50, 0.5, '%'), P('regionY', 'Região Y', 0, 100, 50, 0.5, '%'),
        P('regionW', 'Região largura', 1, 100, 30, 0.5, '%'), P('regionH', 'Região altura', 1, 100, 20, 0.5, '%')] },
    { id: 'mirrorKaleido', name: 'Mirror / Kaleidoscope', category: 'distort', preview: 'kaleido',
      desc: 'Espelhamento duplo, quádruplo ou caleidoscópio geométrico.',
      params: [S('mode', 'Modo', [O('mirrorH', 'Espelho horizontal'), O('mirrorV', 'Espelho vertical'), O('quad', 'Quádruplo'), O('kaleido', 'Caleidoscópio')], 'mirrorH'),
        P('segments', 'Segmentos', 2, 24, 6, 1), P('angle', 'Ângulo', -180, 180, 0, 1, '°'),
        P('centerX', 'Centro X', 0, 100, 50, 0.5, '%'), P('centerY', 'Centro Y', 0, 100, 50, 0.5, '%'), P('zoom', 'Zoom', 50, 300, 100, 1, '%')] },

    /* ---- D: Blur & Nitidez ---- */
    { id: 'gaussianBlur', name: 'Gaussian Blur HD', category: 'blur', preview: 'blur',
      desc: 'Desfoque suave sem banding (dithering no resultado).',
      params: [P('radius', 'Raio', 0, 100, 12, 0.5, 'px'), S('quality', 'Qualidade', [O('normal', 'Normal'), O('high', 'Alta')], 'high'), S('edge', 'Bordas', EDGE_OPTS, 'mirror')] },
    { id: 'radialBlur', name: 'Radial Zoom Blur', category: 'blur', preview: 'radial',
      desc: 'Desfoque radial apontando para o ponto focal. Ótimo para destacar o jogador.',
      params: [S('mode', 'Modo', [O('zoom', 'Zoom'), O('spin', 'Giro')], 'zoom'), P('amount', 'Intensidade', 0, 100, 40, 1, '%'),
        P('centerX', 'Centro X', 0, 100, 50, 0.5, '%'), P('centerY', 'Centro Y', 0, 100, 50, 0.5, '%'),
        P('sharpRadius', 'Área nítida central', 0, 80, 10, 1, '%'), P('samples', 'Qualidade (amostras)', 8, 64, 32, 1)] },
    { id: 'tiltShift', name: 'Tilt-Shift', category: 'blur', preview: 'tilt',
      desc: 'Desfoque seletivo superior e inferior simulando miniatura.',
      params: [P('focusPos', 'Posição do foco', 0, 100, 50, 0.5, '%'), P('focusWidth', 'Largura do foco', 0, 80, 20, 0.5, '%'), P('blur', 'Desfoque', 0, 100, 30, 0.5, 'px'),
        P('angle', 'Ângulo', -90, 90, 0, 1, '°'), P('saturationBoost', 'Saturação extra', 0, 100, 20, 1, '%')] },
    { id: 'sharpen', name: 'Sharpen Pro (4K Crisp)', category: 'blur', preview: 'sharp',
      desc: 'Unsharp mask com micro-contraste e proteção de ruído. O visual "Topaz/4K crisp".',
      params: [P('amount', 'Quantidade', 0, 300, 80, 1, '%'), P('radius', 'Raio', 0.3, 5, 1.2, 0.1, 'px'), P('threshold', 'Proteção de ruído', 0, 100, 6, 1, '%'),
        P('detail', 'Micro-contraste', 0, 100, 30, 1, '%'), B('luminanceOnly', 'Apenas luminância', true)] },
  ];

  const effectCategories = [
    { id: 'impact', name: 'Impacto & Futebol' }, { id: 'glow', name: 'Glow & Atmosfera' },
    { id: 'distort', name: 'Distorção & Lentes' }, { id: 'blur', name: 'Blur & Nitidez' },
  ];

  /* ============================== TRANSIÇÕES ================================= */
  const T = (id, name, group, extra) => Object.assign({ id, name, group, defaultDuration: 0.5, params: [] }, extra || {});
  const transitions = [
    T('crossDissolve', 'Cross Dissolve', 'basic'),
    T('dipBlack', 'Dip to Black', 'basic'), T('dipWhite', 'Dip to White', 'basic'),
    T('blurDissolve', 'Blur Dissolve', 'basic', { params: [P('blur', 'Desfoque', 0, 100, 40, 1, 'px')] }),
    T('lumaFade', 'Luma Fade', 'basic', { params: [P('softness', 'Suavidade', 0, 100, 30, 1, '%'), B('invert', 'Inverter', false)] }),
    T('whipPanLeft', 'Whip Pan ←', 'impact', { defaultDuration: 0.3, params: [P('blur', 'Motion blur', 0, 100, 70, 1, '%')] }),
    T('whipPanRight', 'Whip Pan →', 'impact', { defaultDuration: 0.3, params: [P('blur', 'Motion blur', 0, 100, 70, 1, '%')] }),
    T('whipPanUp', 'Whip Pan ↑', 'impact', { defaultDuration: 0.3, params: [P('blur', 'Motion blur', 0, 100, 70, 1, '%')] }),
    T('whipPanDown', 'Whip Pan ↓', 'impact', { defaultDuration: 0.3, params: [P('blur', 'Motion blur', 0, 100, 70, 1, '%')] }),
    T('zoomInBlur', 'Zoom In Blur', 'impact', { defaultDuration: 0.4, params: [P('strength', 'Força', 0, 100, 60, 1, '%')] }),
    T('zoomOutBlur', 'Zoom Out Blur', 'impact', { defaultDuration: 0.4, params: [P('strength', 'Força', 0, 100, 60, 1, '%')] }),
    T('spin360', 'Spin 360°', 'impact', { defaultDuration: 0.6, params: [P('turns', 'Voltas', 0.25, 3, 1, 0.25), P('blur', 'Motion blur', 0, 100, 40, 1, '%')] }),
    T('glitchCut', 'Glitch Cut', 'impact', { defaultDuration: 0.35, params: [P('amount', 'Intensidade', 0, 100, 60, 1, '%')] }),
    T('flashBurn', 'Flash Burn', 'impact', { defaultDuration: 0.4, params: [C('color', 'Cor', '#fff1c9'), P('intensity', 'Intensidade', 0, 100, 90, 1, '%')] }),
    T('rgbSplitCut', 'RGB Split Cut', 'impact', { defaultDuration: 0.35, params: [P('distance', 'Distância', 0, 100, 40, 1, 'px')] }),
    T('shakeCut', 'Shake Cut', 'impact', { defaultDuration: 0.3, params: [P('amplitude', 'Amplitude', 0, 200, 60, 1, 'px')] }),
    T('slideLeft', 'Slide ←', 'motion', { params: [B('push', 'Empurrar o clipe anterior', true)] }),
    T('slideRight', 'Slide →', 'motion', { params: [B('push', 'Empurrar o clipe anterior', true)] }),
    T('splitScreen', 'Split Screen', 'motion', { params: [S('axis', 'Eixo', [O('horizontal', 'Horizontal'), O('vertical', 'Vertical')], 'vertical')] }),
    T('pageCurl', 'Page Curl', 'motion', { defaultDuration: 0.8, params: [P('radius', 'Raio da dobra', 5, 100, 30, 1, '%'), P('angle', 'Ângulo', -180, 180, 45, 1, '°')] }),
    T('linearWipe', 'Linear Wipe', 'shape', { params: [P('angle', 'Ângulo', -180, 180, 0, 1, '°'), P('feather', 'Suavizar borda', 0, 100, 10, 1, '%')] }),
    T('radialWipe', 'Radial Wipe', 'shape', { params: [P('startAngle', 'Ângulo inicial', -180, 180, 0, 1, '°'), P('feather', 'Suavizar borda', 0, 100, 8, 1, '%')] }),
    T('irisCircle', 'Iris Circle', 'shape', { params: [P('centerX', 'Centro X', 0, 100, 50, 1, '%'), P('centerY', 'Centro Y', 0, 100, 50, 1, '%'), P('feather', 'Suavizar borda', 0, 100, 12, 1, '%')] }),
    T('pixelateDissolve', 'Pixelate Dissolve', 'shape', { params: [P('size', 'Pixel máximo', 4, 200, 60, 1, 'px')] }),
    T('rippleDissolve', 'Ripple Dissolve', 'shape', { defaultDuration: 0.7, params: [P('frequency', 'Ondas', 1, 30, 10, 1), P('amplitude', 'Amplitude', 0, 100, 40, 1, '%')] }),
  ];
  const transitionGroups = [{ id: 'basic', name: 'Básicas' }, { id: 'impact', name: 'Impacto' }, { id: 'motion', name: 'Movimento' }, { id: 'shape', name: 'Formas' }];

  /* ============================== COLOR GRADING ============================== */
  const wheel = () => ({ hue: 0, sat: 0, lum: 0 }); // hue 0-360, sat 0-100, lum -100..100
  const colorSchema = [
    { group: 'Luz', items: [P('exposure', 'Exposição', -100, 100, 0), P('contrast', 'Contraste', -100, 100, 0), P('highlights', 'Realces', -100, 100, 0),
      P('shadows', 'Sombras', -100, 100, 0), P('whites', 'Brancos', -100, 100, 0), P('blacks', 'Pretos', -100, 100, 0)] },
    { group: 'Cor', items: [P('saturation', 'Saturação', -100, 100, 0), P('vibrance', 'Vibração', -100, 100, 0), P('temperature', 'Temperatura', -100, 100, 0), P('tint', 'Matiz (Tint)', -100, 100, 0)] },
    { group: 'Detalhe', items: [P('sharpness', 'Nitidez', 0, 100, 0)] },
    { group: 'Vinheta', items: [P('vignetteAmount', 'Quantidade', 0, 100, 0), P('vignetteSize', 'Tamanho', 0, 100, 50), P('vignetteSoftness', 'Suavidade', 0, 100, 50), P('vignetteRoundness', 'Arredondamento', -100, 100, 0)] },
    { group: 'Filme', items: [P('grainAmount', 'Grão', 0, 100, 0), P('grainSize', 'Tamanho do grão', 0, 100, 30), S('grainType', 'Tipo de grão', [O('35mm', '35mm'), O('16mm', '16mm')], '35mm'), P('fade', 'Fade (preto lavado)', 0, 100, 0)] },
  ];
  function defaultColor() {
    const c = { lift: wheel(), gamma: wheel(), gain: wheel(), lutId: null, lutIntensity: 100, preset: null };
    colorSchema.forEach((g) => g.items.forEach((i) => { c[i.key] = i.def; }));
    return c;
  }
  const W = (hue, sat, lum) => ({ hue, sat, lum: lum || 0 });
  const cc = (id, name, group, patch, swatch) => ({ id, name, group, patch, swatch });
  const colorPresets = [
    // --- Edits esportivos ---
    cc('champions-night', 'Champions Night', 'sports', { temperature: -35, tint: -5, contrast: 25, saturation: 15, shadows: -10, highlights: -5, exposure: -5, sharpness: 30, vignetteAmount: 35, lift: W(215, 35), gain: W(190, 20) }, ['#061a3a', '#0a5cff', '#19e3ff']),
    cc('crisp-4k-dark', '4K Crisp Dark', 'sports', { exposure: -12, contrast: 38, blacks: -20, highlights: -10, saturation: 12, vibrance: 20, sharpness: 60, vignetteAmount: 30 }, ['#05060a', '#2a3142', '#cfd8ea']),
    cc('golden-hour-stadium', 'Golden Hour Stadium', 'sports', { temperature: 45, tint: 8, contrast: 18, saturation: 22, highlights: 10, shadows: 8, fade: 5, vignetteAmount: 20, lift: W(25, 15), gain: W(40, 30) }, ['#3b1d08', '#e8912d', '#ffe3a6']),
    cc('neon-pitch', 'Neon Pitch', 'sports', { saturation: 45, vibrance: 35, contrast: 30, temperature: -10, tint: 15, sharpness: 40, gamma: W(130, 25), gain: W(300, 20) }, ['#032d16', '#25ff7a', '#ff3df0']),
    cc('hard-bw', 'Hard Contrast B&W', 'sports', { saturation: -100, contrast: 55, blacks: -25, whites: 20, grainAmount: 15, vignetteAmount: 35 }, ['#000000', '#6b6b6b', '#ffffff']),
    cc('aggro-red', 'Aggro Red', 'sports', { temperature: 18, tint: 12, saturation: 25, contrast: 35, exposure: -8, vignetteAmount: 40, lift: W(350, 25), gamma: W(0, 22), gain: W(15, 18) }, ['#2a0305', '#e11d2e', '#ff8a5c']),
    cc('ice-cold', 'Ice Cold', 'sports', { temperature: -60, tint: -8, saturation: -8, contrast: 22, exposure: 5, highlights: 8, fade: 6, lift: W(225, 20), gain: W(200, 25) }, ['#0b2a45', '#7cc4ff', '#eaf7ff']),
    // --- Cinema & YouTube ---
    cc('teal-orange', 'Teal & Orange Blockbuster', 'cinema', { contrast: 20, saturation: 10, vibrance: 15, lift: W(190, 35), gamma: W(20, 8), gain: W(30, 35) }, ['#0f4c5c', '#d98a3d', '#f4d6a8']),
    cc('kodak-portra', 'Kodak Portra 400', 'cinema', { temperature: 10, tint: 4, saturation: -8, contrast: -8, fade: 12, highlights: -10, shadows: 10, vibrance: 8, grainAmount: 20, grainType: '35mm', lift: W(200, 8), gain: W(35, 12) }, ['#6b5a4a', '#d9b99b', '#f6e6d1']),
    cc('fuji-velvia', 'Fuji Velvia', 'cinema', { saturation: 40, contrast: 22, vibrance: 25, temperature: -4, tint: 6, blacks: -8, whites: 6 }, ['#0b5a2a', '#e0a20a', '#d6246e']),
    cc('cyberpunk-2077', 'Cyberpunk 2077', 'cinema', { contrast: 28, saturation: 30, temperature: -5, tint: 28, exposure: -8, vignetteAmount: 25, lift: W(265, 45), gamma: W(190, 20), gain: W(320, 35) }, ['#1a0b3a', '#ff2bd6', '#00f0ff']),
    cc('moody-dark', 'Moody Dark', 'cinema', { exposure: -20, contrast: 30, saturation: -15, shadows: -15, blacks: -15, temperature: -8, fade: 8, vignetteAmount: 45, lift: W(210, 15) }, ['#07090d', '#27303d', '#7c8797']),
    cc('clean-vlog', 'Clean Vlog Pro', 'cinema', { exposure: 6, contrast: 10, saturation: 8, vibrance: 18, temperature: 4, highlights: -10, shadows: 12, sharpness: 25 }, ['#d8e4ee', '#ffd9b8', '#ffffff']),
    cc('vhs-90s', 'Vintage 90s VHS', 'cinema', { saturation: -12, contrast: -12, temperature: 12, tint: -6, fade: 20, grainAmount: 35, grainType: '16mm', vignetteAmount: 25, lift: W(180, 10), gain: W(55, 18) }, ['#3c3a2c', '#a39a6d', '#e7dcae']),
    cc('warm-sunset', 'Warm Sunset', 'cinema', { temperature: 40, tint: 14, saturation: 20, contrast: 14, vignetteAmount: 18, lift: W(330, 15), gain: W(28, 35) }, ['#4a1a3a', '#ff7a3d', '#ffd08a']),
    cc('matrix-green', 'Matrix Green', 'cinema', { temperature: -10, tint: -45, saturation: -10, contrast: 25, exposure: -6, lift: W(150, 25), gamma: W(125, 40), gain: W(120, 28) }, ['#001a07', '#12c24a', '#b6ffb0']),
    cc('bleach-bypass', 'Bleach Bypass', 'cinema', { saturation: -45, contrast: 40, blacks: -10, sharpness: 20, grainAmount: 12 }, ['#14161a', '#7d8087', '#d8dade']),
    cc('silver-screen', 'Silver Screen', 'cinema', { saturation: -100, contrast: 30, fade: 10, grainAmount: 20, vignetteAmount: 40 }, ['#0a0a0a', '#8a8a8a', '#f0f0f0']),
    cc('pastel-dream', 'Pastel Dream', 'cinema', { saturation: -10, contrast: -15, exposure: 12, fade: 18, vibrance: 20, temperature: 6, tint: 8, gain: W(330, 10) }, ['#f7c6d9', '#c9d8ff', '#fff3e0']),
    cc('sepia-gold', 'Sepia Gold', 'cinema', { saturation: -30, temperature: 35, tint: 8, contrast: 10, fade: 12, gain: W(42, 38) }, ['#3a2a12', '#b9852f', '#f1d9a0']),
    cc('apocalypse-orange', 'Apocalypse Orange', 'cinema', { temperature: 50, tint: 5, saturation: 25, contrast: 30, exposure: -10, vignetteAmount: 40, gamma: W(25, 35) }, ['#2b1203', '#ff6a00', '#ffc27a']),
    cc('moonlight', 'Moonlight', 'cinema', { temperature: -35, tint: -10, exposure: -15, contrast: 15, lift: W(230, 35), gain: W(205, 15) }, ['#050b1f', '#2d4a8a', '#a9c4f5']),
    cc('high-key-clean', 'High Key Clean', 'cinema', { exposure: 20, contrast: -5, saturation: -5, highlights: 10, shadows: 20, fade: 4, vibrance: 10 }, ['#e9eef5', '#ffffff', '#cfe0f2']),
    cc('tokyo-neon-night', 'Tokyo Neon Night', 'cinema', { contrast: 30, saturation: 28, tint: 22, temperature: -12, vignetteAmount: 30, lift: W(270, 40), gain: W(330, 30) }, ['#120629', '#a02bff', '#ff4fa3']),
    cc('desert-heat', 'Desert Heat', 'cinema', { temperature: 38, tint: 4, saturation: 12, contrast: 25, exposure: 8, fade: 6, gain: W(38, 28) }, ['#5a3a1a', '#e3a45a', '#fff0c8']),
    cc('emerald-forest', 'Emerald Forest', 'cinema', { temperature: -8, tint: -25, saturation: 18, contrast: 18, vibrance: 20, gamma: W(140, 25) }, ['#062b1c', '#1f9e63', '#b6f0c8']),
    cc('retro-fade', 'Retro Fade', 'cinema', { fade: 28, contrast: -10, saturation: -18, temperature: 18, grainAmount: 22, vignetteAmount: 22 }, ['#4a4033', '#b49a78', '#e9dcc0']),
  ];
  const colorPresetGroups = [{ id: 'sports', name: 'Edits Esportivos' }, { id: 'cinema', name: 'Cinema & YouTube' }];

  /* ============================ VELOCITY PRESETS ============================= */
  // pts: [posição normalizada no trecho de origem 0..1, multiplicador de velocidade]. smooth = interpolação suavizada.
  const V = (id, name, desc, pts, smooth) => ({ id, name, desc, points: pts.map((p) => ({ u: p[0], v: p[1] })), smooth: smooth !== false });
  const velocityPresets = [
    V('montage', 'Montage', 'Alterna rápido e lento no ritmo da batida.', [[0, 1], [0.2, 1.8], [0.4, 0.5], [0.6, 1.8], [0.8, 0.5], [1, 1.2]]),
    V('hero', 'Hero', 'Acelera, cai pra câmera lenta no lance e sai voando.', [[0, 1.5], [0.3, 1.5], [0.45, 0.25], [0.7, 0.25], [0.85, 1.4], [1, 2]]),
    V('bullet', 'Bullet', 'Super slow no centro estilo bullet-time.', [[0, 2], [0.35, 2], [0.5, 0.12], [0.62, 0.12], [0.78, 2.5], [1, 2.5]]),
    V('jump-cut', 'Jump Cut', 'Saltos secos de velocidade, sem suavização.', [[0, 1], [0.24, 1], [0.25, 4], [0.5, 4], [0.51, 0.5], [0.75, 0.5], [0.76, 3], [1, 3]], false),
    V('flash-in', 'Flash In', 'Começa lento e dispara.', [[0, 0.15], [0.2, 0.5], [0.4, 2.2], [0.7, 1.2], [1, 1]]),
    V('flash-out', 'Flash Out', 'Acelera e freia até quase parar.', [[0, 1], [0.3, 1.2], [0.6, 2.2], [0.85, 0.6], [1, 0.15]]),
    V('smooth-slowmo', 'Smooth Slow-Mo', 'Câmera lenta suave e cinematográfica.', [[0, 1], [0.25, 0.5], [0.5, 0.3], [0.75, 0.5], [1, 1]]),
    V('beat-drop', 'Beat Drop', 'Quase para antes do drop e explode depois.', [[0, 1], [0.45, 1], [0.5, 0.15], [0.58, 0.15], [0.62, 3], [0.8, 1.6], [1, 1]]),
  ];

  /* ================================= TEXTO =================================== */
  const fonts = [
    { family: 'Montserrat', weights: [400, 700, 800, 900], cat: 'sans' }, { family: 'Bebas Neue', weights: [400], cat: 'display' },
    { family: 'Anton', weights: [400], cat: 'display' }, { family: 'Poppins', weights: [400, 600, 700, 800], cat: 'sans' },
    { family: 'Cinzel', weights: [400, 700, 900], cat: 'serif' }, { family: 'Orbitron', weights: [400, 700, 900], cat: 'tech' },
    { family: 'Oswald', weights: [400, 600, 700], cat: 'display' }, { family: 'Playfair Display', weights: [400, 700, 900], cat: 'serif' },
    { family: 'Bangers', weights: [400], cat: 'display' }, { family: 'Inter', weights: [400, 500, 700, 800], cat: 'sans' },
    { family: 'Russo One', weights: [400], cat: 'display' }, { family: 'Black Ops One', weights: [400], cat: 'display' },
    { family: 'Permanent Marker', weights: [400], cat: 'hand' }, { family: 'Archivo Black', weights: [400], cat: 'display' },
    { family: 'League Gothic', weights: [400], cat: 'display' }, { family: 'Barlow Condensed', weights: [500, 700, 800], cat: 'display' },
    { family: 'Teko', weights: [400, 600, 700], cat: 'display' }, { family: 'Rajdhani', weights: [500, 700], cat: 'tech' },
    { family: 'Lilita One', weights: [400], cat: 'display' }, { family: 'Staatliches', weights: [400], cat: 'display' },
    { family: 'Bungee', weights: [400], cat: 'display' }, { family: 'Audiowide', weights: [400], cat: 'tech' },
    { family: 'Space Grotesk', weights: [400, 700], cat: 'sans' }, { family: 'Courier Prime', weights: [400, 700], cat: 'mono' },
  ];
  const loadedFonts = new Set();
  function loadFont(family, weights) {
    if (typeof document === 'undefined' || loadedFonts.has(family)) return;
    loadedFonts.add(family);
    const meta = fonts.find((f) => f.family === family);
    const w = (weights || (meta && meta.weights) || [400]).join(';');
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(family).replace(/%20/g, '+') + ':wght@' + w + '&display=swap';
    document.head.appendChild(link);
  }

  const textAnimations = {
    in: [['none', 'Nenhuma'], ['typewriter', 'Typewriter'], ['popBounce', 'Pop / Bounce'], ['slideUpMask', 'Slide Up (máscara)'], ['fadeBlur', 'Fade Blur'], ['zoomSlam', 'Zoom Slam'], ['waveChar', 'Wave por letra'], ['glitchIn', 'Glitch In']],
    loop: [['none', 'Nenhum'], ['float', 'Flutuar'], ['pulseBeat', 'Pulsar na batida'], ['shakeSubtle', 'Tremor sutil'], ['shineSweep', 'Brilho correndo']],
    out: [['none', 'Nenhuma'], ['fadeOut', 'Fade Out'], ['zoomOut', 'Zoom Out'], ['slideDown', 'Slide Down'], ['blurOut', 'Blur Out']],
  };

  // helpers de estilo
  const solid = (c) => ({ type: 'solid', color: c, stops: [{ o: 0, c }, { o: 1, c }], angle: 90 });
  const grad = (stops, angle, type) => ({ type: type || 'linear', color: stops[0][1], stops: stops.map((s) => ({ o: s[0], c: s[1] })), angle: angle == null ? 90 : angle });
  const stroke = (w, color, opacity) => ({ w, color, opacity: opacity == null ? 100 : opacity });
  const sh = (x, y, blur, color, opacity) => ({ x, y, blur, color, opacity: opacity == null ? 100 : opacity });
  const noBg = { enabled: false, color: '#000000', opacity: 60, padX: 24, padY: 12, radius: 16, blur: 0, border: 0, borderColor: '#ffffff' };
  const noGlow = { enabled: false, color: '#ffffff', blur: 20, opacity: 80, strength: 1 };
  const anim = (i, id, o, od) => ({ in: { type: i || 'none', duration: id || 0.4 }, loop: { type: 'none', speed: 1 }, out: { type: o || 'none', duration: od || 0.3 } });
  const TS = (id, name, group, sample, o) => Object.assign({
    id, name, group, sample, font: 'Montserrat', weight: 800, size: 96, uppercase: false, italic: false, letterSpacing: 0, lineHeight: 1.1, align: 'center',
    fill: solid('#ffffff'), strokes: [], shadows: [], glow: Object.assign({}, noGlow), bg: Object.assign({}, noBg),
    highlight: { enabled: false, color: '#39ff14', textColor: '#000000', mode: 'word', pill: false }, anim: anim(),
  }, o);

  const textStyles = [
    // ---- YouTube / Retenção ----
    TS('mrbeast-impact', 'MrBeast Impact', 'youtube', 'INSANE!', { font: 'Anton', weight: 400, size: 128, uppercase: true, letterSpacing: 2, fill: grad([[0, '#fff200'], [1, '#ffffff']], 90),
      strokes: [stroke(10, '#000000')], shadows: [sh(0, 8, 0, '#000000'), sh(0, 14, 0, '#d4380d'), sh(0, 20, 0, '#7a1d06')], anim: anim('popBounce', 0.35, 'zoomOut', 0.2) }),
    TS('hormozi', 'Hormozi Captions', 'youtube', 'ISSO MUDA TUDO', { font: 'Montserrat', weight: 900, size: 88, uppercase: true, fill: solid('#ffffff'), strokes: [stroke(8, '#000000')],
      shadows: [sh(0, 6, 8, '#000000', 70)], highlight: { enabled: true, color: '#39ff14', textColor: '#39ff14', mode: 'word', pill: false }, anim: anim('popBounce', 0.2) }),
    TS('clean-documentary', 'Clean Documentary', 'youtube', 'Documentário', { font: 'Inter', weight: 500, size: 64, letterSpacing: 1, fill: solid('#ffffff'),
      bg: { enabled: true, color: '#0b0d12', opacity: 45, padX: 36, padY: 18, radius: 18, blur: 14, border: 1, borderColor: '#ffffff' }, anim: anim('fadeBlur', 0.5, 'fadeOut', 0.4) }),
    TS('gaming-glitch', 'Gaming Glitch RGB', 'youtube', 'GAME ON', { font: 'Orbitron', weight: 900, size: 92, uppercase: true, letterSpacing: 4, fill: solid('#ffffff'),
      shadows: [sh(-5, 0, 0, '#ff004c', 90), sh(5, 0, 0, '#00e5ff', 90)], anim: Object.assign(anim('glitchIn', 0.4), { loop: { type: 'shakeSubtle', speed: 1.2 } }) }),
    TS('breaking-news', 'Breaking News Lower Third', 'youtube', 'ÚLTIMA HORA', { font: 'Barlow Condensed', weight: 800, size: 72, uppercase: true, letterSpacing: 2, align: 'left', fill: solid('#ffffff'),
      bg: { enabled: true, color: '#d90429', opacity: 100, padX: 34, padY: 14, radius: 6, blur: 0, border: 0, borderColor: '#ffffff' }, anim: anim('slideUpMask', 0.35, 'slideDown', 0.3) }),
    TS('subscribe-callout', 'Subscribe / Like Callout', 'youtube', 'INSCREVA-SE', { font: 'Poppins', weight: 800, size: 68, uppercase: true, fill: solid('#ffffff'),
      bg: { enabled: true, color: '#ff0033', opacity: 100, padX: 40, padY: 18, radius: 60, blur: 0, border: 0, borderColor: '#ffffff' }, shadows: [sh(0, 6, 14, '#ff0033', 55)], anim: Object.assign(anim('zoomSlam', 0.3), { loop: { type: 'pulseBeat', speed: 1 } }) }),
    TS('bold-pop-white', 'Bold Pop White', 'youtube', 'Sem enrolação', { font: 'Montserrat', weight: 900, size: 92, fill: solid('#ffffff'), strokes: [stroke(9, '#000000')], shadows: [sh(0, 6, 10, '#000000', 60)], anim: anim('popBounce', 0.3) }),
    TS('karaoke-yellow', 'Karaoke Yellow', 'youtube', 'Cante comigo', { font: 'Poppins', weight: 800, size: 84, fill: solid('#ffffff'), strokes: [stroke(7, '#000000')],
      highlight: { enabled: true, color: '#ffe600', textColor: '#000000', mode: 'word', pill: true }, anim: anim('fadeBlur', 0.25) }),
    TS('typewriter-mono', 'Typewriter Mono', 'youtube', '> carregando_', { font: 'Courier Prime', weight: 700, size: 64, letterSpacing: 2, align: 'left', fill: solid('#a8ffb0'),
      bg: { enabled: true, color: '#05110a', opacity: 80, padX: 28, padY: 16, radius: 8, blur: 0, border: 1, borderColor: '#a8ffb0' }, anim: anim('typewriter', 1.2) }),
    TS('cinematic-subtitle', 'Cinematic Subtitle', 'youtube', 'Legenda de cinema', { font: 'Inter', weight: 500, size: 52, fill: solid('#fdfdfd'), shadows: [sh(0, 3, 8, '#000000', 80)], anim: anim('fadeBlur', 0.35, 'fadeOut', 0.3) }),
    TS('soft-pastel-rounded', 'Soft Pastel Rounded', 'youtube', 'Fofinho', { font: 'Lilita One', weight: 400, size: 96, fill: solid('#ff9ecb'), strokes: [stroke(10, '#ffffff')], shadows: [sh(0, 8, 0, '#c64f8a')], anim: anim('popBounce', 0.35) }),
    TS('comic-bang', 'Comic Bang', 'youtube', 'POW!', { font: 'Bangers', weight: 400, size: 128, letterSpacing: 4, uppercase: true, fill: solid('#ffe600'), strokes: [stroke(10, '#000000')], shadows: [sh(8, 8, 0, '#e11d2e')], anim: anim('zoomSlam', 0.25) }),

    // ---- Edits de Futebol ----
    TS('chrome-metallic', 'Chrome Metallic', 'football', 'CAMPEÃO', { font: 'Montserrat', weight: 900, size: 112, uppercase: true, letterSpacing: 3,
      fill: grad([[0, '#ffffff'], [0.45, '#9aa4b4'], [0.5, '#2a303b'], [0.55, '#8d97a8'], [1, '#f3f6fb']], 90), strokes: [stroke(3, '#0b0d12')], shadows: [sh(0, 6, 12, '#000000', 70)], anim: Object.assign(anim('zoomSlam', 0.35), { loop: { type: 'shineSweep', speed: 1 } }) }),
    TS('neon-cyan-pink', 'Neon Glow Cyan/Pink', 'football', 'NEON', { font: 'Orbitron', weight: 900, size: 104, uppercase: true, letterSpacing: 5, fill: solid('#ffffff'), strokes: [stroke(2, '#00e5ff')],
      glow: { enabled: true, color: '#ff2bd6', blur: 32, opacity: 90, strength: 2 }, shadows: [sh(0, 0, 18, '#00e5ff', 90)], anim: Object.assign(anim('fadeBlur', 0.4), { loop: { type: 'pulseBeat', speed: 1 } }) }),
    TS('outline-hollow', 'Outline Vazado Bold', 'football', 'VAMOS', { font: 'Anton', weight: 400, size: 128, uppercase: true, letterSpacing: 6, fill: { type: 'solid', color: 'rgba(0,0,0,0)', stops: [{ o: 0, c: '#00000000' }, { o: 1, c: '#00000000' }], angle: 90, transparent: true },
      strokes: [stroke(5, '#ffffff')], shadows: [sh(0, 0, 14, '#ffffff', 35)], anim: anim('slideUpMask', 0.4) }),
    TS('fire-gold', 'Fire / Gold Gradient', 'football', 'ON FIRE', { font: 'Anton', weight: 400, size: 128, uppercase: true, letterSpacing: 2, fill: grad([[0, '#fff6a8'], [0.45, '#ffb300'], [1, '#e8210b']], 90),
      strokes: [stroke(4, '#4a0a00')], glow: { enabled: true, color: '#ff6a00', blur: 28, opacity: 75, strength: 1.5 }, shadows: [sh(0, 8, 0, '#4a0a00')], anim: Object.assign(anim('zoomSlam', 0.3), { loop: { type: 'float', speed: 1 } }) }),
    TS('cinzel-epic', 'Cinzel Epic Trailer', 'football', 'LENDA', { font: 'Cinzel', weight: 900, size: 100, uppercase: true, letterSpacing: 10, fill: grad([[0, '#f6e7b4'], [1, '#b8893a']], 90),
      shadows: [sh(0, 4, 18, '#000000', 80)], anim: anim('fadeBlur', 0.8, 'blurOut', 0.6) }),
    TS('minimal-tracking', 'Minimalist Tracking', 'football', 'M A R A C A N Ã', { font: 'Montserrat', weight: 500, size: 52, uppercase: true, letterSpacing: 24, fill: solid('#ffffff'), shadows: [sh(0, 2, 10, '#000000', 60)], anim: anim('fadeBlur', 0.9, 'fadeOut', 0.5) }),
    TS('retro-synthwave', 'Retro 80s Synthwave', 'football', 'RETRO', { font: 'Bungee', weight: 400, size: 104, uppercase: true, letterSpacing: 3, fill: grad([[0, '#ff4fd8'], [0.55, '#ff9a3d'], [1, '#ffe14d']], 90),
      strokes: [stroke(3, '#2a0a4a')], glow: { enabled: true, color: '#ff2bd6', blur: 24, opacity: 70, strength: 1.2 }, shadows: [sh(6, 6, 0, '#3b0f6b')], anim: anim('slideUpMask', 0.4) }),
    TS('graffiti-street', 'Graffiti Street', 'football', 'RUA', { font: 'Permanent Marker', weight: 400, size: 116, fill: solid('#ffffff'), strokes: [stroke(9, '#000000')], shadows: [sh(7, 7, 0, '#ff3b30')], anim: anim('popBounce', 0.35) }),
    TS('gold-luxe-serif', 'Gold Luxe Serif', 'football', 'Elegância', { font: 'Playfair Display', weight: 900, size: 96, fill: grad([[0, '#fff1b8'], [0.5, '#d4a017'], [1, '#8a5a00']], 90),
      shadows: [sh(0, 5, 14, '#000000', 70)], anim: anim('fadeBlur', 0.6, 'fadeOut', 0.4) }),
    TS('tech-hud', 'Tech HUD', 'football', 'LOCK ON', { font: 'Orbitron', weight: 700, size: 60, uppercase: true, letterSpacing: 6, fill: solid('#00e5ff'),
      bg: { enabled: true, color: '#04121c', opacity: 65, padX: 34, padY: 16, radius: 4, blur: 10, border: 2, borderColor: '#00e5ff' }, glow: { enabled: true, color: '#00e5ff', blur: 16, opacity: 60, strength: 1 }, anim: anim('glitchIn', 0.35) }),
    TS('stadium-scoreboard', 'Stadium Scoreboard', 'football', '2 x 1', { font: 'Russo One', weight: 400, size: 88, letterSpacing: 4, fill: solid('#ffffff'),
      bg: { enabled: true, color: '#0b2a6f', opacity: 100, padX: 40, padY: 16, radius: 10, blur: 0, border: 3, borderColor: '#ffffff' }, anim: anim('slideUpMask', 0.3) }),
    TS('player-name-tag', 'Player Name Tag', 'football', 'VINI JR', { font: 'Barlow Condensed', weight: 800, size: 84, uppercase: true, letterSpacing: 3, align: 'left', fill: solid('#ffffff'),
      bg: { enabled: true, color: '#e50914', opacity: 100, padX: 30, padY: 10, radius: 4, blur: 0, border: 0, borderColor: '#ffffff' }, anim: anim('slideUpMask', 0.3, 'slideDown', 0.25) }),
    TS('ice-chrome-blue', 'Ice Chrome Blue', 'football', 'GELO', { font: 'Montserrat', weight: 900, size: 108, uppercase: true, letterSpacing: 3, fill: grad([[0, '#ffffff'], [0.5, '#8fd3ff'], [1, '#2a74d6']], 90),
      strokes: [stroke(3, '#06203f')], glow: { enabled: true, color: '#33c8ff', blur: 26, opacity: 70, strength: 1.3 }, anim: anim('zoomSlam', 0.35) }),
    TS('aggro-red-impact', 'Aggro Red Impact', 'football', 'ATAQUE', { font: 'League Gothic', weight: 400, size: 136, uppercase: true, letterSpacing: 4, fill: grad([[0, '#ff5a5f'], [1, '#b0060f']], 90),
      strokes: [stroke(5, '#1a0002')], shadows: [sh(0, 9, 0, '#1a0002'), sh(0, 0, 22, '#ff1a2b', 60)], anim: Object.assign(anim('zoomSlam', 0.25), { loop: { type: 'shakeSubtle', speed: 1 } }) }),
  ];
  const textStyleGroups = [{ id: 'youtube', name: 'YouTube / Retenção' }, { id: 'football', name: 'Edits de Futebol' }];

  /* =============================== PROJETO =================================== */
  const aspects = [
    { id: '9:16', w: 9, h: 16, name: 'Vertical (TikTok / Reels / Shorts)' }, { id: '16:9', w: 16, h: 9, name: 'Horizontal (YouTube)' },
    { id: '1:1', w: 1, h: 1, name: 'Quadrado' }, { id: '4:5', w: 4, h: 5, name: 'Retrato (Instagram)' }, { id: '21:9', w: 21, h: 9, name: 'Ultra-wide (cinema)' },
  ];
  // resolução = lado MENOR do vídeo (1080p em 9:16 = 1080x1920)
  const resolutions = [{ id: 720, name: '720p HD' }, { id: 1080, name: '1080p Full HD' }, { id: 1440, name: '1440p 2K' }, { id: 2160, name: '2160p 4K' }];
  const frameRates = [24, 30, 60, 120];
  const bitrates = [{ id: 'low', name: 'Baixo', mbps: 8 }, { id: 'rec', name: 'Recomendado', mbps: 25 }, { id: 'high', name: 'Alto', mbps: 50 }, { id: 'ultra', name: 'Ultra Edit', mbps: 100 }];
  const formats = [{ id: 'mp4', name: 'MP4 (H.264 / WebCodecs)', ext: 'mp4', mime: 'video/mp4' }, { id: 'webm', name: 'WebM (VP9)', ext: 'webm', mime: 'video/webm' }];
  const easings = [
    { id: 'linear', name: 'Linear' }, { id: 'easeIn', name: 'Ease In' }, { id: 'easeOut', name: 'Ease Out' }, { id: 'easeInOut', name: 'Ease In-Out' },
    { id: 'bounce', name: 'Bounce' }, { id: 'elastic', name: 'Elastic' }, { id: 'hold', name: 'Hold (degrau)' }, { id: 'bezier', name: 'Bézier cúbica' },
  ];

  /* ================================ lookups ================================== */
  const byId = (arr) => { const m = {}; arr.forEach((x) => { m[x.id] = x; }); return m; };
  const effectMap = byId(effects), transitionMap = byId(transitions), colorPresetMap = byId(colorPresets), textStyleMap = byId(textStyles), velocityMap = byId(velocityPresets);

  function paramDefaults(params) { const o = {}; (params || []).forEach((p) => { o[p.key] = p.def; }); return o; }
  function getEffectDefaults(type) { const e = effectMap[type]; return e ? paramDefaults(e.params) : {}; }
  function getTransitionDefaults(type) { const t = transitionMap[type]; return t ? paramDefaults(t.params) : {}; }
  /** Todas as chaves animáveis (keyframes) de um efeito: "fx.<effectInstanceId>.<param>" são montadas pelo state. */
  function getTextStyle(id) { const s = textStyleMap[id]; return s ? JSON.parse(JSON.stringify(s)) : null; }

  VS.Catalog = {
    P, S, B, C, O,
    effects, effectCategories, effectMap, getEffectDefaults,
    transitions, transitionGroups, transitionMap, getTransitionDefaults,
    colorSchema, defaultColor, colorPresets, colorPresetGroups, colorPresetMap,
    velocityPresets, velocityMap,
    fonts, loadFont, textAnimations, textStyles, textStyleGroups, textStyleMap, getTextStyle,
    aspects, resolutions, frameRates, bitrates, formats, easings,
    paramDefaults,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = VS.Catalog;
})(typeof window !== 'undefined' ? window : globalThis);
