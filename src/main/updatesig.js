// Releases assinadas (Ed25519): o instalador só é instalado se a assinatura bater com a chave pública que vem no
// app (update-key.json). Assina-se a frase "idlehub-release:v1:<versão>:<arquivo>:<sha512 base64>", então trocar o
// arquivo, a versão ou o nome invalida a assinatura. A chave privada fica só com quem publica
// (%USERPROFILE%\.idlehub-assinatura, scripts/gerar-chave.js); `npm run assinar` assina e sobe o .sig na release.
const crypto = require('crypto');
const fs = require('fs');

const PREFIX = 'idlehub-release:v1';

function releaseMessage({ version, file, sha512 }) {
  if (!/^\d+\.\d+\.\d+([-.][0-9a-z.-]+)?$/i.test(String(version))) throw new Error('versão inválida');
  if (!file || /[\\/:]/.test(file)) throw new Error('nome de arquivo inválido');
  if (!/^[A-Za-z0-9+/]{86}==$/.test(String(sha512))) throw new Error('sha512 inválido');
  return Buffer.from(`${PREFIX}:${version}:${file}:${sha512}`, 'utf8');
}

// SHA-512 do arquivo em base64 (o mesmo formato do latest.yml do electron-builder).
function sha512File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha512');
    fs.createReadStream(file)
      .on('data', (d) => h.update(d))
      .on('error', reject)
      .on('end', () => resolve(h.digest('base64')));
  });
}

// publicKey: SPKI DER em base64 (o que fica no update-key.json).
function publicKeyFrom(b64) {
  return crypto.createPublicKey({ key: Buffer.from(String(b64), 'base64'), format: 'der', type: 'spki' });
}

function signRelease(privateKeyPem, msg) {
  return crypto.sign(null, msg, crypto.createPrivateKey(privateKeyPem)).toString('base64');
}

function verifyRelease(publicKeyB64, msg, signatureB64) {
  try {
    const sig = Buffer.from(String(signatureB64).trim(), 'base64');
    if (sig.length !== 64) return false;
    return crypto.verify(null, msg, publicKeyFrom(publicKeyB64), sig);
  } catch {
    return false;
  }
}

// Chave pública do app (null enquanto ninguém gerou: aí as atualizações seguem sem assinatura, como antes).
function loadPublicKey() {
  try {
    const k = require('./update-key.json').publicKey;
    return typeof k === 'string' && k.length > 40 ? k : null;
  } catch {
    return null;
  }
}

module.exports = { PREFIX, releaseMessage, sha512File, publicKeyFrom, signRelease, verifyRelease, loadPublicKey };
