const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { resolveUiPath } = require('../src/main/uipath');

const root = path.resolve('/tmp/app');
const allowed = [
  'src/renderer/',
  'node_modules/@awesome.me/webawesome/dist-cdn/',
  'node_modules/@fortawesome/fontawesome-free/svgs/',
  'node_modules/@fontsource/montserrat/',
];
const r = (p) => resolveUiPath(p, root, allowed);

test('aceita arquivos de cada pasta permitida', () => {
  assert.strictEqual(r('/src/renderer/index.html'), path.resolve(root, 'src/renderer/index.html'));
  assert.strictEqual(r('/node_modules/@awesome.me/webawesome/dist-cdn/webawesome.js'), path.resolve(root, 'node_modules/@awesome.me/webawesome/dist-cdn/webawesome.js'));
  assert.ok(r('/node_modules/@fortawesome/fontawesome-free/svgs/solid/gear.svg'));
  assert.ok(r('/node_modules/@fontsource/montserrat/files/a.woff2'));
});

test('recusa barra invertida, %5c e saída das pastas', () => {
  for (const p of [
    '/src/renderer/..%5c..%5c..%5cAppData%5cconfig.json',
    '/src/renderer/a%5cb',
    '/src/renderer/a\\b',
    '/../package.json',
    '/src/renderer/../../package.json',
    '/src/renderer/%2e%2e/%2e%2e/package.json',
    '/src/main/main.js',
    '/package.json',
  ]) assert.strictEqual(r(p), null, p);
});

test('recusa %-sequência inválida sem lançar, drive e byte nulo', () => {
  assert.doesNotThrow(() => r('/src/renderer/%E0'));
  assert.strictEqual(r('/src/renderer/%E0'), null);
  assert.strictEqual(r('/C:/Windows/win.ini'), null);
  assert.strictEqual(r('C:'), null);
  assert.strictEqual(r('/src/renderer/a%00.html'), null);
});
