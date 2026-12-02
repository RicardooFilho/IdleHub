const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const Module = require('node:module');

// O módulo importa o Electron, que não existe fora do app: devolve um dublê só para o require.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'idlehub-idlelive-'));
process.env.IDLEHUB_DATA = tmp;
const dataDir = path.join(tmp, 'idlelive-data');
process.env.IDLEHUB_IDLELIVE_DATA = dataDir;
const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return { app: { getPath: () => tmp }, utilityProcess: {} };
  return origLoad.call(this, request, ...rest);
};
const { IdleLive, sameFolder } = require('../src/main/idlelive');
Module._load = origLoad;

const fakeProc = () => {
  const p = new EventEmitter();
  p.killed = 0;
  p.kill = () => { p.killed++; };
  return p;
};
const make = (over = {}) => {
  const forks = [];
  const il = new IdleLive({
    fork: () => { const p = fakeProc(); forks.push(p); return p; },
    portFree: async () => true,
    ...over,
  });
  return { il, forks };
};
const reset = () => {
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.mkdirSync(dataDir, { recursive: true });
};
const folderWith = (files) => {
  const d = fs.mkdtempSync(path.join(tmp, 'avulso-'));
  for (const [f, c] of Object.entries(files)) fs.writeFileSync(path.join(d, f), c);
  return d;
};

test('sameFolder compara caminhos resolvidos', () => {
  assert.ok(sameFolder(dataDir, path.join(dataDir, '..', path.basename(dataDir))));
  assert.ok(!sameFolder(dataDir, tmp));
  if (process.platform === 'win32') assert.ok(sameFolder(dataDir, dataDir.toUpperCase()));
});

test('importar da própria pasta é recusado e nada é renomeado', async () => {
  reset();
  fs.writeFileSync(path.join(dataDir, 'points.json'), 'meus');
  const { il, forks } = make();
  const r = await il.importFrom(dataDir);
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /já é a pasta/);
  assert.deepStrictEqual(fs.readdirSync(dataDir), ['points.json']);
  assert.strictEqual(fs.readFileSync(path.join(dataDir, 'points.json'), 'utf8'), 'meus');
  assert.strictEqual(forks.length, 0);
});

test('importação normal guarda os dados antigos e copia os novos', async () => {
  reset();
  fs.writeFileSync(path.join(dataDir, 'points.json'), 'antigo');
  const src = folderWith({ 'points.json': 'novo', 'kick.json': 'k' });
  const { il, forks } = make();
  const r = await il.importFrom(src);
  assert.deepStrictEqual(r, { ok: true, files: ['kick.json', 'points.json'] });
  assert.strictEqual(fs.readFileSync(path.join(dataDir, 'points.json'), 'utf8'), 'novo');
  assert.ok(fs.readdirSync(dataDir).some((f) => f.startsWith('points.json.antes-da-importacao-')));
  assert.strictEqual(forks.length, 1);
});

test('falha na cópia desfaz tudo e religa o IdleLive', async () => {
  reset();
  fs.writeFileSync(path.join(dataDir, 'points.json'), 'antigo');
  fs.writeFileSync(path.join(dataDir, 'config.json'), 'cfg');
  // kick.json é pasta no avulso: a cópia dele falha depois de config.json e points.json já terem sido copiados.
  const src = folderWith({ 'config.json': 'c2', 'points.json': 'p2' });
  fs.mkdirSync(path.join(src, 'kick.json'));
  const { il, forks } = make();
  const r = await il.importFrom(src);
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /Não consegui importar/);
  assert.deepStrictEqual(fs.readdirSync(dataDir).sort(), ['config.json', 'points.json']);
  assert.strictEqual(fs.readFileSync(path.join(dataDir, 'points.json'), 'utf8'), 'antigo');
  assert.strictEqual(fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8'), 'cfg');
  assert.strictEqual(forks.length, 1, 'o IdleLive foi religado');
});

test('stop() durante a espera da porta vence o start()', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const { il, forks } = make({ portFree: () => gate });
  const starting = il.start();
  await il.stop();
  release(true);
  await starting;
  assert.strictEqual(forks.length, 0);
  assert.strictEqual(il.status, 'stopped');
});

test('start() depois de um stop() continua funcionando', async () => {
  const { il, forks } = make();
  await il.stop();
  await il.start();
  assert.strictEqual(forks.length, 1);
});

test('stop() com processo: done roda uma vez e o timer de 5s é limpo', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { il, forks } = make();
  await il.start();
  const proc = forks[0];
  let resolved = 0;
  const p = il.stop().then(() => { resolved++; });
  assert.strictEqual(proc.killed, 1);
  proc.emit('exit', 0);
  await p;
  assert.strictEqual(resolved, 1);
  assert.strictEqual(il.stopping, false);
  // O timer de 5s não pode mais rodar o done (que mexeria em stopping de um stop() novo).
  il.stopping = true;
  t.mock.timers.tick(6000);
  assert.strictEqual(il.stopping, true);
});
