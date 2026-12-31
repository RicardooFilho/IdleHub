const test = require('node:test');
const assert = require('node:assert');
const { createCollector, listRequest } = require('../src/main/pokecollect');
const { createMarket } = require('../src/main/pokemarket');

const ficha = (speciesId) => ({ speciesId, nome: `#${speciesId}`, level: 100, stats: { hp: 1, atk: 1, def: 1, spAtk: 1, spDef: 1, speed: 1 } });

// Jogo de mentira: responde cada pedido como o servidor, pela mesma conexão (e a página "vê" o pedido sair).
// `ids` são os anúncios abertos, do mais recente para o mais antigo (a ordem "recentes" da tela).
// withTotal: manda total e porPagina (como o jogo de verdade). clamp: passou do fim, repete a última página.
function fakeGame({ ids = [1, 2, 3, 4, 5, 6], perPage = 2, withTotal = true, clamp = false, busy = () => false, silent = () => false } = {}) {
  const sent = [];
  const game = { sent, ids: [...ids] };
  let col;
  const listing = (id) => ({ id, tipo: 'pokemon', preco: 50, moeda: 'gold', ficha: ficha(25), vendedor: 'x' });
  const answer = (key, msg) => {
    if (silent(msg)) return;
    if (msg.t === 'market.itens') col.feed(key, 'in', { t: 'market', aba: 'itens', resumo: { 7: { anuncios: 1, unidades: 2, minGold: 100, minOrb: null } }, medias: {} });
    if (msg.t === 'market.listar') {
      const pages = Math.ceil(game.ids.length / perPage);
      const p = clamp ? Math.min(msg.pagina, pages - 1) : msg.pagina;
      const linhas = game.ids.slice(p * perPage, (p + 1) * perPage).map(listing);
      const extra = withTotal ? { total: game.ids.length, porPagina: perPage } : {};
      col.feed(key, 'in', { t: 'market', aba: 'vitrine', pagina: msg.pagina, linhas, temMais: clamp ? undefined : p < pages - 1, ...extra });
    }
    if (msg.t === 'market.historicoGlobal') col.feed(key, 'in', { t: 'market', aba: 'historicoGlobal', seq: msg.seq, linhas: [] });
    if (msg.t === 'csv.pedir') col.feed(key, 'in', game.csv || { t: 'csv', tipo: 'mercado', ok: true, esperaMs: 3600000, mercado: { tipo: 'todos', linhas: [] } });
  };
  game.send = async (key, msg) => {
    if (busy()) return 'busy';
    sent.push({ key, ...msg });
    col.feed(key, 'out', JSON.parse(JSON.stringify(msg)));
    setImmediate(() => answer(key, msg));
    return 'sent';
  };
  game.bind = (c) => { col = c; };
  return game;
}

function setup(game, opts = {}) {
  const store = createMarket();
  const logs = [];
  const col = createCollector({ send: game.send, store, gapMs: 1, timeoutMs: 50, startMs: 0, roundMs: 1e9, log: (m) => logs.push(m), ...opts });
  game.bind(col);
  col.feed('poke:a', 'in', { t: 'estado' }); // conta conectada
  return { col, store, logs };
}

const kinds = (sent) => sent.map((m) => (m.t === 'market.listar' ? `pág:${m.pagina}` : m.t));

test('pedido de anúncios igual ao da tela, sem espécie escolhida', () => {
  const r = listRequest(4);
  assert.strictEqual(r.t, 'market.listar');
  assert.strictEqual(r.especieId, 0);
  assert.strictEqual(r.pagina, 4);
  assert.strictEqual(r.ivSpdMax, '');
  assert.strictEqual(r.moeda, '');
});

