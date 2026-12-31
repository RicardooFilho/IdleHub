// Resgate em lote dos jogos de pontos (Pokeidle, One Piece, CraftIdle, NarutoIdle, DigiIdle e LoLdle): o jogador escolhe o pacote
// (1h, 3h, 5h ou 10h) e diz quantos de cada bônus quer ("5 XP, 5 Shiny Lure, 5 Capture Boost"), e o painel escolhe
// de quais contas e lives sai cada um. Só monta o plano; quem resgata é o painel, um por vez, pelo mesmo resgate
// da loja (redeem), depois de o jogador conferir e confirmar.
import { isLolIdleReward } from './rewards.js';

// Recompensas de cada jogo e os bônus delas, pelo título. Só entram recompensas que citam o jogo (no título ou na
// descrição): os canais vendem bônus de vários jogos com o mesmo nome ("TFT Idle: +15% XP", "Naruto Idle: XP").
const cites = (re) => (r) => re.test(`${r.title} ${r.prompt ?? ''}`);
export const BULK_GAMES = {
  pokeidle: {
    match: cites(/poke\s*idle/i),
    kinds: {
      xp: { label: 'XP', match: /\bxp\b/i },
      capture: { label: 'Capture Boost', match: /captur/i },
      lure: { label: 'Shiny Lure', match: /lure|shiny/i },
    },
  },
  onepieceidle: {
    match: cites(/one\s*(idle\s*)?piece/i),
    kinds: {
      xp: { label: 'XP', match: /\bxp\b/i },
      seal: { label: 'Selagem', match: /selag/i },
      loot: { label: 'Saque', match: /saque/i },
    },
  },
  digiidle: {
    match: cites(/digi\s*idle/i),
    kinds: {
      xp: { label: 'XP', match: /\bxp\b/i },
      capture: { label: 'Capture Boost', match: /captur/i },
      lure: { label: 'UX Lure', match: /lure/i },
    },
  },
  // CraftIdle: "CraftIdle: +10% XP (1 h)", "+10% Mineração (1 h)" e "+5% Drop (1 h)".
  craftidle: {
    match: cites(/craft\s*idle/i),
    kinds: {
      xp: { label: 'XP', match: /\bxp\b/i },
      mining: { label: 'Mineração', match: /minera/i },
      drop: { label: 'Drop', match: /\bdrop\b/i },
    },
  },
  // NarutoIdle: "Naruto Idle: +10% de XP por 5 h", "+10% de Selamento por 5 h" e "+10% de Desperto por 5 h".
  narutoidle: {
    match: cites(/naruto\s*idle/i),
    kinds: {
      xp: { label: 'XP', match: /\bxp\b/i },
      seal: { label: 'Selamento', match: /selam/i },
      awaken: { label: 'Desperto', match: /despert/i },
    },
  },
  // LoLdle só vende o bônus de XP (a moldura não é bônus).
  lolidle: { match: isLolIdleReward, kinds: { xp: { label: 'XP', match: /\bxp\b/i } } },
};
export const BULK_KINDS = BULK_GAMES.pokeidle.kinds; // os do Pokeidle, o jogo do primeiro lote
export const BULK_HOURS = [1, 3, 5, 10]; // pacotes que os canais vendem
export const BULK_MAX = 50; // de cada bônus por vez, para um número digitado errado não esvaziar as contas

export const kindOf = (reward, game = 'pokeidle') => {
  const { kinds } = BULK_GAMES[game] ?? BULK_GAMES.pokeidle;
  return Object.keys(kinds).find((k) => kinds[k].match.test(reward.title)) ?? null;
};

// Horas do pacote, pelo título: "Bônus +15% XP PokeIdle (3h)" e "One Idle Piece: XP +15% (3 h)" são 3;
// sem horas no título é o de 1h.
export const hoursOf = (reward) => Number(/(\d+)\s*h(?:oras?)?\b/i.exec(reward.title)?.[1]) || 1;

