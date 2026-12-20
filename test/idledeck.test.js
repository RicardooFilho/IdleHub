const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findRoots, listProfiles, jwtExp, parseSession, cleanItems, copyLocalStorage } = require('../src/main/idledeck');

const jwt = (payload) => `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.y`;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'idledeck-'));

test('jwtExp lê a validade e aguenta token estranho', () => {
  assert.strictEqual(jwtExp(jwt({ exp: 1900000000 })), 1900000000);
  assert.strictEqual(jwtExp('nada'), 0);
  assert.strictEqual(jwtExp(jwt({ exp: 'amanhã' })), 0);
});

test('parseSession aceita só { nick, token } e marca login vencido', () => {
  const now = 1800000000 * 1000;
  assert.deepStrictEqual(parseSession(JSON.stringify({ nick: ' Ash ', token: jwt({ exp: 1900000000 }) }), now), { nick: 'Ash', exp: 1900000000, expired: false });
  assert.strictEqual(parseSession(JSON.stringify({ nick: 'Ash', token: jwt({ exp: 1700000000 }) }), now).expired, true);
  assert.strictEqual(parseSession('{quebrado', now), null);
  assert.strictEqual(parseSession(JSON.stringify({ nick: '', token: 'a' }), now), null);
  assert.strictEqual(parseSession(JSON.stringify({ nick: 'Ash' }), now), null);
  assert.strictEqual(parseSession(JSON.stringify({ nick: 'Ash', token: 'a'.repeat(9000) }), now), null);
});

test('cleanItems leva só texto, com limite', () => {
  assert.deepStrictEqual(cleanItems({ a: '1', b: 2, c: null, d: 'x'.repeat(300 * 1024) }), { a: '1' });
  assert.deepStrictEqual(cleanItems(null), {});
});

test('findRoots acha a pasta da Microsoft Store e a comum; listProfiles só contas com localStorage', () => {
  const local = tmp();
  const roaming = tmp();
  const store = path.join(local, 'Packages', 'MacedoTI.IdleDeck_abc123', 'LocalCache', 'Roaming', 'IdleDeck');
  fs.mkdirSync(path.join(store, 'Partitions', 'conta2', 'Local Storage', 'leveldb'), { recursive: true });
  fs.mkdirSync(path.join(store, 'Partitions', 'conta1', 'Local Storage', 'leveldb'), { recursive: true });
  fs.mkdirSync(path.join(store, 'Partitions', 'vazia'), { recursive: true });
  fs.mkdirSync(path.join(local, 'Packages', 'Outro.App_1', 'LocalCache'), { recursive: true });
  fs.mkdirSync(path.join(roaming, 'IdleDeck', 'Partitions', 'p', 'Local Storage', 'leveldb'), { recursive: true });

  const roots = findRoots({ localAppData: local, appData: roaming });
  assert.deepStrictEqual(roots, [store, path.join(roaming, 'IdleDeck')]);
  assert.deepStrictEqual(listProfiles(roots).map((p) => p.name), ['conta1', 'conta2', 'p']);
  assert.deepStrictEqual(findRoots({ localAppData: tmp(), appData: tmp() }), []);
});

test('copyLocalStorage copia o Local Storage sem o LOCK', () => {
  const src = tmp();
  const ldb = path.join(src, 'Local Storage', 'leveldb');
  fs.mkdirSync(ldb, { recursive: true });
  fs.writeFileSync(path.join(ldb, '000003.log'), 'dados');
  fs.writeFileSync(path.join(ldb, 'LOCK'), '');
  fs.writeFileSync(path.join(src, 'Cookies'), 'não vem');
  const dest = path.join(tmp(), 'copia');
  copyLocalStorage(src, dest);
  assert.ok(fs.existsSync(path.join(dest, 'Local Storage', 'leveldb', '000003.log')));
  assert.ok(!fs.existsSync(path.join(dest, 'Local Storage', 'leveldb', 'LOCK')));
  assert.ok(!fs.existsSync(path.join(dest, 'Cookies')));
});
