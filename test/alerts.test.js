const test = require('node:test');
const assert = require('node:assert');
const { CATEGORIES, defaultSounds, normalizeSounds, soundFor, mergeLog, createNotifyQueue } = require('../src/main/alerts');

test('padrão: sons ligados só nos avisos que pedem a pessoa', () => {
  const s = defaultSounds();
  assert.strictEqual(s.enabled, true);
  assert.deepStrictEqual(Object.keys(s.cats), CATEGORIES.map((c) => c.id));
  assert.strictEqual(s.cats.watch.on, true);
  assert.strictEqual(s.cats.attention.on, true);
  assert.strictEqual(s.cats.drop.on, false);
  assert.strictEqual(s.cats.internet.on, false);
});

test('normalizeSounds limita volumes, recusa sons desconhecidos e guarda o arquivo', () => {
  const prev = defaultSounds();
  prev.cats.watch.file = 'C:/sons/watch.mp3';
  const s = normalizeSounds({ volume: 250, cats: { watch: { tone: 'file', volume: -5 }, vote: { tone: 'explosao', on: false }, drop: { on: true } } }, prev);
  assert.strictEqual(s.volume, 100);
  assert.strictEqual(s.cats.watch.tone, 'file');
  assert.strictEqual(s.cats.watch.volume, 0);
  assert.strictEqual(s.cats.watch.file, 'C:/sons/watch.mp3');
  assert.strictEqual(s.cats.vote.tone, 'suave');
  assert.strictEqual(s.cats.vote.on, false);
  assert.strictEqual(s.cats.drop.on, true);
  // "arquivo" sem arquivo escolhido volta para o som do app
  assert.strictEqual(normalizeSounds({ cats: { attention: { tone: 'file' } } }).cats.attention.tone, 'alarme');
  // a tela não consegue trocar o caminho do arquivo
  assert.strictEqual(normalizeSounds({ cats: { watch: { file: 'C:/Windows/x.exe' } } }).cats.watch.file, null);
});

test('soundFor junta o volume geral com o do tipo e respeita os interruptores', () => {
  const s = defaultSounds();
  s.volume = 50;
  s.cats.watch.volume = 50;
  assert.strictEqual(soundFor(s, 'watch'), 0.25);
  assert.strictEqual(soundFor(s, 'drop'), 0);
  assert.strictEqual(soundFor(s, 'app'), 0);
  s.enabled = false;
  assert.strictEqual(soundFor(s, 'watch'), 0);
});

test('mergeLog conta a linha repetida em vez de repetir', () => {
  const logs = [];
  assert.strictEqual(mergeLog(logs, { t: 0, key: 'a', text: 'Recarreguei', level: 'alert' }), true);
  assert.strictEqual(mergeLog(logs, { t: 1000, key: 'a', text: 'Recarreguei', level: 'alert' }), false);
  assert.strictEqual(logs.length, 1);
  assert.strictEqual(logs[0].count, 2);
  assert.strictEqual(logs[0].t, 1000);
  mergeLog(logs, { t: 2000, key: 'b', text: 'Recarreguei', level: 'alert' });
  mergeLog(logs, { t: 20 * 60 * 1000, key: 'b', text: 'Recarreguei', level: 'alert' }); // passou da janela
  assert.strictEqual(logs.length, 3);
});

const fakeClock = () => {
  let t = 0;
  let pending = null;
  return {
    now: () => t,
    setTimer: (fn) => (pending = fn),
    clearTimer: () => (pending = null),
    advance: (ms) => {
      t += ms;
      const fn = pending;
      pending = null;
      fn?.();
    },
  };
};

test('fila: aviso sozinho sai como veio', () => {
  const shown = [];
  const c = fakeClock();
  const q = createNotifyQueue({ show: (n) => shown.push(n), ...c });
  q.push({ kind: 'watch', title: 'PokeIdle · Conta 1', body: 'Ouro: 10', key: 'p:1' });
  assert.strictEqual(shown.length, 0);
  c.advance(1500);
  assert.deepStrictEqual(shown.map((n) => n.body), ['Ouro: 10']);
});

test('fila: avisos juntos do mesmo tipo viram um só; tipos diferentes ficam separados', () => {
  const shown = [];
  const c = fakeClock();
  const q = createNotifyQueue({ show: (n) => shown.push(n), ...c });
  for (let i = 1; i <= 5; i++) q.push({ kind: 'drop', title: `Conta ${i}`, body: 'Recarreguei a conta.', key: `g:${i}`, phone: i === 3 });
  q.push({ kind: 'internet', title: 'IdleHub', body: 'A internet caiu.' });
  c.advance(1500);
  assert.strictEqual(shown.length, 2);
  const drop = shown.find((n) => n.kind === 'drop');
  assert.strictEqual(drop.count, 5);
  assert.match(drop.title, /5 avisos/);
  assert.match(drop.body, /e mais 2/);
  assert.strictEqual(drop.phone, true);
});

test('fila: o mesmo aviso da mesma conta não repete por 1 minuto', () => {
  const shown = [];
  const c = fakeClock();
  const q = createNotifyQueue({ show: (n) => shown.push(n), ...c });
  const n = { kind: 'drop', title: 'Conta 1', body: 'Recarreguei a conta.', key: 'g:1' };
  assert.strictEqual(q.push(n), true);
  c.advance(1500);
  assert.strictEqual(q.push(n), false);
  c.advance(60 * 1000);
  assert.strictEqual(q.push(n), true);
  c.advance(1500);
  assert.strictEqual(shown.length, 2);
});