// Recompensa que o lote pode pegar agora: do jogo, ativa, sem texto e sem ser só para inscritos.
const usable = (r, game, now) => BULK_GAMES[game].match(r) && !r.paused && r.inStock !== false && !r.subOnly && !r.inputRequired
  && !(r.cooldownUntil && Date.parse(r.cooldownUntil) > now);

// Identificador de uma escolha (conta + canal + recompensa), para o painel pular as que já falharam.
export const offerKey = (o) => `${o.platform}:${o.key}:${o.channel}:${o.rewardId}`;

// Canais onde o lote procura: as lives no ar e, com offline (Pokeidle na Kick, onde resgatar com o canal offline
// vale), também os canais offline onde a conta tem saldo. Offline sem saldo fica de fora: ler a loja dele só atrasaria
// o plano. isLive(canal) e balanceOf(canal) vêm do servidor.
export function bulkChannels(list, { isLive, offline = false, balanceOf = () => 0 }) {
  return list.filter((c) => isLive(c) || (offline && balanceOf(c) > 0));
}

// game = jogo do lote; want = { xp: 5, … }; hours = pacote de cada bônus ({ xp: 10, lure: 1 }; um número vale para
// todos), porque cada bônus tem o seu preço e o jogador escolhe o pacote de cada um;
// shops = [{ platform, channel, rewards }] (os canais de bulkChannels); accounts = [{ platform, key, login, balances: { canal: saldo } }];
// exclude = offerKeys que já falharam.
// Cada resgate vai para a recompensa mais barata daquele bônus que alguma conta paga; no empate, para a conta
// com mais saldo sobrando (assim os resgates se espalham entre as contas). Devolve os resgates e o que faltou.
export function planBulk({ game = 'pokeidle', want, hours = 1, shops, accounts, exclude = [], now = Date.now() }) {
  if (!BULK_GAMES[game]) return { items: [], missing: {} };
  const { kinds } = BULK_GAMES[game];
  // Pacote de cada bônus; pacote que não existe vira o de 1h.
  const packOf = (kind) => {
    const h = Number(hours && typeof hours === 'object' ? hours[kind] : hours);
    return BULK_HOURS.includes(h) ? h : 1;
  };
  const skip = new Set(exclude);
  const left = new Map(); // `${plataforma}:${conta}:${canal}` -> saldo que sobra depois do plano
  const options = [];
  for (const { platform, channel, rewards } of shops) {
    for (const r of rewards) {
      const kind = kindOf(r, game);
      if (!kind || hoursOf(r) !== packOf(kind) || !usable(r, game, now)) continue;
      for (const a of accounts.filter((x) => x.platform === platform)) {
        const balance = a.balances[channel];
        if (typeof balance !== 'number') continue;
        const o = { kind, platform, key: a.key, login: a.login, channel, rewardId: r.id, title: r.title, cost: r.cost, hours: packOf(kind) };
        if (skip.has(offerKey(o))) continue;
        left.set(`${platform}:${a.key}:${channel}`, balance);
        options.push(o);
      }
    }
  }
  const items = [];
  const missing = {};
  for (const [kind, raw] of Object.entries(want)) {
    if (!kinds[kind]) continue;
    const total = Math.max(0, Math.min(BULK_MAX, Math.floor(Number(raw)) || 0));
    for (let i = 0; i < total; i++) {
      const wallet = (o) => left.get(`${o.platform}:${o.key}:${o.channel}`);
      const best = options.filter((o) => o.kind === kind && wallet(o) >= o.cost)
        .sort((a, b) => a.cost - b.cost || (wallet(b) - b.cost) - (wallet(a) - a.cost))[0];
      if (!best) {
        missing[kind] = total - i;
        break;
      }
      left.set(`${best.platform}:${best.key}:${best.channel}`, wallet(best) - best.cost);
      items.push(best);
    }
  }
  return { items, missing };
}
