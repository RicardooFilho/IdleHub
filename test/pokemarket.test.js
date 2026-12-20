const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { percentile, parseSale, bands, createMarket } = require('../src/main/pokemarket');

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
