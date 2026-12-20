// Voto liberado: leitura do tempo na página de votação e o registro de quando libera.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseVoteWait, isNewReading, VoteStore, keyOf, MAX_WAIT_MS, isTopIdleGamesUrl, topIdleGameId, topIdleWait } = require('../src/main/votetimer');

const H = 3600000;
const MIN = 60000;

test('lê o tempo do próximo voto em horas e minutos', () => {
  assert.equal(parseVoteWait('VOTO REGISTRADO ✓\nVocê já votou em Pokeidle IO. O próximo voto libera em 12 h 26 min.'), 12 * H + 26 * MIN);
  assert.equal(parseVoteWait('Próximo voto em 45 min'), 45 * MIN);
  assert.equal(parseVoteWait('Você pode votar novamente em 3 horas e 5 minutos'), 3 * H + 5 * MIN);
  assert.equal(parseVoteWait('Next vote in 1d 2h'), 26 * H);
  assert.equal(parseVoteWait('vote again in 12h30m'), 12 * H + 30 * MIN);
});

test('lê contagem em relógio', () => {
  assert.equal(parseVoteWait('Próximo voto: 03:12:45'), (3 * 3600 + 12 * 60 + 45) * 1000);
  assert.equal(parseVoteWait('Próximo voto: 12:45'), 12 * H + 45 * MIN);
});

test('números mais à frente na linha ou em outra linha não entram na soma', () => {
  assert.equal(parseVoteWait('O próximo voto libera em 12 h 26 min. Seu último voto: há 11 h'), 12 * H + 26 * MIN);
  assert.equal(parseVoteWait('O próximo voto libera em breve\nSeu último voto: há 11 h'), null);
});

test('sem a frase do voto, ou com tempo absurdo, não lê nada', () => {
  assert.equal(parseVoteWait('Votos nas últimas 24 h: 13.934'), null);
  assert.equal(parseVoteWait('Vote agora!'), null);
  assert.equal(parseVoteWait(''), null);
  assert.equal(parseVoteWait(undefined), null);
  assert.equal(parseVoteWait('Próximo voto em 999 dias'), null);
  assert.ok(MAX_WAIT_MS >= 24 * H);
});

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'idlehub-votes-')), 'votes.json');

test('guarda quando libera, avisa uma vez só e sobrevive a reabrir o app', () => {
  const file = tmpFile();
  const now = 1_000_000_000_000;
  const s = new VoteStore(file);
  assert.equal(s.seen('pk:a1', 'v', 2 * H, now), true);
  assert.equal(s.seen('pk:a1', 'v', 2 * H - 30000, now), false); // mesma leitura um minuto depois
  assert.equal(s.dueAt('pk:a1', 'v'), now + 2 * H);
  assert.deepEqual(s.takeNewlyDue(now + H), []);
  assert.deepEqual(s.takeNewlyDue(now + 2 * H), [keyOf('pk:a1', 'v')]);
  assert.deepEqual(s.takeNewlyDue(now + 3 * H), []);
  const again = new VoteStore(file);
  assert.equal(again.dueAt('pk:a1', 'v'), now + 2 * H);
  assert.deepEqual(again.takeNewlyDue(now + 3 * H), []); // já tinha avisado
  // Votou: a página mostra o tempo de novo e o aviso volta a valer.
  assert.equal(again.seen('pk:a1', 'v', 24 * H, now + 3 * H), true);
  assert.deepEqual(again.takeNewlyDue(now + 27 * H), [keyOf('pk:a1', 'v')]);
});

test('esquece subpáginas removidas e aguenta arquivo estragado', () => {
  const file = tmpFile();
  const s = new VoteStore(file);
  s.seen('pk:a1', 'v', H);
  s.seen('pk:a2', 'v', H);
  s.prune([keyOf('pk:a1', 'v')]);
  assert.equal(s.dueAt('pk:a2', 'v'), null);
  assert.notEqual(s.dueAt('pk:a1', 'v'), null);
  fs.writeFileSync(file, '{ruim');
  assert.deepEqual(new VoteStore(file).data, {});
});

test('TopIdle: lê "Novo voto em 13h" do texto', () => {
  assert.equal(parseVoteWait(['Volte em 13h', 'Novo voto em 13h.', 'Lembrar de votar amanhã'].join('\n')), 13 * H);
});

