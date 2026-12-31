const test = require('node:test');
const assert = require('node:assert');
const { analyze, typeMult, pvpForce, pvpLevel, FALLBACK_CHART } = require('../src/main/pvpadvisor');
const { createTracker, bandOf, TrackerError } = require('../src/main/pvptracker');

// Pokémon do tracker (estatísticas da pessoa com aquela espécie).
const stat = (id, nome, tipos, fatiaDano, sobrevivencia, abatesPorEntrada, partidas = 1000) => ({ id, nome, tipos, partidas, winrate: 0.51, fatiaDano, sobrevivencia, abatesPorEntrada, danoPorEntrada: fatiaDano * 100000, recebidoPorEntrada: 20000 });
const pk = (id, nome) => ({ id, nome, nivel: 500, shiny: 1 });

const ME = {
  jogador: { nick: 'treinador' },
  rank: { tierId: 'diamante' },
  pokemons: [
    stat(168, 'Ariados', ['BUG', 'POISON'], 0.3, 0.35, 1.0),
    stat(319, 'Sharpedo', ['WATER', 'DARK'], 0.25, 0.3, 0.8),
    stat(65, 'Alakazam', ['PSYCHIC'], 0.05, 0.3, 0.3),
    stat(392, 'Infernape', ['FIRE', 'FIGHTING'], 0.2, 0.2, 0.6),
    stat(6157, 'Hisuian Typhlosion', ['FIRE', 'GHOST'], 0.2, 0.5, 0.8, 30), // poucas partidas: sem nota
    stat(248, 'Tyranitar', ['ROCK', 'DARK'], 0.1, 0.2, 0.4, 900),
  ],
  counters: [
    { id: 257, nome: 'Blaziken', tipos: ['FIRE', 'FIGHTING'], partidas: 600, winrate: 0.37 },
    { id: 3006, nome: 'Mega Charizard Y', tipos: ['FIRE', 'FLYING'], partidas: 3000, winrate: 0.41 },
    { id: 9, nome: 'Blastoise', tipos: ['WATER'], partidas: 500, winrate: 0.49 }, // acima de 47%: não é counter
  ],
  partidas: [{ eu: { pks: [pk(168, 'Ariados'), pk(319, 'Sharpedo'), pk(65, 'Alakazam'), pk(392, 'Infernape'), pk(6157, 'Hisuian Typhlosion')] } }],
};

// `a`: atributo de base (todos iguais), no nível de agora. Sem `a`, o pokémon fica sem atributos.
const own = (id, speciesId, name, types, level, power, extra = {}, a = 0) => ({ id, speciesId, name, types, level, power, shiny: false, slot: null, zmove: false, stats: a ? { hp: a, atk: a, def: a, spAtk: a, spDef: a } : null, ...extra });

const GAME = {
  nick: 'treinador',
  typeChart: FALLBACK_CHART,
  pokemons: [
    own(1, 168, 'Ariados', ['BUG', 'POISON'], 3000, 5000000, { shiny: true, slot: 0 }),
    own(2, 319, 'Sharpedo', ['WATER', 'DARK'], 4000, 1200000, { slot: 1 }),
    own(3, 65, 'Alakazam', ['PSYCHIC'], 2400, 400000, { slot: 2 }),
    own(30, 65, 'Alakazam', ['PSYCHIC'], 100, 1000), // outro Alakazam, fraco e fora da equipe
    own(4, 392, 'Infernape', ['FIRE', 'FIGHTING'], 2800, 1900000, { slot: 3 }),
    own(5, 6157, 'Hisuian Typhlosion', ['FIRE', 'GHOST'], 2700, 2500000, { slot: 4 }),
    own(6, 9, 'Blastoise', ['WATER'], 2000, 800000, { shiny: true }), // resiste a Fogo e bate forte nos dois counters
    own(7, 248, 'Tyranitar', ['ROCK', 'DARK'], 2000, 600000),
    own(8, 10, 'Caterpie', ['BUG'], 50, 900), // fraco demais: fica de fora
  ],
  mega: {
    fragmentoId: 500, fragmentoShinyId: 501, custo: 10, custoShiny: 30,
    pedras: [
      { dex: 65, nome: 'Mega Alakazam', pedra: 'Alakazite', megaPokeId: 3065, itemId: 700, itemShinyId: 701 },
      { dex: 9, nome: 'Mega Blastoise', pedra: 'Blastoisinite', megaPokeId: 3009, itemId: 710, itemShinyId: 711 },
    ],
  },
  items: { 700: 1, 501: 12 },
  itemNames: { 501: 'Fragmento Mega Shiny' },
  inHouses: [1, 5],
  maxHouses: 2,
};

