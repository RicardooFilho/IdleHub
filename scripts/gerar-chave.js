// Gera a chave de assinatura das releases (Ed25519). Rode UMA vez: `npm run gerar-chave`.
// - A chave privada vai para %USERPROFILE%\.idlehub-assinatura\chave-privada.pem (nunca para o repositório).
//   Guarde uma cópia numa Nota segura do gerenciador de senhas e num pendrive: sem ela, não dá para lançar versões
//   que os apps já instalados aceitem.
// - A chave pública é gravada em src/main/update-key.json (essa vai no repositório e no app).
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = process.env.IDLEHUB_SIGN_DIR || path.join(os.homedir(), '.idlehub-assinatura');
const priv = path.join(dir, 'chave-privada.pem');
const pubFile = path.join(__dirname, '..', 'src', 'main', 'update-key.json');

if (fs.existsSync(priv)) {
  console.error(`Já existe uma chave em ${priv}. Não gerei outra: trocar a chave faz os apps instalados recusarem as próximas versões.`);
  process.exit(1);
}
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(priv, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
const pub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
fs.writeFileSync(pubFile, JSON.stringify({ publicKey: pub }, null, 2) + '\n');
console.log(`Chave privada: ${priv}`);
console.log('Faça já as duas cópias de segurança dela (gerenciador de senhas e pendrive).');
console.log(`Chave pública gravada em src/main/update-key.json: ${pub}`);
console.log('Faça o commit desse arquivo. A partir da próxima versão, o app só instala atualização assinada.');
