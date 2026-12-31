// Painel local + orquestração: status das lives da Twitch e da Kick e o farm de pontos do canal nas duas.
// Uso: npm start  →  http://localhost:3000
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, partnerChanges, kick, pointsAccounts, onepiece, digiidle, craftidle, narutoidle, saveConfig, saveKick, savePoints, saveOnepiece, saveDigiidle, saveCraftidle, saveNarutoidle, normalizeChannel, MAX_ACCOUNTS, MAX_OP_ACCOUNTS, MAX_DIGI_ACCOUNTS, MAX_CRAFT_ACCOUNTS, MAX_NARUTO_ACCOUNTS, GAMES, gameEnabled, setGameEnabled, restEnabled, setRestConfig } from './src/store.js';
import { fetchLive, fetchRewards, isNetworkError } from './src/twitch.js';
import { fetchKickLive, fetchKickChannel, fetchKickRewards, resetKickToken } from './src/kick.js';
import { RewardCheck } from './src/rewards.js';
import { planBulk, bulkChannels } from './src/bulk.js';
import { installedBrowsers, browserName, listProfiles, openInProfile } from './src/browser.js';
import { saveStats, saveStatsAndExit, pointsHistory } from './src/stats.js';
import { autostartEnabled, setAutostart } from './src/autostart.js';
import { PointsMiner } from './src/points.js';
import { KickMiner } from './src/kickpoints.js';
import { LolIdleMiner } from './src/lolidle.js';
import { sleep, setRestEnabled } from './src/human.js';
import { addEvent, recentEvents } from './src/events.js';
import { Updater } from './src/update.js';
import { readJsonBody } from './src/body.js';
import { createAuth } from './src/auth.js';

const PORT = Number(process.env.PORT) || 3000;
const LIVE_INTERVAL = 60 * 1000;
const TOKEN_INTERVAL = 30 * 60 * 1000;
// O botão "Reiniciar servidor" só funciona quando o painel foi aberto pelo iniciar.bat, que repete ao receber esse código.
const RESTART_CODE = 75;
// Dentro do IdleHub (app de PC), o próprio app reabre o servidor, atualiza tudo e cuida de iniciar com o Windows.
const EMBEDDED = process.env.IDLELIVE_EMBEDDED === '1';
const CAN_RESTART = process.env.IDLELIVE_LAUNCHER === '1' || EMBEDDED;
const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const PANEL_FILE = path.join(PUBLIC_DIR, 'index.html');
const FAVICON_FILE = path.join(PUBLIC_DIR, 'favicon.ico');
// Senha da API, só dentro do IdleHub (src/auth.js). Sai do ambiente para nenhum processo filho herdar.
const auth = createAuth(process.env.IDLELIVE_API_TOKEN);
delete process.env.IDLELIVE_API_TOKEN;

// Descanso das contas (Configurações → Geral): vale antes de qualquer conta começar.
setRestEnabled(restEnabled());

const log = (msg) => console.log(`[${new Date().toLocaleTimeString('pt-BR')}] ${msg}`);

// Parceiros que entraram ou saíram com a versão nova (src/store.js): avisa no painel o que mudou na lista.
const PARTNER_NAMES = {
  channels: ['twitch', 'Pokeidle'], kickChannels: ['kick', 'Pokeidle'], lolidleChannels: ['twitch', 'LoLdle'], lolidleKickChannels: ['kick', 'LoLdle'],
  onepieceChannels: ['twitch', 'One Piece'], onepieceKickChannels: ['kick', 'One Piece'], digiidleChannels: ['twitch', 'DigiIdle'],
  digiidleKickChannels: ['kick', 'DigiIdle'], craftidleChannels: ['twitch', 'CraftIdle'], craftidleKickChannels: ['kick', 'CraftIdle'],
  narutoidleChannels: ['twitch', 'NarutoIdle'], narutoidleKickChannels: ['kick', 'NarutoIdle'],
};
const GAME_NAMES = { pokeidle: 'Pokeidle', lolidle: 'LoLdle', onepieceidle: 'One Piece', digiidle: 'DigiIdle', craftidle: 'CraftIdle', narutoidle: 'NarutoIdle' };
for (const [key, { added, removed }] of Object.entries(partnerChanges)) {
  const [platform, game] = PARTNER_NAMES[key];
  const parts = [added.length && `entrou ${added.join(', ')}`, removed.length && `saiu ${removed.join(', ')}`].filter(Boolean);
  // O começo do texto diz ao painel de que jogo é (os do Pokeidle não têm prefixo).
  const prefix = game === 'Pokeidle' ? '' : `${game}: `;
  const text = `${prefix}Parceiros do ${game} atualizados: ${parts.join('; ')}`;
  log(`${text} (${platform === 'twitch' ? 'Twitch' : 'Kick'})`);
  addEvent({ kind: 'good', platform, text });
}

