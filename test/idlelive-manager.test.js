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

// safeStorage de mentira: "criptografa" com um prefixo, para dar para conferir o que foi gravado.
const fakeSafe = (available = true) => ({
  isEncryptionAvailable: () => available,
  encryptString: (s) => Buffer.from(`enc:${s}`),
  decryptString: (b) => {
    const s = b.toString();
    if (!s.startsWith('enc:')) throw new Error('outra chave');
    return s.slice(4);
  },
});
const keyFile = () => path.join(tmp, 'idlelive-chave.bin');

test('senha da API: 64 caracteres, vai no ambiente e no endereço do painel', async () => {
  reset();
  let env = null;
  const il = new IdleLive({ fork: (_m, _a, opts) => { env = opts.env; return fakeProc(); }, portFree: async () => true, getSafeStorage: () => fakeSafe(false) });
  await il.start();
  assert.match(il.apiToken, /^[0-9a-f]{64}$/);
  assert.strictEqual(env.IDLELIVE_API_TOKEN, il.apiToken);
  assert.strictEqual(il.panelUrl, `${il.url}/?auth=${il.apiToken}`);
  assert.ok(!('IDLELIVE_DATA_KEY' in env), 'sem criptografia no Windows, não manda chave');
  assert.notStrictEqual(new IdleLive().apiToken, il.apiToken);
});

test('chave dos tokens: criada uma vez, guardada protegida e reaproveitada', () => {
  fs.rmSync(keyFile(), { force: true });
  const il = new IdleLive({ getSafeStorage: () => fakeSafe() });
  const key = il.dataKey();
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.strictEqual(fs.readFileSync(keyFile(), 'utf8'), `enc:${key}`);
  assert.strictEqual(new IdleLive({ getSafeStorage: () => fakeSafe() }).dataKey(), key);
});

test('chave que não abre neste Windows é trocada e avisa no log', () => {
  fs.writeFileSync(keyFile(), 'de-outro-windows');
  const il = new IdleLive({ getSafeStorage: () => fakeSafe() });
  const key = il.dataKey();
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.ok(il.logs.some((l) => /vinculadas de novo/.test(l)));
});

test('chave vai para o IdleLive no ambiente', async () => {
  reset();
  fs.rmSync(keyFile(), { force: true });
  let env = null;
  const il = new IdleLive({ fork: (_m, _a, opts) => { env = opts.env; return fakeProc(); }, portFree: async () => true, getSafeStorage: () => fakeSafe() });
  await il.start();
  assert.strictEqual(env.IDLELIVE_DATA_KEY, il.dataKey());
});
