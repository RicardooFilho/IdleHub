// Coleta do Mercado do PokeIdle: de tempos em tempos, uma conta aberta pede ao jogo as mesmas listas que a tela do
// Mercado pede (resumo dos itens, anúncios de Pokémon e histórico de vendas) e guarda em pokemarket.js.
// O dono do jogo liberou essa busca, por isso vem ligada (dá para desligar nos Ajustes). Só lê: nunca compra nem
// anuncia. Vai devagar (um pedido por vez, com pausa entre eles) e para enquanto a pessoa usa o Mercado na conta.
//
// O servidor manda 24 anúncios por página e responde mais ou menos uma página a cada 3 s por conta (testado: páginas
// maiores são recusadas e o lote do "market.atualizar" só tem parte respondida). Com uns 18 mil anúncios, a volta
// inteira leva uns 40 minutos. Por isso são duas buscas:
// - rápida, a cada 15 minutos: itens, vendas e só os anúncios novos (a lista vem do mais recente para o mais antigo,
//   então basta ler as primeiras páginas até chegar numa que já conhecemos);
// - completa, a cada 3 horas (contadas do começo da anterior): todas as páginas, para tirar da base o que foi
//   vendido ou retirado.
// Uma vez por dia também pede a planilha de vendas do jogo (o botão de exportar CSV da tabela de preços), que traz
// até 5.000 vendas de 30 dias de uma vez. A página tenta baixar o arquivo quando a resposta chega: o IdleHub cancela
// esse download em silêncio (expectCsv) e só guarda as vendas.

const ROUND_MS = 15 * 60 * 1000; // intervalo entre o fim de uma busca e o começo da próxima
const FULL_MS = 3 * 3600 * 1000; // de quanto em quanto tempo (contado do começo da anterior) a busca é a volta completa
const GAP_MS = 3000; // pausa entre dois pedidos (o ritmo que o servidor responde)
const TIMEOUT_MS = 15000; // sem resposta nesse tempo, desiste da busca
const USER_QUIET_MS = 3 * 60 * 1000; // a pessoa mexeu no Mercado: espera esse tempo sem mexer
const ALIVE_MS = 90 * 1000; // conta que mandou mensagem há pouco conta como conectada
const MAX_PAGES = 1500; // trava de segurança da volta completa
const QUICK_PAGES = 60; // trava da busca rápida (1.440 anúncios novos em 15 minutos já seria muito)
const HIST_PAGES = 3; // páginas do histórico de vendas por busca
const START_MS = 60 * 1000; // espera o jogo carregar depois de abrir o app
const CSV_MS = 24 * 3600 * 1000; // planilha de vendas (até 5.000 vendas de 30 dias): no máximo uma por dia
const CSV_TIMEOUT_MS = 60000; // a planilha é grande: espera mais pela resposta

// Não manda se o Mercado estiver aberto na conta: a resposta poderia trocar a lista que a pessoa está vendo.
const MARKET_OPEN_GUARD = "(() => { const m = document.querySelector('#modal'); const c = document.querySelector('#modal .modal-caixa'); return !!(m && c && !m.classList.contains('hidden') && c.dataset.modal === 'community'); })()";

// Mesmo pedido que a tela manda com os filtros vazios e sem espécie escolhida: todos os anúncios de Pokémon.
const RANGE_FIELDS = ['nivel', 'potencia', 'qualidade', 'nota', 'bst', 'preco', 'ivHp', 'ivAtk', 'ivDef', 'ivSpAtk', 'ivSpDef', 'ivSpd'];
function listRequest(page) {
  const ranges = Object.fromEntries(RANGE_FIELDS.flatMap((f) => [[`${f}Min`, ''], [`${f}Max`, '']]));
  return {
    t: 'market.listar',
    tipo: 'pokemon',
    moeda: '',
    busca: '',
    ordem: 'recentes',
    criterios: [],
    elementos: [],
    tiposUnidos: true,
    categoria: '',
    soShiny: false,
    soP5: false,
    soMega: false,
    soLendario: false,
    soTmElemental: false,
    soTmAoe: false,
    semOutland: false,
    ...ranges,
    pagina: page,
    especieId: 0,
  };
}

const isMarketMsg = (t) => typeof t === 'string' && (t.startsWith('market.') || t.startsWith('leilao.') || t.startsWith('comercio.'));