let live = new Map(); // canal -> { viewers, userId, streamId }
let liveError = null; // mensagem da última falha, para o aviso no painel
let liveOffline = false; // a última falha foi falta de internet?
// Pontos da Twitch: Pokeidle (até 4 contas), One Piece (até 2), CraftIdle e NarutoIdle (até 4), com contas e canais próprios.
// Uma conta não fica em dois jogos ao mesmo tempo (a Twitch só conta 2 lives por conta).
const miner = new PointsMiner({ log });
const opMiner = new PointsMiner({ log, game: 'onepieceidle', saved: onepiece.accounts, save: saveOnepiece, max: MAX_OP_ACCOUNTS });
const craftMiner = new PointsMiner({ log, game: 'craftidle', saved: craftidle.accounts, save: saveCraftidle, max: MAX_CRAFT_ACCOUNTS });
const narutoMiner = new PointsMiner({ log, game: 'narutoidle', saved: narutoidle.accounts, save: saveNarutoidle, max: MAX_NARUTO_ACCOUNTS });
const twitchMiners = [miner, opMiner, craftMiner, narutoMiner];
for (const m of twitchMiners) m.isTaken = (id) => twitchMiners.find((o) => o !== m && o.has(id))?.text.where ?? false;
// Contas da Kick: Pokeidle, LoLdle, One Piece, DigiIdle, CraftIdle e NarutoIdle, as mesmas regras com contas e canais próprios.
// Uma conta não fica em dois jogos ao mesmo tempo (a Kick só conta 2 lives por conta).
const kickMiner = new KickMiner({ log });
const lolKickMiner = new KickMiner({ log, game: 'lolidle', saved: kick.lolidleAccounts, autoRedeem: true });
const opKickMiner = new KickMiner({ log, game: 'onepieceidle', saved: kick.onepieceAccounts });
const digiKickMiner = new KickMiner({ log, game: 'digiidle', saved: kick.digiidleAccounts });
const craftKickMiner = new KickMiner({ log, game: 'craftidle', saved: kick.craftidleAccounts });
const narutoKickMiner = new KickMiner({ log, game: 'narutoidle', saved: kick.narutoidleAccounts });
const kickMiners = [kickMiner, lolKickMiner, opKickMiner, digiKickMiner, craftKickMiner, narutoKickMiner];
for (const m of kickMiners) m.isTaken = (id) => kickMiners.find((o) => o !== m && o.has(id))?.text.where ?? false;
// Jogos de pontos na Twitch e na Kick, iguais ao Pokeidle (One Piece, CraftIdle e NarutoIdle): o miner de cada
// plataforma, as listas de canais, a chave no state e as rotas do painel (/api/<points>, /api/<channels>, /api/<kick>).
const PAIR_GAMES = {
  onepieceidle: { state: 'onepiece', twitch: opMiner, kick: opKickMiner, twitchList: 'onepieceChannels', kickList: 'onepieceKickChannels', points: 'oppoints', channels: 'opchannels', kickRoute: 'opkick' },
  craftidle: { state: 'craftidle', twitch: craftMiner, kick: craftKickMiner, twitchList: 'craftidleChannels', kickList: 'craftidleKickChannels', points: 'craftpoints', channels: 'craftchannels', kickRoute: 'craftkick' },
  narutoidle: { state: 'narutoidle', twitch: narutoMiner, kick: narutoKickMiner, twitchList: 'narutoidleChannels', kickList: 'narutoidleKickChannels', points: 'narutopoints', channels: 'narutochannels', kickRoute: 'narutokick' },
};
const pairEntries = Object.entries(PAIR_GAMES);
// Presença no chat da Twitch: LoLdle e DigiIdle.
const lolMiner = new LolIdleMiner({ log });
const digiMiner = new LolIdleMiner({ log, game: 'digiidle', saved: digiidle, save: saveDigiidle, max: MAX_DIGI_ACCOUNTS });
const updater = new Updater({ log });

// Jogo desligado em Configurações → Jogos: as contas dele param e as lives dele não são consultadas.
function applyGames() {
  miner.setEnabled(gameEnabled('pokeidle'));
  kickMiner.setEnabled(gameEnabled('pokeidle'));
  lolMiner.setEnabled(gameEnabled('lolidle'));
  lolKickMiner.setEnabled(gameEnabled('lolidle'));
  for (const [game, g] of pairEntries) {
    g.twitch.setEnabled(gameEnabled(game));
    g.kick.setEnabled(gameEnabled(game));
  }
  digiMiner.setEnabled(gameEnabled('digiidle'));
  digiKickMiner.setEnabled(gameEnabled('digiidle'));
}
applyGames();

// ---------- Recompensas ----------

// Live sem recompensa do jogo na loja não é assistida (os pontos ali não servem), mas o canal fica na lista:
// a loja é lida de novo a cada 10 min e, se o streamer cadastrar a recompensa, as contas voltam a assistir.
// Só nos jogos de pontos; no LoLdle e no DigiIdle da Twitch o bônus vem da presença no chat (na Kick, dos pontos).
const rewardCheck = new RewardCheck({ fetchers: { twitch: fetchRewards, kick: fetchKickRewards } });
const noReward = (platform, game, channels) => rewardCheck.missing(platform, game, channels);

// Lê as lojas das lives dos jogos de pontos ligados e repassa para as contas. Roda em segundo plano.
function checkRewards(platform, lists, sync) {
  const channels = lists.filter(([game]) => gameEnabled(game)).flatMap(([, list, isLive]) => list.filter(isLive));
  rewardCheck.refresh(platform, channels).then((read) => read && sync()).catch((err) => log(`Erro ao ler as lojas: ${err.message}`));
}

// Plano do resgate em lote numa seção de pontos do painel (cada jogo e plataforma tem o seu lote, com as próprias
// contas), com as lojas lidas há no máximo 2 min. Os nomes são os do painel: 'twitch' e 'kick'
// (Pokeidle), 'optwitch' e 'opkick' (One Piece), 'crafttwitch' e 'craftkick' (CraftIdle), 'narutotwitch' e 'narutokick'
// (NarutoIdle), 'digikick' (DigiIdle) e 'lolkick' (LoLdle).
// Só nas lives no ar, menos no Pokeidle da Kick (offline: true): lá o resgate com o canal offline vale e o bônus
// chega no jogo, então entram também os canais offline onde a conta tem saldo (bulkChannels em src/bulk.js).
const BULK_SHOP_AGE = 2 * 60 * 1000;
const twitchSource = (game, m, listKey) => ({ game, site: 'twitch', miner: m, list: () => config[listKey], isLive: (c) => live.has(c),
  key: (a) => a.account.login, login: (a) => a.account.login });
