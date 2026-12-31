// Recompensas de cada jogo na loja dos canais. Live sem nenhuma recompensa do jogo não é assistida (os pontos dali
// não servem para nada), mas o canal continua na lista: se o streamer cadastrar de novo, as contas voltam a assistir.
// Os filtros são os mesmos da loja do painel (shopRewards em public/index.html); mudou um, mude o outro.

const OTHER_GAMES = /lol\s*idle|loldle|blood\s*bound/i;
const POKE_BONUS = /\bxp\b|captur|lure|shiny/i; // os bônus do Pokeidle (filtros da loja)

// Pokeidle: cita o jogo, ou é um dos bônus dele sem citar outro jogo que também dá XP.
export const isPokeIdleReward = (r) => {
  const text = `${r.title} ${r.prompt}`;
  return /poke\s*idle/i.test(text) || (!OTHER_GAMES.test(text) && POKE_BONUS.test(r.title));
};
export const isLolIdleReward = (r) => /lol\s*idle|loldle/i.test(`${r.title} ${r.prompt}`);

// O canal tem recompensa do jogo? No One Piece, no DigiIdle, no CraftIdle e no NarutoIdle o nome das recompensas varia (a loja mostra todas quando
// nenhuma cita o jogo), então vale qualquer recompensa do canal.
export function hasGameReward(game, rewards) {
  if (game === 'pokeidle') return rewards.some(isPokeIdleReward);
  if (game === 'lolidle') return rewards.some(isLolIdleReward);
  return rewards.length > 0;
}

const TTL = 10 * 60 * 1000; // a loja de cada live é lida no máximo a cada 10 min
const GAP = 300; // pausa entre um canal e outro, para não pedir tudo de uma vez

// Lojas lidas sem login, por plataforma e canal. fetchers = { twitch, kick }: canal -> { rewards }.
export class RewardCheck {
  constructor({ fetchers, ttl = TTL, gap = GAP, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
    Object.assign(this, { fetchers, ttl, gap, now, sleep });
    this.cache = new Map(); // `${plataforma}:${canal}` -> { at, rewards }
    this.busy = new Map(); // plataforma -> leitura em andamento
  }

  // Lê a loja das lives que ainda não foram lidas (ou já passaram do TTL). Devolve true se leu alguma.
  // Erro (sem internet, canal fora do ar) apaga o que se sabia: na dúvida, a conta assiste.
  // maxAge menor lê de novo antes (o resgate em lote quer a loja de agora, não a de 10 min atrás).
  // Uma leitura por plataforma de cada vez: a outra espera e depois só lê o que ainda faltar.
  async refresh(platform, channels, maxAge = this.ttl) {
    while (this.busy.has(platform)) await this.busy.get(platform);
    const run = this.read(platform, channels, maxAge);
    this.busy.set(platform, run);
    try {
      return await run;
    } finally {
      this.busy.delete(platform);
    }
  }

  async read(platform, channels, maxAge) {
    let read = 0;
    for (const channel of new Set(channels)) {
      const key = `${platform}:${channel}`;
      const hit = this.cache.get(key);
      if (hit && this.now() - hit.at < maxAge) continue;
      if (read++) await this.sleep(this.gap);
      try {
        const { rewards } = await this.fetchers[platform](channel);
        this.cache.set(key, { at: this.now(), rewards });
      } catch {
        this.cache.delete(key);
      }
    }
    return read > 0;
  }

  // Recompensas guardadas de um canal (null = ainda não lidas ou deu erro).
  rewards(platform, channel) {
    return this.cache.get(`${platform}:${channel}`)?.rewards ?? null;
  }

  // Canais (entre os dados) que com certeza não têm recompensa do jogo agora. Loja ainda não lida não entra.
  missing(platform, game, channels) {
    return new Set(channels.filter((channel) => {
      const hit = this.cache.get(`${platform}:${channel}`);
      return hit && !hasGameReward(game, hit.rewards);
    }));
  }
}
