const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { validateNotice, validateNotices, activeNotices, createNotices, cmpVersion } = require('../src/main/notices');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idlehub-notices-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const ok = { id: 'v0-9', title: 'Saiu a 0.9', text: 'Atualize o IdleHub.\nTem correções.' };

test('aviso válido: padrões e campos opcionais', () => {
  assert.deepStrictEqual(validateNotice(ok), { ...ok, kind: 'info' });
  const full = validateNotice({ ...ok, kind: 'warning', link: 'https://github.com/x', until: '2026-12-31', minVersion: '0.1.0', maxVersion: '0.9.0' });
  assert.strictEqual(full.kind, 'warning');
  assert.strictEqual(full.link, 'https://github.com/x');
});

test('aviso inválido é ignorado inteiro', () => {
  for (const bad of [
    { ...ok, id: 'Com Espaço' },
    { ...ok, title: '' },
    { ...ok, text: 'x'.repeat(401) },
    { ...ok, kind: 'explosao' },
    { ...ok, link: 'http://inseguro.com' },
    { ...ok, link: 'javascript:alert(1)' },
    { ...ok, until: 'amanhã' },
    { ...ok, minVersion: '1.0' },
    { ...ok, title: 'tem\u0007controle' },
  ]) assert.strictEqual(validateNotice(bad), null, JSON.stringify(bad));
});

test('arquivo: ignora avisos ruins, repetidos e interruptores que ligam', () => {
  const v = validateNotices({
    version: 3,
    notices: [ok, { id: 'ruim' }, { ...ok, title: 'repetido' }],
    switches: { 'pokeidle.compras': false, 'pokeidle.captura': true, 'Nome Ruim': false },
  });
  assert.strictEqual(v.notices.length, 1);
  assert.deepStrictEqual(v.switches, { 'pokeidle.compras': false });
  assert.strictEqual(validateNotices({ notices: [] }), null);
  assert.strictEqual(validateNotices([]), null);
});

test('activeNotices respeita a data e a faixa de versões', () => {
  const data = validateNotices({
    version: 1,
    notices: [
      { ...ok, id: 'velho', until: '2026-01-01' },
      { ...ok, id: 'novo', minVersion: '0.2.0' },
      { ...ok, id: 'antigo', maxVersion: '0.1.0' },
      { ...ok, id: 'todos' },
    ],
  });
  const ids = (v) => activeNotices(data, { now: Date.parse('2026-06-01'), appVersion: v }).map((n) => n.id);
  assert.deepStrictEqual(ids('0.1.0'), ['antigo', 'todos']);
  assert.deepStrictEqual(ids('0.2.0'), ['novo', 'todos']);
  assert.strictEqual(cmpVersion('0.10.0', '0.9.0'), 1);
});

const fakeFetch = (body, status = 200) => () => async () => ({ ok: status < 400, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });

test('baixa, guarda a cópia e avisa a mudança; interruptor vale', async () => {
  const file = path.join(dir, 'a.json');
  const changes = [];
  const n = createNotices({ file, getFetch: fakeFetch({ version: 2, notices: [ok], switches: { 'pokeidle.compras': false } }), onChange: (c) => changes.push(c) });
  n.load();
  assert.strictEqual(n.isOff('pokeidle.compras'), false);
  const r = await n.refresh();
  assert.strictEqual(r.changed, true);
  assert.strictEqual(changes.length, 1);
  assert.strictEqual(n.isOff('pokeidle.compras'), true);
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).version, 2);
  // sem internet, a cópia mantém o interruptor desligado
  const offline = createNotices({ file, getFetch: () => async () => { throw new Error('sem internet'); } });
  offline.load();
  assert.strictEqual((await offline.refresh()).ok, false);
  assert.strictEqual(offline.isOff('pokeidle.compras'), true);
});

test('versão mais velha que a cópia não vale; arquivo grande ou quebrado é recusado', async () => {
  const file = path.join(dir, 'b.json');
  fs.writeFileSync(file, JSON.stringify({ version: 5, notices: [ok], switches: {} }));
  const n = createNotices({ file, getFetch: fakeFetch({ version: 4, notices: [], switches: {} }) });
  n.load();
  assert.strictEqual((await n.refresh()).changed, false);
  assert.strictEqual(n.get().notices.length, 1);
  assert.strictEqual((await createNotices({ file, getFetch: fakeFetch('x'.repeat(70 * 1024)) }).refresh()).ok, false);
  assert.strictEqual((await createNotices({ file, getFetch: fakeFetch('{quebrado') }).refresh()).ok, false);
  assert.strictEqual((await createNotices({ file, getFetch: fakeFetch({}, 404) }).refresh()).ok, false);
});
