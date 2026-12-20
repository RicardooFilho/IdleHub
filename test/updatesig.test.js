const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { releaseMessage, sha512File, signRelease, verifyRelease, loadPublicKey } = require('../src/main/updatesig');

const pair = () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return { pub: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), priv: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
};

test('assinatura certa passa; outro arquivo, versão, nome ou chave não', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sig-')), 'IdleHub-Setup-1.2.3.exe');
  fs.writeFileSync(f, 'instalador');
  const sha512 = await sha512File(f);
  assert.strictEqual(sha512, crypto.createHash('sha512').update('instalador').digest('base64'));
  const k = pair();
  const msg = releaseMessage({ version: '1.2.3', file: 'IdleHub-Setup-1.2.3.exe', sha512 });
  const sig = signRelease(k.priv, msg);
  assert.ok(verifyRelease(k.pub, msg, sig));
  assert.ok(!verifyRelease(k.pub, releaseMessage({ version: '1.2.4', file: 'IdleHub-Setup-1.2.3.exe', sha512 }), sig));
  assert.ok(!verifyRelease(k.pub, releaseMessage({ version: '1.2.3', file: 'Outro.exe', sha512 }), sig));
  const other = crypto.createHash('sha512').update('trocado').digest('base64');
  assert.ok(!verifyRelease(k.pub, releaseMessage({ version: '1.2.3', file: 'IdleHub-Setup-1.2.3.exe', sha512: other }), sig));
  assert.ok(!verifyRelease(pair().pub, msg, sig));
  assert.ok(!verifyRelease(k.pub, msg, 'lixo'));
  assert.ok(!verifyRelease('chave-quebrada', msg, sig));
});

test('releaseMessage recusa dados estranhos', () => {
  const sha512 = crypto.createHash('sha512').update('x').digest('base64');
  assert.throws(() => releaseMessage({ version: 'v1', file: 'a.exe', sha512 }));
  assert.throws(() => releaseMessage({ version: '1.0.0', file: '../a.exe', sha512 }));
  assert.throws(() => releaseMessage({ version: '1.0.0', file: 'a.exe', sha512: 'curto' }));
});

test('sem chave pública no app, loadPublicKey devolve null', () => {
  assert.strictEqual(loadPublicKey(), null);
});
