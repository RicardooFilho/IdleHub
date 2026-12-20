const test = require('node:test');
const assert = require('node:assert');
const { createAccountStats } = require('../src/main/pokestats');

const T0 = Date.UTC(2026, 11, 20, 10, 0, 0);

test('conta XP, ouro, abates, capturas e gastos dos eventos de batalha', () => {
  let t = T0;
  const s = createAccountStats(() => t);
  s.feed('socket', 'open', t);
  s.feed('in', { t: 'welcome', catalogoBolas: [{ id: 1, price: 7 }], itensCompraveis: [{ id: 200, price: 60 }], estado: { gold: 1000, level: 12 } }, t);
  s.feed('in', { t: 'batalha', ev: [
    { k: 'morte', quem: 'selvagem', xpPokemon: 100, xpTreinador: 10, ouro: 40 },
    { k: 'morte', quem: 'jogador', xpPokemon: 999 }, // nosso pokémon caiu: não conta
    { k: 'bola', ballId: 1 },
    { k: 'capturado', pokemon: { shiny: true }, vendidoAuto: 5 },
    { k: 'cura', itemId: 200 },
    { k: 'bossMorto', xpPokemon: 50, valor: 300 },
  ] }, t);
  t += 10 * 60 * 1000;
  const sum = s.summary(t);
  assert.strictEqual(sum.hour.kills, 2);
  assert.strictEqual(sum.hour.xp, 150);
  assert.strictEqual(sum.hour.xpTrainer, 10);
  assert.strictEqual(sum.hour.gold, 345);
  assert.strictEqual(sum.hour.spent, 67);
  assert.strictEqual(sum.hour.caps, 1);
  assert.strictEqual(sum.hour.shiny, 1);
  assert.strictEqual(sum.gold, 1000);
  assert.strictEqual(sum.level, 12);
  // 10 min de dados: a taxa por hora multiplica por 6.
  assert.strictEqual(sum.rate.xp, 900);
  assert.strictEqual(sum.rate.net, (345 - 67) * 6);
});

test('estado em modo delta: merge raso, cheio troca tudo, pkMud/pkFora', () => {
  const s = createAccountStats(() => T0);
  s.feed('in', { t: 'estado', estado: { gold: 5, level: 3, pokemons: [{ id: 1, level: 5 }, { id: 2, level: 7 }] } });
  s.feed('in', { t: 'estado', estado: { gold: 9, pkMud: [{ id: 1, level: 6 }, { id: 3, level: 1 }], pkFora: [2] } });
  assert.strictEqual(s.getState().level, 3);
  assert.strictEqual(s.getState().gold, 9);
  assert.deepStrictEqual(s.getState().pokemons.map((p) => [p.id, p.level]), [[1, 6], [3, 1]]);
  s.feed('in', { t: 'estado', estado: { cheio: true, gold: 1 } });
  assert.strictEqual(s.getState().level, undefined);
});

test('buffs ativos usam o relógio do servidor e somem quando vencem', () => {
  let t = T0;
  const s = createAccountStats(() => t);
  // Servidor 5 s adiantado.
  s.feed('in', { t: 'estado', estado: { servidorAgora: T0 + 5000, loja: { boosts: { captura: T0 + 5000 + 60000, shiny: T0 - 1 }, lureAte: T0 + 5000 + 120000 } } });
  assert.deepStrictEqual(s.buffs(t).map((b) => [b.id, b.leftMs]), [['capture', 60000], ['lure', 120000]]);
  t += 90000;
  assert.deepStrictEqual(s.buffs(t).map((b) => b.id), ['lure']);
});

test('ignora o que a página manda (tem o token) e mensagens estranhas', () => {
  const s = createAccountStats(() => T0);
  s.feed('out', { t: 'hello', token: 'segredo' });
  s.feed('in', { t: 'sessao.renovada', token: 'segredo' });
  s.feed('in', null);
  s.feed('in', { t: 'batalha', ev: [null, 5, { k: 'morte', xpPokemon: 'abc' }] });
  assert.ok(!JSON.stringify(s.getState()).includes('segredo'));
  assert.strictEqual(s.summary(T0).hour.kills, 1);
  assert.strictEqual(s.summary(T0).hour.xp, 0);
});

test('série do gráfico agrupa os minutos', () => {
  let t = T0;
  const s = createAccountStats(() => t);
  for (let i = 0; i < 30; i++) {
    s.feed('in', { t: 'batalha', ev: [{ k: 'morte', xpPokemon: 10, ouro: 1 }] }, T0 + i * 60000);
  }
  t = T0 + 29 * 60000;
  const pts = s.series(1, 10, t);
  assert.strictEqual(pts.length, 6);
  assert.strictEqual(pts.reduce((a, p) => a + p.kills, 0), 30);
});
