import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseKey, isEncrypted, encryptJson, decryptJson } from '../src/secret.js';

// Pasta temporária e chave falsa, como o IdleHub manda, antes de importar o store.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'idlelive-secret-'));
process.env.IDLELIVE_DATA_DIR = dataDir;
const keyHex = crypto.randomBytes(32).toString('hex');
process.env.IDLELIVE_DATA_KEY = keyHex;
after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

// points.json antigo, em texto puro (ex.: importado do IdleLive avulso).
fs.writeFileSync(path.join(dataDir, 'points.json'), JSON.stringify([{ login: 'ana', accessToken: 'segredo-ana' }]));
// kick.json criptografado com outra chave (pasta de outro PC).
fs.writeFileSync(path.join(dataDir, 'kick.json'), JSON.stringify(encryptJson(crypto.randomBytes(32), 'kick.json', { accounts: [{ token: 'x' }] })));

const store = await import('../src/store.js');
const key = parseKey(keyHex);
const raw = (name) => JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));

test('parseKey só aceita 64 caracteres hexadecimais', () => {
  assert.equal(parseKey(undefined), null);
  assert.equal(parseKey('abc'), null);
  assert.equal(parseKey('z'.repeat(64)), null);
  assert.equal(parseKey(keyHex).length, 32);
});

test('encryptJson e decryptJson vão e voltam; outro nome de arquivo não abre', () => {
  const enc = encryptJson(key, 'points.json', { a: [1, 'b'] });
  assert.ok(isEncrypted(enc));
  assert.ok(!JSON.stringify(enc).includes('"b"'));
  assert.deepEqual(decryptJson(key, 'points.json', enc), { a: [1, 'b'] });
  assert.throws(() => decryptJson(key, 'kick.json', enc));
  assert.throws(() => decryptJson(crypto.randomBytes(32), 'points.json', enc));
});

test('points.json em texto puro é lido e regravado criptografado', () => {
  assert.equal(store.pointsAccounts[0].accessToken, 'segredo-ana');
  const file = raw('points.json');
  assert.ok(isEncrypted(file));
  assert.ok(!fs.readFileSync(path.join(dataDir, 'points.json'), 'utf8').includes('segredo-ana'));
  assert.deepEqual(decryptJson(key, 'points.json', file), [{ login: 'ana', accessToken: 'segredo-ana' }]);
});

test('arquivo com outra chave fica guardado de lado e o painel começa sem as contas', () => {
  assert.deepEqual(store.kick.accounts, []);
  assert.ok(fs.readdirSync(dataDir).some((f) => f.startsWith('kick.json.sem-chave-')));
});

test('saveKick grava criptografado; config.json continua legível', () => {
  store.kick.accounts.push({ id: 1, token: 'tok-kick' });
  store.saveKick();
  assert.ok(isEncrypted(raw('kick.json')));
  assert.equal(store.readJson(path.join(dataDir, 'kick.json'), null).accounts[0].token, 'tok-kick');
  store.saveConfig();
  assert.ok(!isEncrypted(raw('config.json')));
  assert.ok(Array.isArray(raw('config.json').channels));
});

test('a chave sai do ambiente depois de lida', () => {
  assert.equal(process.env.IDLELIVE_DATA_KEY, undefined);
});
