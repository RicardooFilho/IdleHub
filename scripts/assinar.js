// Assina o instalador gerado por `npm run release` e sobe a assinatura (<instalador>.sig) no rascunho da release.
// Uso: `npm run release` e depois `npm run assinar`. Só então publique o rascunho no GitHub.
// Precisa da chave privada (scripts/gerar-chave.js) e do GitHub CLI (`gh`) logado; sem o gh, o .sig fica em dist/
// para você anexar na release à mão.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { releaseMessage, sha512File, signRelease, verifyRelease } = require('../src/main/updatesig');

(async () => {
  const root = path.join(__dirname, '..');
  const { version } = require('../package.json');
  const keyFile = path.join(process.env.IDLEHUB_SIGN_DIR || path.join(os.homedir(), '.idlehub-assinatura'), 'chave-privada.pem');
  const pub = require('../src/main/update-key.json').publicKey;
  if (!fs.existsSync(keyFile)) throw new Error(`não achei a chave privada em ${keyFile} (rode npm run gerar-chave)`);
  if (!pub) throw new Error('src/main/update-key.json está sem a chave pública (rode npm run gerar-chave)');

  // O latest.yml diz qual é o instalador desta versão e o sha512 que os apps vão baixar.
  const yml = fs.readFileSync(path.join(root, 'dist', 'latest.yml'), 'utf8');
  const ymlVersion = /^version:\s*(.+)$/m.exec(yml)?.[1].trim();
  const file = /^path:\s*(.+)$/m.exec(yml)?.[1].trim().replace(/^['"]|['"]$/g, '');
  const ymlSha = /^sha512:\s*(.+)$/m.exec(yml)?.[1].trim();
  if (ymlVersion !== version) throw new Error(`dist/latest.yml é da versão ${ymlVersion}, mas o package.json está na ${version}`);
  // No GitHub (e no latest.yml) o nome vem com "-" no lugar dos espaços; em dist/ fica o nome do electron-builder.
  const local = [file, `IdleHub Setup ${version}.exe`].map((f) => path.join(root, 'dist', f)).find((f) => fs.existsSync(f));
  if (!local) throw new Error(`não achei o instalador ${file} em dist/`);
  const sha512 = await sha512File(local);
  if (sha512 !== ymlSha) throw new Error('o instalador em dist/ não bate com o latest.yml (gere de novo com npm run release)');

  const msg = releaseMessage({ version, file, sha512 });
  const sig = signRelease(fs.readFileSync(keyFile, 'utf8'), msg);
  if (!verifyRelease(pub, msg, sig)) throw new Error('a chave privada não é a par da chave pública do app (update-key.json)');
  const out = path.join(root, 'dist', `${file}.sig`);
  fs.writeFileSync(out, sig + '\n');
  console.log(`Assinado: ${out}`);

  try {
    execFileSync('gh', ['release', 'upload', `v${version}`, out, '--clobber', '--repo', 'RicardooFilho/IdleHub'], { stdio: 'inherit' });
    console.log(`Assinatura enviada para a release v${version}. Agora é só publicar o rascunho.`);
  } catch {
    console.log(`Não consegui enviar pelo gh. Anexe ${path.basename(out)} na release v${version} à mão antes de publicar.`);
  }
})().catch((err) => {
  console.error(`Não assinei: ${err.message}`);
  process.exit(1);
});