function createCollector({ send, store, enabled = () => true, account = () => '', expectCsv = () => {}, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, log = () => {}, roundMs = ROUND_MS, fullMs = FULL_MS, gapMs = GAP_MS, timeoutMs = TIMEOUT_MS, startMs = START_MS, csvTimeoutMs = CSV_TIMEOUT_MS }) {
  const alive = new Map(); // key -> última mensagem recebida
  const ours = new Map(); // texto do pedido -> quando mandamos (para não confundir com a pessoa mexendo)
  const userAt = new Map(); // key -> quando a pessoa mexeu no Mercado nessa conta
  let lastWhy = 0;
  let waiters = []; // respostas esperadas: { key, match(msg), resolve }
  let timer = null;
  let running = false;
  let stopped = false;
  let seq = 900000 + Math.floor(Math.random() * 90000); // seq próprio: a tela ignora o histórico que não pediu
  let next = null; // a próxima busca agendada (só uma por vez, mesmo chamando runNow)
  let forceFull = false; // a busca rápida viu que a base está muito incompleta
  let csvNotBefore = 0; // o servidor pediu para esperar até esse horário antes da próxima planilha
  const status = { lastStart: 0, lastEnd: 0, lastOk: 0, lastFull: 0, listings: 0, fresh: 0, items: 0, error: null, key: null, kind: null };

  const sleep = (ms) => new Promise((res) => { timer = setTimer(res, ms); });

  function feed(key, dir, msg) {
    if (dir === 'socket') {
      if (msg === 'close') alive.delete(key);
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    if (dir === 'out') {
      if (!isMarketMsg(msg.t)) return;
      const text = JSON.stringify(msg);
      if (ours.has(text)) return void ours.delete(text);
      userAt.set(key, now());
      // Diz no log o que fez a coleta esperar (no máximo uma vez por minuto), para entender pausas sem motivo.
      if (running && key === status.key && now() - lastWhy > 60000) {
        lastWhy = now();
        log(`a página pediu ${msg.t}: a coleta espera`);
      }
      return;
    }
    if (dir !== 'in') return;
    alive.set(key, now());
    if (msg.t !== 'market' && msg.t !== 'csv') return;
    const i = waiters.findIndex((w) => w.key === key && w.match(msg));
    if (i < 0) return;
    const [w] = waiters.splice(i, 1);
    w.resolve(msg);
  }

  // A conta escolhida nos Ajustes, se estiver conectada; sem escolha, a primeira conectada.
  function pickKey() {
    const t = now();
    const want = account();
    if (want) return t - (alive.get(want) || 0) < ALIVE_MS ? want : null;
    for (const [k, at] of alive) if (t - at < ALIVE_MS) return k;
    return null;
  }
  const quiet = (key) => now() - (userAt.get(key) || 0) >= USER_QUIET_MS;

  // Manda um pedido e espera a resposta certa. Devolve a mensagem, ou null (sem conexão, Mercado aberto, sem resposta).
  async function ask(key, msg, match, waitMs = timeoutMs) {
    if (!quiet(key)) log('esperando você terminar de usar o Mercado nessa conta');
    while (!quiet(key) && !stopped) await sleep(30000);
    if (stopped || !enabled()) return null;
    const text = JSON.stringify(msg);
    ours.set(text, now());
    for (const [k, at] of ours) if (now() - at > 60000) ours.delete(k);
    const w = { key, match, resolve: null };
    const answer = new Promise((resolve) => { w.resolve = resolve; });
    waiters.push(w);
    const drop = () => { waiters = waiters.filter((x) => x !== w); };
    let r;
    try {
      // O envio passa pelo depurador da página: se ele travar, desiste em vez de parar a coleta para sempre.
      let st;
      r = await Promise.race([send(key, msg, MARKET_OPEN_GUARD), new Promise((res) => { st = setTimer(() => res('none'), timeoutMs); })]);
      clearTimer(st);
    } catch (err) {
      r = 'none';
      log(`não deu para pedir: ${err.message}`);
    }
    if (r !== 'sent') {
      drop();
      ours.delete(text);
      if (r === 'busy') {
        userAt.set(key, now()); // Mercado aberto na conta: espera a pessoa terminar
        log('o Mercado está aberto na conta: a coleta espera');
      }
      return null;
    }
    let t;
    const timeout = new Promise((resolve) => { t = setTimer(() => resolve(null), waitMs); });
    const got = await Promise.race([answer, timeout]);
    clearTimer(t);
    drop();
    return got;
  }

  // Resposta de uma página de anúncios (só há uma no ar, então aceita sem o número da página).
  const pageMatch = (p) => (x) => x.aba === 'vitrine' && (x.pagina == null || Number(x.pagina) === p);
  const linesOf = (m) => (Array.isArray(m?.linhas) ? m.linhas : []);

  // Volta completa: todas as páginas. Devolve { lines, complete }.
  async function fullSweep(key) {
    const all = [];
    const ids = new Set();
    let last = MAX_PAGES;
    for (let page = 0; page < last && !stopped; page++) {
      if (page) await sleep(gapMs);
      const m = await ask(key, listRequest(page), pageMatch(page));
      if (!m) return { lines: all, complete: false };
      const lines = linesOf(m);
      let fresh = 0;
      for (const l of lines) if (l && !ids.has(l.id)) { ids.add(l.id); all.push(l); fresh++; }
      const per = Number(m.porPagina) || 0;
      // O total muda enquanto a volta passa (anúncios novos empurram os outros para o fim): a última página acompanha.
      if (Number(m.total) > 0 && per > 0) last = Math.max(page === 0 ? 0 : last, Math.min(MAX_PAGES, Math.ceil(Number(m.total) / per)));
      if (page === 0) {
        log(`volta completa: ${m.total ?? '?'} anúncios, ${per || '?'} por página`);
      }
      if ((page + 1) % 100 === 0) log(`página ${page + 1} de ${last < MAX_PAGES ? last : '?'} (${all.length} anúncios)`);
      if (!lines.length) return { lines: all, complete: true };
      // Sem o total, o fim é "não tem mais", página menor que as outras ou só repetidos (o servidor repete a última
      // página quando passa do fim). Com o total, vai até a última página: uma página só de repetidos no meio é
      // normal (anúncios novos empurram a lista enquanto a volta passa) e não quer dizer que acabou.
      if (last === MAX_PAGES && (m.temMais === false || (per && lines.length < per) || !fresh)) return { lines: all, complete: true };
    }
    return { lines: all, complete: !stopped && last < MAX_PAGES };
  }

  // Busca rápida: as primeiras páginas, até achar uma em que todos os anúncios já estão na base.
  async function quickSweep(key) {
    const known = new Set(store.listings().list.map((l) => l.id));
    const fresh = [];
    let pages = 0;
    let total = 0;
    for (let page = 0; page < QUICK_PAGES && !stopped; page++) {
      if (page) await sleep(gapMs);
      const m = await ask(key, listRequest(page), pageMatch(page));
      if (!m) return { lines: fresh, ok: false, pages };
      pages++;
      if (page === 0) total = Number(m.total) || 0;
      const lines = linesOf(m);
      const news = lines.filter((l) => l && !known.has(l.id));
      for (const l of news) known.add(l.id);
      fresh.push(...news);
      if (news.length < lines.length || !lines.length || m.temMais === false) break;
    }
    return { lines: fresh, ok: true, pages, total };
  }

  // Planilha de vendas: uma por dia, respeitando a espera que o servidor manda.
  async function maybeCsv(key) {
    if (stopped || now() < csvNotBefore || now() - store.csvAt() < CSV_MS) return;
    await sleep(gapMs);
    expectCsv(key, csvTimeoutMs + 30000);
    const m = await ask(key, { t: 'csv.pedir', tipo: 'mercado', filtros: {} }, (x) => x.t === 'csv' && x.tipo === 'mercado', csvTimeoutMs);
    if (!m) return log('o jogo não mandou a planilha de vendas');
    if (m.recusa) {
      csvNotBefore = now() + Math.max(60000, Number(m.recusa.restaMs) || 3600000);
      return log(`o jogo pediu para esperar antes da próxima planilha (${Math.round((csvNotBefore - now()) / 60000)} min)`);
    }
    if (Number(m.esperaMs) > 0) csvNotBefore = now() + Number(m.esperaMs);
    const rows = m.mercado?.linhas;
    const r = store.importCsv(rows, now());
    log(`planilha de vendas: ${Array.isArray(rows) ? rows.length : 0} linhas, ${r.added} vendas novas${r.unknown ? `, ${r.unknown} sem nome conhecido` : ''}; próxima em ${Math.round((Number(m.esperaMs) || 0) / 60000)} min no mínimo`);
    if (r.samples?.length) log(`nomes que não bateram: ${r.samples.join(' | ')}`);
  }

  async function round() {
    const key = pickKey();
    if (!key) return { ok: false, error: account() ? 'A conta escolhida para buscar o Mercado não está conectada' : 'Nenhuma conta do PokeIdle conectada' };
    const full = forceFull || now() - store.listings().at >= fullMs;
    forceFull = false;
    status.key = key;
    status.kind = full ? 'full' : 'quick';
    status.lastStart = now();
    log(full ? 'começando a volta completa pelo Mercado (uns 40 minutos)' : 'começando a busca rápida pelo Mercado');

    const itens = await ask(key, { t: 'market.itens', elementos: [], categoria: '' }, (m) => m.aba === 'itens');
    if (!itens) return { ok: false, error: 'O jogo não respondeu ao resumo dos itens' };
    status.items = store.setItems(itens.resumo || {}, itens.medias || {}, now());
    await sleep(gapMs);
    await maybeCsv(key); // antes dos anúncios: a planilha não espera a volta completa

    let ok;
    let done;
    if (full) {
      const startedAt = now();
      const { lines, complete } = await fullSweep(key);
      // Só troca os anúncios guardados com uma volta inteira: meia volta faria parecer que o resto foi vendido.
      if (complete) {
        status.listings = store.setListings(lines, startedAt); // a hora conta do começo da volta
        status.lastFull = now();
      }
      ok = complete;
      done = complete ? `${status.listings} anúncios na base` : null;
    } else {
      const r = await quickSweep(key);
      status.fresh = store.addListings(r.lines, now());
      status.listings = store.listings().list.length;
      ok = r.ok;
      done = `${status.fresh} anúncios novos em ${r.pages} páginas (${status.listings} na base)`;
      // A base tem bem menos anúncios que o jogo diz ter (volta anterior incompleta, base nova): a próxima busca
      // já é a volta completa, sem esperar a hora.
      if (r.total && status.listings < r.total * 0.8) {
        forceFull = true;
        log(`a base tem ${status.listings} de ${r.total} anúncios: a volta completa vem em seguida`);
      }
    }

    // O histórico chega pelo mesmo caminho das vendas que a pessoa abre (pokemarket.js lê sozinho do fio).
    for (let page = 0; page < HIST_PAGES && !stopped; page++) {
      await sleep(gapMs);
      const s = ++seq;
      const m = await ask(key, { t: 'market.historicoGlobal', pagina: page, seq: s }, (x) => x.aba === 'historicoGlobal' && x.seq === s);
      if (!m || !linesOf(m).length) break;
    }
    store.save();
    if (!ok) return { ok: false, error: full ? 'A volta completa pelos anúncios ficou pela metade' : 'A busca rápida pelos anúncios ficou pela metade' };
    return { ok: true, done: `${done}, ${status.items} itens` };
  }

  async function loop() {
    if (running || stopped) return;
    running = true;
    try {
      if (enabled()) {
        const t0 = now();
        const r = await round();
        status.lastEnd = now();
        status.error = r.ok ? null : r.error;
        if (r.ok) {
          status.lastOk = now();
          log(`${status.kind === 'full' ? 'volta completa' : 'busca rápida'} em ${Math.round((now() - t0) / 1000)} s: ${r.done}`);
        } else log(r.error);
      }
    } catch (err) {
      status.error = err.message;
      log(`a coleta parou: ${err.message}`);
    } finally {
      running = false;
    }
    clearTimer(next);
    if (!stopped) next = setTimer(loop, forceFull ? gapMs : roundMs);
  }

  return {
    feed,
    start() {
      stopped = false;
      clearTimer(next);
      next = setTimer(loop, startMs);
    },
    stop() {
      stopped = true;
      clearTimer(timer);
      clearTimer(next);
      for (const w of waiters) w.resolve(null);
      waiters = [];
    },
    runNow: loop,
    status: () => ({ ...status, running }),
  };
}

module.exports = { createCollector, listRequest, MARKET_OPEN_GUARD, ROUND_MS, FULL_MS };
