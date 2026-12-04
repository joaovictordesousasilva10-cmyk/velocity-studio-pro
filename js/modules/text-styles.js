/*!
 * Velocity Studio Pro — js/modules/text-styles.js
 * Presets de estilo de texto (aplicados por Store.addTextClip). Tamanhos em px de referência 1080.
 */
(function () {
  'use strict';
  const VS = (window.VS = window.VS || {});
  const sh = (color, blur, distance, angle = 45, opacity = 100) => ({ color, blur, distance, angle, opacity });
  const st = (width, color = '#000000', opacity = 100) => ({ width, color, opacity });
  VS.textStyles = {
    default: {},
    // YouTube / Retenção
    mrbeast: { content: 'GOLAÇO', font: 'Anton', weight: 400, size: 170, case: 'upper', fill: { c1: '#FFE600' }, stroke: st(10), shadow: sh('#000000', 0, 14) },
    hormozi: { content: 'É GOL', font: 'Montserrat', weight: 900, size: 120, case: 'upper', fill: { c1: '#39FF14' }, stroke: st(8), shadow: sh('#000000', 6, 8), anim: { in: 'pop' } },
    documentary: { content: 'Documentário', font: 'Inter', weight: 600, size: 64, fill: { c1: '#FFFFFF' }, bg: { on: true, color: '#101218', opacity: 55, padX: 34, padY: 18, radius: 22 } },
    gaming: { content: 'GAMER', font: 'Orbitron', weight: 900, size: 130, case: 'upper', fill: { c1: '#FFFFFF' }, stroke: st(0), shadow: sh('#FF004C', 0, 8, 180), glow: { color: '#00E5FF', blur: 18, opacity: 80 }, anim: { in: 'glitch-in' } },
    news: { content: 'URGENTE', font: 'Oswald', weight: 700, size: 84, case: 'upper', letterSpacing: 4, fill: { c1: '#FFFFFF' }, bg: { on: true, color: '#D91E1E', opacity: 100, padX: 40, padY: 16, radius: 4 } },
    subscribe: { content: 'INSCREVA-SE', font: 'Poppins', weight: 800, size: 84, fill: { c1: '#FFFFFF' }, bg: { on: true, color: '#FF0033', opacity: 100, padX: 40, padY: 20, radius: 16 }, shadow: sh('#9C0020', 0, 8, 90) },
    // Edits de futebol
    chrome: { content: 'MESSI', font: 'Montserrat', weight: 900, size: 170, case: 'upper', fill: { type: 'linear', c1: '#FFFFFF', c2: '#6B7388', c3: '#DCE2F0', use3: true, angle: 90 }, stroke: st(2, '#FFFFFF', 40), shadow: sh('#000000', 10, 8, 90, 80) },
    neon: { content: 'CR7', font: 'Orbitron', weight: 700, size: 200, fill: { c1: '#FFFFFF' }, glow: { color: '#00E5FF', blur: 40, opacity: 100 }, shadow: sh('#FF2BD6', 30, 0, 0, 90), anim: { loop: 'pulse' } },
    outline: { content: 'NEYMAR', font: 'Bebas Neue', weight: 400, size: 230, case: 'upper', letterSpacing: 6, fill: { c1: '#FFFFFF' }, stroke: st(5, '#FFFFFF'), hollow: true },
    fire: { content: 'HAALAND', font: 'Montserrat', weight: 900, size: 160, case: 'upper', fill: { type: 'linear', c1: '#FFF3A0', c2: '#FFB200', c3: '#FF3D00', use3: true, angle: 90 }, glow: { color: '#FF5A00', blur: 30, opacity: 80 } },
    cinzel: { content: 'LEGEND', font: 'Cinzel', weight: 700, size: 130, case: 'upper', letterSpacing: 20, fill: { c1: '#E9D7A5' }, glow: { color: '#E9D7A5', blur: 24, opacity: 45 }, anim: { in: 'fade-blur' } },
    tracking: { content: 'MBAPPÉ', font: 'Inter', weight: 500, size: 70, case: 'upper', letterSpacing: 40, fill: { c1: '#FFFFFF' }, anim: { in: 'fade-blur' } },
    // Mais estilos
    'cinema-sub': { content: 'Legenda clássica', font: 'Inter', weight: 600, size: 56, fill: { c1: '#FFFFFF' }, shadow: sh('#000000', 6, 3, 90, 100), stroke: st(3) },
    karaoke: { content: 'VAI TIME', font: 'Poppins', weight: 900, size: 110, case: 'upper', fill: { c1: '#FFD400' }, stroke: st(6), shadow: sh('#000000', 0, 8, 90) },
    synthwave: { content: 'RETRO', font: 'Orbitron', weight: 900, size: 150, case: 'upper', fill: { type: 'linear', c1: '#FF2BD6', c2: '#FFB800', use3: false, angle: 90 }, glow: { color: '#FF2BD6', blur: 28, opacity: 70 } },
    comic: { content: 'POW!', font: 'Bangers', weight: 400, size: 220, fill: { c1: '#FFEB3B' }, stroke: st(10), shadow: sh('#E91E63', 0, 14), letterSpacing: 4, anim: { in: 'pop' } },
    typewriter: { content: 'escrevendo...', font: 'Inter', weight: 500, size: 60, fill: { c1: '#E9EBF2' }, bg: { on: true, color: '#000000', opacity: 60, padX: 22, padY: 12, radius: 6 }, anim: { in: 'typewriter', inDur: 1.2 } },
    pill: { content: 'Placar 2 x 1', font: 'Poppins', weight: 700, size: 70, fill: { c1: '#FFFFFF' }, bg: { on: true, color: '#7C3AED', opacity: 100, padX: 44, padY: 20, radius: 200 } },
    sunset: { content: 'SUNSET', font: 'Montserrat', weight: 900, size: 160, case: 'upper', fill: { type: 'linear', c1: '#FF512F', c2: '#DD2476', c3: '#F09819', use3: false, angle: 0 } },
    ice: { content: 'FROZEN', font: 'Montserrat', weight: 900, size: 160, case: 'upper', fill: { type: 'linear', c1: '#FFFFFF', c2: '#1E90FF', c3: '#8DE3FF', use3: false, angle: 90 }, glow: { color: '#50C8FF', blur: 26, opacity: 75 } },
    horror: { content: 'TERROR', font: 'Bangers', weight: 400, size: 210, fill: { c1: '#D0021B' }, glow: { color: '#FF0030', blur: 28, opacity: 85 }, shadow: sh('#3A0008', 0, 10, 90), letterSpacing: 6 },
    luxury: { content: 'Luxury', font: 'Playfair Display', weight: 700, size: 150, letterSpacing: 8, fill: { type: 'linear', c1: '#FFF0B3', c2: '#8A6200', c3: '#D4A017', use3: true, angle: 90 } },
    vaporwave: { content: 'VAPOR', font: 'Orbitron', weight: 700, size: 140, case: 'upper', fill: { c1: '#FFFFFF' }, shadow: sh('#01CDFE', 0, 14, 45), glow: { color: '#FF71CE', blur: 0, opacity: 0 }, stroke2: st(0) },
    extrude: { content: '3D', font: 'Montserrat', weight: 900, size: 220, fill: { c1: '#FFFFFF' }, shadow: sh('#4338CA', 0, 22, 45) },
    sticker: { content: 'STICKER', font: 'Poppins', weight: 900, size: 130, case: 'upper', fill: { c1: '#111111' }, stroke: st(14, '#FFFFFF'), shadow: sh('#000000', 12, 6, 90, 60) },
    glass: { content: 'Lower Third', font: 'Inter', weight: 600, size: 62, fill: { c1: '#FFFFFF' }, bg: { on: true, color: '#FFFFFF', opacity: 18, padX: 44, padY: 22, radius: 26 }, stroke: st(0) },
    lime: { content: 'LIME', font: 'Poppins', weight: 900, size: 140, case: 'upper', fill: { c1: '#0A0A0A' }, bg: { on: true, color: '#C6FF00', opacity: 100, padX: 36, padY: 12, radius: 6 }, shadow: sh('#000000', 0, 10, 45) },
  };
})();