const META = [
  { id: 65, danoPorEntrada: 15000 },
  { id: 3065, danoPorEntrada: 75000 },
  { id: 9, danoPorEntrada: 20000 },
  { id: 248, danoPorEntrada: 10000 },
];

test('typeMult usa a tabela do jogo, inclusive imunidade (0)', () => {
  assert.strictEqual(typeMult(FALLBACK_CHART, 'WATER', ['FIRE', 'GROUND']), 4);
  assert.strictEqual(typeMult(FALLBACK_CHART, 'PSYCHIC', ['DARK']), 0);
  assert.strictEqual(typeMult(FALLBACK_CHART, 'NORMAL', ['FIRE']), 1);
});

test('acha o elo fraco do time pela parte do dano, sobrevivência e abates', () => {
  const r = analyze({ me: ME, meta: META, game: GAME });
  assert.deepStrictEqual(r.team.map((t) => t.name), ['Ariados', 'Sharpedo', 'Alakazam', 'Infernape', 'Hisuian Typhlosion']);
  assert.strictEqual(r.weakest, 'Alakazam');
  assert.strictEqual(r.team.find((t) => t.name === 'Hisuian Typhlosion').score, null); // menos de 50 partidas
  // Liga com o Alakazam da equipe, não com o outro fraco.
  assert.strictEqual(r.team.find((t) => t.name === 'Alakazam').power, 400000); // sem atributos: usa o poder do jogo
});

test('counters: só os abaixo de 47%, com quem do time apanha de cada um', () => {
  const r = analyze({ me: ME, meta: META, game: GAME });
  assert.deepStrictEqual(r.counters.map((c) => c.name), ['Blaziken', 'Mega Charizard Y']);
  assert.ok(r.counters[1].hits.includes('Ariados')); // Fogo e Voador em Inseto
  assert.deepStrictEqual(r.teamWeak, [{ type: 'FLYING', members: ['Ariados', 'Infernape'] }]); // Fogo só pega forte no Ariados
});

test('candidatos: quem resiste aos counters vem antes, e os fracos demais ficam de fora', () => {
  const r = analyze({ me: ME, meta: META, game: GAME });
  const names = r.candidates.map((c) => c.name);
  assert.strictEqual(names[0], 'Blastoise');
  assert.ok(!names.includes('Caterpie'));
  assert.ok(!names.includes('Ariados')); // já está no time
  assert.ok(r.candidates[0].reasons.some((x) => x.includes('bate forte em')));
  assert.ok(r.candidates.find((c) => c.name === 'Tyranitar').reasons.some((x) => x.startsWith('você já usou')));
});

test('Megas: ganho pelo meta, pedra no inventário e fragmentos (shiny usa os de shiny)', () => {
  const r = analyze({ me: ME, meta: META, game: GAME });
  const ala = r.megas.find((m) => m.mega === 'Mega Alakazam');
  assert.strictEqual(ala.gain, 5); // 75000 / 15000
  assert.strictEqual(ala.hasStone, true);
  assert.strictEqual(ala.inTeam, true);
  const bla = r.megas.find((m) => m.mega === 'Mega Blastoise');
  assert.strictEqual(bla.gain, 3); // sem o Mega no meta: o padrão
  assert.strictEqual(bla.hasStone, false);
  assert.deepStrictEqual(bla.fragments, { name: 'Fragmento Mega Shiny', have: 12, cost: 30 });
});

