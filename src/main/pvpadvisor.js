// Consultor de PvP do PokeIdle: cruza o histórico da pessoa no tracker (pvptracker.js), o meta do elo dela, os
// times dos primeiros do ranking e a coleção lida das mensagens do jogo (pokestats.js) para sugerir trocas no time,
// Megas e a ordem de upar. Só cálculo, sem rede e sem Electron (dá para testar com dados prontos).
//
// Cuidado que vale para tudo aqui: o jogo junta pessoas de poder parecido, então quase todo pokémon fica perto de
// 50% de vitórias. As sugestões apontam tendências (quem bate pouco, quem morre muito, quem resiste aos counters),
// não garantem vitória.

const MIN_MATCHES = 50; // menos partidas que isso com um pokémon: número pouco confiável, fica de fora das notas
const COUNTER_WR = 0.47; // counter = adversário contra quem a pessoa ganha menos que isso
const CANDIDATES = 6;
// Mega de quem já está no time pesa um pouco mais: não precisa abrir vaga nem upar outro pokémon do zero.
const IN_TEAM_BONUS = 1.2;
const MEGA_FALLBACK = 3; // sem dados do Mega no meta: um Mega costuma bater ~3x a forma normal (meta da temporada)

// Tabela de tipos de reserva (a dos jogos de Pokémon), só para quando a conta ainda não mandou a do PokeIdle.
// [atacante]: { defensor: multiplicador }, só o que é diferente de 1.
const FALLBACK_CHART = (() => {
  const rows = {
    NORMAL: 'ROCK .5 GHOST 0 STEEL .5',
    FIRE: 'FIRE .5 WATER .5 GRASS 2 ICE 2 BUG 2 ROCK .5 DRAGON .5 STEEL 2',
    WATER: 'FIRE 2 WATER .5 GRASS .5 GROUND 2 ROCK 2 DRAGON .5',
    ELECTRIC: 'WATER 2 ELECTRIC .5 GRASS .5 GROUND 0 FLYING 2 DRAGON .5',
    GRASS: 'FIRE .5 WATER 2 GRASS .5 POISON .5 GROUND 2 FLYING .5 BUG .5 ROCK 2 DRAGON .5 STEEL .5',
    ICE: 'FIRE .5 WATER .5 GRASS 2 ICE .5 GROUND 2 FLYING 2 DRAGON 2 STEEL .5',
    FIGHTING: 'NORMAL 2 ICE 2 POISON .5 FLYING .5 PSYCHIC .5 BUG .5 ROCK 2 GHOST 0 DARK 2 STEEL 2 FAIRY .5',
    POISON: 'GRASS 2 POISON .5 GROUND .5 ROCK .5 GHOST .5 STEEL 0 FAIRY 2',
    GROUND: 'FIRE 2 ELECTRIC 2 GRASS .5 POISON 2 FLYING 0 BUG .5 ROCK 2 STEEL 2',
    FLYING: 'ELECTRIC .5 GRASS 2 FIGHTING 2 BUG 2 ROCK .5 STEEL .5',
    PSYCHIC: 'FIGHTING 2 POISON 2 PSYCHIC .5 DARK 0 STEEL .5',
    BUG: 'FIRE .5 GRASS 2 FIGHTING .5 POISON .5 FLYING .5 PSYCHIC 2 GHOST .5 DARK 2 STEEL .5 FAIRY .5',
    ROCK: 'FIRE 2 ICE 2 FIGHTING .5 GROUND .5 FLYING 2 BUG 2 STEEL .5',
    GHOST: 'NORMAL 0 PSYCHIC 2 GHOST 2 DARK .5',
    DRAGON: 'DRAGON 2 STEEL .5 FAIRY 0',
    DARK: 'FIGHTING .5 PSYCHIC 2 GHOST 2 DARK .5 FAIRY .5',
    STEEL: 'FIRE .5 WATER .5 ELECTRIC .5 ICE 2 ROCK 2 STEEL .5 FAIRY 2',
    FAIRY: 'FIRE .5 FIGHTING 2 POISON .5 DRAGON 2 DARK 2 STEEL .5',
  };
  const out = {};
  for (const [atk, row] of Object.entries(rows)) {
    const p = row.split(' ');
    out[atk] = {};
    for (let i = 0; i < p.length; i += 2) out[atk][p[i]] = Number(p[i + 1]);
  }
  return out;
})();

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const typesOf = (x) => (Array.isArray(x?.tipos) ? x.tipos : Array.isArray(x?.types) ? x.types : []).filter((t) => typeof t === 'string').map((t) => t.toUpperCase());
const median = (list) => {
  const a = list.filter((v) => v > 0).sort((x, y) => x - y);
  return a.length ? a[Math.floor(a.length / 2)] : 0;
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Força no PvP, estimada pelos atributos. O PvP luta num nível comprimido (até 150 igual; acima, 150·(nível/150)^0,45:
// nível 2.444 vira ~527, como o tracker mostra) e os atributos crescem junto com o nível. A força cresce com
// ataque × HP × defesa nesse nível (o golpe usado fica de fora: não vem nas mensagens). Serve para comparar
// pokémons entre si, não é o número que o jogo mostra.
const PVP_FULL_LEVEL = 150;
const PVP_LEVEL_EXP = 0.45;
const pvpLevel = (level) => {
  const n = Math.max(1, Math.floor(num(level) || 1));
  return n <= PVP_FULL_LEVEL ? n : Math.max(PVP_FULL_LEVEL, Math.round(PVP_FULL_LEVEL * (n / PVP_FULL_LEVEL) ** PVP_LEVEL_EXP));
};
function pvpForce(p, level = p?.level) {
  const st = p?.stats;
  const real = Math.max(1, num(p?.level));
  if (!st || !(st.hp > 0)) return 0;
  const nv = pvpLevel(level);
  const k = nv / real; // atributo no nível do PvP (e num nível futuro, se `level` for outro)
  const atk = Math.max(num(st.atk), num(st.spAtk)) * k;
  const def = ((num(st.def) + num(st.spDef)) / 2) * k;
  return (((2 * nv) / 5 + 2) * atk * num(st.hp) * k * def) / 1e9;
}

// Multiplicador de um golpe do tipo `atk` num pokémon dos tipos `def`, pela tabela do próprio jogo
// (tabelaTipos[atacante][defensor], só os valores diferentes de 1).
function typeMult(chart, atk, def) {
  let m = 1;
  for (const d of def) {
    const v = chart?.[atk]?.[d];
    if (Number.isFinite(Number(v)) && v !== null && v !== '') m *= Number(v);
  }
  return m;
}
// Pior golpe que um pokémon dos tipos `def` toma de um adversário dos tipos `atkTypes` (ele ataca com os tipos dele).
const worstTaken = (chart, atkTypes, def) => Math.max(1, ...atkTypes.map((t) => typeMult(chart, t, def)));
const bestDealt = (chart, atkTypes, def) => (atkTypes.length ? Math.max(...atkTypes.map((t) => typeMult(chart, t, def))) : 1);
// Variação sem o piso de 1: resistência conta (0,5 é melhor que 1).
const takenFrom = (chart, atkTypes, def) => (atkTypes.length ? Math.max(...atkTypes.map((t) => typeMult(chart, t, def))) : 1);

// Time atual: os 5 da última partida do tracker (é o time do PvP, que pode ser diferente do da hunt).
function currentTeam(me) {
  const last = Array.isArray(me?.partidas) ? me.partidas.find((p) => Array.isArray(p?.eu?.pks) && p.eu.pks.length) : null;
  return last ? last.eu.pks.map((p) => ({ speciesId: num(p.id), name: String(p.nome ?? ''), shiny: !!p.shiny, pvpLevel: num(p.nivel) })) : [];
}

// Liga cada espécie do time ao pokémon da coleção: o da equipe (slot) primeiro, senão o de mais poder.
function pickOwned(pokemons, speciesId, used) {
  const list = pokemons.filter((p) => p.speciesId === speciesId && !used.has(p.id));
  list.sort((a, b) => (a.slot != null) - (b.slot != null) || a.power - b.power).reverse();
  return list[0] || null;
}

// De onde saem os candidatos e os Megas: a mochila toda, só a Coleção (os separados para não vender) ou uma pasta
// dela (0 = Geral). O time atual é achado sempre na mochila toda.
function poolsOf(pokemons, game) {
  const locked = new Set((game?.locked || []).map(num));
  const inCol = pokemons.filter((p) => locked.has(p.id));
  const pools = [
    { kind: 'all', id: null, label: 'Toda a mochila', count: pokemons.length },
    { kind: 'collection', id: null, label: 'Só a Coleção', count: inCol.length },
  ];
  const named = new Map((game?.folders || []).map((f) => [num(f.id), f.name]));
  const ids = [...new Set([0, ...named.keys()])];
  for (const id of ids) {
    const count = inCol.filter((p) => num(p.folder) === id).length;
    if (count || named.has(id)) pools.push({ kind: 'folder', id, label: `Pasta ${id ? named.get(id) || id : 'Geral'}`, count });
  }
  const filter = (pool) => {
    if (pool?.kind === 'collection') return (p) => locked.has(p.id);
    if (pool?.kind === 'folder') return (p) => locked.has(p.id) && num(p.folder) === num(pool.id);
    return () => true;
  };
  return { pools, filter };
}

function analyze({ me, meta = [], tops = [], game = null, pool = null }) {
  const chart = game?.typeChart || FALLBACK_CHART;
  const stats = new Map((Array.isArray(me?.pokemons) ? me.pokemons : []).map((p) => [num(p.id), p]));
  const metaById = new Map(meta.map((r) => [num(r.id), r]));
  const metaDpe = median(meta.map((r) => num(r.danoPorEntrada)));
  // "force": força estimada no PvP (pvpForce). Só se a coleção não tiver atributos nenhum usa o poder que o jogo
  // manda (escalas diferentes não podem se misturar).
  const raw = Array.isArray(game?.pokemons) ? game.pokemons : [];
  const withStats = raw.some((p) => p?.stats?.hp > 0);
  const pokemons = raw.map((p) => ({ ...p, force: withStats ? pvpForce(p) : num(p.power) }));
  const { pools, filter: inPool } = poolsOf(pokemons, game);
  const chosen = pools.find((x) => x.kind === pool?.kind && (x.kind !== 'folder' || x.id === num(pool?.id))) || pools[0];
  const choices = pokemons.filter(inPool(chosen));
  const notes = [];

  // ---- time atual, com os números do tracker e o poder da coleção
  const used = new Set();
  const team = currentTeam(me).map((t) => {
    const s = stats.get(t.speciesId) || {};
    const owned = pickOwned(pokemons, t.speciesId, used);
    if (owned) used.add(owned.id);
    return {
      speciesId: t.speciesId,
      name: t.name,
      types: owned?.types?.length ? owned.types : typesOf(s),
      shiny: owned ? owned.shiny : t.shiny,
      level: owned?.level ?? null,
      power: owned?.force ?? null,
      gainPerLevel: owned ? pvpForce(owned, owned.level + 100) / 100 - pvpForce(owned) / 100 : null,
      zmove: owned?.zmove ?? false,
      matches: num(s.partidas),
      share: num(s.fatiaDano),
      survival: num(s.sobrevivencia),
      dpe: num(s.danoPorEntrada),
      tpe: num(s.recebidoPorEntrada),
      kpe: num(s.abatesPorEntrada),
      winrate: num(s.winrate),
    };
  });
  if (!team.length) notes.push('O tracker ainda não tem partidas suas nesta temporada: jogue algumas partidas ranqueadas e abra de novo.');

  // Nota de cada um no time: parte do dano (o que mais pesa), sobrevivência e abates, comparados com a média do time.
  const rated = team.filter((t) => t.matches >= MIN_MATCHES);
  const avg = (f) => rated.reduce((s, t) => s + f(t), 0) / (rated.length || 1);
  const aShare = avg((t) => t.share) || 1;
  const aSurv = avg((t) => t.survival) || 1;
  const aKpe = avg((t) => t.kpe) || 1;
  for (const t of team) {
    t.score = t.matches >= MIN_MATCHES ? Math.round((0.6 * (t.share / aShare) + 0.2 * (t.survival / aSurv) + 0.2 * (t.kpe / aKpe)) * 100) : null;
  }
  const weakest = rated.length >= 2 ? rated.reduce((w, t) => (t.score < w.score ? t : w)) : null;
  if (weakest) weakest.weak = true;

  // ---- counters: contra quem perde mais, e quem do time apanha de cada um
  const counters = (Array.isArray(me?.counters) ? me.counters : [])
    .filter((c) => num(c.winrate) < COUNTER_WR)
    .map((c) => {
      const types = typesOf(c);
      return {
        id: num(c.id),
        name: String(c.nome ?? ''),
        types,
        matches: num(c.partidas),
        winrate: num(c.winrate),
        hits: chart ? team.filter((t) => worstTaken(chart, types, t.types) >= 2).map((t) => t.name) : [],
      };
    });

  // Tipos que pegam forte em 2 ou mais do time (pelos tipos dos counters).
  const teamWeak = [];
  if (chart) {
    const atkTypes = [...new Set(counters.flatMap((c) => c.types))];
    for (const atk of atkTypes) {
      const members = team.filter((t) => typeMult(chart, atk, t.types) >= 2).map((t) => t.name);
      if (members.length >= 2) teamWeak.push({ type: atk, members });
    }
    teamWeak.sort((a, b) => b.members.length - a.members.length);
  }

  // ---- quem da coleção entraria no lugar do mais fraco
  const candidates = [];
  const ref = weakest || null;
  if (pokemons.length && ref) {
    const teamIds = new Set(team.map((t) => t.speciesId));
    const refPower = ref.power || median(team.map((t) => num(t.power))) || 1;
    const bySpecies = new Map();
    for (const p of choices) {
      if (teamIds.has(p.speciesId) || p.force <= 0) continue;
      const cur = bySpecies.get(p.speciesId);
      if (!cur || p.force > cur.force) bySpecies.set(p.speciesId, p); // uma linha por espécie: a de mais poder
    }
    for (const p of bySpecies.values()) {
      const power = p.force / refPower;
      if (power < 0.5) continue; // bem mais fraco que quem sai: não compensa, mesmo com o tipo certo
      const reasons = [];
      let def = 1;
      let off = 1;
      if (chart && counters.length && p.types.length) {
        // Média geométrica: resistir a um counter e apanhar 2x de outro se anulam.
        const d = counters.map((c) => 1 / takenFrom(chart, c.types, p.types));
        const o = counters.map((c) => bestDealt(chart, p.types, c.types));
        def = Math.exp(d.reduce((s, v) => s + Math.log(v), 0) / d.length);
        off = Math.exp(o.reduce((s, v) => s + Math.log(v), 0) / o.length);
        const resists = counters.filter((c) => takenFrom(chart, c.types, p.types) < 1).map((c) => c.name);
        const beats = counters.filter((c) => bestDealt(chart, p.types, c.types) >= 2).map((c) => c.name);
        const weakTo = counters.filter((c) => takenFrom(chart, c.types, p.types) >= 2).map((c) => c.name);
        if (resists.length) reasons.push(`aguenta ${resists.join(', ')}`);
        if (beats.length) reasons.push(`bate forte em ${beats.join(', ')}`);
        if (weakTo.length) reasons.push(`apanha de ${weakTo.join(', ')}`);
      }
      const m = metaById.get(p.speciesId);
      const metaF = m && metaDpe ? clamp(num(m.danoPorEntrada) / metaDpe, 0.5, 2) : 1;
      if (m && metaF >= 1.2) reasons.push('bate acima da média no seu elo');
      const history = stats.get(p.speciesId);
      if (history && num(history.partidas) >= MIN_MATCHES) reasons.push(`você já usou em ${num(history.partidas).toLocaleString('pt-BR')} partidas (${Math.round(num(history.winrate) * 100)}% de vitórias)`);
      if (p.shiny) reasons.push('shiny');
      if (p.zmove) reasons.push('tem Z-Move');
      const score = power * Math.sqrt(def * off) * Math.sqrt(metaF);
      candidates.push({ id: p.id, speciesId: p.speciesId, name: p.name, types: p.types, shiny: p.shiny, level: p.level, power: p.force, gainPerLevel: pvpForce(p, p.level + 100) / 100 - pvpForce(p) / 100, powerVsOut: Math.round(power * 100), score: Math.round(score * 100), reasons });
    }
    candidates.sort((a, b) => b.score - a.score);
    candidates.splice(CANDIDATES);
  } else if (!pokemons.length) {
    notes.push('A coleção ainda não chegou do jogo: acorde a conta do PokeIdle e espere ela carregar para ver quem da coleção entraria no time.');
  }

  // ---- Megas: quem do time (e os melhores da coleção) tem Mega, quanto o Mega rende e se a pessoa tem a pedra
  const megas = [];
  const stones = Array.isArray(game?.mega?.pedras) ? game.mega.pedras : [];
  if (stones.length && pokemons.length) {
    const items = game.items || {};
    const topUse = new Map();
    for (const tp of tops) for (const p of tp.pokemons || []) topUse.set(num(p.id), (topUse.get(num(p.id)) || 0) + 1);
    const teamIds = new Set(team.map((t) => t.speciesId));
    // Quem está no time sempre entra; o resto vem da pasta escolhida.
    const pool = [...new Map(pokemons.filter((p) => p.force > 0 && (teamIds.has(p.speciesId) || inPool(chosen)(p))).sort((a, b) => a.force - b.force).map((p) => [p.speciesId, p])).values()];
    for (const st of stones) {
      const p = pool.find((x) => x.speciesId === num(st.dex));
      if (!p) continue;
      const base = metaById.get(p.speciesId);
      const mega = metaById.get(num(st.megaPokeId));
      const gain = base && mega && num(base.danoPorEntrada) > 0 ? num(mega.danoPorEntrada) / num(base.danoPorEntrada) : MEGA_FALLBACK;
      const stoneId = p.shiny ? num(st.itemShinyId) || num(st.itemId) : num(st.itemId);
      const fragId = p.shiny ? num(game.mega.fragmentoShinyId) : num(game.mega.fragmentoId);
      const cost = p.shiny ? num(game.mega.custoShiny) : num(game.mega.custo);
      megas.push({
        speciesId: p.speciesId,
        name: p.name,
        mega: String(st.nome ?? ''),
        stone: String(st.pedra ?? ''),
        shiny: p.shiny,
        power: p.force,
        inTeam: teamIds.has(p.speciesId),
        gain: Math.round(gain * 10) / 10,
        megaDpe: mega ? num(mega.danoPorEntrada) : null,
        tops: topUse.get(num(st.megaPokeId)) || 0,
        hasStone: num(items[stoneId]) > 0,
        fragments: fragId ? { name: game.itemNames?.[fragId] || null, have: num(items[fragId]), cost } : null,
        score: p.force * gain * (teamIds.has(p.speciesId) ? IN_TEAM_BONUS : 1),
      });
    }
    megas.sort((a, b) => b.score - a.score);
    megas.splice(5);
  }

  // ---- ordem de upar nas casas: quem ganha mais poder por nível, entre o time e o melhor candidato
  // Ganho de força a cada nível (média dos próximos 100): quem tem atributo alto e nível baixo sobe mais rápido.
  const levelPool = [...team.filter((t) => t.gainPerLevel > 0).map((t) => ({ name: t.name, speciesId: t.speciesId, level: t.level, gain: t.gainPerLevel, inTeam: true }))];
  if (candidates[0]?.gainPerLevel > 0) levelPool.push({ name: candidates[0].name, speciesId: candidates[0].speciesId, level: candidates[0].level, gain: candidates[0].gainPerLevel, inTeam: false });
  const inHouses = new Set((game?.inHouses || []).map(num));
  const byIdHouse = new Map(pokemons.map((p) => [p.id, p]));
  const housed = [...inHouses].map((id) => byIdHouse.get(id)?.name).filter(Boolean);
  const topGain = Math.max(0, ...levelPool.map((x) => x.gain));
  const levels = levelPool
    .map(({ gain, ...x }) => ({ ...x, gainPct: topGain ? Math.round((gain / topGain) * 100) : 0 }))
    .sort((a, b) => b.gainPct - a.gainPct);

  // ---- o que os primeiros do ranking usam
  const topMap = new Map();
  for (const tp of tops) {
    for (const p of tp.pokemons || []) {
      if (num(p.partidas) < 200) continue; // pokémon que o jogador do topo quase não usa
      const id = num(p.id);
      const cur = topMap.get(id) || { id, name: String(p.nome ?? ''), types: typesOf(p), players: 0, dpe: 0, wr: 0 };
      cur.players++;
      cur.dpe += num(p.danoPorEntrada) || (num(p.partidas) ? num(p.dano) / num(p.partidas) : 0);
      cur.wr += num(p.winrate);
      topMap.set(id, cur);
    }
  }
  const ownedSpecies = new Set(pokemons.map((p) => p.speciesId));
  const megaOf = new Map(stones.map((s) => [num(s.megaPokeId), num(s.dex)]));
  const topPicks = [...topMap.values()]
    .map(({ wr, ...x }) => ({ ...x, dpe: Math.round(x.dpe / x.players), winrate: wr / x.players, owned: ownedSpecies.has(x.id) || ownedSpecies.has(megaOf.get(x.id)) }))
    .sort((a, b) => b.players - a.players || b.dpe - a.dpe)
    .slice(0, 10);

  if (rated.length && rated.every((t) => Math.abs(t.winrate - 0.5) < 0.04))
    notes.push('Quase todo o seu time ganha perto de 50% das partidas: o jogo junta pessoas de poder parecido. Por isso as sugestões olham mais para dano, sobrevivência e tipos do que para a taxa de vitórias.');

  // A força estimada não é o número do jogo: na tela ela aparece como % do mais forte do time.
  const topForce = Math.max(0, ...team.map((t) => num(t.power)));
  const rel = (v) => (topForce && v ? Math.round((v / topForce) * 100) : null);
  for (const t of team) t.forcePct = rel(t.power);
  for (const c of candidates) c.forcePct = rel(c.power);
  for (const m of megas) m.forcePct = rel(m.power);

  const usedChart = chart;
  return { pools: pokemons.length ? pools : [], pool: chosen && pokemons.length ? { kind: chosen.kind, id: chosen.id, label: chosen.label } : null, typeChart: usedChart, topsCount: tops.length, team, weakest: weakest ? weakest.name : null, counters, teamWeak, candidates, megas, levels, housed, maxHouses: num(game?.maxHouses), topPicks, notes, hasGame: !!pokemons.length, gameChart: !!game?.typeChart };
}

module.exports = { analyze, typeMult, currentTeam, pvpForce, pvpLevel, FALLBACK_CHART, MIN_MATCHES, COUNTER_WR };
