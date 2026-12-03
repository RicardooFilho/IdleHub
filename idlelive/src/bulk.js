// Resgate em lote do Pokeidle: o jogador diz quantos de cada bônus quer ("5 XP, 5 Shiny Lure, 5 Capture Boost")
// e o painel escolhe de quais contas e lives sai cada um. Só monta o plano; quem resgata é o painel, um por vez,
// pelo mesmo resgate da loja (redeem), depois de o jogador conferir e confirmar.
import { isPokeIdleReward } from './rewards.js';

// Os bônus, pelo título da recompensa (os mesmos filtros da loja do painel).
export const BULK_KINDS = {
  xp: { label: 'XP', match: /\bxp\b/i },
  capture: { label: 'Capture Boost', match: /captur/i },
  lure: { label: 'Shiny Lure', match: /lure|shiny/i },
};
export const BULK_MAX = 50; // de cada bônus por vez, para um número digitado errado não esvaziar as contas

export const kindOf = (reward) => Object.keys(BULK_KINDS).find((k) => BULK_KINDS[k].match.test(reward.title)) ?? null;

// Recompensa que o lote pode pegar agora: do Pokeidle, ativa, sem texto e sem ser só para inscritos.
const usable = (r, now) => isPokeIdleReward(r) && !r.paused && r.inStock !== false && !r.subOnly && !r.inputRequired
  && !(r.cooldownUntil && Date.parse(r.cooldownUntil) > now);

// Identificador de uma escolha (conta + canal + recompensa), para o painel pular as que já falharam.
export const offerKey = (o) => `${o.platform}:${o.key}:${o.channel}:${o.rewardId}`;

// want = { xp: 5, … }; shops = [{ platform, channel, rewards }] (só lives no ar);
// accounts = [{ platform, key, login, balances: { canal: saldo } }]; exclude = offerKeys que já falharam.
// Cada resgate vai para a recompensa mais barata daquele bônus que alguma conta paga; no empate, para a conta
// com mais saldo sobrando (assim os resgates se espalham entre as contas). Devolve os resgates e o que faltou.
export function planBulk({ want, shops, accounts, exclude = [], now = Date.now() }) {
  const skip = new Set(exclude);
  const left = new Map(); // `${plataforma}:${conta}:${canal}` -> saldo que sobra depois do plano
  const options = [];
  for (const { platform, channel, rewards } of shops) {
    for (const r of rewards) {
      const kind = kindOf(r);
      if (!kind || !usable(r, now)) continue;
      for (const a of accounts.filter((x) => x.platform === platform)) {
        const balance = a.balances[channel];
        if (typeof balance !== 'number') continue;
        const o = { kind, platform, key: a.key, login: a.login, channel, rewardId: r.id, title: r.title, cost: r.cost };
        if (skip.has(offerKey(o))) continue;
        left.set(`${platform}:${a.key}:${channel}`, balance);
        options.push(o);
      }
    }
  }
  const items = [];
  const missing = {};
  for (const [kind, raw] of Object.entries(want)) {
    if (!BULK_KINDS[kind]) continue;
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