test('nível do PvP comprimido e força pelos atributos', () => {
  assert.strictEqual(pvpLevel(100), 100);
  assert.strictEqual(pvpLevel(2444), 527); // o tracker mostra 526-527 para esse nível
  const p = { level: 2000, stats: { hp: 1000, atk: 500, def: 400, spAtk: 800, spDef: 600 } };
  assert.ok(pvpForce(p) > 0);
  // Usa o maior ataque e a média das defesas: trocar atk por spAtk não muda nada.
  assert.strictEqual(pvpForce(p), pvpForce({ ...p, stats: { ...p.stats, atk: 800, spAtk: 500 } }));
  // Mais nível = mais força; sem atributos = 0.
  assert.ok(pvpForce(p, 2100) > pvpForce(p));
  assert.strictEqual(pvpForce({ level: 10 }), 0);
});

test('ordem de upar: quem ganha mais força por nível primeiro, com quem está nas casas', () => {
  const game = { ...GAME, pokemons: GAME.pokemons.map((p) => (p.id === 1 ? { ...p, stats: { hp: 9000, atk: 9000, def: 9000, spAtk: 0, spDef: 9000 } } : p.id === 3 ? { ...p, stats: { hp: 3000, atk: 3000, def: 3000, spAtk: 0, spDef: 3000 } } : p)) };
  const r = analyze({ me: ME, meta: META, game });
  assert.deepStrictEqual(r.levels.map((x) => x.name), ['Ariados', 'Alakazam']);
  assert.strictEqual(r.levels[0].gainPct, 100);
  assert.ok(r.team.find((t) => t.name === 'Ariados').forcePct === 100);
  assert.deepStrictEqual(r.housed, ['Ariados', 'Hisuian Typhlosion']);
});

test('sem a coleção: ainda mostra o time e os counters, e avisa', () => {
  const r = analyze({ me: ME, meta: META, game: null });
  assert.strictEqual(r.team.length, 5);
  assert.strictEqual(r.team[0].power, null);
  assert.deepStrictEqual(r.candidates, []);
  assert.strictEqual(r.hasGame, false);
  assert.strictEqual(r.gameChart, false);
  assert.ok(r.notes.some((n) => n.includes('coleção')));
});

test('tops: espécies mais usadas pelos primeiros, marcando as que a pessoa tem (inclusive pelo Mega)', () => {
  const top = (nick, list) => ({ nick, pokemons: list.map(([id, nome, partidas]) => ({ id, nome, tipos: [], partidas, winrate: 0.6, danoPorEntrada: 50000 })) });
  const tops = [top('a', [[3065, 'Mega Alakazam', 900], [3006, 'Mega Charizard Y', 900]]), top('b', [[3065, 'Mega Alakazam', 800], [25, 'Pikachu', 100]])];
  const r = analyze({ me: ME, meta: META, tops, game: GAME });
  assert.deepStrictEqual(r.topPicks.map((x) => [x.name, x.players, x.owned]), [['Mega Alakazam', 2, true], ['Mega Charizard Y', 1, false]]);
  assert.strictEqual(r.megas.find((m) => m.mega === 'Mega Alakazam').tops, 2);
});

test('sem partidas no tracker: time vazio e aviso, sem quebrar', () => {
  const r = analyze({ me: { jogador: {}, pokemons: [], partidas: [] }, game: GAME });
  assert.deepStrictEqual(r.team, []);
  assert.strictEqual(r.weakest, null);
  assert.ok(r.notes.some((n) => n.includes('partidas')));
});

test('bandOf: faixas do tracker, e acima de diamante tudo é mestre', () => {
  assert.strictEqual(bandOf('diamante'), 'diamante');
  assert.strictEqual(bandOf('challenger'), 'mestre');
  assert.strictEqual(bandOf(null), '');
});