const kickSource = (game, m, listKey, offline = false) => ({ game, site: 'kick', miner: m, list: () => config[listKey],
  isLive: (s) => !!kickLive.get(s)?.livestreamId, offline, key: (a) => String(a.account.id), login: (a) => a.account.username });
const BULK_SOURCES = {
  twitch: twitchSource('pokeidle', miner, 'channels'),
  kick: kickSource('pokeidle', kickMiner, 'kickChannels', true),
  optwitch: twitchSource('onepieceidle', opMiner, 'onepieceChannels'),
  opkick: kickSource('onepieceidle', opKickMiner, 'onepieceKickChannels'),
  crafttwitch: twitchSource('craftidle', craftMiner, 'craftidleChannels'),
  craftkick: kickSource('craftidle', craftKickMiner, 'craftidleKickChannels'),
  narutotwitch: twitchSource('narutoidle', narutoMiner, 'narutoidleChannels'),
  narutokick: kickSource('narutoidle', narutoKickMiner, 'narutoidleKickChannels'),
  digikick: kickSource('digiidle', digiKickMiner, 'digiidleKickChannels'),
  lolkick: kickSource('lolidle', lolKickMiner, 'lolidleKickChannels'),
};
async function bulkPlan(platformWanted, want, hours, exclude, only = []) {
  const source = BULK_SOURCES[platformWanted];
  if (!source || !gameEnabled(source.game)) return { items: [], missing: {} };
  const { game, site, miner: m, key, login } = source;
  const platform = platformWanted; // nos itens vai o nome do painel, que é como ele acha a rota de resgate da conta
  // Só a conta escolhida: cada conta é um jogador do jogo, e o bônus vai para quem resgata.
  const usable = m.accounts.filter((a) => !a.account.needsRelink && only.includes(`${platform}:${key(a)}`));
  const balanceOf = (c) => Math.max(0, ...usable.map((a) => a.channel(c).balance ?? 0));
  const channels = bulkChannels(source.list(), { isLive: source.isLive, offline: source.offline, balanceOf });
  if (!usable.length || !channels.length) return planBulk({ game, want, hours, shops: [], accounts: [] });
  await rewardCheck.refresh(site, channels, BULK_SHOP_AGE);
  const shops = channels.flatMap((channel) => {
    const rewards = rewardCheck.rewards(site, channel);
    return rewards ? [{ platform, channel, rewards }] : [];
  });
  const accounts = usable.map((a) => ({ platform, key: key(a), login: login(a), balances: Object.fromEntries(channels.map((c) => [c, a.channel(c).balance])) }));
  return planBulk({ game, want, hours, shops, accounts, exclude });
}

// ---------- Twitch ----------

const liveOf = (channels) => channels.filter((c) => live.has(c)).map((name) => ({ name, channelId: live.get(name).userId, broadcastId: live.get(name).streamId }));

function syncPoints() {
  miner.setNoReward(noReward('twitch', 'pokeidle', config.channels));
  miner.setLive(liveOf(config.channels), config.channels);
  for (const [game, g] of pairEntries) {
    g.twitch.setNoReward(noReward('twitch', game, config[g.twitchList]));
    g.twitch.setLive(liveOf(config[g.twitchList]), config[g.twitchList]);
  }
  lolMiner.setLive(config.lolidleChannels, live);
  digiMiner.setLive(config.digiidleChannels, live);
}

// Canais da Twitch de cada jogo (um canal pode estar em mais de uma lista).
const TWITCH_LISTS = { pokeidle: 'channels', lolidle: 'lolidleChannels', digiidle: 'digiidleChannels', ...Object.fromEntries(pairEntries.map(([game, g]) => [game, g.twitchList])) };

async function updateLive() {
  try {
    // Uma consulta só para os canais de todos os jogos ligados.
    const channels = Object.entries(TWITCH_LISTS).flatMap(([game, key]) => (gameEnabled(game) ? config[key] : []));
    live = channels.length ? await fetchLive([...new Set(channels)]) : new Map();
    liveError = null;
    liveOffline = false;
  } catch (err) {
    if (err.message !== liveError) addEvent({ kind: 'bad', platform: 'twitch', text: `não deu para ver quem está ao vivo (${err.message})` });
    liveError = err.message;
    liveOffline = isNetworkError(err);
    throw err;
  } finally {
    syncPoints();
    const isLive = (c) => live.has(c);
    checkRewards('twitch', [['pokeidle', config.channels, isLive], ...pairEntries.map(([game, g]) => [game, config[g.twitchList], isLive])], syncPoints);
  }
}

const safeUpdateLive = () => updateLive().catch((err) => log(`Erro ao checar lives: ${err.message}`));

// ---------- Kick ----------

let kickLive = new Map(); // slug -> { viewers, channelId, userId, livestreamId }
let kickError = null;
let kickOffline = false;
let kickScanAt = 0;
// Números do canal e da live, guardados por transmissão (startTime) para não pedir de novo a cada minuto.
const kickIds = new Map(); // slug -> { key, channelId, userId, livestreamId }
const KICK_SCAN_INTERVAL = 2 * 60 * 1000; // sem o app da Kick, checa canal por canal, então com menos frequência

// O app da Kick (API oficial) é opcional: ele diz quem está ao vivo num pedido só. Sem ele, o painel pergunta canal por canal.
const kickConfigured = () => !!(kick.clientId && kick.clientSecret);

