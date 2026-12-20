import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasGameReward, isPokeIdleReward, RewardCheck } from '../src/rewards.js';

const r = (title, prompt = '') => ({ id: title, title, prompt });

test('isPokeIdleReward: cita o jogo ou é um bônus dele sem citar outro jogo', () => {
  assert.ok(isPokeIdleReward(r('Pokeidle XP 2x')));
  assert.ok(isPokeIdleReward(r('Capture Boost')));
  assert.ok(isPokeIdleReward(r('Bônus', 'para o poke idle')));
  assert.ok(!isPokeIdleReward(r('XP LoL Idle')));
  assert.ok(!isPokeIdleReward(r('Hidratar')));
});

test('hasGameReward: cada jogo com o seu filtro', () => {
  const shop = [r('Hidratar'), r('XP no LoLdle')];
  assert.equal(hasGameReward('pokeidle', shop), false);
  assert.equal(hasGameReward('lolidle', shop), true);
  // One Piece: o nome varia, então qualquer recompensa vale; loja vazia não.
  assert.equal(hasGameReward('onepieceidle', shop), true);
  assert.equal(hasGameReward('onepieceidle', []), false);
  assert.equal(hasGameReward('digiidle', shop), true);
  assert.equal(hasGameReward('digiidle', []), false);
});

test('RewardCheck: marca só quem foi lido e não tem recompensa; lê de novo depois do TTL', async () => {
  let now = 0;
  const shops = { a: [r('Pokeidle XP')], b: [r('Hidratar')] };
  const calls = [];
  const check = new RewardCheck({ fetchers: { twitch: async (c) => (calls.push(c), { rewards: shops[c] }) }, ttl: 1000, now: () => now, sleep: async () => {} });
  assert.deepEqual([...check.missing('twitch', 'pokeidle', ['a', 'b'])], []); // nada lido ainda: assiste
  assert.equal(await check.refresh('twitch', ['a', 'b']), true);
  assert.deepEqual([...check.missing('twitch', 'pokeidle', ['a', 'b', 'c'])], ['b']);
  // Dentro do TTL não lê de novo.
  assert.equal(await check.refresh('twitch', ['a', 'b']), false);
  assert.equal(calls.length, 2);
  // O streamer cadastrou de novo: depois do TTL, b volta.
  shops.b = [r('XP Pokeidle')];
  now = 2000;
  await check.refresh('twitch', ['b']);
  assert.deepEqual([...check.missing('twitch', 'pokeidle', ['a', 'b'])], []);
});

test('RewardCheck: erro ao ler a loja apaga o que se sabia (na dúvida, assiste)', async () => {
  let now = 0;
  let fail = false;
  const check = new RewardCheck({
    fetchers: { kick: async () => { if (fail) throw new Error('sem internet'); return { rewards: [] }; } },
    ttl: 1000, now: () => now, sleep: async () => {},
  });
  await check.refresh('kick', ['x']);
  assert.deepEqual([...check.missing('kick', 'lolidle', ['x'])], ['x']);
  fail = true;
  now = 2000;
  await check.refresh('kick', ['x']);
  assert.deepEqual([...check.missing('kick', 'lolidle', ['x'])], []);
});
