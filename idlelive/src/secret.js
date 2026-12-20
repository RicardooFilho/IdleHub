// Criptografia dos arquivos com tokens (points.json, kick.json…), só dentro do IdleHub.
// O IdleHub guarda a chave com a proteção do Windows (safeStorage) e entrega ela na variável IDLELIVE_DATA_KEY.
// Assim, quem copiar a pasta de dados (backup, OneDrive, outro PC) não lê os tokens. No IdleLive avulso não há
// chave e tudo continua em JSON puro, como sempre.
import crypto from 'node:crypto';

const MARK = 'idleliveEnc'; // campo que marca um arquivo criptografado

// Chave em hexadecimal (32 bytes). Qualquer outra coisa = sem chave.
export function parseKey(hex) {
  return typeof hex === 'string' && /^[0-9a-f]{64}$/i.test(hex) ? Buffer.from(hex, 'hex') : null;
}

export const isEncrypted = (obj) => !!obj && typeof obj === 'object' && obj[MARK] === 1;

// AES-256-GCM. "name" (nome do arquivo) entra como dado autenticado: trocar um arquivo pelo outro não abre.
export function encryptJson(key, name, data) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(name));
  const body = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
  return { [MARK]: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: body.toString('base64') };
}

// Lança erro se a chave for outra ou o arquivo tiver sido mexido.
export function decryptJson(key, name, obj) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(obj.iv, 'base64'));
  decipher.setAAD(Buffer.from(name));
  decipher.setAuthTag(Buffer.from(obj.tag, 'base64'));
  const text = Buffer.concat([decipher.update(Buffer.from(obj.data, 'base64')), decipher.final()]).toString('utf8');
  return JSON.parse(text);
}
