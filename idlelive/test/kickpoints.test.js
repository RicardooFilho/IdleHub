import { test, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Pasta temporária no lugar da raiz: kickpoints.js importa store, stats e events, que leem e gravam arquivos de dados.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'idlelive-test-'));
process.env.IDLELIVE_DATA_DIR = dataDir;
after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

const { KickAccount, followGate } = await import('../src/kickpoints.js');
const { recentEvents } = await import('../src/events.js');
const { pointsHistory } = await import('../src/stats.js');

// Nenhum teste fala com a Kick: o fetch falso responde pelo endereço (ver `respond`).
const realFetch = globalThis.fetch;
let posts;
let respond;

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  Object.assign(followGate, { busy: false, next: 0, pause: 0 });
  posts = [];
  respond = () => json({});
  globalThis.fetch = async (url, options = {}) => {
    const slug = String(url).match(/\/v2\/channels\/([^/]+)\//)?.[1];
    if (options.method === 'POST') posts.push(slug);
    return respond(String(url), options, slug);
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

// Conta montada sem start(): nada de timers nem conexões. O descanso é desligado para não depender da hora.
const makeAccount = ({ account = {}, resting = false } = {}) => {
  const acc = new KickAccount({ id: 7, username: 'kconta', token: 'tok', ...account }, { log: () => {} });
  Object.defineProperty(acc, 'resting', { value: resting });
  return acc;
};

// ---------- pickTargets ----------

test('pickTargets: no máximo 2 lives, mais pontos primeiro', () => {
  const acc = makeAccount();
  acc.live = [{ slug: 'a' }, { slug: 'b' }, { slug: 'c' }];
  acc.channel('a').balance = 10;
  acc.channel('b').balance = 30;
  acc.channel('c').balance = 20;
  assert.deepEqual(acc.pickTargets().map((l) => l.slug), ['b', 'c']);
});

test('pickTargets: live sem recompensa do jogo fica de fora', () => {
  const acc = makeAccount();
  acc.all = ['a', 'b', 'c'];
  acc.live = [{ slug: 'a' }, { slug: 'b' }, { slug: 'c' }];
  acc.channel('a').balance = 50;
  acc.setNoReward(new Set(['a']));
  assert.deepEqual(acc.pickTargets().map((l) => l.slug), ['b', 'c']);
  assert.equal(acc.state().channels.find((c) => c.name === 'a').noReward, true);
  acc.setNoReward(new Set());
  assert.equal(acc.pickTargets()[0].slug, 'a');
});

test('pickTargets: saldo desconhecido vai por último, na ordem da lista', () => {
  const acc = makeAccount();
  acc.live = [{ slug: 'x' }, { slug: 'y' }, { slug: 'z' }];
  acc.channel('z').balance = 0;
  assert.deepEqual(acc.pickTargets().map((l) => l.slug), ['z', 'x']);
  assert.deepEqual(makeAccount().pickTargets(), []);
});

// ---------- followNext ----------

// Conta com 3 canais: um assistido, um ao vivo e um offline.
const followSetup = (options) => {
  const acc = makeAccount(options);
  acc.all = ['offline', 'aovivo', 'assistido'];
  acc.live = [{ slug: 'aovivo' }, { slug: 'assistido' }];
  acc.watches.set('assistido', { stop: () => {} });
  return acc;
};

test('followNext: segue um por vez, assistindo → ao vivo → offline', async () => {
  const acc = followSetup();
  for (let i = 0; i < 4; i++) {
    acc.nextFollow = 0;
    followGate.next = 0;
    await acc.followNext();
  }
  assert.deepEqual(posts, ['assistido', 'aovivo', 'offline']);
  assert.deepEqual(acc.account.followed, ['assistido', 'aovivo', 'offline']);
  assert.ok(recentEvents().good.some((e) => e.text === 'seguiu #assistido' && e.platform === 'kick'));
  // Anotado no kick.json da pasta temporária.
  assert.ok(fs.existsSync(path.join(dataDir, 'kick.json')));
});

test('followNext: espera o intervalo entre um follow e outro', async () => {
  const acc = followSetup();
  acc.nextFollow = 0;
  const before = Date.now();
  await acc.followNext();
  assert.ok(acc.nextFollow >= before + 3 * 60 * 1000 && acc.nextFollow <= Date.now() + 10 * 60 * 1000);
  await acc.followNext();
  assert.deepEqual(posts, ['assistido']);
});

test('followNext: um follow por vez entre todas as contas (a Kick limita por IP)', async () => {
  const a = followSetup();
  const b = followSetup();
  a.nextFollow = 0;
  b.nextFollow = 0;
  const before = Date.now();
  await a.followNext();
  await b.followNext();
  assert.deepEqual(posts, ['assistido']);
  assert.ok(followGate.next >= before + 60 * 1000 && followGate.next <= Date.now() + 3 * 60 * 1000);
  followGate.next = 0;
  await b.followNext();
  assert.deepEqual(posts, ['assistido', 'assistido']);
});

test('followNext: 429 pausa os follows de todas as contas, sem marcar falha nem aviso', async () => {
  const a = followSetup();
  const b = followSetup();
  respond = (url, options) => json({}, options.method === 'POST' ? 429 : 200);
  a.nextFollow = 0;
  b.nextFollow = 0;
  const before = Date.now();
  await a.followNext();
  assert.equal(followGate.pause, 15 * 60 * 1000);
  assert.ok(followGate.next >= before + 15 * 60 * 1000);
  assert.equal(a.followFailed.size, 0);
  assert.ok(!recentEvents().bad.some((e) => /429/.test(e.text)));
  await b.followNext();
  assert.deepEqual(posts, ['assistido']);
  // Outro 429 seguido dobra a pausa; um follow que dá certo zera.
  followGate.next = 0;
  await b.followNext();
  assert.equal(followGate.pause, 30 * 60 * 1000);
  respond = () => json({});
  followGate.next = 0;
  a.nextFollow = 0;
  await a.followNext();
  assert.equal(followGate.pause, 0);
  assert.deepEqual(a.account.followed, ['assistido']);
});

test('followNext: canal que a conta já seguia é anotado sem POST e sem aviso', async () => {
  const acc = followSetup();
  respond = (url) => json(url.endsWith('/me') ? { is_following: true } : {});
  acc.nextFollow = 0;
  followGate.next = 0;
  await acc.followNext();
  assert.deepEqual(posts, []);
  assert.deepEqual(acc.account.followed, ['assistido']);
});

test('followNext: pula os já seguidos', async () => {
  const acc = followSetup({ account: { followed: ['assistido', 'aovivo', 'offline'] } });
  acc.nextFollow = 0;
  followGate.next = 0;
  await acc.followNext();
  assert.deepEqual(posts, []);
});

test('followNext: canal que deu erro não é tentado de novo', async () => {
  const acc = followSetup();
  respond = (url, options, slug) => json({}, options.method === 'POST' && slug === 'assistido' ? 422 : 200);
  acc.nextFollow = 0;
  followGate.next = 0;
  await acc.followNext();
  assert.ok(acc.followFailed.has('assistido'));
  assert.ok(recentEvents().bad.some((e) => e.text === 'não deu para seguir #assistido (a Kick respondeu 422)'));
  acc.nextFollow = 0;
  followGate.next = 0;
  await acc.followNext();
  assert.deepEqual(posts, ['assistido', 'aovivo']);
  assert.deepEqual(acc.account.followed, ['aovivo']);
});

test('followNext: token recusado (401) pede token novo', async () => {
  const acc = followSetup();
  respond = () => json({}, 401);
  acc.nextFollow = 0;
  followGate.next = 0;
  await acc.followNext();
  assert.equal(acc.account.needsRelink, true);
  assert.equal(acc.followFailed.size, 0);
  assert.equal(acc.watches.size, 0);
});

test('followNext: sem internet tenta o mesmo canal na próxima vez', async () => {
  const acc = followSetup();
  respond = (url, options) => (options.method === 'POST' ? Promise.reject(new TypeError('fetch failed')) : json({}));
  acc.nextFollow = 0;
  followGate.next = 0;
  await acc.followNext();
  assert.equal(acc.followFailed.size, 0);
  acc.nextFollow = 0;
  followGate.next = 0;
  await acc.followNext();
  assert.deepEqual(posts, ['assistido', 'assistido']);
});

// Pontos de follow anotados no histórico de hoje para a conta de teste.
const followPoints = () => pointsHistory(1)[0]?.accounts?.['kconta (Kick)']?.FOLLOW?.points ?? 0;

test('followNext: bônus de follow entra no histórico como FOLLOW, mesmo sem saldo lido antes', async () => {
  const acc = followSetup();
  let balance = 100;
  respond = (url, options) => {
    if (options.method === 'POST') balance += 50; // a Kick dá o bônus ao seguir
    return json(url.endsWith('/points') ? { data: { points: balance } } : {});
  };
  const before = followPoints();
  acc.nextFollow = 0;
  followGate.next = 0;
  await acc.followNext();
  assert.equal(acc.channel('assistido').balance, 100); // leu o saldo antes do follow
  assert.ok(acc.channel('assistido').nextCheck > Date.now()); // e marcou uma leitura logo depois
  await acc.checkChannel('assistido');
  assert.equal(followPoints() - before, 50);
  // Depois do bônus, o que sobe volta a ser tempo assistido.
  balance += 10;
  await acc.checkChannel('assistido');
  assert.equal(followPoints() - before, 50);
});

test('followNext: bônus atrasado ainda conta como follow nas leituras seguintes', async () => {
  const acc = followSetup();
  let balance = 0;
  respond = (url) => json(url.endsWith('/points') ? { points: balance } : {});
  const before = followPoints();
  acc.nextFollow = 0;
  followGate.next = 0;
  await acc.followNext();
  await acc.checkChannel('assistido'); // bônus ainda não caiu
  assert.ok(acc.channel('assistido').nextCheck <= Date.now() + 90 * 1000); // olha de novo logo
  balance = 30;
  await acc.checkChannel('assistido');
  assert.equal(followPoints() - before, 30);
});

test('followNext: não segue no descanso, sem token ou com outro follow em andamento', async () => {
  for (const setup of [{ resting: true }, { account: { needsRelink: true } }, { account: { token: '' } }]) {
    const acc = followSetup(setup);
    acc.nextFollow = 0;
    await acc.followNext();
  }
  const acc = followSetup();
  acc.nextFollow = 0;
  followGate.next = 0;
  acc.followBusy = true;
  await acc.followNext();
  assert.deepEqual(posts, []);
});

// ---------- Jogo desligado (Configurações → Jogos) ----------

test('setEnabled: desligar para as contas e deixa novas esperando; ligar começa de novo', async () => {
  const { KickMiner } = await import('../src/kickpoints.js');
  const { kick } = await import('../src/store.js');
  kick.accounts.push({ id: 9, username: 'kjogo', token: 'tok' });
  const miner = new KickMiner({ log: () => {} });
  const old = miner.accounts[0];
  miner.started = true;
  miner.setEnabled(false);
  const fresh = miner.accounts[0];
  assert.ok(old.stopped);
  assert.notEqual(fresh, old);
  assert.equal(fresh.account, old.account);
  assert.equal(fresh.stopped, false);
  let starts = 0;
  fresh.start = () => starts++;
  miner.setEnabled(true);
  // Sem WebSocket (Node 20) o farm da Kick não começa, ligado ou não.
  assert.equal(starts, typeof WebSocket === 'undefined' ? 0 : 1);
  kick.accounts.length = 0;
});

// ---------- redeem (loja) ----------

// Kick falsa da loja: uma recompensa de 300 pontos e o saldo pedido. `redeemed` guarda os resgates que chegaram.
const shopSetup = ({ balance = 1000, redeemStatus = 200, rewards } = {}) => {
  const redeemed = [];
  respond = (url, options) => {
    if (url.endsWith('/rewards')) return json({ data: rewards ?? [{ id: 'xp', title: 'Bônus XP PokeIdle', cost: 300, is_enabled: true, is_paused: false, is_user_input_required: false }] });
    if (url.endsWith('/points')) return json({ data: { points: balance } });
    if (url.endsWith('/redeem')) {
      const { transaction_id: id, ...rest } = JSON.parse(options.body);
      redeemed.push(rest);
      return json(redeemStatus === 200 ? {} : { message: 'recusado' }, redeemStatus);
    }
    if (url.endsWith('/v1/user')) return json({ id: 7, username: 'kconta' });
    return json({});
  };
  return redeemed;
};

test('redeem: resgata, desconta do saldo e avisa como coisa boa', async () => {
  const redeemed = shopSetup();
  const acc = makeAccount();
  const reward = await acc.redeem('loja1', 'xp');
  assert.equal(reward.cost, 300);
  assert.deepEqual(redeemed, [{ message: '' }]);
  assert.equal(acc.channel('loja1').balance, 700);
  assert.ok(recentEvents().good.some((e) => /resgatou "Bônus XP PokeIdle" em #loja1/.test(e.text)));
  assert.equal(acc.redeeming, false);
});

test('redeem: o "+ganho" do card não cai com o resgate, nem com um gasto fora do painel', async () => {
  shopSetup({ balance: 1000 });
  const acc = makeAccount();
  acc.all = ['loja7'];
  const gained = () => acc.state().channels[0].gained;
  Object.assign(acc.channel('loja7'), { balance: 900, startBalance: 850 }); // ganhou 50 e a leitura do resgate acha mais 100
  await acc.redeem('loja7', 'xp');
  assert.equal(acc.channel('loja7').balance, 700);
  assert.equal(gained(), 150);
  // Resgate feito no site da Kick: a leitura seguinte vem mais baixa.
  shopSetup({ balance: 400 });
  await acc.checkChannel('loja7');
  assert.equal(acc.channel('loja7').balance, 400);
  assert.equal(gained(), 150);
});

test('redeem: sem pontos suficientes nem chega a pedir o resgate', async () => {
  const redeemed = shopSetup({ balance: 100 });
  const acc = makeAccount();
  await assert.rejects(acc.redeem('loja2', 'xp'), /faltam 200 pontos/);
  assert.deepEqual(redeemed, []);
  assert.equal(acc.channel('loja2').balance, 100);
});

test('redeem: recompensa sumida, pausada ou com texto faltando é recusada antes', async () => {
  shopSetup({ rewards: [
    { id: 'p', title: 'Pausada', cost: 1, is_enabled: true, is_paused: true },
    { id: 't', title: 'Texto', cost: 1, is_enabled: true, is_user_input_required: true },
  ] });
  const acc = makeAccount();
  await assert.rejects(acc.redeem('loja3', 'sumiu'), /não existe mais/);
  await assert.rejects(acc.redeem('loja3', 'p'), /pausada/);
  await assert.rejects(acc.redeem('loja3', 't'), /pede um texto/);
});

test('redeem: recusa da Kick vai para os erros e o saldo não muda', async () => {
  shopSetup({ redeemStatus: 400 });
  const acc = makeAccount();
  await assert.rejects(acc.redeem('loja4', 'xp'), /recusado/);
  assert.equal(acc.channel('loja4').balance, 1000);
  assert.ok(recentEvents().bad.some((e) => /não deu para resgatar .* em #loja4/.test(e.text)));
  assert.equal(acc.redeeming, false);
});

test('redeem: token recusado pede token novo; um resgate por vez; conta sem token não resgata', async () => {
  shopSetup({ redeemStatus: 401 });
  const acc = makeAccount();
  await assert.rejects(acc.redeem('loja5', 'xp'));
  assert.equal(acc.account.needsRelink, true);
  await assert.rejects(acc.redeem('loja5', 'xp'), /token novo/);

  shopSetup();
  const other = makeAccount();
  const first = other.redeem('loja6', 'xp');
  await assert.rejects(other.redeem('loja6', 'xp'), /em andamento/);
  await first;
});

// ---------- conexão de espectador ----------

test('KickWatch: timer que já disparou sai da lista; os pendentes são cancelados ao parar', async () => {
  const { KickWatch } = await import('../src/kickpoints.js');
  const watch = new KickWatch({ token: () => 'tok', live: { slug: 'a' }, log: () => {}, report: () => {}, onAuthError: () => {} });
  let fired = 0;
  watch.later(() => fired++, 1);
  assert.equal(watch.timers.size, 1);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fired, 1);
  assert.equal(watch.timers.size, 0);

  watch.later(() => fired++, 60000);
  watch.stop();
  assert.equal(watch.timers.size, 0);
  watch.retry(); // parada: não agenda mais nada
  assert.equal(watch.timers.size, 0);
  assert.equal(fired, 1);
});

// ---------- avisos ----------

test('alerts: sem WebSocket (Node antigo), avisa que o farm da Kick está desligado', async (t) => {
  const { KickMiner } = await import('../src/kickpoints.js');
  const { kick } = await import('../src/store.js');
  const realWebSocket = globalThis.WebSocket;
  t.after(() => {
    globalThis.WebSocket = realWebSocket;
    kick.accounts.length = 0;
  });
  const node = (list) => list.filter((a) => /Node\.js/.test(a.text));

  globalThis.WebSocket = undefined;
  assert.equal(node(new KickMiner({ log: () => {} }).alerts()).length, 0); // sem conta, não incomoda
  kick.accounts.push({ id: 11, username: 'kaviso', token: 'tok' });
  const miner = new KickMiner({ log: () => {} });
  assert.equal(node(miner.alerts()).length, 1);
  assert.equal(node(miner.alerts())[0].variant, 'warning');

  globalThis.WebSocket = class {};
  assert.equal(node(miner.alerts()).length, 0);
});

// ---------- LoLdle na Kick ----------

test('LoLdle: acontecimentos com "LoLdle:", histórico separado e token recusado aponta para LoLdle → Kick', async () => {
  const acc = new KickAccount({ id: 21, username: 'klol', token: 'tok' }, { log: () => {}, game: 'lolidle' });
  Object.defineProperty(acc, 'resting', { value: false });
  let balance = 100;
  respond = (url) => (url.endsWith('/points') ? json({ data: { points: balance } }) : json({}));
  await acc.checkChannel('lolcanal');
  balance = 150;
  await acc.checkChannel('lolcanal');
  assert.equal(pointsHistory()[0].accounts['klol (LoLdle Kick)'].WATCH.points, 50);
  assert.equal(pointsHistory()[0].accounts['klol (Kick)'], undefined);

  acc.report('good', 'seguiu #lolcanal', 'lolcanal');
  assert.ok(recentEvents().good.some((e) => e.text === 'LoLdle: seguiu #lolcanal' && e.platform === 'kick'));

  respond = () => json({}, 401);
  await acc.checkChannel('lolcanal');
  assert.equal(acc.account.needsRelink, true);
  assert.ok(recentEvents().bad.some((e) => e.text === 'LoLdle: o token foi recusado; cole um token novo em LoLdle → Kick'));
  assert.match(acc.alerts()[0].text, /LoLdle → Kick/);
});

test('LoLdle: contas próprias e a mesma conta não entra nos dois jogos', async () => {
  const { KickMiner } = await import('../src/kickpoints.js');
  const { kick } = await import('../src/store.js');
  respond = (url) => (url.endsWith('/v1/user') ? json({ id: 31, username: 'kdupla' }) : json({}));
  const poke = new KickMiner({ log: () => {} });
  const lol = new KickMiner({ log: () => {}, game: 'lolidle', saved: kick.lolidleAccounts, isTaken: (id) => poke.has(id) && 'Pokeidle → Kick' });
  poke.isTaken = (id) => lol.has(id) && 'LoLdle → Kick';

  await lol.addAccount('tok-lol');
  assert.deepEqual(kick.lolidleAccounts.map((a) => a.id), [31]);
  assert.equal(kick.accounts.length, 0);
  assert.equal(lol.accounts[0].game, 'lolidle');
  await assert.rejects(poke.addAccount('tok-lol'), /já está em LoLdle → Kick/);

  // Mesma conta de novo no mesmo jogo: só troca o token.
  await lol.addAccount('tok-novo');
  assert.equal(kick.lolidleAccounts.length, 1);
  assert.equal(kick.lolidleAccounts[0].token, 'tok-novo');

  lol.removeAccount(31);
  assert.equal(kick.lolidleAccounts.length, 0);
});

test('LoLdle: até 5 contas da Kick; o Pokeidle continua com 4', async () => {
  const { KickMiner } = await import('../src/kickpoints.js');
  const { kick } = await import('../src/store.js');
  let next = 40;
  respond = (url) => (url.endsWith('/v1/user') ? json({ id: next, username: `k${next}` }) : json({}));
  const lol = new KickMiner({ log: () => {}, game: 'lolidle', saved: kick.lolidleAccounts });
  assert.equal(lol.state().max, 5);
  assert.equal(new KickMiner({ log: () => {} }).state().max, 4);
  for (; next < 45; next++) await lol.addAccount(`tok${next}`);
  assert.equal(kick.lolidleAccounts.length, 5);
  await assert.rejects(lol.addAccount('tok45'), /Limite de 5 contas/);
  kick.lolidleAccounts.length = 0;
});

// ---------- resgate automático (LoLdle) ----------

test('pickAutoReward: só a escolhida, do LoLdle, ativa, que o saldo paga e com texto quando pede', async () => {
  const { pickAutoReward } = await import('../src/kickpoints.js');
  const r = (id, title, cost, extra = {}) => ({ id, title, prompt: '', cost, paused: false, inStock: true, inputRequired: false, ...extra });
  const rewards = [r('a', 'Bônus LoL Idle 2h', 800), r('b', 'Bônus LoLdle 1h', 400), r('c', 'Bônus PokeIdle', 100), r('d', 'XP LoLdle', 50, { paused: true })];
  assert.equal(pickAutoReward(rewards, {}, 1000), null); // sem escolher, nada sai sozinho
  assert.equal(pickAutoReward(rewards, { reward: 'Bônus LoLdle 1h' }, 1000).id, 'b');
  assert.equal(pickAutoReward(rewards, { reward: 'Bônus LoLdle 1h' }, 300), null);
  assert.equal(pickAutoReward(rewards, { reward: 'Bônus LoLdle 1h' }, null), null);
  assert.equal(pickAutoReward(rewards, { reward: 'Bônus PokeIdle' }, 1000), null);
  assert.equal(pickAutoReward(rewards, { reward: 'XP LoLdle' }, 1000), null); // pausada
  assert.equal(pickAutoReward(rewards, { reward: 'bônus lol idle 2h' }, 1000).id, 'a');
  assert.equal(pickAutoReward(rewards, { reward: 'bônus lol idle 2h' }, 500), null);
  const nick = [r('n', 'Nick no LoLdle', 100, { inputRequired: true })];
  assert.equal(pickAutoReward(nick, { reward: 'Nick no LoLdle' }, 1000), null);
  assert.equal(pickAutoReward(nick, { reward: 'Nick no LoLdle', text: 'meunick' }, 1000).id, 'n');
});

const autoSetup = ({ mode = 'once', every, channel, redeemStatus = 200, balance = 1000 } = {}) => {
  const redeemed = shopSetup({ balance, redeemStatus, rewards: [{ id: 'lol', title: 'Bônus LoLdle', cost: 300, is_enabled: true, is_paused: false, is_user_input_required: false }] });
  const acc = new KickAccount({ id: 9, username: 'kauto', token: 'tok', auto: { enabled: true, mode, every, channel, reward: 'Bônus LoLdle' } }, { log: () => {}, game: 'lolidle', autoRedeem: true });
  Object.defineProperty(acc, 'resting', { value: false });
  acc.autoDelay = [0, 0];
  acc.setLive([{ slug: 'auto1', channelId: 1, userId: 1, livestreamId: 55 }, { slug: 'auto2', channelId: 2, userId: 2, livestreamId: 56 }], ['auto1', 'auto2']);
  acc.watches.set('auto1', { stop() {} });
  acc.channel('auto1').balance = balance;
  acc.channel('auto2').balance = balance;
  return { acc, redeemed };
};
// Canal de cada resgate que chegou na Kick falsa.
const redeemedIn = () => posts.filter(Boolean);

test('autoRedeemNext: resgata sozinho uma vez por live no modo "uma vez por live"', async () => {
  const { acc, redeemed } = autoSetup();
  await acc.autoRedeemNext();
  assert.equal(redeemed.length, 1);
  assert.equal(acc.account.autoLast.title, 'Bônus LoLdle');
  assert.ok(recentEvents().good.some((e) => /^LoLdle: resgatou sozinho "Bônus LoLdle" em #auto1/.test(e.text)));
  acc.nextAuto = 0;
  await acc.autoRedeemNext();
  assert.equal(redeemed.length, 1); // mesma live: não resgata de novo
  assert.equal(acc.state().auto.enabled, true);
});

test('autoRedeemNext: no intervalo, só resgata de novo depois do tempo escolhido; desligado não resgata', async () => {
  const { acc, redeemed } = autoSetup({ mode: 'interval', every: 60 });
  await acc.autoRedeemNext();
  assert.equal(redeemed.length, 1);
  acc.nextAuto = 0;
  await acc.autoRedeemNext(); // ainda não passou 1 h
  assert.equal(redeemed.length, 1);
  acc.account.autoLast.at -= 61 * 60 * 1000;
  await acc.autoRedeemNext();
  assert.equal(redeemed.length, 2);
  acc.setAuto({ enabled: false });
  acc.account.autoLast.at -= 61 * 60 * 1000;
  await acc.autoRedeemNext();
  assert.equal(redeemed.length, 2);
});

test('autoRedeemNext: canal escolhido resgata nele, mesmo sem a conta assistir; fora do ar, espera', async () => {
  const { acc } = autoSetup({ channel: 'auto2' });
  await acc.autoRedeemNext();
  assert.deepEqual(redeemedIn(), ['auto2']);
  assert.equal(acc.state().auto.channel, 'auto2');
  const other = autoSetup({ channel: 'fora' }).acc;
  await other.autoRedeemNext();
  assert.deepEqual(redeemedIn(), ['auto2']);
});

test('setAuto: intervalo entre 5 min e 24 h; "always" antigo vira intervalo', () => {
  const { acc } = autoSetup();
  acc.setAuto({ enabled: true, reward: 'x', mode: 'interval', every: 1 });
  assert.equal(acc.account.auto.every, 5);
  acc.setAuto({ enabled: true, reward: 'x', mode: 'always', every: 99999 });
  assert.deepEqual([acc.account.auto.mode, acc.account.auto.every], ['interval', 1440]);
});

test('autoRedeemNext: recusa da Kick fica no card e não insiste na mesma live; Pokeidle não tem resgate automático', async () => {
  const { acc, redeemed } = autoSetup({ redeemStatus: 400 });
  await acc.autoRedeemNext();
  assert.equal(redeemed.length, 1);
  assert.match(acc.state().auto.error, /recusado/);
  acc.nextAuto = 0;
  await acc.autoRedeemNext();
  assert.equal(redeemed.length, 1);
  assert.equal(makeAccount().state().auto, undefined);
  assert.throws(() => makeAccount().setAuto({ enabled: true, reward: 'x' }), /não tem resgate automático/);
  assert.throws(() => acc.setAuto({ enabled: true, reward: '' }), /Escolha a recompensa/);
});

test('autoRedeemNext: erro temporário da Kick (5xx, 429) não gasta o resgate da live e tenta de novo; recusa real gasta', async () => {
  for (const status of [500, 502, 429]) {
    const { acc, redeemed } = autoSetup({ redeemStatus: status });
    await acc.autoRedeemNext();
    assert.equal(redeemed.length, 1, `status ${status}`);
    assert.equal(acc.account.autoDone, undefined, `status ${status}`); // a live continua valendo
    assert.ok(acc.nextAuto >= Date.now() + 10 * 60 * 1000 - 1000, `status ${status}`); // espera AUTO_RETRY, sem martelar a Kick
    assert.ok(acc.state().auto.error, `status ${status}`);
    acc.nextAuto = 0;
    await acc.autoRedeemNext();
    assert.equal(redeemed.length, 2, `status ${status}`); // tentou de novo
  }
  const { acc, redeemed } = autoSetup({ redeemStatus: 400 });
  await acc.autoRedeemNext();
  assert.deepEqual(acc.account.autoDone, ['55:auto1']);
  acc.nextAuto = 0;
  await acc.autoRedeemNext();
  assert.equal(redeemed.length, 1);
});

// ---------- laço: alvo depois da espera de trocar de live ----------

// Conta com um `resting` que muda e uma espera falsa: a 1ª espera (SWITCH_DELAY) roda `during`, a 2ª encerra o laço.
const loopSetup = () => {
  const acc = new KickAccount({ id: 11, username: 'kloop', token: 'tok' }, { log: () => {} });
  const state = { resting: false };
  Object.defineProperty(acc, 'resting', { get: () => state.resting });
  acc.live = [{ slug: 'novo', channelId: 1, userId: 1, livestreamId: 1 }];
  acc.all = ['novo'];
  acc.lastWatched = ['antigo']; // já assistia outra live: a troca espera
  const waits = [];
  acc.sleep = async (ms) => {
    waits.push(ms);
    if (waits.length === 1) acc.during?.();
    else acc.stopped = true;
  };
  return { acc, state, waits };
};

test('laço: descanso que começa durante a espera da troca não abre a live escolhida antes', async () => {
  const { acc, state } = loopSetup();
  acc.during = () => { state.resting = true; };
  await acc.loop();
  assert.equal(acc.watches.size, 0);
});

test('laço: conta que precisa vincular de novo durante a espera da troca não abre a live', async () => {
  const { acc } = loopSetup();
  acc.during = () => { acc.account.needsRelink = true; };
  await acc.loop();
  assert.equal(acc.watches.size, 0);
});

test('One Piece: até 2 contas da Kick, com acontecimentos marcados "One Piece:"', async () => {
  const { KickMiner } = await import('../src/kickpoints.js');
  const { kick } = await import('../src/store.js');
  let next = 60;
  respond = (url) => (url.endsWith('/v1/user') ? json({ id: next, username: `op${next}` }) : json({}));
  const op = new KickMiner({ log: () => {}, game: 'onepieceidle', saved: kick.onepieceAccounts });
  assert.equal(op.state().max, 2);
  for (; next < 62; next++) await op.addAccount(`tok${next}`);
  assert.equal(kick.onepieceAccounts.length, 2);
  await assert.rejects(op.addAccount('tok62'), /Limite de 2 contas/);
  op.accounts[0].markRelink();
  assert.ok(recentEvents().bad.some((e) => e.text === 'One Piece: o token foi recusado; cole um token novo em One Piece → Kick'));
  kick.onepieceAccounts.length = 0;
});

test('CraftIdle e NarutoIdle: até 4 contas da Kick cada, com acontecimentos marcados com o nome do jogo', async () => {
  const { KickMiner } = await import('../src/kickpoints.js');
  const { kick } = await import('../src/store.js');
  let next = 90;
  respond = (url) => (url.endsWith('/v1/user') ? json({ id: next, username: `g${next}` }) : json({}));
  for (const [game, name, key] of [['craftidle', 'CraftIdle', 'craftidleAccounts'], ['narutoidle', 'NarutoIdle', 'narutoidleAccounts']]) {
    const m = new KickMiner({ log: () => {}, game, saved: kick[key] });
    assert.equal(m.state().max, 4);
    await m.addAccount(`tok${next}`);
    next++;
    assert.equal(kick[key].length, 1);
    m.accounts[0].markRelink();
    assert.ok(recentEvents().bad.some((e) => e.text === `${name}: o token foi recusado; cole um token novo em ${name} → Kick`));
    kick[key].length = 0;
  }
});

test('DigiIdle: até 4 contas da Kick, com acontecimentos marcados "DigiIdle:"', async () => {
  const { KickMiner } = await import('../src/kickpoints.js');
  const { kick } = await import('../src/store.js');
  let next = 70;
  respond = (url) => (url.endsWith('/v1/user') ? json({ id: next, username: `digi${next}` }) : json({}));
  const digi = new KickMiner({ log: () => {}, game: 'digiidle', saved: kick.digiidleAccounts });
  assert.equal(digi.state().max, 4);
  for (; next < 74; next++) await digi.addAccount(`tok${next}`);
  assert.equal(kick.digiidleAccounts.length, 4);
  await assert.rejects(digi.addAccount('tok74'), /Limite de 4 contas/);
  digi.accounts[0].markRelink();
  assert.ok(recentEvents().bad.some((e) => e.text === 'DigiIdle: o token foi recusado; cole um token novo em DigiIdle → Kick'));
  kick.digiidleAccounts.length = 0;
});
