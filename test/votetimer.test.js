// Voto liberado: leitura do tempo na página de votação e o registro de quando libera.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseVoteWait, VoteStore, keyOf, MAX_WAIT_MS } = require('../src/main/votetimer');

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
