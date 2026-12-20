const test = require('node:test');
const assert = require('node:assert');
const { hudStatus, hudModel, pointsSummary } = require('../src/main/minihud');

test('hudStatus agrupa os status em ok, warn, down e sleep', () => {
  assert.strictEqual(hudStatus({ status: 'ok' }), 'ok');
  assert.strictEqual(hudStatus({ status: 'ok', conn: { state: 'connected' } }), 'ok');
  assert.strictEqual(hudStatus({ status: 'ok', conn: { state: 'dropped' } }), 'down');
  assert.strictEqual(hudStatus({ status: 'ok', conn: { state: 'silent' } }), 'warn');
  assert.strictEqual(hudStatus({ status: 'loading' }), 'warn');
  assert.strictEqual(hudStatus({ status: 'reconnecting' }), 'warn');
  assert.strictEqual(hudStatus({ status: 'logged-out' }), 'down');
  assert.strictEqual(hudStatus({ status: 'session-taken' }), 'down');
  assert.strictEqual(hudStatus({ status: 'ok' }, true), 'sleep');
  assert.strictEqual(hudStatus(undefined), 'sleep');
});

test('hudModel: uma linha por conta, com alertas, voto liberado e contagem de problemas', () => {
  const games = [
    { id: 'g', short: 'PI', color: '#e3350d', accounts: [{ id: 'a', name: 'Ash' }, { id: 'b', name: 'Misty', sleeping: true }, { id: 'c', name: 'Brock' }] },
  ];
  const runtime = {
    'g:a': { status: 'ok', trig: { w1: true, w2: false, w3: true }, votes: { s1: 1000 } },
    'g:c': { status: 'crashed', votes: { s1: 5000 }, popout: true },
  };
  const m = hudModel({ games, runtime, now: 2000 });
  assert.deepStrictEqual(
    m.rows.map((r) => [r.key, r.st, r.alerts, r.vote, r.popout]),
    [
      ['g:a', 'ok', 2, true, false],
      ['g:b', 'sleep', 0, false, false],
      ['g:c', 'down', 0, false, true],
    ],
  );
  assert.strictEqual(m.down, 1);
  assert.strictEqual(m.points, null);
});

test('pointsSummary soma o saldo e o ganho do PokeIdle na Twitch e na Kick', () => {
  const st = {
    points: {
      accounts: [
        { login: 'ash', watching: ['x'], channels: [{ balance: 1000, gained: 50 }, { balance: null, gained: 0 }, { balance: 250, gained: 10 }] },
        { login: 'nova', needsRelink: true, channels: [{ balance: null }] },
      ],
    },
    kick: { points: { accounts: [{ login: 'ashk', channels: [{ balance: 30, gained: 30 }] }] } },
  };
  assert.deepStrictEqual(pointsSummary(st), [
    { plat: 'Twitch', login: 'ash', total: 1250, gained: 60, watching: 1, relink: false },
    { plat: 'Twitch', login: 'nova', total: null, gained: 0, watching: 0, relink: true },
    { plat: 'Kick', login: 'ashk', total: 30, gained: 30, watching: 0, relink: false },
  ]);
  assert.deepStrictEqual(pointsSummary(null), []);
});