test('tracker: cache, erro com texto simples e cópia antiga quando falha', async () => {
  let t = 0;
  let calls = 0;
  let fail = false;
  const fetch = async (url) => {
    calls++;
    if (fail) throw new Error('offline');
    if (url.includes('nick=sumiu')) return { ok: false, status: 404 };
    return { ok: true, status: 200, json: async () => ({ jogador: { nick: 'x' }, pokemons: [] }) };
  };
  const tr = createTracker({ fetch, now: () => t });
  await tr.player('x');
  await tr.player('x');
  assert.strictEqual(calls, 1); // segunda vez veio do cache
  await assert.rejects(tr.player('sumiu'), (e) => e instanceof TrackerError && /não achou/.test(e.message));
  t += 11 * 60 * 1000; // passou o tempo do cache
  fail = true;
  const old = await tr.player('x'); // sem internet: devolve a cópia antiga
  assert.strictEqual(old.jogador.nick, 'x');
});

test('tracker: meta junta as páginas até acabar', async () => {
  const fetch = async (url) => {
    const page = Number(new URL(url).searchParams.get('pagina'));
    const n = page === 0 ? 100 : 30;
    return { ok: true, status: 200, json: async () => ({ linhas: Array.from({ length: n }, (_, i) => ({ id: page * 100 + i })) }) };
  };
  const rows = await createTracker({ fetch }).meta('diamante');
  assert.strictEqual(rows.length, 130);
});

test('pasta das sugestões: mochila toda, só a Coleção ou uma pasta dela', () => {
  const game = { ...GAME, locked: [6, 7], folders: [{ id: 3, name: 'TIME PVP' }], pokemons: GAME.pokemons.map((p) => (p.id === 7 ? { ...p, folder: 3 } : p)) };
  const all = analyze({ me: ME, meta: META, game });
  assert.deepStrictEqual(all.pools.map((p) => [p.label, p.count]), [['Toda a mochila', 9], ['Só a Coleção', 2], ['Pasta Geral', 1], ['Pasta TIME PVP', 1]]);
  assert.ok(all.candidates.some((c) => c.name === 'Blastoise'));
  const folder = analyze({ me: ME, meta: META, game, pool: { kind: 'folder', id: 3 } });
  assert.deepStrictEqual(folder.pool, { kind: 'folder', id: 3, label: 'Pasta TIME PVP' });
  assert.deepStrictEqual(folder.candidates.map((c) => c.name), ['Tyranitar']);
  // O time continua sendo achado na mochila toda, e o Mega de quem está no time continua aparecendo.
  assert.strictEqual(folder.team.length, 5);
  assert.ok(folder.megas.some((m) => m.mega === 'Mega Alakazam'));
  assert.ok(!folder.megas.some((m) => m.mega === 'Mega Blastoise'));
  // Pasta que não existe mais: volta para a mochila toda.
  assert.strictEqual(analyze({ me: ME, meta: META, game, pool: { kind: 'folder', id: 99 } }).pool.kind, 'all');
});

test('tracker: top 100 em páginas de 50, poucos pedidos de cada vez', async () => {
  let open = 0;
  let maxOpen = 0;
  const fetch = async (url) => {
    const u = new URL(url);
    if (u.pathname.endsWith('/ladder')) {
      const page = Number(u.searchParams.get('pagina'));
      return { ok: true, status: 200, json: async () => ({ linhas: Array.from({ length: 50 }, (_, i) => ({ posicao: page * 50 + i + 1, nick: `j${page * 50 + i}` })) }) };
    }
    open++;
    maxOpen = Math.max(maxOpen, open);
    await new Promise((r) => setTimeout(r, 1));
    open--;
    return { ok: true, status: 200, json: async () => ({ jogador: { nick: u.searchParams.get('nick') }, pokemons: [] }) };
  };
  const tops = await createTracker({ fetch }).tops();
  assert.strictEqual(tops.length, 100);
  assert.strictEqual(tops[99].nick, 'j99');
  assert.ok(maxOpen <= 4);
});