// Canais da Kick de cada jogo (um canal pode estar em mais de uma lista).
const KICK_LISTS = { pokeidle: 'kickChannels', lolidle: 'lolidleKickChannels', digiidle: 'digiidleKickChannels', ...Object.fromEntries(pairEntries.map(([game, g]) => [game, g.kickList])) };
// Canais da Kick consultados: só os dos jogos ligados.
const kickChannelsToScan = () => [...new Set(Object.entries(KICK_LISTS).flatMap(([game, key]) => (gameEnabled(game) ? config[key] : [])))];

// Um canal com erro não derruba a lista inteira: ele fica de fora (ou com os números antigos) e os outros seguem.
// Só se todos falharem o erro sobe, para virar aviso no painel.
async function scanKickLive(slugs) {
  const next = new Map();
  const errors = [];
  if (kickConfigured()) {
    const official = await fetchKickLive(kick, slugs);
    for (const [slug, info] of official) {
      let ids = kickIds.get(slug);
      if (!ids || ids.key !== info.startTime) {
        try {
          ids = { key: info.startTime, ...(await fetchKickChannel(slug)) };
          // Live que acabou de começar pode ainda não ter número; tenta de novo na próxima vez.
          if (ids.livestreamId) kickIds.set(slug, ids);
        } catch (err) {
          errors.push(err);
          ids = kickIds.get(slug) ?? {};
        }
        await sleep(300);
      }
      next.set(slug, { viewers: info.viewers, channelId: ids.channelId, userId: ids.userId, livestreamId: ids.livestreamId });
    }
    if (official.size && errors.length === official.size) throw errors[0];
  } else {
    if (Date.now() - kickScanAt < KICK_SCAN_INTERVAL) return kickLive;
    kickScanAt = Date.now();
    for (const slug of slugs) {
      try {
        const channel = await fetchKickChannel(slug);
        if (channel.livestreamId) next.set(slug, channel);
      } catch (err) {
        errors.push(err);
        // Sem resposta agora: mantém o que se sabia desse canal até a próxima checagem.
        if (kickLive.has(slug)) next.set(slug, kickLive.get(slug));
      }
      await sleep(300);
    }
    if (errors.length === slugs.length) throw errors[0];
  }
  if (errors.length) {
    log(`Kick: ${errors.length} canal(is) não responderam agora (${errors[0].message})`);
    addEvent({ kind: 'bad', platform: 'kick', text: `${errors.length} canal(is) não responderam ao ver quem está ao vivo (${errors[0].message})` });
  }
  return next;
}

async function updateKickLive() {
  try {
    // Com os jogos desligados (ou sem canais), nem consulta.
    const slugs = kickChannelsToScan();
    kickLive = slugs.length ? await scanKickLive(slugs) : new Map();
    kickError = null;
    kickOffline = false;
  } catch (err) {
    if (err.message !== kickError) addEvent({ kind: 'bad', platform: 'kick', text: `não deu para ver quem está ao vivo (${err.message})` });
    kickError = err.message;
    kickOffline = isNetworkError(err);
  }
  syncKick();
  const isLive = (slug) => !!kickLive.get(slug)?.livestreamId;
  checkRewards('kick', kickMiners.map((m) => [m.game, config[KICK_LISTS[m.game]], isLive]), syncKick);
}

function syncKick() {
  for (const m of kickMiners) {
    const channels = config[KICK_LISTS[m.game]];
    m.setNoReward(noReward('kick', m.game, channels));
    m.setLive(channels.filter((slug) => kickLive.get(slug)?.livestreamId).map((slug) => ({ slug, ...kickLive.get(slug) })), channels);
  }
}

const kickChannelsState = (channels) => channels.map((name) => ({ name, live: kickLive.has(name), viewers: kickLive.get(name)?.viewers ?? 0 }));

// Navegador escolhido no painel; sem escolha, o primeiro instalado (Chrome, Brave, Edge). Usado pelo ▶ das duas plataformas.
const currentBrowser = () => kick.browser ?? installedBrowsers()[0]?.id ?? null;

function kickState() {
  const browser = currentBrowser();
  const browsers = installedBrowsers();
  return {
    appConfigured: kickConfigured(),
    error: kickError,
    browsers,
    browser,
    browserFound: browsers.some((b) => b.id === browser),
    availableProfiles: listProfiles(browser),
    points: kickMiner.state(),
    channels: kickChannelsState(config.kickChannels),
  };
}

// Rotas da Kick: /api/kick/<ação>/<id>/<sub> (Pokeidle, mais o app e o navegador), /api/lolkick/… (LoLdle)
// /api/opkick/… (One Piece), /api/digikick/… (DigiIdle), /api/craftkick/… (CraftIdle) e /api/narutokick/… (NarutoIdle).
// As contas, a loja e os canais funcionam igual em todos os jogos; muda só o miner e a
// lista de canais. O resgate automático (/accounts/<id>/auto e /auto-rewards) só existe no LoLdle.
const KICK_ROUTES = {
  kick: { game: 'pokeidle', miner: kickMiner },
  lolkick: { game: 'lolidle', miner: lolKickMiner },
  digikick: { game: 'digiidle', miner: digiKickMiner },
  ...Object.fromEntries(pairEntries.map(([game, g]) => [g.kickRoute, { game, miner: g.kick }])),
};