test('primeira busca é a volta completa: itens, todas as páginas e o histórico, sem nick', async () => {
  const game = fakeGame();
  const { col, store } = setup(game);
  await col.runNow();
  assert.deepStrictEqual(kinds(game.sent), ['market.itens', 'csv.pedir', 'pág:0', 'pág:1', 'pág:2', 'market.historicoGlobal']);
  assert.strictEqual(store.listings().list.length, 6);
  assert.strictEqual(store.items().map[7].minGold, 100);
  assert.ok(!JSON.stringify(store.listings()).includes('"x"'));
  assert.strictEqual(col.status().kind, 'full');
  assert.strictEqual(col.status().error, null);
  col.stop();
});

test('busca rápida: lê só até a primeira página conhecida e soma os novos sem apagar nada', async () => {
  const game = fakeGame();
  const { col, store } = setup(game);
  await col.runNow();
  const fullAt = store.listings().at;
  game.ids = [9, 8, 7, 1, 2, 3, 4, 5]; // três anúncios novos; o 6 foi vendido
  game.sent.length = 0;
  await col.runNow();
  assert.strictEqual(col.status().kind, 'quick');
  assert.deepStrictEqual(kinds(game.sent), ['market.itens', 'pág:0', 'pág:1', 'market.historicoGlobal']);
  assert.strictEqual(col.status().fresh, 3);
  assert.strictEqual(store.listings().list.length, 9); // o vendido só sai na volta completa
  assert.strictEqual(store.listings().at, fullAt);
  col.stop();
});

test('volta completa vencida: substitui a base e tira o que foi vendido', async () => {
  const game = fakeGame();
  const { col, store } = setup(game, { fullMs: 0 });
  await col.runNow();
  game.ids = [7, 1, 2, 3];
  await col.runNow();
  assert.strictEqual(col.status().kind, 'full');
  assert.deepStrictEqual(store.listings().list.map((l) => l.id).sort(), [1, 2, 3, 7]);
  col.stop();
});

test('sem total: vai até ver só repetidos (o servidor repete a última página)', async () => {
  const game = fakeGame({ ids: [1, 2, 3, 4, 5, 6, 7, 8], withTotal: false, clamp: true });
  const { col, store } = setup(game);
  await col.runNow();
  assert.strictEqual(game.sent.filter((m) => m.t === 'market.listar').length, 5);
  assert.strictEqual(store.listings().list.length, 8);
  assert.strictEqual(col.status().error, null);
  col.stop();
});

test('volta completa pela metade não troca os anúncios guardados', async () => {
  let cut = false;
  const game = fakeGame({ silent: (m) => cut && m.t === 'market.listar' && m.pagina === 1 });
  const { col, store } = setup(game, { fullMs: 0 });
  await col.runNow();
  assert.strictEqual(store.listings().list.length, 6);
  cut = true;
  game.ids = [1, 2, 3];
  await col.runNow();
  assert.strictEqual(store.listings().list.length, 6);
  assert.match(col.status().error, /metade/);
  col.stop();
});

test('não pede nada sem conta conectada nem com a busca desligada', async () => {
  const game = fakeGame();
  const store = createMarket();
  const col = createCollector({ send: game.send, store, gapMs: 1, timeoutMs: 50, startMs: 0, roundMs: 1e9 });
  game.bind(col);
  await col.runNow();
  assert.strictEqual(game.sent.length, 0);
  assert.match(col.status().error, /Nenhuma conta/);
  col.feed('poke:a', 'in', { t: 'estado' });
  col.feed('poke:a', 'socket', 'close');
  await col.runNow();
  assert.strictEqual(game.sent.length, 0);
  col.stop();

  const off = fakeGame();
  const { col: c2 } = setup(off, { enabled: () => false });
  await c2.runNow();
  assert.strictEqual(off.sent.length, 0);
  c2.stop();
});

