// Importar contas do PokeIdle do IdleDeck (outro app de contas, da Microsoft Store).
// O login do PokeIdle fica no localStorage da página (chave "sessao": { nick, token }), e o IdleDeck é Electron
// como nós: cada conta é uma pasta em Partitions/<conta>/Local Storage/leveldb.
// Em vez de ler o LevelDB na mão, copiamos só o "Local Storage" da conta para uma pasta temporária, abrimos a
// cópia como sessão do Electron e lemos o localStorage numa página em branco servida no endereço do PokeIdle:
// todo pedido https dessa sessão responde a página em branco, então nada sai para a internet e o jogo não roda.
// Para gravar, o mesmo truque na partição da conta do IdleHub, com ela dormindo.
// O token nunca vai para a interface: ela só recebe o nick e a validade.
const fs = require('fs');
const path = require('path');

const ORIGIN = 'https://pokeidle.io';
const BLANK = '<!doctype html><meta charset="utf-8"><title>IdleHub</title>';
const MAX_ITEMS = 200; // chaves do localStorage do PokeIdle levadas por conta
const MAX_VALUE = 256 * 1024;
const LOAD_TIMEOUT_MS = 15000;

// Pastas de dados do IdleDeck: a da Microsoft Store (Packages\MacedoTI.IdleDeck_*) e, se existir, a de instalação comum.
function findRoots({ localAppData = process.env.LOCALAPPDATA, appData = process.env.APPDATA } = {}) {
  const roots = [];
  const pkgs = localAppData && path.join(localAppData, 'Packages');
  try {
    for (const name of fs.readdirSync(pkgs)) {
      if (/^MacedoTI\.IdleDeck_/i.test(name)) roots.push(path.join(pkgs, name, 'LocalCache', 'Roaming', 'IdleDeck'));
    }
  } catch {}
  if (appData) roots.push(path.join(appData, 'IdleDeck'));
  return roots.filter((r) => fs.existsSync(path.join(r, 'Partitions')));
}

// Contas (pastas de Partitions) que têm localStorage.
function listProfiles(roots) {
  const out = [];
  for (const root of roots) {
    let names = [];
    try {
      names = fs.readdirSync(path.join(root, 'Partitions')).sort();
    } catch {}
    for (const name of names) {
      const dir = path.join(root, 'Partitions', name);
      if (fs.existsSync(path.join(dir, 'Local Storage', 'leveldb'))) out.push({ root, name, dir });
    }
  }
  return out;
}

// Validade (exp, em segundos) do JWT, sem conferir assinatura: só para mostrar "vence em" e avisar se já venceu.
function jwtExp(token) {
  try {
    const part = String(token).split('.')[1];
    const exp = Number(JSON.parse(Buffer.from(part, 'base64url').toString('utf8')).exp);
    return Number.isFinite(exp) && exp > 0 ? exp : 0;
  } catch {
    return 0;
  }
}

// Confere o valor de "sessao". Devolve { nick, exp, expired } ou null se não for um login do PokeIdle.
function parseSession(raw, now = Date.now()) {
  let s;
  try {
    s = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!s || typeof s.nick !== 'string' || typeof s.token !== 'string') return null;
  const nick = s.nick.trim().slice(0, 40);
  if (!nick || !s.token || s.token.length > 8192) return null;
  const exp = jwtExp(s.token);
  return { nick, exp, expired: !!exp && exp * 1000 <= now };
}

// Só chaves e valores de texto, com limite: o que vem de outro app é tratado como dado.
function cleanItems(items) {
  if (!items || typeof items !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(items).slice(0, MAX_ITEMS)) {
    if (typeof k === 'string' && k.length <= 200 && typeof v === 'string' && v.length <= MAX_VALUE) out[k] = v;
  }
  return out;
}

// Copia só o "Local Storage" da conta (sem o LOCK, que fica preso se o IdleDeck estiver aberto).
function copyLocalStorage(profileDir, dest) {
  const src = path.join(profileDir, 'Local Storage');
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(src, path.join(dest, 'Local Storage'), { recursive: true, filter: (p) => path.basename(p) !== 'LOCK' });
}

// Roda fn(webContents) numa página em branco no endereço do PokeIdle, dentro da sessão ses. Nenhum pedido sai
// para a internet enquanto isso (protocol.handle responde tudo), e a sessão volta ao normal no fim.
async function onBlankOrigin({ BrowserWindow }, ses, fn) {
  ses.protocol.handle('https', () => new Response(BLANK, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
  let win = null;
  try {
    // Um service worker antigo do jogo responderia no lugar da página em branco.
    await ses.clearStorageData({ origin: ORIGIN, storages: ['serviceworkers', 'cachestorage'] }).catch(() => {});
    win = new BrowserWindow({ show: false, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    let timer;
    await Promise.race([
      win.webContents.loadURL(`${ORIGIN}/`),
      new Promise((_, rej) => (timer = setTimeout(() => rej(new Error('a página não abriu')), LOAD_TIMEOUT_MS))),
    ]).finally(() => clearTimeout(timer));
    return await fn(win.webContents);
  } finally {
    if (win && !win.isDestroyed()) win.destroy();
    ses.protocol.unhandle('https');
  }
}

const READ_JS = `(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; })()`;
const writeJs = (items) => `(() => { localStorage.clear(); const o = ${JSON.stringify(items)}; for (const k in o) localStorage.setItem(k, o[k]); return localStorage.length; })()`;

// tmpRoot: pasta só nossa para as cópias (apagada ao abrir o app, porque as sessões abertas prendem os arquivos).
function createIdleDeckImporter({ electron, tmpRoot, roots = null, log = () => {} }) {
  const { session } = electron;
  let found = new Map(); // id -> { label, nick, exp, expired, items } (o token fica só aqui)

  const cleanup = () => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {}
  };

  async function readProfile(p, i) {
    const dir = path.join(tmpRoot, `${Date.now()}-${i}`);
    copyLocalStorage(p.dir, dir);
    const ses = session.fromPath(dir, { cache: false });
    const items = cleanItems(await onBlankOrigin(electron, ses, (wc) => wc.executeJavaScript(READ_JS, true)));
    const s = items.sessao && parseSession(items.sessao);
    return s ? { label: p.name, ...s, items } : null;
  }

  // Procura as contas. Devolve só o que a tela pode mostrar.
  async function scan() {
    found = new Map();
    const list = listProfiles(roots || findRoots());
    for (const [i, p] of list.entries()) {
      try {
        const r = await readProfile(p, i);
        if (r) found.set(`d${i}`, r);
      } catch (err) {
        log(`não consegui ler ${p.name}: ${err.message}`);
      }
    }
    return { installed: list.length > 0, accounts: [...found].map(([id, r]) => ({ id, label: r.label, nick: r.nick, exp: r.exp, expired: r.expired })) };
  }

  // Grava o login encontrado na partição de uma conta do IdleHub (que precisa estar dormindo).
  async function apply(id, partition) {
    const r = found.get(id);
    if (!r) throw new Error('conta do IdleDeck não encontrada: procure de novo');
    const ses = session.fromPartition(partition);
    const n = await onBlankOrigin(electron, ses, (wc) => wc.executeJavaScript(writeJs(r.items), true));
    if (!n) throw new Error('o login não foi gravado');
    return { nick: r.nick };
  }

  return { scan, apply, cleanup, forget: () => (found = new Map()) };
}

module.exports = { ORIGIN, findRoots, listProfiles, jwtExp, parseSession, cleanItems, copyLocalStorage, createIdleDeckImporter };