async function handleKick(req, res, url, route) {
  const [, , , action, rawId, rawSub] = url.pathname.split('/');
  const id = rawId && decodeURIComponent(rawId);
  const sub = rawSub && decodeURIComponent(rawSub);
  const { game, miner: accounts } = KICK_ROUTES[route];
  const main = game === 'pokeidle';
  const listKey = KICK_LISTS[game];
  const inList = (channel) => config[listKey].includes(channel);

  if (accounts.autoRedeem && req.method === 'GET' && action === 'auto-rewards') {
    return send(res, 200, { rewards: await accounts.autoRewards() });
  }

  if (main && req.method === 'PUT' && action === 'app') {
    const { clientId, clientSecret } = await readBody(req);
    kick.clientId = String(clientId ?? '').trim();
    kick.clientSecret = String(clientSecret ?? '').trim();
    saveKick();
    resetKickToken();
    await updateKickLive();
    return send(res, 200, state());
  }

  if (main && req.method === 'PUT' && action === 'browser') {
    const { browser } = await readBody(req);
    if (!installedBrowsers().some((b) => b.id === browser)) return send(res, 400, { error: 'Navegador não encontrado neste PC' });
    if (browser !== currentBrowser()) {
      // Os perfis são de cada navegador: ao trocar, os perfis das contas são escolhidos de novo.
      kick.browser = browser;
      for (const a of [...kick.accounts, ...kick.lolidleAccounts, ...kick.onepieceAccounts, ...kick.digiidleAccounts, ...kick.craftidleAccounts, ...kick.narutoidleAccounts]) a.profile = null;
      for (const a of [...pointsAccounts, ...onepiece.accounts, ...craftidle.accounts, ...narutoidle.accounts]) a.profile = null;
      saveKick();
      savePoints();
      saveOnepiece();
      saveCraftidle();
      saveNarutoidle();
      log(`Navegador trocado para ${browserName(browser)}`);
    }
    return send(res, 200, state());
  }

  if (action === 'accounts') {
    if (req.method === 'POST' && !id) {
      await accounts.addAccount((await readBody(req)).token);
      return send(res, 200, state());
    }
    if (req.method === 'DELETE' && id && !sub) {
      accounts.removeAccount(id);
      return send(res, 200, state());
    }
    if (req.method === 'PUT' && sub === 'profile') {
      const { profile } = await readBody(req);
      if (profile && !listProfiles(currentBrowser()).some((p) => p.dir === profile)) return send(res, 400, { error: 'Perfil não encontrado' });
      accounts.setProfile(id, profile);
      return send(res, 200, state());
    }
    if (accounts.autoRedeem && req.method === 'PUT' && sub === 'auto') {
      const { enabled, reward, text, mode, every, channel } = await readBody(req);
      if (channel && !inList(normalizeChannel(channel))) return send(res, 400, { error: 'Canal não está na lista' });
      try {
        accounts.setAuto(id, { enabled, reward, text, mode, every, channel: channel ? normalizeChannel(channel) : '' });
      } catch (err) {
        return send(res, 400, { error: err.message });
      }
      return send(res, 200, state());
    }
    if (req.method === 'POST' && sub === 'open') {
      const channel = normalizeChannel((await readBody(req)).channel ?? '');
      if (!inList(channel)) return send(res, 400, { error: 'Canal não está na lista' });
      openInProfile(currentBrowser(), accounts.profileOf(id), `https://kick.com/${channel}`);
      log(`Kick: abrindo #${channel} no navegador`);
      return send(res, 200, state());
    }
    if (req.method === 'POST' && sub === 'redeem') {
      const { channel: raw, rewardId, text } = await readBody(req);
      const channel = normalizeChannel(raw ?? '');
      if (!inList(channel)) return send(res, 400, { error: 'Canal não está na lista' });
      try {
        const reward = await accounts.find(id).redeem(channel, String(rewardId ?? ''), String(text ?? ''));
        return send(res, 200, { ...state(), redeemed: { title: reward.title, cost: reward.cost } });
      } catch (err) {
        return send(res, 400, { error: `Não deu para resgatar: ${err.message}` });
      }
    }
  }

  // Loja de um canal da Kick: recompensas lidas sem login (o saldo de cada conta vem do state).
  if (req.method === 'GET' && action === 'rewards' && id) {
    const channel = normalizeChannel(id);
    if (!inList(channel)) return send(res, 400, { error: 'Canal não está na lista' });
    return send(res, 200, { channel, ...(await fetchKickRewards(channel)) });
  }

  if (action === 'channels') {
    if (req.method === 'POST') {
      const name = normalizeChannel((await readBody(req)).name ?? '');
      if (!/^[\w-]{3,25}$/.test(name)) return send(res, 400, { error: 'Nome de canal inválido' });
      if (!inList(name)) {
        config[listKey].push(name);
        saveConfig();
        kickScanAt = 0;
        await updateKickLive();
      }
      return send(res, 200, state());
    }

    if (req.method === 'DELETE' && id) {
      config[listKey] = config[listKey].filter((c) => c !== id);
      // Só sai de kickLive se não estiver também na lista de outro jogo.
      if (!Object.values(KICK_LISTS).some((key) => config[key].includes(id))) kickLive.delete(id);
      saveConfig();
      syncKick();
      return send(res, 200, state());
    }
  }

  send(res, 404, { error: 'Rota não encontrada' });
}

// ---------- HTTP ----------