test('conta escolhida: só ela pede, e mexer no Mercado em outra conta não pausa a coleta', async () => {
  const game = fakeGame();
  const { col, logs } = setup(game, { account: () => 'poke:b' });
  await col.runNow();
  assert.match(col.status().error, /escolhida/); // poke:b ainda não conectou
  col.feed('poke:b', 'in', { t: 'estado' });
  col.feed('poke:a', 'out', { t: 'market.listar', pagina: 3 }); // a pessoa no Mercado da outra conta
  await col.runNow();
  assert.strictEqual(col.status().error, null);
  assert.ok(game.sent.length && game.sent.every((m) => m.key === 'poke:b'));
  assert.ok(!logs.some((l) => /esperando/.test(l)));
  col.stop();
});

test('Mercado aberto na conta: não manda e espera a pessoa terminar', async () => {
  let t = 1_000_000;
  const sleeps = [];
  // Relógio de mentira: as esperas curtas passam na hora; a próxima busca (15 min) não é agendada.
  const fakeTimer = (fn, ms) => { sleeps.push(ms); if (ms > 60000) return null; t += ms; return setImmediate(fn); };
  const timers = { now: () => t, setTimer: fakeTimer, clearTimer: (h) => h && clearImmediate(h) };
  const game = fakeGame({ busy: () => true });
  const { col, logs } = setup(game, timers);
  await col.runNow();
  assert.strictEqual(game.sent.length, 0);
  assert.ok(logs.some((l) => /Mercado está aberto/.test(l)));
  // A pessoa mexendo no Mercado (pedido que não é nosso) também faz esperar antes do próximo pedido.
  const g2 = fakeGame();
  const { col: c2 } = setup(g2, timers);
  c2.feed('poke:a', 'out', { t: 'market.listar', pagina: 0 });
  c2.feed('poke:a', 'in', { t: 'estado' });
  sleeps.length = 0;
  await c2.runNow();
  assert.ok(sleeps.includes(30000));
  assert.strictEqual(g2.sent[0].t, 'market.itens');
  col.stop();
  c2.stop();
});

test('volta completa não para numa página só de repetidos (anúncios novos empurram a lista no meio da volta)', async () => {
  const game = fakeGame({ ids: [1, 2, 3, 4, 5, 6, 7, 8] });
  const send = game.send;
  game.send = (key, msg) => {
    if (msg.t === 'market.listar' && msg.pagina === 1) game.ids.unshift(11, 10); // dois novos: a página 1 repete a 0
    return send(key, msg);
  };
  const { col, store } = setup(game);
  await col.runNow();
  assert.strictEqual(col.status().error, null);
  assert.deepStrictEqual(store.listings().list.map((l) => l.id).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
  col.stop();
});

test('base bem menor que o Mercado: depois da busca rápida a volta completa vem em seguida', async () => {
  const game = fakeGame({ ids: [2, 1] });
  const { col, store, logs } = setup(game);
  await col.runNow(); // completa com 2
  game.ids = [2, 1, 3, 4, 5, 6, 7, 8, 9, 10]; // a base perdeu anúncios que não estão no começo da lista
  await col.runNow();
  assert.strictEqual(col.status().kind, 'quick');
  assert.ok(logs.some((l) => /base tem 2 de 10 anúncios/.test(l)));
  await col.runNow();
  assert.strictEqual(col.status().kind, 'full');
  assert.strictEqual(store.listings().list.length, 10);
  col.stop();
});

test('planilha de vendas: uma por dia, avisa para cancelar o download e respeita a espera do servidor', async () => {
  const game = fakeGame();
  const expected = [];
  game.csv = { t: 'csv', tipo: 'mercado', recusa: { chave: 'csv.espera', restaMs: 7200000 } };
  const { col, store, logs } = setup(game, { expectCsv: (key, ms) => expected.push([key, ms]) });
  await col.runNow();
  assert.deepStrictEqual(expected.map((e) => e[0]), ['poke:a']);
  assert.ok(logs.some((l) => /esperar antes da próxima planilha \(120 min\)/.test(l)));
  game.sent.length = 0;
  await col.runNow(); // ainda na espera: não pede de novo
  assert.ok(!game.sent.some((m) => m.t === 'csv.pedir'));
  assert.strictEqual(store.csvAt(), 0);
  col.stop();
});
