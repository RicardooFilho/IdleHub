const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { percentile, parseSale, parseListing, parseItems, bands, createMarket } = require('../src/main/pokemarket');

const NOW = Date.UTC(2026, 11, 20);
const DAY = 86400000;

test('percentil com interpolação linear', () => {
  const s = [10, 20, 30, 40, 50];
  assert.strictEqual(percentile(s, 0.25), 20);
  assert.strictEqual(percentile(s, 0.5), 30);
  assert.strictEqual(percentile([10, 20], 0.5), 15);
  assert.strictEqual(percentile([], 0.5), null);
});

test('parseSale aceita pokémon e item e recusa linhas quebradas', () => {
  assert.deepStrictEqual(parseSale({ tipo: 'item', em: NOW, bruto: 300, qtd: 3, moeda: 'gold', itemId: 7 }), { id: `i:7:${NOW}:300:3`, at: NOW, kind: 'item', item: 7, price: 100, cur: 'gold', qty: 3 });
  const p = parseSale({ tipo: 'pokemon', em: NOW, preco: 900, moeda: 'orb', pokemonId: 5, ficha: { speciesId: 25, shiny: true, level: 40 } });
  assert.strictEqual(p.species, 25);
  assert.strictEqual(p.cur, 'orb');
  assert.strictEqual(parseSale({ tipo: 'pokemon', em: NOW, preco: 1, ficha: {} }), null);
  assert.strictEqual(parseSale({ tipo: 'item', em: 5, bruto: 1, itemId: 1 }), null);
  assert.strictEqual(parseSale(null), null);
});

test('bands: faixas, moeda mais usada, tendência e liquidez', () => {
  const mk = (price, daysAgo, cur = 'gold') => ({ price, at: NOW - daysAgo * DAY, cur });
  const old = [100, 100, 100, 100].map((p) => mk(p, 20));
  const recent = [130, 130, 130, 130].map((p) => mk(p, 1));
  const b = bands([...old, ...recent, mk(5, 1, 'orb')], NOW);
  assert.strictEqual(b.cur, 'gold');
  assert.strictEqual(b.n, 8);
  assert.strictEqual(b.p50, 115);
  assert.strictEqual(b.trend, 'up');
  assert.strictEqual(b.liquid, false);
});

test('createMarket junta o histórico do Mercado sem repetir e guarda em arquivo', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-')), 'mercado.json');
  const m = createMarket({ file, now: () => NOW });
  m.feed('in', { t: 'welcome', especies: [{ pokeId: 25, name: 'Pikachu' }] });
  const linhas = [1, 2, 3].map((i) => ({ tipo: 'pokemon', em: NOW - i * 1000, preco: 100 * i, moeda: 'gold', pokemonId: i, ficha: { speciesId: 25 } }));
  m.feed('in', { t: 'market', aba: 'historicoGlobal', linhas });
  m.feed('in', { t: 'market', aba: 'historicoGlobal', linhas }); // repetido
  m.feed('out', { t: 'market', aba: 'historicoGlobal', linhas: [{ tipo: 'item', em: NOW, bruto: 1, itemId: 9 }] });
  m.feed('in', { t: 'market', aba: 'historicoGlobal', linhas: [{ tipo: 'item', em: NOW - 40 * DAY, bruto: 1, itemId: 9 }] }); // velho demais
  assert.strictEqual(m.count(), 3);
  const [s] = m.summary();
  assert.strictEqual(s.name, 'Pikachu');
  assert.strictEqual(s.p50, 200);
  m.save();
  const again = createMarket({ file, now: () => NOW });
  assert.strictEqual(again.count(), 3);
  assert.strictEqual(again.summary()[0].name, 'Pikachu');
});

test('anúncios: só o que serve, sem nick de quem vende ou capturou, e a volta substitui a anterior', () => {
  const ficha = { speciesId: 248, nome: 'Tyranitar', level: 120, shiny: true, stats: { hp: 900, atk: 800, def: 700, spAtk: 300, spDef: 400, speed: 200 }, tipos: ['ROCK', 'DARK'], quality: 4, potencia: 3, caughtBy: 'alguem', tmAoe: false, tmElemental: null };
  const a = { id: 5, tipo: 'pokemon', ficha, preco: 1500, moeda: 'orb', vendedor: 'fulano', qtd: 1 };
  const l = parseListing(a);
  assert.strictEqual(l.species, 248);
  assert.strictEqual(l.cur, 'orb');
  assert.strictEqual(l.price, 1500);
  assert.ok(!JSON.stringify(l).includes('fulano') && !JSON.stringify(l).includes('alguem'));
  assert.strictEqual(parseListing({ ...a, tipo: 'item' }), null);
  assert.strictEqual(parseListing({ ...a, ficha: { ...ficha, leilao: true } }), null);
  assert.strictEqual(parseListing({ ...a, preco: 0 }), null);

  const m = createMarket({ now: () => NOW });
  assert.strictEqual(m.setListings([a, a, { ...a, id: 6 }], NOW), 2);
  m.setListings([{ ...a, id: 6 }, { ...a, id: 7 }], NOW + 1000);
  const { at, list } = m.listings();
  assert.strictEqual(at, NOW + 1000);
  assert.deepStrictEqual(list.map((x) => [x.id, x.since]), [[6, NOW], [7, NOW + 1000]]);
});

