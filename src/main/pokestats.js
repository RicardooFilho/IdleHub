// Estatísticas do PokeIdle a partir das mensagens que a página já recebe (pokewire.js): XP/h, lucro/h, abates,
// capturas e buffs ativos. Só lê: nada aqui manda mensagem para o jogo. Nenhum token é guardado (as mensagens que
// saem da página e o "sessao.renovada" são ignorados).
// Formato das mensagens (campo "t"): "welcome" (estado e catálogos), "estado" (estado parcial; cheio:true troca
// tudo), "batalha" (eventos em ev[], tipo em k: morte, bossMorto, capturado, bola, cura, revive).

const MIN = 60 * 1000;
const KEEP_MS = 24 * 60 * MIN; // 24 h de histórico, em baldes de 1 minuto
const RATE_MS = 60 * MIN; // as taxas (/h) usam a última hora
// Preços padrão, se o catálogo da página ainda não chegou: bolas 1..5 e itens de cura.
const DEFAULT_PRICES = { ball: { 1: 5, 2: 20, 3: 50, 4: 130 }, item: { 200: 50, 201: 150, 202: 400, 203: 800, 204: 1500, 205: 600, 206: 5000, 70070: 2500 } };
const FIELDS = ['xp', 'xpTrainer', 'gold', 'spent', 'kills', 'caps', 'shiny', 'balls'];

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const emptyBucket = (t) => ({ t, xp: 0, xpTrainer: 0, gold: 0, spent: 0, kills: 0, caps: 0, shiny: 0, balls: 0 });

