const test = require('node:test');
const assert = require('node:assert');
const {
  ECONOMY_INTERVAL_MS,
  ECONOMY_THUMB_WIDTH,
  ECONOMY_JPEG_QUALITY,
  shouldCaptureEconomy,
  economySnapGap,
  shouldPauseCss,
} = require('../src/main/economy');

test('constantes do modo econômico seguem as medições do projeto', () => {
  assert.equal(ECONOMY_INTERVAL_MS, 15000);
  assert.equal(ECONOMY_THUMB_WIDTH, 320);
  assert.ok(ECONOMY_JPEG_QUALITY >= 50 && ECONOMY_JPEG_QUALITY <= 90);
});

test('shouldCaptureEconomy só captura conta acordada, econômica, escondida e com a janela visível', () => {
  const base = { hasView: true, economyMode: true, visible: false, windowShown: true, trayDetached: false };
  assert.equal(shouldCaptureEconomy(base), true);
  assert.equal(shouldCaptureEconomy({ ...base, hasView: false }), false);
  assert.equal(shouldCaptureEconomy({ ...base, economyMode: false }), false);
  assert.equal(shouldCaptureEconomy({ ...base, visible: true }), false);
  assert.equal(shouldCaptureEconomy({ ...base, windowShown: false }), false);
  assert.equal(shouldCaptureEconomy({ ...base, trayDetached: true }), false);
});

test('economySnapGap espalha as capturas dentro do intervalo com piso seguro', () => {
  assert.equal(economySnapGap(1, 15000), 15000);
  assert.equal(economySnapGap(4, 15000), 3750);
  assert.equal(economySnapGap(8, 15000), 1875);
  assert.equal(economySnapGap(0, 15000), 15000);
  assert.equal(economySnapGap(500, 15000), 100);
});

test('shouldPauseCss só pausa fora de foco e quando a opção está ligada', () => {
  assert.equal(shouldPauseCss({ pauseCssAnimations: false, mode: 'mosaic' }), false);
  assert.equal(shouldPauseCss({ pauseCssAnimations: false, mode: 'hidden' }), false);
  assert.equal(shouldPauseCss({ pauseCssAnimations: true, mode: 'focus' }), false);
  assert.equal(shouldPauseCss({ pauseCssAnimations: true, mode: 'mosaic' }), true);
  assert.equal(shouldPauseCss({ pauseCssAnimations: true, mode: 'hidden' }), true);
});
