const test = require('node:test');
const assert = require('node:assert');
const { classify } = require('../src/main/devreload');

test('devreload: só mudança na interface recarrega; processo principal e preloads ficam para quando reabrir', () => {
  // O Windows manda os caminhos com \ e os outros sistemas com /.
  assert.deepEqual(classify(['renderer/app.js', String.raw`renderer\styles.css`]), { ui: true, restart: false });
  assert.deepEqual(classify([String.raw`main\accounts.js`]), { ui: false, restart: true });
  assert.deepEqual(classify(['preload/game.js', 'renderer/app.js']), { ui: true, restart: true });
  assert.deepEqual(classify(['outra/coisa.txt']), { ui: false, restart: false });
});
