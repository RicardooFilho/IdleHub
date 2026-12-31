// Persistência: config.json (canais, que começam pelo parceiros.json), kick.json (Kick e navegador) e points.json (contas de pontos da Twitch).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseKey, isEncrypted, encryptJson, decryptJson } from './secret.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// Pasta dos arquivos de dados. Os testes trocam por uma pasta temporária, para nunca tocar nas contas reais.
export const DATA_DIR = process.env.IDLELIVE_DATA_DIR ? path.resolve(process.env.IDLELIVE_DATA_DIR) : ROOT;
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const KICK_FILE = path.join(DATA_DIR, 'kick.json');
const POINTS_FILE = path.join(DATA_DIR, 'points.json');
const LOLIDLE_FILE = path.join(DATA_DIR, 'lolidle.json');
const ONEPIECE_FILE = path.join(DATA_DIR, 'onepiece.json');
const DIGIIDLE_FILE = path.join(DATA_DIR, 'digiidle.json');
const CRAFTIDLE_FILE = path.join(DATA_DIR, 'craftidle.json');
const NARUTOIDLE_FILE = path.join(DATA_DIR, 'narutoidle.json');

export const MAX_ACCOUNTS = 4; // contas de pontos, na Twitch e na Kick
export const MAX_LOL_ACCOUNTS = 5; // contas do LoLdle: até 5 no chat da Twitch e até 5 na Kick
export const MAX_OP_ACCOUNTS = 2; // contas de pontos do One Piece: até 2 na Twitch e até 2 na Kick
export const MAX_DIGI_ACCOUNTS = 4; // contas do DigiIdle: até 4 no chat da Twitch e até 4 na Kick
export const MAX_CRAFT_ACCOUNTS = 4; // contas de pontos do CraftIdle: até 4 na Twitch e até 4 na Kick
export const MAX_NARUTO_ACCOUNTS = 4; // contas de pontos do NarutoIdle: até 4 na Twitch e até 4 na Kick

// Chave dos arquivos com tokens (src/secret.js). Só o IdleHub manda; sai do ambiente logo aqui, para nenhum
// processo filho (navegador do botão ▶) herdar.
const KEY = parseKey(process.env.IDLELIVE_DATA_KEY);
delete process.env.IDLELIVE_DATA_KEY;
const SECRET_FILES = new Set([KICK_FILE, POINTS_FILE, LOLIDLE_FILE, ONEPIECE_FILE, DIGIIDLE_FILE, CRAFTIDLE_FILE, NARUTOIDLE_FILE]);
const isSecret = (file) => !!KEY && SECRET_FILES.has(path.resolve(file));

// Lê um JSON. Se o arquivo estiver quebrado (ex.: o PC desligou no meio de uma gravação antiga), guarda uma cópia
// com ".quebrado" no nome e segue com o valor padrão, em vez de o painel não abrir.
export function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    return setAside(file, 'quebrado', `estava quebrado (${err.message})`, fallback);
  }
  if (isEncrypted(data)) {
    // Sem a chave certa (Windows reinstalado, pasta de outro PC) não dá para abrir: guarda o arquivo e começa
    // de novo, em vez de gravar por cima. As contas precisam ser vinculadas de novo.
    if (!KEY) return setAside(file, 'sem-chave', 'está criptografado e só abre no IdleHub', fallback);
    try {
      return decryptJson(KEY, path.basename(file), data);
    } catch {
      return setAside(file, 'sem-chave', 'não abriu com a chave deste Windows', fallback);
    }
  }
  // Arquivo antigo (ou importado do IdleLive avulso) em texto puro: já grava criptografado.
  if (isSecret(file)) writeJson(file, data);
  return data;
}

function setAside(file, tag, why, fallback) {
  const copy = `${file}.${tag}-${Date.now()}`;
  fs.renameSync(file, copy);
  console.log(`${path.basename(file)} ${why}. Guardei uma cópia em ${path.basename(copy)} e comecei de novo.`);
  return fallback;
}

// Grava num arquivo temporário e troca de uma vez: fechar o painel no meio da gravação não deixa o arquivo pela metade.
export function writeJson(file, data, space = 2) {
  const tmp = `${file}.tmp`;
  const out = isSecret(file) ? encryptJson(KEY, path.basename(file), data) : data;
  fs.writeFileSync(tmp, JSON.stringify(out, null, space) + '\n');
  fs.renameSync(tmp, file);
}