function createAccountStats(now = Date.now) {
  const buckets = []; // { t: início do minuto, ...FIELDS }
  const prices = { ball: { ...DEFAULT_PRICES.ball }, item: { ...DEFAULT_PRICES.item } };
  let state = {}; // estado do jogador (merge raso, como o jogo faz no modo delta)
  let skew = 0; // relógio do servidor - relógio do PC (ms)
  let lastAt = 0;
  let socket = 'closed';
  // Catálogos do "welcome" que a tela de PvP usa (pvpadvisor.js): tabela de tipos, Megas, casas e nomes de itens.
  let catalog = { typeChart: null, mega: null, houses: null, maxTeam: 0, itemNames: {} };

  function bucket(at) {
    const t = Math.floor(at / MIN) * MIN;
    let b = buckets[buckets.length - 1];
    if (!b || b.t !== t) {
      b = emptyBucket(t);
      buckets.push(b);
      while (buckets.length && buckets[0].t < t - KEEP_MS) buckets.shift();
    }
    return b;
  }

  function readCatalogs(m) {
    const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
    const itemNames = {};
    for (const it of Array.isArray(m.itensNossos) ? m.itensNossos : []) if (it && it.id != null && typeof it.name === 'string') itemNames[it.id] = it.name;
    catalog = { typeChart: obj(m.tabelaTipos), mega: obj(m.mega), houses: obj(m.casas), maxTeam: num(m.maxEquipe), itemNames };
    for (const b of Array.isArray(m.catalogoBolas) ? m.catalogoBolas : []) {
      const id = num(b?.id);
      if (id && num(b.price ?? b.preco) > 0) prices.ball[id] = num(b.price ?? b.preco);
    }
    for (const it of Array.isArray(m.itensCompraveis) ? m.itensCompraveis : []) {
      const id = num(it?.id);
      if (id && num(it.price ?? it.preco) > 0) prices.item[id] = num(it.price ?? it.preco);
    }
  }

  function mergeState(e) {
    if (!e || typeof e !== 'object') return;
    if (e.cheio) state = {};
    // pkParcial: só alguns campos (xp, hp) de pokémons que já existem; nunca cria um novo.
    const { pkMud, pkFora, pkParcial, dexMud, dexFora, cheio, ...rest } = e;
    Object.assign(state, rest);
    if (Array.isArray(pkMud) || Array.isArray(pkFora) || Array.isArray(pkParcial)) {
      const map = new Map((Array.isArray(state.pokemons) ? state.pokemons : []).map((p) => [p.id, p]));
      for (const p of pkMud || []) if (p && p.id != null) map.set(p.id, { ...map.get(p.id), ...p });
      for (const p of pkParcial || []) if (p && map.has(p.id)) map.set(p.id, { ...map.get(p.id), ...p });
      for (const id of pkFora || []) map.delete(id);
      state.pokemons = [...map.values()];
    }
    if (Number(e.servidorAgora) > 1e12) skew = Number(e.servidorAgora) - now();
  }

  function battle(evs, at) {
    const b = bucket(at);
    for (const ev of evs) {
      if (!ev || typeof ev !== 'object') continue;
      switch (ev.k) {
        case 'morte':
          if (ev.quem === 'jogador') break; // quem morreu foi o nosso pokémon
          b.kills++;
          b.xp += num(ev.xpPokemon);
          b.xpTrainer += num(ev.xpTreinador ?? ev.xp);
          b.gold += num(ev.ouro);
          break;
        case 'bossMorto':
          b.kills++;
          b.xp += num(ev.xpPokemon);
          b.xpTrainer += num(ev.xpTreinador);
          b.gold += num(ev.valor ?? ev.ouro);
          break;
        case 'capturado':
          b.caps++;
          if (ev.pokemon?.shiny) b.shiny++;
          b.gold += num(ev.vendidoAuto);
          break;
        case 'bola':
          b.balls++;
          b.spent += prices.ball[num(ev.ballId)] || 0;
          break;
        case 'cura':
        case 'revive':
          b.spent += prices.item[num(ev.itemId)] || 0;
          break;
      }
    }
  }

  function feed(dir, msg, at = now()) {
    if (dir === 'socket') {
      socket = msg === 'open' ? 'open' : 'closed';
      return;
    }
    if (dir !== 'in' || !msg || typeof msg !== 'object') return; // o que a página manda tem o token: nem olhamos
    lastAt = at;
    switch (msg.t) {
      case 'welcome':
        readCatalogs(msg);
        state = {};
        mergeState(msg.estado);
        return;
      case 'estado':
        return mergeState(msg.estado);
      case 'batalha': {
        const evs = Array.isArray(msg.ev) ? msg.ev : Array.isArray(msg.eventos) ? msg.eventos : msg.evento ? [msg.evento] : [];
        return battle(evs, at);
      }
    }
  }

  // Soma dos baldes desde "from".
  function total(from) {
    const out = emptyBucket(from);
    for (const b of buckets) if (b.t >= from) for (const f of FIELDS) out[f] += b[f];
    return out;
  }

  // Buffs ativos (fim em ms no relógio do PC). Os nomes de campo vêm do estado da loja e das lives.
  function buffs(at = now()) {
    const loja = state.loja || {};
    const boosts = loja.boosts || {};
    const list = [
      ['xp', 'XP', boosts.xp ?? boosts.exp],
      ['capture', 'Captura', boosts.captura ?? boosts.capture ?? loja.captureBoost],
      ['shiny', 'Shiny', boosts.shiny],
      ['lure', 'Shiny Lure', loja.lureAte],
      ['twitch', 'Shiny (Twitch)', state.twitch?.shinyAte],
      ['kick', 'Shiny (Kick)', state.kick?.shinyAte],
    ];
    return list
      .map(([id, name, until]) => ({ id, name, until: num(until) > 1e12 ? num(until) - skew : 0 }))
      .filter((x) => x.until > at)
      .map((x) => ({ ...x, leftMs: x.until - at }));
  }

  function summary(at = now()) {
    // Taxa da última hora; se a conta começou há menos tempo, divide pelo tempo que tem dados.
    const first = buckets.find((b) => b.t >= at - RATE_MS);
    const span = first ? Math.max(5 * MIN, at - first.t) : RATE_MS;
    const h = total(at - RATE_MS);
    const perH = (v) => Math.round((v * 3600000) / span);
    const day = total(at - KEEP_MS);
    return {
      live: socket === 'open' && at - lastAt < 2 * MIN,
      lastAt,
      gold: Number.isFinite(Number(state.gold)) ? Number(state.gold) : null,
      level: Number.isFinite(Number(state.level)) ? Number(state.level) : null,
      hunt: typeof state.huntSlug === 'string' ? state.huntSlug : null,
      rate: { xp: perH(h.xp), gold: perH(h.gold), net: perH(h.gold - h.spent), kills: perH(h.kills), caps: perH(h.caps) },
      hour: h,
      day,
      capRate: h.kills ? h.caps / h.kills : 0,
      buffs: buffs(at),
    };
  }

  // Série para o gráfico: um ponto a cada "step" minutos nas últimas "hours" horas.
  function series(hours = 6, step = 10, at = now()) {
    const out = [];
    const end = Math.floor(at / MIN) * MIN;
    for (let t = end - hours * 60 * MIN + step * MIN; t <= end; t += step * MIN) {
      const p = { t, xp: 0, gold: 0, net: 0, kills: 0, caps: 0 };
      for (const b of buckets) {
        if (b.t > t - step * MIN && b.t <= t) {
          p.xp += b.xp;
          p.gold += b.gold;
          p.net += b.gold - b.spent;
          p.kills += b.kills;
          p.caps += b.caps;
        }
      }
      out.push(p);
    }
    return out;
  }

  // O que a tela de PvP precisa da conta: nick, coleção (só os campos usados), itens, casas e catálogos.
  function pvpInputs() {
    if (!Array.isArray(state.pokemons) || !state.pokemons.length) return null;
    const pokemons = state.pokemons
      .filter((p) => p && p.id != null)
      .map((p) => ({
        id: p.id,
        speciesId: num(p.speciesId),
        name: String(p.nome ?? ''),
        types: Array.isArray(p.tipos) ? p.tipos.filter((t) => typeof t === 'string') : [],
        level: num(p.level),
        shiny: !!p.shiny,
        power: num(p.poder),
        quality: num(p.quality),
        potency: num(p.potencia),
        slot: p.slot == null ? null : num(p.slot),
        folder: num(p.pasta), // pasta da Coleção (0 = Geral)
        zmove: !!p.zmoveInicial,
        tmAoe: !!p.tmAoe,
        tm: typeof p.tmElemental === 'string' ? p.tmElemental : null,
        // Atributos no nível de agora (já com qualidade, potência, shiny e refino): a força no PvP sai deles.
        stats: p.stats && typeof p.stats === 'object' ? { hp: num(p.stats.hp), atk: num(p.stats.atk), def: num(p.stats.def), spAtk: num(p.stats.spAtk), spDef: num(p.stats.spDef) } : null,
      }));
    const houses = Array.isArray(state.casa?.lista) ? state.casa.lista.filter((c) => c?.emUso).flatMap((c) => (Array.isArray(c.postos) ? c.postos : [])) : [];
    // Coleção = os pokémon separados para não vender (automation.pokemonTravado); as pastas ficam dentro dela.
    const locked = Array.isArray(state.automation?.pokemonTravado) ? state.automation.pokemonTravado.map(num) : [];
    const folders = Array.isArray(state.pastas) ? state.pastas.filter((f) => f && f.id != null).map((f) => ({ id: num(f.id), name: String(f.nome ?? '') })) : [];
    return {
      nick: typeof state.nick === 'string' ? state.nick : null,
      pokemons,
      locked,
      folders,
      items: state.items && typeof state.items === 'object' ? state.items : {},
      inHouses: houses,
      maxHouses: num(state.casa?.maxEmUso),
      ...catalog,
    };
  }

  return { feed, summary, series, buffs, pvpInputs, getState: () => state, dump: () => buckets.slice(), load: (bs) => Array.isArray(bs) && buckets.push(...bs.filter((b) => b && Number.isFinite(b.t)).slice(-24 * 60)) };
}

// Uma por conta (chave "jogo:conta").
function createPokeStats({ now = Date.now } = {}) {
  const accounts = new Map();
  const get = (key) => {
    if (!accounts.has(key)) accounts.set(key, createAccountStats(now));
    return accounts.get(key);
  };
  return {
    feed: (key, dir, msg, at) => get(key).feed(dir, msg, at),
    summary: (key) => (accounts.has(key) ? accounts.get(key).summary() : null),
    series: (key, hours, step) => (accounts.has(key) ? accounts.get(key).series(hours, step) : []),
    keys: () => [...accounts.keys()],
    account: (key) => accounts.get(key) || null,
    pvpInputs: (key) => (accounts.has(key) ? accounts.get(key).pvpInputs() : null),
    forget: (key) => accounts.delete(key),
  };
}

module.exports = { createAccountStats, createPokeStats, DEFAULT_PRICES };