function state() {
  return {
    maxAccounts: MAX_ACCOUNTS,
    autostart: autostartEnabled(),
    canRestart: CAN_RESTART,
    embedded: EMBEDDED,
    kickHandoff: auth.hasKick(), // conta da Kick do favorito esperando confirmação (src/auth.js)
    update: EMBEDDED ? null : updater.state(),
    games: Object.fromEntries(GAMES.map((g) => [g, gameEnabled(g)])),
    rest: restEnabled(),
    channels: config.channels.map((name) => ({
      name,
      live: live.has(name),
      viewers: live.get(name)?.viewers ?? 0,
    })),
    points: miner.state(),
    pointsHistory: pointsHistory(),
    alerts: alerts(),
    events: recentEvents(),
    kick: kickState(),
    lolidle: {
      ...lolMiner.state(),
      channels: twitchChannelsState(config.lolidleChannels),
      kick: { points: lolKickMiner.state(), channels: kickChannelsState(config.lolidleKickChannels) },
    },
    digiidle: {
      ...digiMiner.state(),
      channels: twitchChannelsState(config.digiidleChannels),
      kick: { points: digiKickMiner.state(), channels: kickChannelsState(config.digiidleKickChannels) },
    },
    // One Piece, CraftIdle e NarutoIdle: state.onepiece, state.craftidle e state.narutoidle.
    ...Object.fromEntries(pairEntries.map(([, g]) => [g.state, {
      points: g.twitch.state(),
      channels: twitchChannelsState(config[g.twitchList]),
      kick: { points: g.kick.state(), channels: kickChannelsState(config[g.kickList]) },
    }])),
  };
}

const twitchChannelsState = (channels) => channels.map((name) => ({ name, live: live.has(name), viewers: live.get(name)?.viewers ?? 0 }));

// Problemas para mostrar no topo do painel: [{ variant: 'danger' | 'warning', text }].
// Sem internet vira um aviso só, em vez de um por conta dizendo que a Twitch recusou.
function alerts() {
  const offline = liveOffline || twitchMiners.some((m) => m.offline) || kickOffline || kickMiners.some((m) => m.offline);
  const list = [];
  if (offline) {
    list.push({ variant: 'warning', text: 'Sem conexão com a internet. Os pontos não contam enquanto ela estiver fora; o painel volta sozinho quando ela voltar.' });
  } else {
    if (liveError) list.push({ variant: 'danger', text: `Não deu para ver quem está ao vivo na Twitch: ${liveError}` });
    if (kickError) list.push({ variant: 'danger', text: `Não deu para ver quem está ao vivo na Kick: ${kickError}` });
  }
  // O aviso de "atualize o Node.js" vem igual de todos os jogos: entra uma vez só.
  const kickAlerts = kickMiners.flatMap((m) => m.alerts({ offline })).filter((a, i, all) => all.findIndex((b) => b.text === a.text) === i);
  return [...list, ...twitchMiners.flatMap((m) => m.alerts({ offline })), ...kickAlerts];
}

