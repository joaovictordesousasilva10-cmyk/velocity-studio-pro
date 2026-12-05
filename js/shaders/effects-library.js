/*!
 * Velocity Studio Pro — biblioteca de parâmetros de efeitos e transições.
 * Scripts clássicos, sem dependências externas.
 */
(function (root) {
  'use strict';
  const VS = (root.VS = root.VS || {});
  const definitions = {
    'motion-blur': { amount: 0.45, samples: 8, angle: 0 },
    'shake-impact': { amount: 0.8, frequency: 18, decay: 5 },
    'shake-handheld': { amount: 0.35, frequency: 7, decay: 0.8 },
    'shake-earthquake': { amount: 0.6, frequency: 13, decay: 1.4 },
    'motion-tile': { amount: 0.35, scale: 1.15, mirror: 1 },
    'zoom-punch': { amount: 0.24, frequency: 2, decay: 5 },
    'flash-strobe': { amount: 0.65, frequency: 12, duty: 0.25 },
    'rgb-split': { amount: 0.012, angle: 0 },
    'rgb-radial': { amount: 0.018, radius: 0.8 },
    'echo-ghost': { amount: 0.35, offset: 0.02, decay: 0.6 },
    'deep-glow': { amount: 0.75, threshold: 0.62, radius: 0.012 },
    'edge-glow': { amount: 0.7, threshold: 0.2, radius: 0.006 },
    'god-rays': { amount: 0.35, centerX: 0.5, centerY: 0.28, samples: 24 },
    'lens-flare': { amount: 0.45, centerX: 0.72, centerY: 0.28, radius: 0.14 },
    halation: { amount: 0.42, threshold: 0.7, radius: 0.012 },
    fisheye: { amount: 0.35, strength: 0.55 },
    'wave-warp': { amount: 0.4, frequency: 12, speed: 2 },
    swirl: { amount: 0.45, radius: 0.65, angle: 4 },
    glitch: { amount: 0.65, frequency: 8, speed: 12 },
    pixelate: { amount: 0.6, size: 40 },
    mirror: { amount: 1, axis: 0.5 },
    kaleidoscope: { amount: 0.55, segments: 6 },
    'gaussian-blur': { amount: 0.55, radius: 5 },
    'radial-blur': { amount: 0.45, radius: 0.08 },
    'zoom-blur': { amount: 0.45, radius: 0.12 },
    'directional-blur': { amount: 0.4, radius: 0.025, angle: 0 },
    'tilt-shift': { amount: 0.45, focus: 0.5, width: 0.25 },
    sharpen: { amount: 0.55, radius: 1 },
    chromakey: { amount: 1, threshold: 0.18, softness: 0.08 },
    vhs: { amount: 0.65, scanlines: 0.35, noise: 0.35, speed: 1 },
    'light-leak': { amount: 0.55, centerX: 0.82, centerY: 0.22, radius: 0.7 },
    'color-grade': { exposure: 0, contrast: 0, saturation: 0, vibrance: 0, temperature: 0, tint: 0, lift: 0, gamma: 0, gain: 0 },
    vignette: { amount: 0.4, size: 0.7, softness: 0.45 },
    grain: { amount: 0.25, size: 0.5, speed: 1 },
    flash: { amount: 0.6, frequency: 4, duration: 0.12 },
    strobe: { amount: 0.7, frequency: 8, duty: 0.45 },
    exposure: { amount: 0.3, stops: 0.5 },
    contrast: { amount: 0.3, value: 0.25 },
    saturation: { amount: 0.35, value: 0.3 },
    vibrance: { amount: 0.35, value: 0.35 },
    temperature: { amount: 0.3, value: 0.2 },
    tint: { amount: 0.3, value: 0.2 },
    lift: { amount: 0.25, value: 0.12 },
    gamma: { amount: 0.25, value: 0.12 },
    gain: { amount: 0.25, value: 0.12 },
  };
  const transitions = [
    'dissolve', 'dip-black', 'dip-white', 'whip-left', 'whip-right', 'whip-up', 'whip-down',
    'zoom-in-blur', 'zoom-out-blur', 'spin-360', 'glitch-cut', 'flash-burn', 'luma-fade',
    'split-screen', 'page-curl', 'radial-wipe', 'linear-wipe', 'push', 'slide',
    'pixelate-dissolve', 'rgb-split-cut', 'shake-cut',
  ];
  VS.effectDefaults = Object.assign(VS.effectDefaults || {}, definitions);
  VS.Effects = { definitions, transitions, numericKeys: (type) => Object.keys(definitions[type] || {}) };
})(typeof window !== 'undefined' ? window : globalThis);