// Listas de parceiros dos jogos. O parceiros.json vem em cada versão e o atualizador troca ele; o config.json é do
// jogador e nunca é trocado. Ao abrir, entra no config.json quem virou parceiro e sai quem deixou de ser.
export const PARTNER_LISTS = ['channels', 'kickChannels', 'lolidleChannels', 'lolidleKickChannels', 'onepieceChannels', 'onepieceKickChannels', 'digiidleChannels', 'digiidleKickChannels',
  'craftidleChannels', 'craftidleKickChannels', 'narutoidleChannels', 'narutoidleKickChannels'];
const PARTNERS_FILE = path.join(ROOT, 'parceiros.json');
// Mudanças desde a versão 1.5.0, a última antes do parceiros.json. Num config.json dessa época, que ainda não
// guarda a lista em "partners", é assim que se sabe o que mudou desde a versão que o jogador tinha.
const SINCE_V150 = { channels: { added: ['fnblol9', 'brtt'] }, kickChannels: { added: ['brtt'], removed: ['yulla'] } };

// Junta a lista do jogador com a dos parceiros. "base" é a lista de parceiros da última vez que juntou: só entra quem
// virou parceiro depois dela e só sai quem deixou de ser. Canal que o jogador tirou ou adicionou à mão continua assim.
export function mergePartners(list, base, partners) {
  const added = partners.filter((c) => !base.includes(c) && !list.includes(c));
  const removed = list.filter((c) => base.includes(c) && !partners.includes(c));
  return { list: [...list.filter((c) => !removed.includes(c)), ...added], added, removed };
}

// Aplica o parceiros.json no config. Devolve { lista: { added, removed } } só com o que mudou.
// fresh: true (config sem nenhuma lista) ou a lista das chaves que ainda não existiam no config (jogo novo numa
// instalação antiga): essas começam com todos os parceiros.
export function applyPartners(cfg, partners, fresh) {
  const changes = {};
  for (const key of PARTNER_LISTS) {
    const now = partners[key];
    if (!Array.isArray(now)) continue;
    if (fresh === true || (Array.isArray(fresh) && fresh.includes(key))) {
      cfg[key] = [...now];
    } else {
      const since = SINCE_V150[key] ?? {};
      const base = cfg.partners?.[key] ?? [...now.filter((c) => !since.added?.includes(c)), ...(since.removed ?? [])];
      const merged = mergePartners(cfg[key], base, now);
      cfg[key] = merged.list;
      if (merged.added.length || merged.removed.length) changes[key] = { added: merged.added, removed: merged.removed };
    }
    cfg.partners = { ...cfg.partners, [key]: [...now] };
  }
  return changes;
}

export const config = readJson(CONFIG_FILE, {});
// Sem nenhuma lista (instalação nova ou config.json quebrado): começa com todos os parceiros.
// Lista que falta num config antigo (jogo que entrou depois) também começa com todos os parceiros dela.
const missingLists = PARTNER_LISTS.filter((key) => !Array.isArray(config[key]));
const fresh = missingLists.length === PARTNER_LISTS.length || missingLists;
config.channels ??= [];
config.kickChannels ??= [];
config.lolidleChannels ??= []; // canais da Twitch do LoLdle (só presença no chat)
config.lolidleKickChannels ??= []; // canais da Kick do LoLdle (pontos do canal, como no Pokeidle)
config.onepieceChannels ??= []; // canais da Twitch do One Piece (pontos do canal, como no Pokeidle)
config.onepieceKickChannels ??= []; // canais da Kick do One Piece
config.digiidleChannels ??= []; // canais da Twitch do DigiIdle (só presença no chat, como no LoLdle)
config.digiidleKickChannels ??= []; // canais da Kick do DigiIdle (pontos do canal, como no Pokeidle)
config.craftidleChannels ??= []; // canais da Twitch do CraftIdle (pontos do canal, como no One Piece)
config.craftidleKickChannels ??= []; // canais da Kick do CraftIdle
config.narutoidleChannels ??= []; // canais da Twitch do NarutoIdle (pontos do canal, como no One Piece)
config.narutoidleKickChannels ??= []; // canais da Kick do NarutoIdle
const partnersBefore = JSON.stringify(config.partners);
// O que entrou e saiu da lista ao abrir, para o servidor avisar no painel.
export const partnerChanges = applyPartners(config, readJson(PARTNERS_FILE, {}), fresh);
if (JSON.stringify(config.partners) !== partnersBefore) writeJson(CONFIG_FILE, config);