const readBody = readJsonBody;

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function handleApi(req, res, url) {
  const [, , resource, rawId, rawSub] = url.pathname.split('/'); // /api/<resource>/<id>
  const id = rawId && decodeURIComponent(rawId);

  if (req.method === 'GET' && resource === 'state') return send(res, 200, state());
  if (KICK_ROUTES[resource]) return handleKick(req, res, url, resource);

  if (req.method === 'POST' && resource === 'restart') {
    if (!CAN_RESTART) return send(res, 400, { error: 'Para reiniciar por aqui, abra o painel pelo iniciar.bat' });
    send(res, 200, { restarting: true });
    log('Reiniciando o servidor…');
    // O iniciar.bat abre o servidor de novo quando ele sai com esse código.
    setTimeout(() => saveStatsAndExit(RESTART_CODE), 300);
    return;
  }

  // Atualização: /api/update/check (procurar agora) e /api/update (baixar e instalar a versão nova).
  if (req.method === 'POST' && resource === 'update') {
    if (EMBEDDED) return send(res, 400, { error: 'Dentro do IdleHub, as atualizações chegam pelo próprio app.' });
    if (id === 'check') {
      await updater.check();
      return send(res, 200, state());
    }
    let result;
    try {
      result = await updater.install();
    } catch (err) {
      return send(res, 400, { error: `Não deu para atualizar: ${err.message}` });
    }
    // Com o iniciar.bat trocado, o cmd que roda ele pode se perder: o jogador fecha a janela e abre de novo.
    const restart = CAN_RESTART && !result.launcherChanged;
    send(res, 200, { ...state(), updated: { ...result, restart } });
    if (restart) {
      log('Reiniciando para usar a versão nova…');
      setTimeout(() => saveStatsAndExit(RESTART_CODE), 300);
    }
    return;
  }

  // Resgate em lote: monta o plano (quais contas e lives) para { platform, want: { xp, … }, hours, exclude, accounts }.
  // hours = pacote de cada bônus ({ xp: 10, lure: 1 }, em horas: 1, 3, 5 ou 10); want usa os bônus do jogo (BULK_GAMES em src/bulk.js).
  // platform = seção de pontos do painel (chaves de BULK_SOURCES), um lote por seção;
  // accounts = ['<platform>:<login ou id>']: a conta escolhida.
  // Sem conta, o plano sai vazio (nunca usa todas: o bônus iria para jogadores diferentes).
  // Não resgata nada: o painel confere com o jogador e resgata um por vez pelo /redeem de cada conta.
  if (req.method === 'POST' && resource === 'bulk') {
    const { platform, want, hours, exclude, accounts } = await readBody(req);
    if (!BULK_SOURCES[platform]) return send(res, 400, { error: 'Plataforma inválida' });
    const list = (v) => (Array.isArray(v) ? v.map(String) : []);
    return send(res, 200, await bulkPlan(platform, want ?? {}, hours, list(exclude), list(accounts)));
  }

  // Loja de um canal da Twitch (Pokeidle, One Piece, CraftIdle ou NarutoIdle): recompensas (lidas sem login) e o saldo de cada conta nele.
  if (req.method === 'GET' && resource === 'rewards' && id) {
    const channel = normalizeChannel(id);
    if (![...config.channels, ...pairEntries.flatMap(([, g]) => config[g.twitchList])].includes(channel)) return send(res, 400, { error: 'Canal não está na lista' });
    return send(res, 200, { channel, ...(await fetchRewards(channel)) });
  }

  // Ligar ou desligar um jogo: { game: um de GAMES (src/store.js), enabled }.
  if (req.method === 'PUT' && resource === 'games') {
    const { game, enabled } = await readBody(req);
    if (!GAMES.includes(game)) return send(res, 400, { error: 'Jogo desconhecido' });
    setGameEnabled(game, enabled);
    applyGames();
    log(`${GAME_NAMES[game]} ${enabled ? 'ligado' : 'desligado'}`);
    // Vê quem está ao vivo de novo: ligou, as contas começam sem esperar o próximo minuto;
    // desligou, as lives daquele jogo saem do painel (com os dois desligados, a Kick nem é consultada).
    await safeUpdateLive();
    kickScanAt = 0;
    await updateKickLive();
    return send(res, 200, state());
  }

  // Descanso das 5h às 8h (Brasília) das contas de pontos: { enabled }. As contas veem a mudança na próxima volta do farm.
  if (req.method === 'PUT' && resource === 'rest') {
    const { enabled } = await readBody(req);
    setRestConfig(enabled);
    setRestEnabled(enabled);
    log(enabled ? 'Descanso das 5h às 8h ligado' : 'Descanso das 5h às 8h desligado: as contas farmam o dia todo');
    return send(res, 200, state());
  }

  if (req.method === 'PUT' && resource === 'autostart') {
    if (EMBEDDED) return send(res, 400, { error: 'Dentro do IdleHub, use Configurações do IdleHub → Abrir junto com o Windows.' });
    const { enabled } = await readBody(req);
    setAutostart(!!enabled);
    log(enabled ? 'Painel vai abrir junto com o Windows' : 'Painel não abre mais junto com o Windows');
    return send(res, 200, state());
  }

  // Contas de pontos do canal da Twitch: /api/points/… (Pokeidle), /api/oppoints/… (One Piece), /api/craftpoints/… (CraftIdle)
  // e /api/narutopoints/… (NarutoIdle).
  // /link (vincular), /<login> (desvincular), /<login>/profile (perfil do navegador), /<login>/open (abrir uma live
  // nesse perfil) e /<login>/redeem (resgatar uma recompensa da loja).
  const pointsRoute = { points: [miner, 'channels'], ...Object.fromEntries(pairEntries.map(([, g]) => [g.points, [g.twitch, g.twitchList]])) }[resource];
  if (pointsRoute) {
    const [m, listKey] = pointsRoute;
    const sub = rawSub && decodeURIComponent(rawSub);
    if (req.method === 'POST' && id === 'link') await m.startLink();
    else if (req.method === 'DELETE' && id === 'link') m.cancelLink();
    else if (req.method === 'PUT' && sub === 'profile') {
      const { profile } = await readBody(req);
      if (profile && !listProfiles(currentBrowser()).some((p) => p.dir === profile)) return send(res, 400, { error: 'Perfil não encontrado' });
      m.setProfile(id, profile);
    } else if (req.method === 'POST' && sub === 'open') {
      const channel = normalizeChannel((await readBody(req)).channel ?? '');
      if (!config[listKey].includes(channel)) return send(res, 400, { error: 'Canal não está na lista' });
      openInProfile(currentBrowser(), m.profileOf(id), `https://www.twitch.tv/${channel}`);
      log(`${m.text.log} (${id}): abrindo #${channel} no navegador`);
    } else if (req.method === 'POST' && sub === 'redeem') {
      const { channel: raw, rewardId, text } = await readBody(req);
      const channel = normalizeChannel(raw ?? '');
      if (!config[listKey].includes(channel)) return send(res, 400, { error: 'Canal não está na lista' });
      try {
        const reward = await m.find(id).redeem(channel, String(rewardId ?? ''), String(text ?? ''));
        return send(res, 200, { ...state(), redeemed: { title: reward.title, cost: reward.cost } });
      } catch (err) {
        return send(res, 400, { error: `Não deu para resgatar: ${err.message}` });
      }
    } else if (req.method === 'DELETE' && id && !sub) m.unlink(id);
    else return send(res, 404, { error: 'Rota não encontrada' });
    return send(res, 200, state());
  }

  // Contas no chat: /api/lolidle/… (LoLdle) e /api/digiidle/… (DigiIdle). /link (vincular), /<login> (desvincular)
  // e /channels[/<canal>] (adicionar e remover canais).
  const chatRoute = { lolidle: [lolMiner, 'lolidleChannels'], digiidle: [digiMiner, 'digiidleChannels'] }[resource];
  if (chatRoute) {
    const [m, listKey] = chatRoute;
    if (id === 'channels') {
      if (req.method === 'POST') {
        const name = normalizeChannel((await readBody(req)).name ?? '');
        if (!/^\w{3,25}$/.test(name)) return send(res, 400, { error: 'Nome de canal inválido' });
        if (!config[listKey].includes(name)) {
          config[listKey].push(name);
          saveConfig();
          await safeUpdateLive();
        }
      } else if (req.method === 'DELETE' && rawSub) {
        const name = decodeURIComponent(rawSub);
        config[listKey] = config[listKey].filter((c) => c !== name);
        saveConfig();
        syncPoints();
      } else return send(res, 404, { error: 'Rota não encontrada' });
    } else if (req.method === 'POST' && id === 'link') await m.startLink();
    else if (req.method === 'DELETE' && id === 'link') m.cancelLink();
    else if (req.method === 'DELETE' && id) m.unlink(id);
    else return send(res, 404, { error: 'Rota não encontrada' });
    return send(res, 200, state());
  }

  // Canais da Twitch com pontos: /api/channels (Pokeidle), /api/opchannels (One Piece), /api/craftchannels (CraftIdle)
  // e /api/narutochannels (NarutoIdle).
  const channelsKey = { channels: 'channels', ...Object.fromEntries(pairEntries.map(([, g]) => [g.channels, g.twitchList])) }[resource];
  if (channelsKey) {
    if (req.method === 'POST') {
      const name = normalizeChannel((await readBody(req)).name ?? '');
      if (!/^\w{3,25}$/.test(name)) return send(res, 400, { error: 'Nome de canal inválido' });
      if (!config[channelsKey].includes(name)) {
        config[channelsKey].push(name);
        saveConfig();
        await safeUpdateLive();
      }
      return send(res, 200, state());
    }

    if (req.method === 'DELETE' && id) {
      // Não tira o canal de `live`: ele pode estar também na lista de outro jogo, e as contas sairiam do chat à toa.
      config[channelsKey] = config[channelsKey].filter((c) => c !== id);
      saveConfig();
      syncPoints();
      return send(res, 200, state());
    }
  }

  send(res, 404, { error: 'Rota não encontrada' });
}