test('TopIdle: tira a hora exata do próximo voto da resposta de /api/games', () => {
  assert.equal(isTopIdleGamesUrl('https://topidle.com/api/games'), true);
  assert.equal(isTopIdleGamesUrl('https://topidle.com/api/games?leve=1'), true);
  assert.equal(isTopIdleGamesUrl('https://topidle.com/api/games/lolidle-1/vote'), false);
  assert.equal(isTopIdleGamesUrl('https://topidle.com.example.com/api/games'), false);
  assert.equal(isTopIdleGamesUrl('http://topidle.com/api/games'), false);
  assert.equal(topIdleGameId('https://topidle.com/jogo/lolidle-a1b2c3'), 'lolidle-a1b2c3');
  assert.equal(topIdleGameId('https://topidle.com/en/game/pokeidle-io-5f9969?x=1#votar'), 'pokeidle-io-5f9969');
  assert.equal(topIdleGameId('https://topidle.com/en/poke-idle'), null);
  assert.equal(topIdleGameId('https://outro.site/jogo/lolidle-a1b2c3'), null);

  const page = 'https://topidle.com/jogo/lolidle-a1b2c3';
  const body = (g) => JSON.stringify({ agora: 1_000_000, games: [{ id: 'outro-1', canVote: false, nextVoteAt: 1_000_060 }, g] });
  // conta pela hora do servidor (agora), em segundos
  assert.equal(topIdleWait(body({ id: 'lolidle-a1b2c3', canVote: false, nextVoteAt: 1_000_000 + 13 * 3600 + 25 * 60 + 7 }), page), (13 * 3600 + 25 * 60 + 7) * 1000);
  assert.equal(topIdleWait(body({ id: 'lolidle-a1b2c3', canVote: false, nextVoteAt: 999_000 }), page), 0); // já passou
  // já dá para votar, jogo fora da lista, página sem jogo, resposta estragada ou tempo absurdo: nada
  assert.equal(topIdleWait(body({ id: 'lolidle-a1b2c3', canVote: true, nextVoteAt: null }), page), null);
  assert.equal(topIdleWait(body({ id: 'mais-um-9', canVote: false, nextVoteAt: 1_000_600 }), page), null);
  assert.equal(topIdleWait(body({ id: 'lolidle-a1b2c3', canVote: false, nextVoteAt: 1_000_600 }), 'https://topidle.com/'), null);
  assert.equal(topIdleWait('<html>', page), null);
  assert.equal(topIdleWait(body({ id: 'lolidle-a1b2c3', canVote: false, nextVoteAt: 1_000_000 + 400 * 86400 }), page), null);
});

test('TopIdle: "Novo voto a cada 12 horas" é regra, não contagem', () => {
  const page = ['Novo voto a cada 12 horas — a recompensa no jogo continua uma por voto.', 'Volte em 13h', 'Novo voto em 13h.'].join('\n');
  assert.equal(parseVoteWait(page), 13 * H);
  assert.equal(parseVoteWait('Novo voto a cada 12 horas.'), null);
  assert.equal(parseVoteWait('One vote every 24 h. Next vote every day'), null);
});

test('o mesmo tempo relido na página parada não empurra o voto para frente', () => {
  const t = 12 * H + 26 * MIN;
  assert.equal(isNewReading(undefined, t), true); // página acabou de carregar
  assert.equal(isNewReading(t, t), false); // mesma foto, 30 s depois: não conta de novo
  assert.equal(isNewReading(t, t - MIN), true); // contagem que anda
  assert.equal(isNewReading(t, null), false); // sumiu o tempo (já dá para votar)
  assert.equal(isNewReading(null, t), true); // votou e o tempo apareceu

  // Simula 30 min de página parada com o mesmo texto: a hora do voto fica onde a primeira leitura pôs.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idlehub-vote-'));
  const store = new VoteStore(path.join(dir, 'votes.json'));
  let prev;
  for (let min = 0; min <= 30; min += 0.5) {
    const now = 1_000_000 + min * MIN;
    if (isNewReading(prev, t)) store.seen('g:a', 'vote', t, now);
    prev = t;
  }
  assert.equal(store.dueAt('g:a', 'vote'), 1_000_000 + t);
});