test('itens: resumo e médias juntos, um ponto por hora no histórico, e tudo volta do arquivo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idlehub-mk-'));
  const file = path.join(dir, 'm.json');
  let t = NOW;
  const m = createMarket({ file, now: () => t });
  const resumo = { 10: { anuncios: 3, unidades: 9, minGold: null, minOrb: 50 } };
  const medias = { 10: { orb: { media: 60, unidades: 20 }, gold: { media: 0, unidades: 0 } } };
  assert.deepStrictEqual(parseItems(resumo, medias)[10], { listings: 3, units: 9, minGold: null, minOrb: 50, avgGold: 0, avgOrb: 60, soldGold: 0, soldOrb: 20 });
  m.setItems(resumo, medias, t);
  t += 15 * 60000;
  m.setItems(resumo, medias, t); // menos de 1 hora: não vira ponto novo
  t += 3600000;
  m.setItems({ 10: { ...resumo[10], minOrb: 40 } }, medias, t);
  assert.deepStrictEqual(m.itemSeries(10).map((p) => p.minOrb), [50, 40]);
  m.setListings([{ id: 1, tipo: 'pokemon', ficha: { speciesId: 1 }, preco: 10, moeda: 'gold' }], t);
  m.save();
  const back = createMarket({ file, now: () => t });
  assert.strictEqual(back.items().map[10].minOrb, 40);
  assert.strictEqual(back.itemSeries(10).length, 2);
  assert.strictEqual(back.listings().list.length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('planilha de vendas do jogo: nome vira número pelo catálogo, sem nicks, e não conta duas vezes o que veio do histórico', () => {
  const m = createMarket({ now: () => NOW });
  m.feed('in', { t: 'welcome', especies: [{ pokeId: 248, name: 'Tyranitar' }], itensNossos: [{ id: 50, nome: 'Pedra Mega Tyranitarita' }] });
  m.feed('in', { t: 'market', aba: 'historicoGlobal', linhas: [{ tipo: 'pokemon', em: NOW - 5000, bruto: 900, moeda: 'orb', pokemonId: 77, ficha: { speciesId: 248, level: 100 } }] });
  const rows = [
    [NOW - 5000, 'pokemon', 'Tyranitar', 1, 'orb', 900, 'vend', 'comp', [100, false, 3, 90, 2, 4], false], // a mesma do histórico
    [NOW - 4000, 'pokemon', 'Shiny Tyranitar', 1, 'orb', 2500, 'vend', 'comp', [120, true, 3, 90, 2, 4], false],
    [NOW - 3000, 'item', '2× Pedra Mega Tyranitarita', 2, 'gold', 1000, 'vend', 'comp', null, false],
    [NOW - 2000, 'pokemon', 'Pokémon Inventado', 1, 'gold', 10, 'a', 'b', null, false],
    [NOW - 1000, 'diamante', 'Diamantes', 1, 'orb', 5, 'a', 'b', null, false],
  ];
  const r = m.importCsv(rows, NOW);
  assert.deepStrictEqual(r, { added: 2, unknown: 1, samples: ['pokemon: Pokémon Inventado'] });
  assert.strictEqual(m.count(), 3);
  assert.strictEqual(m.csvAt(), NOW);
  const s = m.summary({ limit: 10 });
  assert.ok(s.some((x) => x.kind === 'item' && x.p50 === 500));
  assert.ok(s.some((x) => x.kind === 'pokemon' && x.shiny && x.p50 === 2500));
});

test('planilha com quase tudo sem nome conhecido não conta como a do dia', () => {
  const m = createMarket({ now: () => NOW });
  const rows = [1, 2, 3].map((i) => [NOW - i * 1000, 'pokemon', 'Nome Estranho ' + i, 1, 'gold', 10, 'a', 'b', null, false]);
  const r = m.importCsv(rows, NOW);
  assert.strictEqual(r.unknown, 3);
  assert.strictEqual(m.csvAt(), 0);
});

test('catálogo público de itens: a planilha reconhece pedras e drops que não vêm no welcome', () => {
  const m = createMarket({ now: () => NOW });
  assert.strictEqual(m.setItemCatalog({ loot: [{ id: 31, name: 'Fire Stone' }, { id: 32, name: 'Leaf Stone' }, { id: 0, name: 'x' }, { id: 33 }] }), 2);
  const r = m.importCsv([[NOW - 1000, 'item', '262× Fire Stone', 262, 'gold', 26200, 'a', 'b', null, false], [NOW - 900, 'item', '2× Leaf Stone', 2, 'gold', 300, 'a', 'b', null, false]], NOW);
  assert.deepStrictEqual([r.added, r.unknown], [2, 0]);
  assert.strictEqual(m.itemName(31), 'Fire Stone');
  assert.ok(m.summary({ limit: 5 }).some((x) => x.name === 'Fire Stone' && x.p50 === 100));
});