// Só o próprio painel fala com o servidor. Qualquer site aberto no navegador consegue mandar pedidos para o
// localhost (adicionar um canal, reiniciar…), então:
// - o endereço pedido tem de ser o deste PC, o que barra um domínio de fora apontado para 127.0.0.1;
// - quando o navegador diz de que página veio o pedido (Origin), tem de ser a do painel.
const LOCAL_HOST = /^(localhost|127\.0\.0\.1)(:\d+)?$/i;

const server = http.createServer(async (req, res) => {
  try {
    const { host = '', origin } = req.headers;
    if (!LOCAL_HOST.test(host)) return send(res, 403, { error: 'Abra o painel pelo endereço http://localhost' });
    // Endereço torto (ex.: "//") faz o URL lançar erro: responde 400 em vez de derrubar o servidor.
    let url;
    try {
      url = new URL(req.url, `http://${host}`);
    } catch {
      return send(res, 400, { error: 'Endereço inválido' });
    }
    if (url.pathname.startsWith('/api/')) {
      if (origin && origin !== `http://${host}`) return send(res, 403, { error: 'Pedido de fora do painel' });
      if (!auth.allows(req)) {
        // Sem a senha, só dá para deixar uma conta da Kick esperando: quem decide é o painel do IdleHub.
        if (req.method === 'POST' && url.pathname === '/api/kick-handoff') {
          const ok = auth.offerKick((await readBody(req))?.token);
          return send(res, ok ? 200 : 400, ok ? { ok: true } : { error: 'Token inválido' });
        }
        return send(res, 401, { error: 'Abra o painel pelo IdleHub', auth: true });
      }
      if (req.method === 'GET' && url.pathname === '/api/kick-handoff') return send(res, 200, { token: auth.takeKick() });
      return await handleApi(req, res, url);
    }
    if (url.pathname === '/' && url.searchParams.has('auth')) {
      // Troca a senha do endereço por um cookie e tira ela da barra de endereço.
      const cookie = auth.login(url.searchParams.get('auth'));
      res.writeHead(302, { Location: '/', 'Referrer-Policy': 'no-referrer', ...(cookie && { 'Set-Cookie': cookie }) });
      return res.end();
    }
    if (url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(PANEL_FILE));
    }
    if (url.pathname === '/favicon.ico') {
      res.writeHead(200, { 'Content-Type': 'image/x-icon', 'Cache-Control': 'max-age=86400' });
      return res.end(fs.readFileSync(FAVICON_FILE));
    }
    send(res, 404, { error: 'Não encontrado' });
  } catch (err) {
    // Se a resposta já começou, mandar outra lançaria um erro sem ninguém para pegar.
    if (res.headersSent) res.end();
    else send(res, err.status || 500, { error: err.message }); // BodyError: 413/400 do corpo do pedido
  }
});

// ---------- Início ----------

server.on('error', (err) => {
  if (err.code !== 'EADDRINUSE') throw err;
  console.log(`O painel já está aberto em outra janela (porta ${PORT} em uso). Feche a outra janela ou use http://localhost:${PORT}`);
  process.exit(1);
});

// Abre a porta antes de mexer nos logins: se o painel já estiver aberto em outra janela, este para aqui, sem
// renovar nada (o refresh token só vale uma vez; renovado pelos dois, a conta cairia no outro).
// De quebra, o painel já abre no navegador enquanto as primeiras checagens rodam.
// Só escuta no próprio PC: o painel dá acesso às contas.
await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
log(`Painel em http://localhost:${PORT}`);

// Renova os logins da Twitch de todos os jogos (cada conta tem o próprio refresh token).
const freshTwitch = () => Promise.all([
  ...twitchMiners.map((m) => m.ensureFresh().catch((err) => log(`${m.text.log}: erro ao checar token (${err.message})`))),
  lolMiner.ensureFresh(),
  digiMiner.ensureFresh(),
]);
await freshTwitch();
await safeUpdateLive();
await updateKickLive();
for (const m of [...twitchMiners, ...kickMiners, lolMiner, digiMiner]) m.start();
if (!EMBEDDED) updater.start();
setInterval(safeUpdateLive, LIVE_INTERVAL);
setInterval(updateKickLive, LIVE_INTERVAL);
setInterval(freshTwitch, TOKEN_INTERVAL);
// A cada minuto: grava no stats.json os pontos anotados desde a última vez.
setInterval(() => {
  try {
    saveStats();
  } catch (err) {
    log(`Erro ao salvar estatísticas: ${err.message}`);
  }
}, 60 * 1000);