// { clientId, clientSecret, browser: 'chrome' | 'brave' | 'edge', accounts: [{ id, username, token, profile, needsRelink }], lolidleAccounts: [...], onepieceAccounts: [...], digiidleAccounts: [...], craftidleAccounts: [...], narutoidleAccounts: [...] }
// App da Kick (opcional), navegador do botão ▶ e as contas da Kick que juntam pontos (login pelo token da conta):
// accounts nos canais do Pokeidle, lolidleAccounts nos do LoLdle, onepieceAccounts nos do One Piece, digiidleAccounts nos do DigiIdle,
// craftidleAccounts nos do CraftIdle e narutoidleAccounts nos do NarutoIdle.
export const kick = readJson(KICK_FILE, {});
delete kick.profiles; // perfis das janelas antigas da Kick, que não existem mais
kick.accounts ??= [];
kick.lolidleAccounts ??= [];
kick.onepieceAccounts ??= [];
kick.digiidleAccounts ??= [];
kick.craftidleAccounts ??= [];
kick.narutoidleAccounts ??= [];

// [{ login, userId, accessToken, refreshToken, deviceId, needsRelink, streakDone: [ids das lives com a sequência garantida] }]
// Contas que juntam pontos do canal (login do app de TV da Twitch). Versões antigas guardavam uma conta só, como objeto.
const savedPoints = readJson(POINTS_FILE, []);
export const pointsAccounts = Array.isArray(savedPoints) ? savedPoints : savedPoints.accessToken ? [savedPoints] : [];

// { accounts: [{ id, login, userId, accessToken, refreshToken, needsRelink }] }
// Contas da Twitch que ficam no chat dos canais do LoLdle (login do app de TV, só com permissão de ler o chat).
export const lolidle = readJson(LOLIDLE_FILE, {});
lolidle.accounts ??= [];

// { accounts: [...] }: contas de pontos da Twitch do One Piece, no mesmo formato do points.json.
export const onepiece = readJson(ONEPIECE_FILE, {});
onepiece.accounts ??= [];

// { accounts: [...] }: contas de pontos da Twitch do CraftIdle e do NarutoIdle, no mesmo formato do onepiece.json.
export const craftidle = readJson(CRAFTIDLE_FILE, {});
craftidle.accounts ??= [];
export const narutoidle = readJson(NARUTOIDLE_FILE, {});
narutoidle.accounts ??= [];

// { accounts: [...] }: contas da Twitch no chat dos canais do DigiIdle, no mesmo formato do lolidle.json.
export const digiidle = readJson(DIGIIDLE_FILE, {});
digiidle.accounts ??= [];

export const saveConfig = () => writeJson(CONFIG_FILE, config);
export const saveLolidle = () => writeJson(LOLIDLE_FILE, lolidle);
export const saveKick = () => writeJson(KICK_FILE, kick);
export const savePoints = () => writeJson(POINTS_FILE, pointsAccounts);
export const saveOnepiece = () => writeJson(ONEPIECE_FILE, onepiece);
export const saveDigiidle = () => writeJson(DIGIIDLE_FILE, digiidle);
export const saveCraftidle = () => writeJson(CRAFTIDLE_FILE, craftidle);
export const saveNarutoidle = () => writeJson(NARUTOIDLE_FILE, narutoidle);

// Jogos do painel (Configurações → Jogos). Ficam em config.games só quando alguém mexe: sem a chave, o jogo está ligado.
export const GAMES = ['pokeidle', 'lolidle', 'onepieceidle', 'digiidle', 'craftidle', 'narutoidle'];
export const gameEnabled = (game) => config.games?.[game] !== false;
export function setGameEnabled(game, enabled) {
  if (!GAMES.includes(game)) throw new Error('Jogo desconhecido');
  config.games = { ...config.games, [game]: !!enabled };
  saveConfig();
}

// Descanso diário das contas de pontos (5h–8h de Brasília). Sem a chave, fica ligado.
export const restEnabled = () => config.rest !== false;
export function setRestConfig(enabled) {
  config.rest = !!enabled;
  saveConfig();
}

export const normalizeChannel = (name) => String(name).trim().toLowerCase().replace(/^#/, '');
