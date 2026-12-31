// Interface do IdleHub: barra de jogos, mosaico de contas, Painel (IdleLive) e janelas.
// Segue o DESIGN.md. As contas dos jogos são desenhadas pelo app POR CIMA desta página, nos espaços
// [data-live]; por isso, com uma janela aberta, as contas são escondidas (sendLayout manda lista vazia).
const api = window.idle;

const S = {
  config: null,
  presets: [],
  runtime: { accounts: {}, log: [] },
  totalMem: 0,
  totalCpu: 0,
  perf: null, // histórico de CPU e memória (IPC metrics:history), só carregado com a janela Desempenho aberta
  perfAt: 0,
  poke: null, // estatísticas do PokeIdle da conta aberta na janela Estatísticas (IPC poke:stats)
  pokeAt: 0,
  view: loadView(), // panel | all | game | focus
  modal: null, // { kind: 'onboard' | 'game' | 'settings' | 'log' | 'away' | 'extensions' | 'ext-add' | 'us-add' | 'ext-risk', draft, pickInfo? }
  ext: [], // extensões instaladas (IPC ext:list)
  us: [], // scripts de usuário instalados (IPC us:list)
  extTab: 'ext', // aba da janela Extensões: 'ext' (do Chrome) ou 'scripts' (de usuário)
  extOpen: new Set(), // cards de extensão ou script com a lista de contas aberta (começa fechada)
  reopen: null, // janela de Configurações a reabrir depois de ver o resumo do dia por ela
  awayPending: null, // resumo de "Enquanto você estava fora" esperando a janela aberta fechar
  asking: false,
  picking: null, // "Escolher na tela": { key, i, back } enquanto a pessoa clica no valor dentro de uma conta
  version: '',
  openAtLogin: false,
  seenLog: 0,
  rev: 0, // sobe quando a config muda por fora da interface (bandeja)
  idlelive: { status: 'stopped', logs: [] },
  snaps: new Map(), // modo econômico: última foto (data URL) de cada conta
};

// Lembra a última tela (Painel, Todas ou um jogo) entre aberturas do app.
function loadView() {
  try {
    const v = JSON.parse(localStorage.getItem('view'));
    if (v && ['panel', 'all', 'game'].includes(v.kind)) return v;
  } catch {}
  return { kind: 'panel' };
}
function saveView() {
  const v = S.view.kind === 'focus' ? S.view.back : S.view;
  try {
    localStorage.setItem('view', JSON.stringify({ kind: v?.kind || 'panel', gameId: v?.gameId }));
  } catch {}
}

const STATUS = {
  ok: 'Rodando',
  loading: 'Carregando',
  unresponsive: 'Sem resposta',
  crashed: 'Travou',
  'logged-out': 'Deslogada',
  'session-taken': 'Aberta em outro lugar',
  reconnecting: 'Reconectando…',
  'no-internet': 'Sem internet',
  'server-down': 'Jogo fora do ar',
  challenge: 'Verificação',
  attention: 'Precisa de atenção',
  sleeping: 'Dormindo',
  'no-url': 'Sem link',
};
const ISSUES = new Set(['unresponsive', 'crashed', 'logged-out', 'no-internet', 'server-down', 'challenge', 'attention', 'session-taken', 'reconnecting', 'no-data', 'conn-dropped']);

// Status mostrado de uma conta. Rodando bem, vale a conexão com o servidor do jogo (r.conn, vem de
// connection.js): conectada, sem dados há N min ou conexão caiu. `st` também é a classe da bolinha.
function statusOf(r) {
  const c = r.status === 'ok' ? r.conn : null;
  if (c?.state === 'silent') return { st: 'no-data', text: `Sem dados há ${c.idle}` };
  if (c?.state === 'dropped') return { st: 'conn-dropped', text: 'Conexão caiu' };
  if (c?.state === 'connected') return { st: 'ok', text: 'Conectada' };
  return { st: r.status, text: r.status === 'ok' ? '' : STATUS[r.status] || r.status };
}
const IDLELIVE_STATUS = {
  running: 'Rodando',
  starting: 'Abrindo…',
  'port-busy': 'Aberto fora do IdleHub',
  crashed: 'Parou, abrindo de novo…',
  stopped: 'Parado',
};

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const clone = (o) => JSON.parse(JSON.stringify(o));
const fmt = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const fmtMem = (mb) => (mb >= 1024 ? (mb / 1024).toFixed(1).replace('.', ',') + ' GB' : Math.round(mb) + ' MB');
// CPU em % do PC inteiro (como o Gerenciador de Tarefas): uma casa decimal só abaixo de 10%.
const fmtCpu = (n) => (n < 10 ? (Math.round(n * 10) / 10).toFixed(1).replace('.', ',') : Math.round(n)) + '%';
const keyOf = (g, a) => `${g.id}:${a.id}`;
const gameById = (id) => S.config.games.find((g) => g.id === id);
// Perfil do catálogo de um jogo (tem o limite de contas e o aviso de punição). Jogo de link livre não tem.
const presetOf = (g) => (g.preset ? S.presets.find((p) => p.preset === g.preset) || null : null);

// Aviso de limite de contas: pergunta antes de passar do limite do jogo (não bloqueia: a pessoa decide).
function askOverLimit(name, p, count) {
  if (!p?.maxAccounts || count <= p.maxAccounts) return true;
  return ask({
    title: `Passar de ${p.maxAccounts} contas em ${name}?`,
    text: `${p.banWarning || `O limite recomendado para este jogo é ${p.maxAccounts} contas.`} Dá para continuar, mas é por sua conta e risco.`,
    ok: 'Adicionar mesmo assim',
    danger: true,
  });
}
const icon = (name, label = '') => `<wa-icon name="${name}"${label ? ` label="${esc(label)}"` : ''}></wa-icon>`;
// Hora futura em palavras: "hoje às 14:30", "amanhã às 03:10" ou "05/12 às 09:00".
function fmtWhen(ms) {
  const d = new Date(ms);
  const hm = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const day = (x) => new Date(x).toDateString();
  if (day(ms) === day(Date.now())) return `hoje às ${hm}`;
  if (day(ms) === day(Date.now() + 86400000)) return `amanhã às ${hm}`;
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${hm}`;
}
// Quanto falta, por extenso curto, para a dica da aba: "2d 3h", "12h 26m", "45m", "menos de 1 min".
function fmtLeft(ms) {
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'menos de 1 min';
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d) return h ? `${d}d ${h}h` : `${d}d`;
  if (h) return m ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}
// Dia e hora do próximo voto, curto para caber na aba: "21/12 10:00".
const fmtDayTime = (ms) => {
  const d = new Date(ms);
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
};
// Aba de votação (votetimer.js): mostra o dia e a hora do próximo voto ao lado do nome (quanto falta vai na dica);
// quando chega, a aba acende (.due) até a pessoa votar. A hora vem em data-due (refreshTiles); o relógio de 30 s
// só confere se já chegou.
function paintVoteTab(tab) {
  const btn = $('.sub-tab-btn', tab);
  const left = $('[data-vote-left]', tab);
  if (!btn || !left) return;
  const due = tab.dataset.due ? Number(tab.dataset.due) : null;
  const voteNow = due != null && due <= Date.now();
  tab.classList.toggle('due', voteNow);
  left.textContent = due != null && !voteNow ? fmtDayTime(due) : '';
  left.hidden = !left.textContent;
  btn.title = voteNow
    ? 'Já dá para votar de novo'
    : due != null
      ? `Próximo voto: ${fmtWhen(due)} (falta ${fmtLeft(due - Date.now())})`
      : btn.dataset.url || '';
}
// Botão só com ícone: label (leitor de tela) + title (dica), como pede o DESIGN.md.
const iconBtn = (action, name, title, extra = '') =>
  `<wa-button appearance="plain" size="s" data-action="${action}" title="${esc(title)}" ${extra}>${icon(name, title)}</wa-button>`;

// Conta parada: dormindo ou com o jogo inteiro desligado (igual a isAsleep em src/main/games.js).
const asleep = (g, a) => !!(a?.sleeping || g?.off);

function rtOf(key, a) {
  return S.runtime.accounts[key] || { status: a?.sleeping ? 'sleeping' : 'loading', live: false, mem: 0, values: {}, trig: {} };
}

function tileMode(g, a, r) {
  if (g.off) return 'off';
  if (a.sleeping || r.status === 'sleeping') return 'sleep';
  if (!g.url) return 'nourl';
  if (r.popout) return 'popout'; // a conta está numa janela só dela (outro monitor, por exemplo)
  // Modo econômico no mosaico: mostra foto em vez da view ao vivo (subpágina aberta continua ao vivo).
  if (S.view.kind !== 'focus' && g.economyMode && (r.tab || 'game') === 'game') return 'economy';
  return 'live';
}

function scope() {
  const out = [];
  const v = S.view;
  if (v.kind === 'panel' || v.kind === 'pvp') return out;
  for (const g of S.config.games) {
    if (v.kind === 'game' && g.id !== v.gameId) continue;
    if (v.kind === 'all' && g.off) continue; // jogo desligado sai do mosaico de todas as contas
    for (const a of g.accounts) {
      const key = keyOf(g, a);
      if (v.kind === 'focus' && key !== v.key) continue;
      out.push({ g, a, key });
    }
  }
  return out;
}

// ---------------------------------------------------------------- respostas e confirmações

// type: 'error' (vermelho) ou 'info' (deu certo, dicas).
function toast(msg, type = 'error') {
  const el = $('#toast');
  el.textContent = msg;
  el.title = msg; // o CSS corta em 2 linhas para caber no cabeçalho: o texto inteiro fica aqui
  el.classList.toggle('info', type === 'info');
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.hidden = true), 4000);
}

// Confirmação própria, no lugar do confirm() do navegador. Responde true só no botão de confirmar.
// danger = ícone de aviso (não dá para desfazer). ok = verbo da ação ("Remover", não "OK").
let askDone = null;
function ask({ title, text, ok = 'Confirmar', danger = false }) {
  askDone?.(false);
  const d = $('#ask-dialog');
  $('#ask-title').textContent = title;
  $('#ask-text').textContent = text;
  $('#ask-icon').name = danger ? 'triangle-exclamation' : 'circle-question';
  $('#ask-yes').textContent = ok;
  S.asking = true;
  scheduleLayout();
  d.open = true;
  return new Promise((resolve) => {
    askDone = (answer) => {
      askDone = null;
      d.open = false;
      resolve(answer);
    };
  });
}
$('#ask-yes').addEventListener('click', () => askDone?.(true));
$('#ask-dialog').addEventListener('wa-hide', (e) => e.target === e.currentTarget && askDone?.(false));
$('#ask-dialog').addEventListener('wa-after-hide', (e) => {
  if (e.target !== e.currentTarget) return;
  S.asking = false;
  scheduleLayout();
});

// ---------------------------------------------------------------- render
function render() {
  if (S.view.kind === 'game' && !gameById(S.view.gameId)) S.view = { kind: 'all' };
  if (S.view.kind === 'focus' && !scope().length) S.view = { kind: 'all' };
  saveView();
  document.body.classList.toggle('picking', !!S.picking); // barra lateral e botões esperam a escolha terminar
  renderRail();
  renderTop();
  renderContent();
  renderModal();
}

// Botão da barra: o ícone (42px, com o selo) e o nome, que só aparece com a barra aberta (railX).
const railBtn = (cls, attrs, ico, text) =>
  `<button class="rail-btn ${cls}" ${attrs}><span class="rail-ico">${ico}</span><span class="rail-text" aria-hidden="true">${text}</span></button>`;

function renderRail() {
  const v = S.view;
  let h = `
    ${railBtn(v.kind === 'panel' ? 'active' : '', 'data-action="view-panel" title="Painel: pontos da Twitch e da Kick (IdleLive)"',
      '<img src="icon.png" alt="Painel" /><wa-badge class="count" variant="danger" pill data-panel-status hidden>!</wa-badge>', 'Painel')}
    ${railBtn(v.kind === 'all' ? 'active' : '', 'data-action="view-all" title="Todas as contas"', icon('table-cells-large', 'Todas as contas'), 'Todas as contas')}
    ${pvpAccounts().length ? railBtn(v.kind === 'pvp' ? 'active' : '', 'data-action="view-pvp" title="PvP do PokeIdle: sugestões para o time, Megas e o que upar"', icon('trophy', 'PvP'), 'PvP do PokeIdle') : ''}
    <div class="rail-sep"></div>`;
  for (const g of S.config.games) {
    const active = (v.kind === 'game' || v.kind === 'focus') && v.gameId === g.id;
    // A cor do jogo vem da configuração dele (escolhida pelo jogador). Clique mostra o mosaico do jogo e abre a
    // lista das contas (rail-game); as ações de todas as contas ficam no botão direito (railCtx).
    const open = railX.open.has(g.id);
    h += `<div class="rail-group ${open ? 'open' : ''}" data-rail-group="${g.id}">
      ${railBtn(`${active ? 'active' : ''} ${g.off ? 'off' : ''}`, `data-action="rail-game" data-id="${g.id}" draggable="true" aria-label="${esc(g.name)}${g.off ? ' (desligado)' : ''}" aria-expanded="${railX.expanded && open}" title="${esc(g.name)}${g.off ? ' (desligado)' : ''}: clique para ver as contas lado a lado, arraste para mudar a ordem, botão direito para mais opções" style="color:${g.color}"`,
        `${esc(g.short)}<wa-badge class="count" pill data-rail-count="${g.id}"></wa-badge>`, esc(g.name))}
      <div class="rail-sub"><div class="rail-sub-list">${railAccounts(g)}</div></div></div>`;
  }
  h += `${railBtn('add', 'data-action="add-game" title="Adicionar jogo"', icon('plus', 'Adicionar jogo'), 'Adicionar jogo')}
    <div class="rail-spacer"></div>
    <div class="rail-foot">
    ${railBtn('', 'data-action="open-ext" title="Extensões e scripts, por conta"', icon('puzzle-piece', 'Extensões'), 'Extensões')}
    ${railBtn('', 'data-action="open-perf" title="Desempenho: CPU e memória de cada conta"', icon('gauge-high', 'Desempenho'), 'Desempenho')}
    ${railBtn('', 'data-action="open-log" title="Atividade: recargas, logouts e alertas"', `${icon('bell', 'Atividade')}<wa-badge class="count" variant="danger" pill data-log-count hidden></wa-badge>`, 'Atividade')}
    ${railBtn('', 'data-action="open-settings" title="Configurações"', icon('gear', 'Configurações'), 'Configurações')}
    <div class="rail-sep"></div>
    ${railBtn('', `data-action="rail-toggle" aria-expanded="${railX.expanded}" title="${railX.expanded ? 'Recolher a barra' : 'Expandir a barra: nomes e contas de cada jogo'}"`,
      icon(railX.expanded ? 'angles-left' : 'angles-right', railX.expanded ? 'Recolher' : 'Expandir'), 'Recolher')}
    </div>`;
  $('#rail-panel').innerHTML = h;
  updateRail();
}

// ---------------------------------------------------------------- barra aberta, com as contas
// O botão do fim da barra abre e fecha a barra, com os nomes, como a sidebar do Painel, e empurra o
// mosaico (não fica por cima das contas). Clique num jogo com a barra aberta: abre a árvore das contas
// dele (várias podem ficar abertas; clicar de novo fecha). Clique numa conta: foca só nela. O app
// sempre abre com a barra fechada.
const railX = { expanded: false, open: new Set() };

// Uma linha por conta: bolinha de status, nome e memória (em updateRail; o aviso só quando há problema).
function railAccounts(g) {
  if (!g.accounts.length) return `<div class="meta rail-sub-empty">Nenhuma conta ainda.</div>`;
  const cur = S.view.kind === 'focus' ? S.view.key : '';
  return g.accounts
    .map((a) => {
      const key = keyOf(g, a);
      return `<button class="rail-acc ${key === cur ? 'active' : ''}" data-action="rail-focus" data-key="${key}">
        <span class="dot" data-rail-dot="${key}"></span><span class="rail-acc-name">${esc(a.name)}</span><span class="meta rail-acc-note" data-rail-note="${key}"></span><span class="meta num rail-acc-mem" data-rail-mem="${key}"></span></button>`;
    })
    .join('');
}

function railSetExpanded(on) {
  railX.expanded = on;
  if (!on) railX.open.clear();
  $('#rail').classList.toggle('expanded', on);
  renderRail(); // troca o ícone e o texto do botão de abrir/fechar
  scheduleLayout(); // o mosaico muda de largura (o ResizeObserver de #content refaz as contas)
}

// Clique no jogo com a barra aberta: abre ou fecha a lista das contas dele. Com a barra fechada, o clique só
// mostra o mosaico do jogo: a barra não abre sozinha.
function railToggleGame(id) {
  if (!railX.expanded) return;
  const on = !railX.open.has(id);
  if (on) railX.open.add(id);
  else railX.open.delete(id);
  const el = $(`[data-rail-group="${id}"]`);
  el?.classList.toggle('open', on);
  el?.querySelector('.rail-btn').setAttribute('aria-expanded', String(on));
}

// ---------------------------------------------------------------- botão direito na barra
// No jogo: mosaico dele e ações de todas as contas. Numa conta da árvore: as ações dela (Início, Recarregar,
// Otimizar, Inspecionar, Dormir). O menu abre ao lado do item, no visual do menu dos jogos do Painel
// recolhido. sendLayout tira da tela as contas que ele cobre. Fecha ao escolher, com Esc, clicando fora ou
// levando o mouse para uma conta.
const railCtx = { open: false, leaveT: 0 };

const ctxItem = (action, name, text, attrs = '') =>
  `<button class="rail-ctx-item" data-action="${action}" ${attrs}>${icon(name)}<span>${text}</span></button>`;

// Mostra o menu ao lado de `anchor` (o botão do jogo ou a linha da conta) ou, com below, embaixo dele (as abas das
// contas no topo da tela).
function railCtxShow(anchor, html, below = false) {
  if (S.modal || S.asking || S.picking) return;
  const menu = $('#rail-ctx');
  menu.innerHTML = html;
  railCtx.open = true;
  menu.classList.add('open');
  const b = anchor.getBoundingClientRect();
  const left = below ? b.left : b.right + 12;
  const top = below ? b.bottom + 6 : b.top - 4;
  menu.style.left = `${Math.max(8, Math.min(left, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(top, innerHeight - menu.offsetHeight - 8))}px`;
  scheduleLayout();
}

// Botão direito no jogo: o mosaico dele e as ações de todas as contas.
function railCtxGame(gameId, anchor) {
  const g = gameById(gameId);
  if (!g) return;
  const id = `data-id="${g.id}"`;
  const i = S.config.games.indexOf(g);
  railCtxShow(anchor, `<div class="rail-ctx-title">${esc(g.name)}</div>
    ${ctxItem('view-game', 'table-cells-large', 'Ver todas no mosaico', `${id} title="Mostra só as contas deste jogo, lado a lado"`)}
    <div class="rail-ctx-sep"></div>
    ${
      g.off
        ? ctxItem('game-on', 'power-off', 'Ligar jogo', `${id} title="As contas voltam como estavam antes de desligar"`)
        : `${ctxItem('game-wake', 'sun', 'Acordar todas', id)}
    ${ctxItem('game-sleep', 'moon', 'Dormir todas', id)}
    ${ctxItem('game-reload', 'rotate-right', 'Recarregar todas', id)}
    ${ctxItem('game-optimize', 'broom', 'Otimizar todas', `${id} title="Reabre cada conta num processo novo para liberar memória, uma por vez"`)}
    ${ctxItem('game-off', 'power-off', 'Desligar jogo', `${id} title="Para todas as contas e tira o jogo do mosaico até você ligar de novo. Acordar todas não liga o jogo."`)}`
    }
    <div class="rail-ctx-sep"></div>
    ${i > 0 ? ctxItem('game-up', 'arrow-up', 'Mover para cima', id) : ''}
    ${i < S.config.games.length - 1 ? ctxItem('game-down', 'arrow-down', 'Mover para baixo', id) : ''}
    ${ctxItem('edit-game', 'pen', 'Editar jogo', id)}`);
}

// Botão direito numa conta da árvore (ou numa aba de conta no topo): as ações só daquela conta.
function railCtxAccount(key, anchor, below = false) {
  const [gid, aid] = key.split(':');
  const g = gameById(gid);
  const a = g?.accounts.find((x) => x.id === aid);
  if (!a) return;
  const k = `data-key="${key}"`;
  const live = !asleep(g, a) && !!g.url;
  railCtxShow(anchor, `<div class="rail-ctx-title">${esc(a.name)}</div>
    ${ctxItem('rail-focus', 'expand', 'Abrir só esta conta', k)}
    ${live ? (S.runtime.accounts[key]?.popout ? ctxItem('popin', 'arrow-right-to-bracket', 'Trazer de volta da outra janela', k) : ctxItem('popout', 'up-right-from-square', 'Abrir em outra janela', `${k} title="Dá para levar para outro monitor"`)) : ''}
    <div class="rail-ctx-sep"></div>
    ${g.off ? ctxItem('game-on', 'power-off', `Ligar ${esc(g.name)}`, `data-id="${g.id}"`) : live ? `${ctxItem('home', 'house', 'Início', `${k} title="Volta para o link inicial do jogo"`)}
    ${ctxItem('reload', 'rotate-right', 'Recarregar', k)}
    ${ctxItem('optimize', 'broom', 'Otimizar (liberar memória)', `${k} title="Reabre a conta num processo novo, no mesmo login e na mesma página"`)}
    ${ctxItem('clear-cache', 'eraser', 'Limpar cache do site', `${k} title="Apaga os arquivos que o site guardou nesta conta e recarrega. O login continua salvo. Use quando o jogo trava sempre no mesmo erro ao carregar."`)}
    ${ctxItem('devtools', 'magnifying-glass', 'Inspecionar', `${k} title="Abre as ferramentas do Chrome para achar o seletor de um alerta"`)}
    <div class="rail-ctx-sep"></div>
    ${ctxItem('sleep', 'moon', 'Dormir', k)}` : ctxItem('wake', 'sun', 'Acordar', k)}`, below);
}

function railCtxClose() {
  clearTimeout(railCtx.leaveT);
  if (!railCtx.open) return;
  railCtx.open = false;
  $('#rail-ctx').classList.remove('open');
  scheduleLayout();
}

$('#rail-panel').addEventListener('contextmenu', (e) => {
  const acc = e.target.closest('.rail-acc');
  const grp = e.target.closest('[data-rail-group]');
  if (!acc && !grp) return;
  e.preventDefault();
  if (acc) railCtxAccount(acc.dataset.key, acc);
  else railCtxGame(grp.dataset.railGroup, grp.querySelector('.rail-btn'));
});
// Mudar a ordem dos jogos na barra: arrastando o botão do jogo ou pelo botão direito (Mover para cima/baixo).
// A ordem é a do config.json, então vale também para "Todas as contas".
async function moveGames(ids) {
  if (ids.join() === S.config.games.map((g) => g.id).join()) return;
  S.config = await api.reorderGames(ids);
  render();
}
function moveGame(id, delta) {
  const ids = S.config.games.map((g) => g.id);
  const from = ids.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= ids.length) return;
  ids.splice(to, 0, ...ids.splice(from, 1));
  return moveGames(ids);
}
const railDrag = { id: null };
const railDropClear = () =>
  document.querySelectorAll('.rail-group.drop-before, .rail-group.drop-after').forEach((el) => el.classList.remove('drop-before', 'drop-after'));
// Em cima ou embaixo do jogo apontado, conforme a metade do botão em que o mouse está.
const railDropPos = (grp, e) => {
  const r = grp.querySelector('.rail-btn').getBoundingClientRect();
  return e.clientY < r.top + r.height / 2 ? 'before' : 'after';
};
$('#rail-panel').addEventListener('dragstart', (e) => {
  const btn = e.target.closest?.('[data-action="rail-game"]');
  if (!btn) return;
  railDrag.id = btn.dataset.id;
  railCtxClose();
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', railDrag.id);
  btn.closest('.rail-group').classList.add('dragging');
});
$('#rail-panel').addEventListener('dragover', (e) => {
  const grp = railDrag.id && e.target.closest('[data-rail-group]');
  if (!grp) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  const pos = railDropPos(grp, e);
  if (grp.classList.contains(`drop-${pos}`)) return;
  railDropClear();
  if (grp.dataset.railGroup !== railDrag.id) grp.classList.add(`drop-${pos}`);
});
$('#rail-panel').addEventListener('drop', (e) => {
  const grp = railDrag.id && e.target.closest('[data-rail-group]');
  if (!grp) return;
  e.preventDefault();
  const target = grp.dataset.railGroup;
  if (target !== railDrag.id) {
    const ids = S.config.games.map((g) => g.id).filter((x) => x !== railDrag.id);
    ids.splice(ids.indexOf(target) + (railDropPos(grp, e) === 'after' ? 1 : 0), 0, railDrag.id);
    moveGames(ids);
  }
  railDropClear();
});
$('#rail-panel').addEventListener('dragend', () => {
  railDrag.id = null;
  railDropClear();
  document.querySelectorAll('.rail-group.dragging').forEach((el) => el.classList.remove('dragging'));
});

// Botão direito nas abas das contas no topo da conta aberta (ou no nome dela, se o jogo tem uma conta só):
// o mesmo menu da conta na barra, aberto embaixo da aba.
$('#top').addEventListener('contextmenu', (e) => {
  const tab = e.target.closest('.acc-tab');
  const title = !tab && S.view.kind === 'focus' && e.target.closest('h1');
  if (!tab && !title) return;
  e.preventDefault();
  railCtxAccount(tab ? tab.dataset.key : S.view.key, tab || title, true);
});
// Escolheu uma ação: fecha antes (o ouvinte de data-action do documento roda depois deste).
$('#rail-ctx').addEventListener('click', (e) => e.target.closest('[data-action]') && railCtxClose());
$('#rail-ctx').addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('pointerdown', (e) => railCtx.open && !e.target.closest('#rail-ctx') && railCtxClose());
window.addEventListener('keydown', (e) => e.key === 'Escape' && railCtxClose());
window.addEventListener('blur', railCtxClose);
// Mouse foi para uma conta (ou para fora da janela): fecha, com uma folga para quem passou do ponto.
document.documentElement.addEventListener('mouseleave', () => (railCtx.leaveT = setTimeout(railCtxClose, 400)));
document.documentElement.addEventListener('mouseenter', () => clearTimeout(railCtx.leaveT));

// Botão discreto do cabeçalho da conta aberta (popups das extensões): cabe na altura do cabeçalho e
// não compete com o jogo; nome longo corta com reticências (o nome inteiro fica no title).
const headBtn = (action, name, text, attrs) =>
  `<button class="head-btn" data-action="${action}" ${attrs}>${icon(name)}<span>${esc(text)}</span></button>`;

// Como chamar a tela de cada extensão (extrisk.js, extensionPage).
const PAGE_KIND = { popup: 'o popup', panel: 'o painel', window: 'a janela' };
// Um botão por extensão com popup, painel lateral ou janela ligada nesta conta: abre a tela dela, como o ícone no Chrome.
const popupButtons = (key) =>
  (S.ext || [])
    .filter((x) => x.page && x.accounts.includes(key))
    .map((x) => headBtn('ext-page', 'puzzle-piece', x.name, `data-key="${key}" data-id="${esc(x.id)}" title="Abre ${PAGE_KIND[x.page]} da extensão ${esc(x.name)} nesta conta"`))
    .join('');

function renderTop() {
  const v = S.view;
  // Escolhendo na tela: o topo vira o aviso (não cobre a conta) e só deixa cancelar.
  if (S.picking) {
    $('#top').innerHTML = `<h1>${icon('crosshairs')}Escolher na tela</h1>
      <span class="pick-hint">Clique no número ou texto que você quer vigiar. <kbd>Esc</kbd> cancela.</span>
      <div class="top-actions"><wa-button size="s" appearance="outlined" data-action="pick-cancel"><wa-icon slot="start" name="xmark"></wa-icon>Cancelar</wa-button></div>`;
    return;
  }
  let title = 'Todas as contas';
  let actions = '';
  let nav = '';
  // Ações da tela: discretas como as abas do topo (sem borda; ícone laranja, acendem no hover), para não
  // competirem com as contas.
  const btn = (action, name, text, attrs = '') =>
    `<button class="head-btn top-btn" data-action="${action}" ${attrs}>${icon(name)}<span>${esc(text)}</span></button>`;
  if (v.kind === 'panel') {
    // Só a bolinha diz o status do IdleLive (o texto fica no title); updateStats() a mantém em dia.
    title = 'IdleLive<span class="dot" data-idlelive-dot></span>';
  } else if (v.kind === 'pvp') {
    title = 'PvP do PokeIdle';
    const list = pvpAccounts();
    // Uma aba por conta do PokeIdle (cada conta tem o seu time), como as abas da conta aberta.
    if (list.length > 1)
      nav = `<nav class="acc-tabs" aria-label="Contas do PokeIdle">${list
        .map(({ a, key }) => `<button class="acc-tab ${key === v.key ? 'active' : ''}" data-action="view-pvp" data-key="${key}" ${key === v.key ? 'aria-current="page"' : ''}>${esc(a.name)}</button>`)
        .join('')}</nav>`;
    actions = btn('pvp-refresh', 'rotate-right', 'Atualizar', 'title="Lê o tracker de novo (ele muda a cada poucos minutos)"');
  } else if (v.kind === 'all') {
    actions = `
      ${btn('game-wake', 'sun', 'Acordar todas')}
      ${btn('game-sleep', 'moon', 'Dormir todas')}
      ${btn('game-reload', 'rotate-right', 'Recarregar todas')}
      ${btn('game-optimize', 'broom', 'Otimizar todas', 'title="Reabre cada conta num processo novo para liberar memória, uma por vez"')}
      ${layoutSwitch()}`;
  } else if (v.kind === 'game') {
    // As ações do jogo ficam no botão direito do jogo na barra lateral (railCtx); aqui só o layout do mosaico.
    title = esc(gameById(v.gameId).name);
    actions = layoutSwitch();
  } else {
    const it = scope()[0];
    title = `<span class="game-badge" style="background:${it.g.color}">${esc(it.g.short)}</span>${esc(it.a.name)}`;
    // Mais de uma conta no jogo: o título vira abas com todas elas, para trocar de conta sem ir à barra.
    if (it.g.accounts.length > 1) {
      const tabs = it.g.accounts
        .map((a) => {
          const key = keyOf(it.g, a);
          const on = key === v.key;
          return `<button class="acc-tab ${on ? 'active' : ''}" data-action="rail-focus" data-key="${key}" ${on ? 'aria-current="page"' : ''} title="${on ? 'Conta aberta' : `Abrir ${esc(a.name)}`}: botão direito para mais opções">
            <span class="dot" data-tab-dot="${key}"></span>${esc(a.name)}</button>`;
        })
        .join('');
      title = `<span class="game-badge" style="background:${it.g.color}">${esc(it.g.short)}</span><span class="sr-only">${esc(it.a.name)}</span>`;
      nav = `<nav class="acc-tabs" aria-label="Contas do ${esc(it.g.name)}">${tabs}</nav>`;
    }
    // As ações da conta (Início, Recarregar, Otimizar, Inspecionar, Dormir) ficam no botão direito dela na barra
    // (railCtxAccount). Sem Voltar: a barra leva para qualquer lugar, e Esc volta.
  }
  $('#top').innerHTML = `<h1>${title}</h1>${nav}<div class="stats" id="stats"></div><div class="top-actions">${actions}</div>`;
  if (nav) updateRail(); // bolinhas de status das abas já na primeira pintura
  renderGameNote();
  renderNotices();
  updateStats();
}

// Canal de avisos (src/main/notices.js): faixa acima do mosaico, na ordem do arquivo, até o "Entendi".
// Fica no fluxo da página (empurra o mosaico), nunca por cima das contas.
const NOTICE_ICONS = { info: 'circle-info', ok: 'circle-check', warning: 'triangle-exclamation', danger: 'circle-exclamation' };
const NOTICE_VARIANTS = { info: 'brand', ok: 'success', warning: 'warning', danger: 'danger' };
function renderNotices() {
  const el = $('#notice-bar');
  const list = S.notices || [];
  el.hidden = !list.length;
  el.innerHTML = list
    .map((n) => `<wa-callout size="s" variant="${NOTICE_VARIANTS[n.kind] || 'brand'}" class="notice">
      <wa-icon slot="icon" name="${NOTICE_ICONS[n.kind] || 'circle-info'}"></wa-icon>
      <div class="notice-body"><b>${esc(n.title)}</b><span>${esc(n.text)}</span></div>
      <div class="notice-actions">
        ${n.link ? `<wa-button size="s" appearance="outlined" variant="brand" data-action="notice-open" data-link="${esc(n.link)}">Saber mais</wa-button>` : ''}
        <wa-button size="s" appearance="plain" data-action="notice-dismiss" data-id="${esc(n.id)}">Entendi</wa-button>
      </div>
    </wa-callout>`)
    .join('');
}

// Linha de aviso do jogo aberto: limite de contas e o que o catálogo diz sobre punição.
function renderGameNote() {
  const el = $('#game-note');
  const g = S.view.kind === 'game' ? gameById(S.view.gameId) : null;
  const p = g && presetOf(g);
  const parts = [];
  if (p?.maxAccounts) parts.push(`Limite recomendado: ${p.maxAccounts} contas${g.accounts.length > p.maxAccounts ? ` (você tem ${g.accounts.length})` : ''}.`);
  if (p?.banWarning) parts.push(p.banWarning);
  el.hidden = !parts.length;
  el.classList.toggle('over', !!p?.maxAccounts && g.accounts.length > p.maxAccounts);
  el.innerHTML = parts.length ? `${icon('triangle-exclamation')}<span>${esc(parts.join(' '))}</span>` : '';
}

function bestCols(n, W, H) {
  const gap = 12;
  const head = 36;
  let best = 1;
  let bestW = -1;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const tw = (W - (cols - 1) * gap) / cols;
    const th = (H - (rows - 1) * gap) / rows - head;
    const w = Math.min(tw, (th * 16) / 9);
    if (w > bestW) {
      bestW = w;
      best = cols;
    }
  }
  return best;
}

// Layouts do mosaico (botões no cabeçalho, sem menu suspenso: ele ficaria por cima das contas). A escolha vale por
// tela (Todas as contas ou cada jogo) e fica guardada na interface, como a ordenação do Painel.
const LAYOUTS = [
  ['auto', 'wand-magic-sparkles', 'Automático: cada conta o maior possível'],
  ['grid', 'table-cells-large', 'Grade'],
  ['cols', 'grip-lines-vertical', 'Colunas: todas lado a lado'],
  ['rows', 'grip-lines', 'Linhas: uma embaixo da outra'],
  ['side', 'table-columns', 'Destaque: uma grande e as outras ao lado'],
  ['top', 'window-maximize', 'Destaque: uma grande em cima e as outras embaixo'],
];
const LAYOUT_KEY = 'idlehub.layouts';
function layoutPrefs() {
  try {
    return JSON.parse(localStorage.getItem(LAYOUT_KEY)) || {};
  } catch {
    return {};
  }
}
const layoutSlot = () => (S.view.kind === 'game' ? S.view.gameId : 'all');
function setLayoutPref(patch) {
  const p = layoutPrefs();
  p[layoutSlot()] = { ...p[layoutSlot()], ...patch };
  localStorage.setItem(LAYOUT_KEY, JSON.stringify(p));
}
function layoutOf() {
  if (S.view.kind === 'focus') return 'auto';
  const m = layoutPrefs()[layoutSlot()]?.mode;
  return LAYOUTS.some(([id]) => id === m) ? m : 'auto';
}
// Conta em destaque (estrela no card): a escolhida, se ainda estiver na tela, ou a primeira.
function featuredOf(list) {
  const k = layoutPrefs()[layoutSlot()]?.featured;
  return list.some((x) => x.key === k) ? k : list[0]?.key;
}

// Grade de cada layout: colunas, linhas e o lugar da conta em destaque. `sig` só muda quando a grade muda
// (o ResizeObserver compara para não redesenhar à toa).
function gridFor(n) {
  const mode = n > 1 ? layoutOf() : 'auto';
  const fr = (k) => `repeat(${k}, minmax(0, 1fr))`;
  if (mode === 'grid') {
    const c = Math.ceil(Math.sqrt(n));
    return { mode, cols: fr(c), rows: fr(Math.ceil(n / c)), sig: `grid${c}` };
  }
  if (mode === 'cols') return { mode, cols: fr(n), rows: fr(1), sig: 'cols' };
  if (mode === 'rows') return { mode, cols: fr(1), rows: fr(n), sig: 'rows' };
  if (mode === 'side') {
    const sc = n - 1 <= 4 ? 1 : 2; // até 4 ao lado numa coluna; mais que isso, duas
    const r = Math.ceil((n - 1) / sc);
    return { mode, cols: `minmax(0, 3fr) ${fr(sc)}`, rows: fr(r), big: `grid-row: 1 / span ${r}; grid-column: 1`, sig: `side${sc}` };
  }
  if (mode === 'top') {
    const c = Math.min(n - 1, 4);
    return { mode, cols: fr(c), rows: `minmax(0, 3fr) ${fr(Math.ceil((n - 1) / c))}`, big: 'grid-column: 1 / -1; grid-row: 1', sig: `top${c}` };
  }
  const c = contentCols(n);
  return { mode: 'auto', cols: fr(c), rows: fr(Math.ceil(n / c)), sig: `auto${c}` };
}

function layoutSwitch() {
  if (scope().length < 2) return '';
  const cur = layoutOf();
  return `<div class="layout-switch" role="group" aria-label="Layout do mosaico">${LAYOUTS.map(
    ([id, ic, label]) =>
      `<button class="head-btn top-btn ${cur === id ? 'active' : ''}" data-action="layout" data-id="${id}" title="${esc(label)}" aria-pressed="${cur === id}">${icon(ic, label)}</button>`,
  ).join('')}</div>`;
}

// Colunas do mosaico para o tamanho atual da área das contas (1 no modo expandido).
function contentCols(n) {
  if (S.view.kind === 'focus') return 1;
  const c = $('#content');
  const cs = getComputedStyle(c);
  const W = c.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const H = c.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  return bestCols(n, W, H);
}

function renderContent() {
  const c = $('#content');
  if (S.view.kind === 'panel') return renderPanel(c);
  delete c.dataset.panelMode;
  if (S.view.kind === 'pvp') return renderPvp(c);
  const list = scope();
  const offGame = S.view.kind === 'game' && gameById(S.view.gameId)?.off ? gameById(S.view.gameId) : null;
  const allOff = S.view.kind === 'all' && S.config.games.length && S.config.games.every((g) => g.off);
  if (!S.config.games.length || !list.length || offGame || allOff) {
    c.style.gridTemplateColumns = '1fr';
    c.style.gridTemplateRows = '1fr';
    c.innerHTML = offGame
      ? offHtml(offGame)
      : allOff
      ? `<div class="empty">${icon('power-off')}<h2>Todos os jogos estão desligados</h2>
      <p>Para ligar um, clique nele com o botão direito na barra lateral e escolha <b>Ligar jogo</b>.</p></div>`
      : `<div class="empty">${icon('gamepad')}<h2>Nenhuma conta por aqui</h2>
      <p>Adicione um jogo no botão <b>+</b> da barra lateral.</p>
      <wa-button variant="brand" data-action="add-game"><wa-icon slot="start" name="plus"></wa-icon>Adicionar jogo</wa-button></div>`;
    scheduleLayout();
    return;
  }
  const lay = gridFor(list.length);
  c.style.gridTemplateColumns = lay.cols;
  c.style.gridTemplateRows = lay.rows;
  c.dataset.cols = lay.sig;
  // Destaque: a conta grande vai primeiro, no lugar dela; as outras preenchem o resto da grade.
  const feat = lay.big ? featuredOf(list) : null;
  const ordered = feat ? [list.find((x) => x.key === feat), ...list.filter((x) => x.key !== feat)] : list;
  c.innerHTML = ordered.map((it) => tileHtml(it, lay.big ? (it.key === feat ? lay.big : 'small') : '')).join('');
  refreshTiles();
  scheduleLayout();
}

// Painel = página do IdleLive. Ela só aparece com o servidor rodando; antes disso, um aviso.
function panelMode() {
  return S.idlelive.status === 'running' ? 'live' : S.idlelive.status;
}

function renderPanel(c) {
  c.style.gridTemplateColumns = '1fr';
  c.style.gridTemplateRows = '1fr';
  const mode = panelMode();
  if (mode === 'live') {
    c.innerHTML = `<div class="panel-host" data-panel></div>`;
  } else {
    const msg = {
      starting: ['hourglass-half', 'Abrindo o Painel…', ''],
      'port-busy': [
        'window-restore',
        'O IdleLive já está aberto fora do IdleHub',
        'Feche a janela preta do IdleLive (iniciar.bat). O Painel abre aqui sozinho em alguns segundos. Os dois juntos não podem rodar: as contas da Twitch cairiam.',
      ],
      crashed: ['triangle-exclamation', 'O Painel parou. Abrindo de novo…', ''],
      stopped: ['power-off', 'O Painel está parado', 'Clique em Abrir de novo para ligar.'],
    }[mode] || ['hourglass-half', 'Abrindo o Painel…', ''];
    const logs = S.idlelive.logs?.slice(-6) || [];
    c.innerHTML = `<div class="empty">${icon(msg[0])}<h2>${esc(msg[1])}</h2>
      ${msg[2] ? `<p>${esc(msg[2])}</p>` : ''}
      ${mode === 'crashed' && logs.length ? `<pre class="panel-log">${esc(logs.join('\n'))}</pre>` : ''}
      ${mode === 'crashed' || mode === 'stopped' ? `<wa-button variant="brand" appearance="outlined" data-action="panel-restart"><wa-icon slot="start" name="rotate-right"></wa-icon>Abrir de novo</wa-button>` : ''}
    </div>`;
  }
  c.dataset.panelMode = mode;
  scheduleLayout();
}

// Aviso de jogo desligado: na tela do jogo (grande) e no card de uma conta dele (size 's').
function offHtml(g, size = '') {
  const n = g.accounts.length;
  const box = `<div class="empty">${icon('power-off')}<h2>${esc(g.name)} está desligado</h2>
    <p>${n === 1 ? 'A conta está parada e não gasta memória' : `As ${n} contas estão paradas e não gastam memória`}. O login continua salvo.</p>
    <wa-button ${size ? `size="${size}"` : ''} variant="brand" appearance="outlined" data-action="game-on" data-id="${g.id}"><wa-icon slot="start" name="power-off"></wa-icon>Ligar jogo</wa-button></div>`;
  return size ? `<div class="tile-body">${box}</div>` : box;
}

// feat: '' (sem destaque), 'small' (pode virar destaque) ou o estilo da grade da conta em destaque.
function tileHtml({ g, a, key }, feat = '') {
  const r = rtOf(key, a);
  const mode = tileMode(g, a, r);
  const focus = S.view.kind === 'focus';
  const showBadge = S.view.kind !== 'game';
  let body;
  if (mode === 'live') body = `<div class="tile-body" data-live="${key}"></div>`;
  else if (mode === 'economy') {
    const snap = S.snaps.get(key) || '';
    body = `<div class="tile-body eco-body" data-action="focus" title="Modo econômico: clique para abrir ao vivo">
      <img class="eco-img" data-eco-img="${key}" src="${snap}" ${snap ? '' : 'hidden'} alt="" />
      <div class="eco-placeholder" data-eco-empty ${snap ? 'hidden' : ''}>${icon('leaf')}<span>Modo econômico · foto em breve…</span></div>
      <div class="eco-pill">${icon('leaf')}<span>Modo econômico · clique para abrir</span></div>
    </div>`;
  } else if (mode === 'off')
    body = offHtml(g, 's');
  else if (mode === 'popout')
    body = `<div class="tile-body"><div class="empty">${icon('up-right-from-square')}<h2>Em outra janela</h2><p>A conta continua rodando na janela dela.</p>
      <wa-button size="s" variant="brand" appearance="outlined" data-action="popin"><wa-icon slot="start" name="arrow-right-to-bracket"></wa-icon>Trazer de volta</wa-button></div></div>`;
  else if (mode === 'sleep')
    body = `<div class="tile-body"><div class="empty">${icon('moon')}<h2>Conta dormindo</h2><p>Não gasta memória. O login continua salvo.</p>
      <wa-button size="s" variant="brand" appearance="outlined" data-action="wake"><wa-icon slot="start" name="sun"></wa-icon>Acordar</wa-button></div></div>`;
  else
    body = `<div class="tile-body"><div class="empty">${icon('link')}<h2>Falta o link do ${esc(g.name)}</h2>
      <wa-button size="s" variant="brand" data-action="edit-game" data-id="${g.id}"><wa-icon slot="start" name="plus"></wa-icon>Adicionar link</wa-button></div></div>`;

  const subs = mode === 'live' || mode === 'economy' ? a.subpages || [] : [];
  // Abas: o jogo e as subpáginas da conta. O estado (qual aparece, quais estão abertas) vem do runtime em refreshTiles().
  const tabs = subs.length
    ? `<div class="sub-tabs" role="tablist" aria-label="Páginas da conta">
      <span class="sub-tab" data-tab="game"><button class="sub-tab-btn" role="tab" data-action="sub-tab" data-id="game">${icon('gamepad')}<span>Jogo</span></button></span>
      ${subs
        .map(
          (sp) => `<span class="sub-tab" data-tab="${esc(sp.id)}"><button class="sub-tab-btn" role="tab" data-action="sub-tab" data-id="${esc(sp.id)}" data-url="${esc(sp.url)}" title="${esc(sp.url)}">${icon(esc(sp.icon || 'globe'))}<span>${esc(sp.title)}</span><span class="sub-left num" data-vote-left hidden></span></button><button class="sub-close" data-action="sub-close" data-id="${esc(sp.id)}" title="Fechar ${esc(sp.title)} (libera memória)">${icon('xmark', 'Fechar ' + sp.title)}</button></span>`
        )
        .join('')}
    </div>`
    : '';

  const big = feat && feat !== 'small';
  return `<div class="tile ${big ? 'featured' : ''}" data-key="${key}" data-mode="${mode}" ${big ? `style="${feat}"` : ''}>
    <div class="tile-head" title="Clique duas vezes para expandir">
      <span class="dot" data-dot></span>
      ${showBadge ? `<span class="game-badge" style="background:${g.color}">${esc(g.short)}</span>` : ''}
      <span class="tile-name">${esc(a.name)}</span>
      <span class="vals" data-vals></span>
      ${g.preset === 'pokeidle' ? '<span class="meta num poke-mini" data-poke></span>' : ''}
      <span class="meta num tile-mem" data-mem></span>
      ${
        mode === 'off'
          ? ''
          : focus
          ? mode === 'live'
            ? `<div class="tile-actions spaced">${popupButtons(key)}</div>`
            : ''
          : `<div class="tile-actions">
        ${feat === 'small' ? iconBtn('feature', 'star', 'Destacar esta conta') : ''}
        ${iconBtn('focus', 'expand', 'Expandir')}
        ${mode === 'live' ? iconBtn('popout', 'up-right-from-square', 'Abrir em outra janela (dá para levar para outro monitor)') : ''}
        ${g.preset === 'pokeidle' && mode !== 'sleep' ? iconBtn('poke-stats', 'chart-line', 'Estatísticas (XP/h, lucro/h, buffs)') : ''}
        ${g.preset === 'pokeidle' ? iconBtn('view-pvp', 'trophy', 'PvP: sugestões para o time desta conta') : ''}
        ${iconBtn('reload', 'rotate-right', 'Recarregar')}
        ${mode === 'sleep' ? '' : iconBtn('optimize', 'broom', 'Otimizar (liberar memória)')}
        ${mode === 'sleep' ? iconBtn('wake', 'sun', 'Acordar') : iconBtn('sleep', 'moon', 'Dormir (libera memória)')}
      </div>`
      }
    </div>
    ${tabs}
    ${body}
  </div>`;
}

// ---------------------------------------------------------------- atualização ao vivo
function updateRuntime() {
  if (S.view.kind === 'panel') {
    if ($('#content').dataset.panelMode !== panelMode()) renderContent();
  } else if (refreshTiles()) renderContent();
  updateStats();
  updateRail();
  if (S.modal?.kind === 'log') renderModalBody();
  else if (S.modal?.kind === 'perf') refreshPerf();
  else if (S.modal?.kind === 'poke') refreshPoke();
}

// Atualiza bolinha, status, memória e valores de cada conta. Retorna true se
// alguma conta mudou de modo (dormindo/rodando) e o mosaico precisa ser refeito.
function refreshTiles() {
  let needRender = false;
  for (const el of $$('.tile[data-key]')) {
    const key = el.dataset.key;
    const [gid, aid] = key.split(':');
    const g = gameById(gid);
    const a = g?.accounts.find((x) => x.id === aid);
    if (!g || !a) continue;
    const r = rtOf(key, a);
    if (tileMode(g, a, r) !== el.dataset.mode) {
      needRender = true;
      break;
    }
    const shown = asleep(g, a) ? { st: 'sleeping', text: g.off ? 'Jogo desligado' : STATUS.sleeping } : statusOf(r);
    // O topo do card só tem a bolinha e a memória: o status em texto e a CPU ficam ao parar o mouse em cima
    // (no mosaico cheio, os textos empurravam os botões da conta para fora do card).
    const dotEl = $('[data-dot]', el);
    dotEl.className = `dot ${shown.st}`;
    dotEl.title = r.lastEvent ? `${shown.text}: ${r.lastEvent}` : shown.text;
    const pk = $('[data-poke]', el);
    if (pk) {
      const p = r.poke;
      pk.textContent = p?.live && p.xpH ? `${fmtBig(p.xpH)} XP/h · ${fmtBig(p.netH)} ouro/h` : '';
      pk.title = p?.live ? 'Última hora. Clique no gráfico para ver mais.' : '';
    }
    const memEl = $('[data-mem]', el);
    const memText = r.mem ? fmtMem(r.mem) : '';
    if (memEl.textContent !== memText) memEl.textContent = memText;
    const cpuText = r.mem ? `CPU ${fmtCpu(r.cpu || 0)} (% do PC inteiro) · memória ${fmtMem(r.mem)}` : '';
    memEl.title = r.heavy ? `Conta pesada: usa muita CPU ou memória. Veja os detalhes em Desempenho.
${cpuText}` : cpuText;
    memEl.classList.toggle('heavy', !!r.heavy);
    const ws = (g.watchers || []).filter((w) => w.enabled);
    const vals = ws
      .map((w) => {
        const v = r.values?.[w.id];
        const hit = !!r.trig?.[w.id];
        if (w.kind === 'text') return hit ? `<wa-badge variant="warning" pill>${esc(w.name)}</wa-badge>` : '';
        if (v == null) return '';
        return `<wa-badge class="num" variant="${hit ? 'warning' : 'neutral'}" appearance="${hit ? 'accent' : 'outlined'}" pill title="${esc(w.name)}">${esc(w.name)} ${fmt(v)}</wa-badge>`;
      })
      .join('');
    const valsEl = $('[data-vals]', el);
    if (valsEl._html !== vals) valsEl.innerHTML = valsEl._html = vals;
    el.classList.toggle('alerting', Object.values(r.trig || {}).some(Boolean));
    for (const tab of $$('.sub-tab', el)) {
      const id = tab.dataset.tab;
      const active = id === (r.tab || 'game');
      tab.classList.toggle('active', active);
      tab.classList.toggle('open', id === 'game' || !!r.openTabs?.includes(id));
      const btn = $('.sub-tab-btn', tab);
      btn.setAttribute('aria-selected', String(active));
      const due = r.votes?.[id];
      tab.dataset.due = due != null ? String(due) : '';
      paintVoteTab(tab);
    }
  }
  return needRender;
}

// Número do cabeçalho: rótulo pequeno e o valor ao lado, só texto (sem selo nem borda).
const metric = (label, value, title = '') =>
  `<span class="metric"${title ? ` title="${esc(title)}"` : ''}><span class="metric-label">${label}</span><b class="num">${value}</b></span>`;

function updateStats() {
  const el = $('#stats');
  if (!el) return;
  let html;
  if (S.view.kind === 'panel') html = panelStats();
  else if (S.view.kind === 'pvp') html = pvpStats();
  else {
    // Só memória e CPU: rodando, dormindo e problemas já aparecem em cada conta e na barra lateral.
    let mem = 0;
    for (const { a, key } of scope()) mem += rtOf(key, a).mem || 0;
    html = `${metric('RAM', fmtMem(mem), 'Memória das contas mostradas')}
      ${metric('App', fmtMem(S.totalMem), 'Memória do app inteiro')}
      ${metric('CPU', fmtCpu(S.totalCpu), 'CPU do app inteiro (% do PC)')}`;
  }
  if (el._html !== html) el.innerHTML = el._html = html;
}

// No Painel: a bolinha do IdleLive (no título) e quantas contas dos jogos seguem rodando por trás.
function panelStats() {
  let running = 0, total = 0;
  for (const g of S.config.games)
    for (const a of g.accounts) {
      total++;
      if (!asleep(g, a) && rtOf(keyOf(g, a), a).live) running++;
    }
  const st = S.idlelive.status;
  const dotEl = $('[data-idlelive-dot]');
  if (dotEl) {
    dotEl.className = `dot ${st === 'running' ? 'ok' : st === 'port-busy' || st === 'crashed' ? 'attention' : 'loading'}`;
    dotEl.title = `IdleLive: ${IDLELIVE_STATUS[st] || st}`;
  }
  return `${total ? metric('Contas', `${running}/${total}`, 'As contas dos jogos continuam rodando enquanto você usa o Painel') : ''}
    ${metric('App', fmtMem(S.totalMem), 'Memória do app inteiro')}`;
}

function updateRail() {
  const ps = $('[data-panel-status]');
  if (ps) ps.hidden = !(S.idlelive.status === 'port-busy' || S.idlelive.status === 'crashed');
  for (const g of S.config.games) {
    const el = $(`[data-rail-count="${g.id}"]`);
    if (!el) continue;
    let live = 0, issues = 0;
    for (const a of g.accounts) {
      const r = rtOf(keyOf(g, a), a);
      if (!asleep(g, a) && r.live) live++;
      if (ISSUES.has(statusOf(r).st)) issues++;
    }
    el.textContent = g.off ? 'off' : issues || `${live}/${g.accounts.length}`;
    el.variant = issues && !g.off ? 'danger' : 'neutral';
  }
  // Status das contas na árvore da barra: só troca classe e texto (refazer o HTML perderia o clique).
  for (const g of S.config.games) {
    for (const a of g.accounts) {
      const key = keyOf(g, a);
      const dot = $(`[data-rail-dot="${key}"]`);
      if (!dot) continue;
      const s = asleep(g, a) ? { st: 'sleeping', text: g.off ? 'Jogo desligado' : STATUS.sleeping } : statusOf(rtOf(key, a));
      dot.className = `dot ${s.st}`;
      const td = $(`[data-tab-dot="${key}"]`); // abas de contas no topo da conta aberta
      if (td) td.className = `dot ${s.st}`;
      const note = ISSUES.has(s.st) ? s.text : '';
      const n = $(`[data-rail-note="${key}"]`);
      if (n.textContent !== note) n.textContent = note;
      const r = rtOf(key, a);
      const mem = !asleep(g, a) && r.live && r.mem ? fmtMem(r.mem) : '';
      const m = $(`[data-rail-mem="${key}"]`);
      if (m.textContent !== mem) m.textContent = mem;
    }
  }
  const alerts = S.runtime.log.filter((l) => l.level !== 'info' && l.t > S.seenLog).length;
  const lc = $('[data-log-count]');
  if (lc) {
    lc.hidden = !alerts;
    lc.textContent = alerts > 99 ? '99+' : alerts;
  }
}

// ---------------------------------------------------------------- posição das contas
let layoutQueued = false;
function scheduleLayout() {
  if (layoutQueued) return;
  layoutQueued = true;
  requestAnimationFrame(() => {
    layoutQueued = false;
    sendLayout();
  });
}

function sendLayout() {
  // Janela aberta: as contas (desenhadas por cima da página) se escondem para não cobrir a janela.
  // (Escolhendo na tela, a janela fica escondida e a conta escolhida aparece sozinha, em tamanho cheio.)
  // S.closing: a janela já foi fechada, mas ainda está sumindo (as contas voltam no wa-after-hide dela).
  if ((S.modal && !S.picking) || S.asking || S.closing) return api.setLayout([]);
  const base = S.config.settings.tileBaseWidth || 1280;
  const focus = S.view.kind === 'focus';
  const tiles = $$('[data-live]').map((el) => {
    const r = el.getBoundingClientRect();
    const zoom = focus ? 1 : Math.max(0.25, Math.min(1, r.width / base));
    return { key: el.dataset.live, x: r.left, y: r.top, w: r.width, h: r.height, zoom: Math.round(zoom * 100) / 100, focus };
  });
  const host = $('[data-panel]');
  if (host) {
    const r = host.getBoundingClientRect();
    tiles.push({ key: '__panel', x: r.left, y: r.top, w: r.width, h: r.height });
  }
  // Menu do botão direito da barra aberto: sai da tela quem ficaria por cima dele.
  const c = railCtx.open && $('#rail-ctx').getBoundingClientRect();
  const under = (t) => c && t.x < c.right && t.x + t.w > c.left && t.y < c.bottom && t.y + t.h > c.top;
  api.setLayout(tiles.filter((t) => !under(t)));
}

// ---------------------------------------------------------------- janelas
const dlg = () => $('#dialog');

function openModal(kind, draft) {
  railCtxClose();
  S.modal = { kind, draft };
  renderModal();
}

function closeModal() {
  if (S.modal?.kind === 'log') S.seenLog = Date.now();
  S.modal = null;
  S.closing = dlg().open; // sem janela aberta não há fade para esperar
  dlg().open = false;
  updateRail();
}

const MODAL_TITLES = {
  onboard: 'Bem-vindo ao IdleHub',
  settings: 'Configurações',
  log: 'Atividade',
  perf: 'Desempenho',
  away: 'Enquanto você estava fora',
  extensions: 'Extensões e scripts',
  'ext-add': 'Instalar extensão',
  'us-add': 'Instalar script',
  'ext-risk': 'Revisar extensão',
  poke: 'Estatísticas do PokeIdle',
  'pvp-types': 'Tabela de tipos',
  idledeck: 'Importar do IdleDeck',
};

function renderModal() {
  const d = dlg();
  if (!S.modal || S.picking) {
    d.open = false;
    scheduleLayout();
    return;
  }
  const m = S.modal;
  d.label = m.kind === 'game' ? (m.draft.id ? `Editar ${m.draft.name}` : 'Adicionar jogo') : m.kind === 'away' && m.draft.kind === 'daily' ? 'Resumo do dia' : m.kind === 'ext-risk' && m.draft.summary?.kind === 'script' ? 'Revisar script' : MODAL_TITLES[m.kind];
  // As boas-vindas só fecham pelo botão: sem jogos, o app fica vazio.
  d.toggleAttribute('light-dismiss', m.kind !== 'onboard');
  d.toggleAttribute('without-header', false);
  renderModalBody();
  scheduleLayout();
  d.open = true;
}

function renderModalBody() {
  const m = S.modal;
  const html =
    m.kind === 'onboard' ? onboardHtml(m.draft) :
    m.kind === 'game' ? gameHtml(m.draft) :
    m.kind === 'settings' ? settingsHtml(m.draft) :
    m.kind === 'log' ? logHtml() :
    m.kind === 'perf' ? perfHtml(m.draft) :
    m.kind === 'away' ? awayHtml(m.draft) :
    m.kind === 'extensions' ? extensionsHtml() :
    m.kind === 'ext-add' ? extAddHtml() :
    m.kind === 'us-add' ? usAddHtml(m.draft) :
    m.kind === 'ext-risk' ? extRiskHtml(m.draft) :
    m.kind === 'idledeck' ? idledeckHtml(m.draft) :
    m.kind === 'poke' ? pokeHtml(m.draft) :
    m.kind === 'pvp-types' ? pvpTypesHtml(m.draft) : '';
  const d = dlg();
  if (d._html === html) return;
  // Trocar o conteúdo zera a rolagem da janela: guarda e devolve (a lista de Desempenho se atualiza sozinha).
  const body = d.shadowRoot?.querySelector('[part~="body"]');
  const top = body?.scrollTop || 0;
  d.innerHTML = d._html = html;
  hintsToTips(d);
  if (body && top) body.scrollTop = top;
}

// Descrições dos campos (hint) viram um ícone de informação ao lado do nome, com o texto no hover (como os ícones
// de ajuda do Painel): a janela fica mais curta e os campos lado a lado ficam alinhados. Status (data-hint-keep,
// ex.: "Configurado.") continua visível embaixo do campo.
let tipSeq = 0;
function hintsToTips(root) {
  for (const el of root.querySelectorAll('[hint]:not([data-hint-keep])')) {
    const text = el.getAttribute('hint');
    el.removeAttribute('hint');
    if (!text) continue;
    const id = `tip-${++tipSeq}`;
    const ic = document.createElement('wa-icon');
    ic.className = 'info-tip';
    ic.id = id;
    ic.name = 'circle-info';
    ic.label = 'Mais informações';
    ic.tabIndex = 0;
    // Dentro do wa-switch, clicar no ícone não pode ligar ou desligar o switch.
    ic.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    const tip = document.createElement('wa-tooltip');
    tip.setAttribute('for', id);
    tip.textContent = text;
    if (el.localName === 'wa-switch') el.append(ic);
    else {
      const label = document.createElement('span');
      label.slot = 'label';
      label.className = 'tip-label';
      label.append(el.getAttribute('label') || '', ic);
      el.removeAttribute('label');
      el.prepend(label);
    }
    root.append(tip);
  }
}

dlg().addEventListener('wa-hide', (e) => {
  if (e.target !== e.currentTarget) return; // menus e seletores lá dentro também disparam wa-hide
  if (S.picking) return; // escondida só enquanto a pessoa escolhe na tela: o rascunho continua aqui
  if (S.modal?.kind === 'onboard') return e.preventDefault();
  if (S.modal?.kind === 'log') S.seenLog = Date.now();
  if (S.modal?.kind === 'ext-risk') discardDraft(S.modal.draft);
  S.modal = null;
  S.closing = true;
  updateRail();
});
dlg().addEventListener('wa-after-hide', (e) => {
  if (e.target !== e.currentTarget) return;
  // Esquece o HTML desenhado: reabrir a mesma janela redesenha os campos a partir do rascunho, sem sobras do que foi descartado.
  dlg()._html = '';
  S.closing = false;
  scheduleLayout();
  showAwayPending();
  // Veio das Configurações ver o resumo do dia: volta para elas, com o que já tinha sido digitado.
  if (S.reopen && !S.modal && !S.awayPending && !S.asking) {
    const back = S.reopen;
    S.reopen = null;
    openModal(back.kind, back.draft);
  }
});

// ----- boas-vindas
function onboardDraft() {
  return S.presets.map((p) => ({ preset: p.preset, name: p.name, short: p.short, color: p.color, on: true, accounts: p.suggestedAccounts, url: p.url }));
}

function onboardHtml(d) {
  return `<div class="form">
      <p class="meta">Escolha seus jogos e quantas contas de cada. Dá para mudar tudo depois.</p>
      <div class="form-block">
      ${d
        .map(
          (p, i) => `
        <div class="pick ${p.on ? '' : 'off'}" data-i="${i}">
          <span class="pick-name"><wa-checkbox data-f="on" ${p.on ? 'checked' : ''} title="Usar este jogo"></wa-checkbox><span class="game-badge" style="background:${p.color}">${esc(p.short)}</span>${esc(p.name)}</span>
          <wa-input size="s" type="number" min="1" max="12" label="Contas" data-f="accounts" value="${p.accounts}"></wa-input>
          <wa-input size="s" label="Link do jogo" data-f="url" value="${esc(p.url)}" placeholder="https://…"></wa-input>
        </div>`
        )
        .join('')}
      </div>
      <wa-callout variant="neutral" size="s"><wa-icon slot="icon" name="circle-info"></wa-icon>
        Cada conta abre separada, com o próprio login. Na primeira vez, expanda cada conta e entre nela; depois o IdleHub lembra.
        Outros jogos de navegador entram pelo botão <b>+</b> da barra lateral.</wa-callout>
    </div>
    <wa-button slot="footer" variant="brand" data-action="onboard-done">Criar meu painel</wa-button>`;
}

function collectOnboard() {
  for (const row of $$('.pick')) {
    const p = S.modal.draft[Number(row.dataset.i)];
    p.on = $('[data-f="on"]', row).checked;
    p.accounts = Math.max(1, Math.min(12, Number($('[data-f="accounts"]', row).value) || 1));
    p.url = String($('[data-f="url"]', row).value || '').trim();
  }
}

// ----- jogo (novo/editar)
function blankGame() {
  return {
    id: '', preset: null, name: '', short: '', color: '#fc5e03', url: '',
    accounts: [{ id: '', name: 'Conta 1', sleeping: false }],
    loggedOut: { urlIncludes: ['login'], textIncludes: [] },
    sessionTaken: { textIncludes: [] },
    reconnecting: { textIncludes: [] },
    watchers: [],
  };
}

const MAX_SUBPAGES = 6; // igual ao de src/main/subpages.js (quem valida de verdade é o processo principal)
// Ícones para a aba da subpágina: os mesmos nomes de SUBPAGE_ICONS em src/main/subpages.js, com o nome em português.
const SUB_ICONS = [
  ['globe', 'Site'], ['check-to-slot', 'Votação'], ['trophy', 'Troféu'], ['ranking-star', 'Ranking'], ['book-open', 'Wiki'],
  ['circle-question', 'Ajuda'], ['cart-shopping', 'Loja'], ['store', 'Mercado'], ['gift', 'Presentes'], ['coins', 'Moedas'],
  ['calendar-days', 'Eventos'], ['newspaper', 'Notícias'], ['comments', 'Chat ou fórum'], ['users', 'Clã ou guilda'],
  ['chart-line', 'Estatísticas'], ['calculator', 'Calculadora'], ['map', 'Mapa'], ['star', 'Favorito'], ['house', 'Início'],
];
const subIconSelect = (value, i, j) =>
  `<wa-select size="s" class="sub-icon" data-f="sub-icon" value="${esc(value || 'globe')}" aria-label="Ícone da aba" data-i="${i}" data-s="${j}">
    <wa-icon slot="start" name="${esc(value || 'globe')}"></wa-icon>
    ${SUB_ICONS.map(([n, l]) => `<wa-option value="${n}" label="${esc(l)}"><wa-icon slot="start" name="${n}"></wa-icon>${esc(l)}</wa-option>`).join('')}
  </wa-select>`;

// Confere o link de uma subpágina antes de salvar: só https. Devolve o endereço completo ou null.
function subpageUrl(raw) {
  let u = String(raw || '').trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = 'https://' + u;
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && x.hostname && !x.username && !x.password ? x.href : null;
  } catch {
    return null;
  }
}

// Tira as linhas vazias e confere os links. Devolve o texto do erro, ou '' se está tudo certo.
function checkSubpages(d) {
  for (const a of d.accounts) {
    a.subpages = (a.subpages || []).filter((sp) => sp.title.trim() || sp.url.trim());
    for (const sp of a.subpages) {
      const url = subpageUrl(sp.url);
      if (!url) return `O link da subpágina "${sp.title.trim() || sp.url.trim()}" (${a.name}) não serve. Use um link que comece com https://.`;
      sp.url = url;
    }
  }
  return '';
}

const OPS = [['>=', '≥'], ['<=', '≤'], ['>', '>'], ['<', '<'], ['=', '='], ['change', 'mudou']];

// Uma conta na janela do jogo: nome, botão das subpáginas (abre a lista) e remover.
function accountRowHtml(a, i, total) {
  const subs = a.subpages || [];
  const rows = subs
    .map(
      (sp, j) => `<div class="sub-row" data-i="${i}" data-s="${j}">
        ${subIconSelect(sp.icon, i, j)}
        <wa-input size="s" data-f="sub-title" value="${esc(sp.title)}" maxlength="20" placeholder="Votar" aria-label="Nome da aba"></wa-input>
        <wa-input size="s" data-f="sub-url" value="${esc(sp.url)}" placeholder="https://…" aria-label="Link da subpágina"></wa-input>
        ${iconBtn('sub-del', 'trash', 'Remover subpágina', `data-i="${i}" data-s="${j}"`)}</div>`
    )
    .join('');
  const edit = a.subOpen
    ? `<div class="sub-edit">
        <p class="meta">Outros sites do jogo (votação, wiki, loja) que abrem como abas dessa conta, no mesmo login. Escolha um ícone para reconhecer a aba de longe. Só links https. Cada um só carrega quando você clica nele.</p>
        ${rows}
        <div class="sub-edit-actions">
          ${subs.length < MAX_SUBPAGES ? `<wa-button size="s" variant="brand" appearance="outlined" data-action="sub-add" data-i="${i}"><wa-icon slot="start" name="plus"></wa-icon>Adicionar subpágina</wa-button>` : `<span class="meta">Máximo de ${MAX_SUBPAGES} subpáginas.</span>`}
          ${subs.length && total > 1 ? `<wa-button size="s" appearance="plain" data-action="sub-copy" data-i="${i}"><wa-icon slot="start" name="clone"></wa-icon>Copiar para as outras contas</wa-button>` : ''}
        </div>
      </div>`
    : '';
  return `<div class="acc-block">
    <div class="acc-row" data-i="${i}">
      <wa-input size="s" data-f="acc-name" value="${esc(a.name)}" aria-label="Nome da conta"></wa-input>
      <wa-button size="s" appearance="plain" data-action="sub-toggle" data-i="${i}" aria-expanded="${!!a.subOpen}" title="Outros sites do jogo, no mesmo login desta conta"><wa-icon slot="start" name="globe"></wa-icon>Subpáginas${subs.length ? ` (${subs.length})` : ''}</wa-button>
      ${iconBtn('acc-del', 'trash', 'Remover conta', `data-i="${i}"`)}</div>
    ${edit}
  </div>`;
}

function gameHtml(d) {
  const isNew = !d.id;
  return `<div class="form">
      ${
        isNew
          ? `<div class="form-block"><span class="form-label">Começar de um modelo</span><div class="presets">
        ${S.presets.map((p) => `<wa-button size="s" appearance="outlined" variant="brand" data-action="preset-fill" data-preset="${p.preset}"><span class="game-badge" slot="start" style="background:${p.color}">${esc(p.short)}</span>${esc(p.name)}</wa-button>`).join('')}
       </div></div>`
          : ''
      }
      <div class="form-block">
        <span class="form-label">Jogo</span>
        <div class="form-row">
          <wa-input label="Nome" data-f="name" value="${esc(d.name)}" placeholder="Ex.: PokeIdle"></wa-input>
          <wa-input class="narrow" label="Sigla" data-f="short" maxlength="4" value="${esc(d.short)}" placeholder="PK"></wa-input>
          <wa-color-picker class="narrow" label="Cor" data-f="color" value="${esc(d.color)}"></wa-color-picker>
        </div>
        <wa-input label="Link do jogo" data-f="url" value="${esc(d.url)}" placeholder="https://…" hint="Qualquer jogo idle de navegador funciona: basta o link."></wa-input>
        <wa-switch data-f="economyMode" ${d.economyMode ? 'checked' : ''} hint="Mostra uma foto atualizada a cada 15 s no mosaico, reduzindo muito CPU e RAM. Ao expandir a conta, ela volta ao vivo na hora. Jogos que contam progresso por quadro podem andar mais devagar.">Modo econômico no mosaico (foto)</wa-switch>
      </div>

      <div class="form-block">
        <span class="form-label">Contas (${d.accounts.length}/${presetOf(d)?.maxAccounts ? `${presetOf(d).maxAccounts} recomendadas` : 12})</span>
        ${presetOf(d)?.banWarning ? `<wa-callout variant="warning" size="s"><wa-icon slot="icon" name="triangle-exclamation"></wa-icon>${esc(presetOf(d).banWarning)}</wa-callout>` : ''}
        ${d.accounts.map((a, i) => accountRowHtml(a, i, d.accounts.length)).join('')}
        ${d.accounts.length < 12 ? `<div><wa-button size="s" variant="brand" appearance="outlined" data-action="acc-add"><wa-icon slot="start" name="plus"></wa-icon>Adicionar conta</wa-button></div>` : ''}
      </div>

      <div class="form-block">
        <span class="form-label">Saber quando a conta sai do login</span>
        <div class="form-row">
          <wa-input size="s" label="O link contém" hint="Separe por vírgula. Ex.: login, signin" data-f="lo-url" value="${esc(d.loggedOut.urlIncludes.join(', '))}"></wa-input>
          <wa-input size="s" label="A página mostra o texto" hint="Ex.: Entrar, Faça login" data-f="lo-text" value="${esc(d.loggedOut.textIncludes.join(', '))}"></wa-input>
        </div>
      </div>

      <div class="form-block">
        <span class="form-label">Saber quando a conta é aberta em outro lugar</span>
        <div class="form-row">
          <wa-input size="s" label="Textos de conta aberta em outro lugar (separados por vírgula)" hint="Ex.: aberta em outro lugar, aberto em outra aba. Quando a página mostra um deles, o IdleHub pausa a conta por 10 minutos em vez de recarregar." data-f="st-text" value="${esc((d.sessionTaken?.textIncludes || []).join(', '))}"></wa-input>
        </div>
      </div>

      <div class="form-block">
        <span class="form-label">Saber quando o jogo fica preso em "Reconectando…"</span>
        <div class="form-row">
          <wa-input size="s" label="Textos de reconectando (separados por vírgula)" hint="Ex.: reconectando, connection lost. Se a página mostrar um deles por mais de 3 minutos seguidos, o IdleHub recarrega a conta." data-f="rc-text" value="${esc((d.reconnecting?.textIncludes || []).join(', '))}"></wa-input>
        </div>
      </div>

      <div class="form-block">
        <span class="form-label">Alertas</span>
        <p class="meta"><b>Texto</b>: avisa quando a palavra aparece na página (ex.: <code>shiny</code>).
          <b>Número</b>: lê um valor e avisa pela condição. Para achar o valor, clique no alvo (${icon('crosshairs', 'Escolher na tela')}) no fim da linha
          do alerta e depois clique no valor dentro do jogo: o IdleHub preenche o seletor sozinho (precisa de uma conta acordada e do jogo já salvo).
          Também dá para usar uma regex com um grupo, ex.: <code>Ouro:\\s*([\\d.,]+[kKmM]?)</code>.</p>
        ${
          d.watchers.length
            ? `<div class="watch-row watch-head"><span></span><span>Nome</span><span>Tipo</span><span>Seletor CSS (opcional)</span><span>Texto ou regex</span><span>Condição</span><span>Valor</span><span></span></div>`
            : ''
        }
        ${d.watchers
          .map(
            (w, i) => `<div class="watch-row" data-i="${i}">
            <wa-checkbox data-f="w-enabled" ${w.enabled ? 'checked' : ''} title="Ligado"></wa-checkbox>
            <wa-input size="s" data-f="w-name" value="${esc(w.name)}" aria-label="Nome"></wa-input>
            <wa-select size="s" data-f="w-kind" value="${w.kind}" aria-label="Tipo"><wa-option value="text">Texto</wa-option><wa-option value="number">Número</wa-option></wa-select>
            <wa-input size="s" data-f="w-selector" value="${esc(w.selector)}" placeholder="#gold" aria-label="Seletor CSS"></wa-input>
            <wa-input size="s" data-f="w-pattern" value="${esc(w.pattern)}" placeholder="${w.kind === 'text' ? 'shiny' : 'regex (opcional)'}" aria-label="Texto ou regex"></wa-input>
            <wa-select size="s" data-f="w-op" value="${w.op}" aria-label="Condição" ${w.kind === 'text' ? 'disabled' : ''}>${OPS.map(([v, l]) => `<wa-option value="${v}">${l}</wa-option>`).join('')}</wa-select>
            <wa-input size="s" type="number" data-f="w-value" value="${esc(w.value)}" aria-label="Valor" ${w.kind === 'text' || w.op === 'change' ? 'disabled' : ''}></wa-input>
            <div class="row-actions">
              ${iconBtn('w-pick', 'crosshairs', 'Escolher na tela: clique no valor dentro do jogo', `data-i="${i}"`)}
              ${iconBtn('w-del', 'trash', 'Remover alerta', `data-i="${i}"`)}
            </div>
          </div>${pickNoteHtml(d, i)}`
          )
          .join('')}
        <div><wa-button size="s" variant="brand" appearance="outlined" data-action="w-add"><wa-icon slot="start" name="plus"></wa-icon>Adicionar alerta</wa-button></div>
      </div>
    </div>
    ${isNew ? '' : `<wa-button slot="footer" appearance="plain" data-action="game-delete" style="margin-right:auto"><wa-icon slot="start" name="trash"></wa-icon>Excluir jogo</wa-button>`}
    <wa-button slot="footer" appearance="plain" data-dialog="close">Cancelar</wa-button>
    <wa-button slot="footer" variant="brand" data-action="game-save">${isNew ? 'Adicionar jogo' : 'Salvar'}</wa-button>`;
}

// Depois de escolher na tela: mostra o que o IdleHub leu, para a pessoa conferir antes de salvar.
function pickNoteHtml(d, i) {
  const p = S.modal?.pickInfo;
  if (!p || p.i !== i) return '';
  const w = d.watchers[i];
  const read = p.text ? `<b class="num">${esc(p.number != null && w.kind === 'number' ? fmt(p.number) : p.text)}</b>` : '<b>nada (vazio)</b>';
  return `<wa-callout variant="${p.fragile ? 'warning' : 'success'}" size="s" class="pick-note"><wa-icon slot="icon" name="${p.fragile ? 'triangle-exclamation' : 'circle-check'}"></wa-icon>
      O IdleHub leu ${read} na tela.
      ${w.kind === 'number' ? 'Ajuste a condição e o valor para o que você quer ser avisado.' : 'O alerta avisa quando este texto aparecer. Troque pelo texto que você espera ver.'}
      ${p.fragile ? 'Esse seletor depende da posição na página e pode parar de funcionar se o jogo mudar.' : ''}</wa-callout>`;
}

// Conta que serve para escolher na tela: a aberta na tela (se for deste jogo), senão a primeira acordada.
function pickAccountKey(game) {
  const live = (a) => a.id && !asleep(game, a) && S.runtime.accounts[`${game.id}:${a.id}`]?.live;
  const focused = S.view.kind === 'focus' && S.view.gameId === game.id ? S.view.key.split(':')[1] : '';
  const a = game.accounts.find((x) => x.id === focused && live(x)) || game.accounts.find(live);
  return a ? `${game.id}:${a.id}` : '';
}

// Esconde a janela (o rascunho fica guardado), mostra só a conta em tamanho cheio e espera o clique.
async function startPick(key, i) {
  S.picking = { key, i, back: S.view };
  S.view = { kind: 'focus', key, gameId: key.split(':')[0], back: S.view };
  render();
  const r = await api.pickStart(key);
  const { back } = S.picking;
  S.picking = null;
  S.view = back;
  const w = S.modal?.draft.watchers[i];
  if (r.ok && w) {
    w.selector = r.selector;
    const asNumber = r.number != null && r.text.length <= 30; // texto longo com um número no meio é mais texto que número
    w.kind = asNumber ? 'number' : 'text';
    if (asNumber) {
      w.pattern = '';
      w.value = r.number;
    } else w.pattern = r.text.slice(0, 40);
    S.modal.pickInfo = { i, text: r.text, number: r.number, fragile: r.fragile };
  }
  render();
  // A janela reabre no topo: leva a pessoa de volta para o alerta que ela estava editando.
  dlg().addEventListener('wa-after-show', () => $(`#dialog .watch-row[data-i="${i}"]`)?.scrollIntoView({ block: 'center' }), { once: true });
  if (!r.ok && !r.cancelled) toast(r.error === 'closed' ? 'A conta não está aberta. Acorde a conta e tente de novo.' : 'Não consegui montar um seletor para esse item. Clique em outro ponto, mais em cima do texto, ou use o Inspecionar.');
}

function collectGame() {
  const d = S.modal.draft;
  const v = (f) => String($(`#dialog [data-f="${f}"]`)?.value ?? '');
  d.name = v('name').trim();
  d.short = v('short').trim();
  d.color = v('color') || d.color;
  d.url = v('url').trim();
  d.economyMode = !!$('#dialog [data-f="economyMode"]')?.checked;
  d.loggedOut = {
    urlIncludes: v('lo-url').split(',').map((s) => s.trim()).filter(Boolean),
    textIncludes: v('lo-text').split(',').map((s) => s.trim()).filter(Boolean),
  };
  d.sessionTaken = { textIncludes: v('st-text').split(',').map((s) => s.trim()).filter(Boolean) };
  d.reconnecting = { textIncludes: v('rc-text').split(',').map((s) => s.trim()).filter(Boolean) };
  for (const row of $$('#dialog .acc-row')) d.accounts[Number(row.dataset.i)].name = $('[data-f="acc-name"]', row).value;
  for (const row of $$('#dialog .sub-row')) {
    const sp = d.accounts[Number(row.dataset.i)].subpages[Number(row.dataset.s)];
    sp.title = $('[data-f="sub-title"]', row).value;
    sp.url = $('[data-f="sub-url"]', row).value;
    sp.icon = $('[data-f="sub-icon"]', row).value || 'globe';
  }
  for (const row of $$('#dialog .watch-row[data-i]')) {
    const w = d.watchers[Number(row.dataset.i)];
    const f = (n) => $(`[data-f="${n}"]`, row);
    w.enabled = f('w-enabled').checked;
    w.name = f('w-name').value;
    w.kind = f('w-kind').value;
    w.selector = f('w-selector').value;
    w.pattern = f('w-pattern').value;
    w.op = f('w-op').value;
    w.value = Number(f('w-value').value) || 0;
  }
}

// ----- configurações
function settingsHtml(d) {
  const num = (f, label, hint, min, max) =>
    `<wa-input size="s" type="number" min="${min}" max="${max}" label="${esc(label)}" ${hint ? `hint="${esc(hint)}"` : ''} data-f="${f}" value="${esc(d[f])}"></wa-input>`;
  const sw = (f, label, hint = '') => `<wa-switch data-f="${f}" ${d[f] ? 'checked' : ''} ${hint ? `hint="${esc(hint)}"` : ''}>${esc(label)}</wa-switch>`;
  return `<div class="form sections">
      <div class="form-block">
        <span class="form-label">Watchdog</span>
        <div class="form-row">
          ${num('watchdogIntervalSec', 'Verificar cada conta a cada (s)', '', 10, 600)}
          ${num('reloadAfterFailures', 'Recarregar após quantas falhas seguidas', '', 1, 10)}
          ${num('memoryLimitMB', 'Otimizar se a conta passar de (MB)', '0 = sem limite. Reabre a conta num processo novo.', 0, 16000)}
          ${num('optimizeEveryHours', 'Otimizar cada conta a cada (horas)', '0 = desligado. Libera memória sem perder o login.', 0, 168)}
          ${num('connectionNotifyMin', 'Avisar se ficar sem dados por (minutos)', '0 = desligado. Avisa se o jogo parar de receber dados do servidor por esse tempo.', 0, 240)}
        </div>
      </div>
      <div class="form-block">
        <span class="form-label">Desempenho</span>
        <div class="form-row">
          ${num('backgroundFps', 'FPS das contas escondidas', '0 = sem limite. Só limita a animação: o jogo segue rodando.', 0, 144)}
          ${num('mosaicFps', 'FPS das contas no mosaico', '0 = sem limite. A conta expandida não tem limite.', 0, 144)}
          ${num('tileBaseWidth', 'Largura de referência do jogo (px)', 'O mosaico encolhe o jogo a partir dela.', 480, 3840)}
        </div>
        ${sw('trayEconomy', 'Economizar recursos na bandeja', 'Tira as páginas da janela enquanto o IdleHub fica perto do relógio, reduzindo muito CPU e GPU. Jogos que contam progresso por quadro podem andar mais devagar.')}
        ${sw('pauseCssAnimations', 'Pausar animações CSS fora de foco', 'Pausa animações visuais das contas que não estão expandidas, aliviando a GPU sem mexer nos temporizadores do jogo.')}
      </div>
      <div class="form-block">
        <span class="form-label">Comportamento</span>
        ${sw('muteAll', 'Deixar todas as contas sem som', 'Desligado: só a conta expandida toca som.')}
        ${sw('notifyWindows', 'Mostrar notificações do Windows')}
        ${sw('closeToTray', 'Continuar rodando ao fechar a janela', 'O IdleHub fica no ícone perto do relógio.')}
        ${sw('miniHud', 'Mini-HUD', 'Janelinha sempre por cima com cada conta (conectada ou caiu, alertas, voto liberado) e os pontos do IdleLive. Arraste pelo topo; clique numa conta para abrir. Também liga pelo ícone perto do relógio.')}
        ${sw('openAtLogin', 'Abrir junto com o Windows')}
        ${sw('startMinimized', 'Começar minimizado', 'Só o ícone perto do relógio.')}
        ${sw('pokeMarketScan', 'Buscar o Mercado do PokeIdle', 'Uma conta aberta do PokeIdle lê o Mercado sozinha: a cada 15 minutos, os preços dos itens, os anúncios novos e as vendas; a cada 3 horas, todos os anúncios. Devagar e sem comprar nada. Para enquanto você usa o Mercado nessa conta. Liberado pelo dono do jogo.')}
        ${pvpAccounts().length ? `<div class="form-row"><wa-select size="s" label="Conta que busca o Mercado" hint="Só essa conta faz os pedidos. Vazio: a primeira conta do PokeIdle conectada." data-f="pokeMarketAccount" value="${esc(d.pokeMarketAccount || '')}" with-clear>
          ${pvpAccounts().map(({ a, key }) => `<wa-option value="${esc(key)}">${esc(a.name)}</wa-option>`).join('')}
        </wa-select></div>` : ''}
        <div class="form-row">
          ${num('awaySummaryHours', 'Mostrar o resumo ao voltar depois de (horas)', 'Se você ficar parado esse tempo, o IdleHub mostra o que aconteceu com as contas quando você voltar. 0 = desligado.', 0, 72)}
        </div>
      </div>
      ${soundsHtml(d.sounds)}
      <div class="form-block">
        <span class="form-label">Resumo do dia</span>
        ${sw('dailySummary', 'Montar um resumo do dia', 'No horário escolhido, mostra aqui no app e manda para o Discord e o Telegram que estiverem ligados em Avisos no celular. Tem as quedas, alertas, tempo rodando e internet das últimas 24 horas.')}
        <div class="form-row">
          <wa-input size="s" type="time" label="Horário (hora do PC)" data-f="dailySummaryTime" value="${esc(d.dailySummaryTime || '21:00')}"></wa-input>
        </div>
        <div class="form-row">
          <wa-button size="s" variant="brand" appearance="outlined" data-action="daily-view"><wa-icon slot="start" name="eye"></wa-icon>Ver resumo agora</wa-button>
          <wa-button size="s" variant="brand" appearance="outlined" data-action="daily-send"><wa-icon slot="start" name="paper-plane"></wa-icon>Enviar resumo agora</wa-button>
        </div>
        <p class="meta">Se o PC estiver desligado ou dormindo no horário, o resumo sai quando ele voltar (até 6 horas depois).</p>
      </div>
      ${remoteHtml(d)}
      <div class="form-block">
        <span class="form-label">Painel (IdleLive)</span>
        <p class="meta">Já usava o IdleLive avulso (iniciar.bat)? Traga as contas da Twitch e da Kick, os canais e o histórico.
          Feche a janela preta do IdleLive antes e, depois de importar, use só o IdleHub.</p>
        <div><wa-button size="s" variant="brand" appearance="outlined" data-action="idlelive-import"><wa-icon slot="start" name="file-import"></wa-icon>Importar dados do IdleLive</wa-button></div>
      </div>
      <div class="form-block">
        <span class="form-label">IdleDeck</span>
        <p class="meta">Jogava o PokeIdle no IdleDeck? Traga as contas já logadas, sem precisar entrar de novo.</p>
        <div><wa-button size="s" variant="brand" appearance="outlined" data-action="idledeck-open"><wa-icon slot="start" name="file-import"></wa-icon>Importar contas do IdleDeck</wa-button></div>
      </div>
      <div class="form-block">
        <span class="form-label">Sobre</span>
        <p class="meta">IdleHub v${esc(S.version)}. Seus dados ficam só neste PC.</p>
        <div><wa-button size="s" appearance="plain" data-action="open-data"><wa-icon slot="start" name="folder-open"></wa-icon>Abrir pasta de dados</wa-button></div>
      </div>
    </div>
    <wa-button slot="footer" appearance="plain" data-dialog="close">Cancelar</wa-button>
    <wa-button slot="footer" variant="brand" data-action="settings-save">Salvar</wa-button>`;
}

// Avisos fora do PC. O link do webhook e o token do bot ficam criptografados no app e nunca voltam para esta tela:
// aqui só se sabe se está salvo (S.remote vem do remote:status).
function remoteHtml(d) {
  return discordHtml(d) + telegramHtml(d);
}

function discordHtml(d) {
  const dc = S.remote?.channels?.discord || {};
  const noCrypto = S.remote && !S.remote.encryption;
  return `<div class="form-block">
        <span class="form-label">Avisos no celular</span>
        <p class="meta">Receba no celular os mesmos avisos do Windows: conta que caiu, alerta que disparou, sem internet. Escolha o Discord ou o Telegram (ou os dois).
          Não precisa de servidor: o IdleHub fala direto com eles. Aqui é o <b>Discord</b>.</p>
        <wa-callout variant="neutral" size="s">
          <wa-icon slot="icon" name="circle-info"></wa-icon>
          Como pegar o link: no Discord, abra o canal e vá em <b>Configurações do canal → Integrações → Webhooks → Novo webhook</b>, depois clique em <b>Copiar URL do webhook</b> e cole abaixo.
          Quem tem esse link pode escrever no seu canal, então não mostre para ninguém. O IdleHub guarda o link criptografado neste PC.
        </wa-callout>
        ${noCrypto ? `<wa-callout variant="warning" size="s"><wa-icon slot="icon" name="triangle-exclamation"></wa-icon>Este Windows não deixa o IdleHub guardar o link com segurança, então esse recurso não funciona aqui.</wa-callout>` : ''}
        <wa-input size="s" type="password" label="Link do webhook do Discord" data-remote-input="discord" autocomplete="off"
          placeholder="${dc.configured ? 'Link salvo (escondido). Cole outro para trocar.' : 'https://discord.com/api/webhooks/…'}"
          data-hint-keep hint="${dc.configured ? 'Configurado.' : 'Ainda não configurado.'}"></wa-input>
        <div class="form-row">
          <wa-button size="s" variant="brand" data-action="remote-save" data-channel="discord" ${noCrypto ? 'disabled' : ''}><wa-icon slot="start" name="floppy-disk"></wa-icon>Salvar link</wa-button>
          <wa-button size="s" variant="brand" appearance="outlined" data-action="remote-test" data-channel="discord" ${dc.configured ? '' : 'disabled'}><wa-icon slot="start" name="paper-plane"></wa-icon>Enviar teste</wa-button>
          <wa-button size="s" appearance="plain" data-action="remote-clear" data-channel="discord" ${dc.configured ? '' : 'disabled'}><wa-icon slot="start" name="trash"></wa-icon>Remover link</wa-button>
        </div>
        <wa-switch data-f="notifyDiscord" ${d.notifyDiscord && dc.configured ? 'checked' : ''} ${dc.configured ? '' : 'disabled'} hint="Vale também com as notificações do Windows desligadas.">Mandar os avisos para o Discord</wa-switch>
      </div>`;
}

function telegramHtml(d) {
  const tg = S.remote?.channels?.telegram || {};
  const noCrypto = S.remote && !S.remote.encryption;
  const bot = tg.detail?.bot ? `@${esc(tg.detail.bot)}` : 'o bot';
  const hint = !tg.configured
    ? 'Ainda não configurado.'
    : tg.detail?.chat
      ? `Conectado a ${bot}${tg.detail.chatName ? ` (conversa com ${esc(tg.detail.chatName)})` : ''}.`
      : `Token salvo (${bot}). Falta achar a conversa: abra o bot no Telegram, mande /start e clique em Procurar conversa.`;
  return `<div class="form-block">
        <span class="form-label">Avisos no Telegram</span>
        <p class="meta">Os mesmos avisos numa conversa sua com um bot do Telegram, que só você usa.</p>
        <wa-callout variant="neutral" size="s">
          <wa-icon slot="icon" name="circle-info"></wa-icon>
          <b>1.</b> No Telegram, abra o <b>@BotFather</b>, mande <b>/newbot</b> e escolha um nome para o bot.
          <b>2.</b> Copie o <b>token</b> que ele mostrar, cole abaixo e clique em <b>Salvar token</b>.
          <b>3.</b> Abra o seu bot no Telegram, mande <b>/start</b> e clique em <b>Procurar conversa</b>.
          Quem tem o token controla o bot, então não mostre para ninguém. O IdleHub guarda o token criptografado neste PC.
        </wa-callout>
        ${noCrypto ? `<wa-callout variant="warning" size="s"><wa-icon slot="icon" name="triangle-exclamation"></wa-icon>Este Windows não deixa o IdleHub guardar o token com segurança, então esse recurso não funciona aqui.</wa-callout>` : ''}
        <wa-input size="s" type="password" label="Token do bot do Telegram" data-remote-input="telegram" autocomplete="off"
          placeholder="${tg.configured ? 'Token salvo (escondido). Cole outro para trocar.' : '123456789:AAH…'}"
          data-hint-keep hint="${hint}"></wa-input>
        <div class="form-row">
          <wa-button size="s" variant="brand" data-action="remote-save" data-channel="telegram" ${noCrypto ? 'disabled' : ''}><wa-icon slot="start" name="floppy-disk"></wa-icon>Salvar token</wa-button>
          <wa-button size="s" variant="brand" appearance="outlined" data-action="remote-find" ${tg.configured ? '' : 'disabled'}><wa-icon slot="start" name="magnifying-glass"></wa-icon>Procurar conversa</wa-button>
          <wa-button size="s" variant="brand" appearance="outlined" data-action="remote-test" data-channel="telegram" ${tg.configured ? '' : 'disabled'}><wa-icon slot="start" name="paper-plane"></wa-icon>Enviar teste</wa-button>
          <wa-button size="s" appearance="plain" data-action="remote-clear" data-channel="telegram" ${tg.configured ? '' : 'disabled'}><wa-icon slot="start" name="trash"></wa-icon>Remover token</wa-button>
        </div>
        <wa-switch data-f="notifyTelegram" ${d.notifyTelegram && tg.detail?.chat ? 'checked' : ''} ${tg.detail?.chat ? '' : 'disabled'} hint="Vale também com as notificações do Windows desligadas.">Mandar os avisos para o Telegram</wa-switch>
      </div>`;
}

function collectSettings() {
  const d = S.modal.draft;
  for (const el of $$('#dialog [data-f]')) d[el.dataset.f] = el.localName === 'wa-switch' ? el.checked : el.dataset.f === 'dailySummaryTime' || el.dataset.f === 'pokeMarketAccount' ? el.value : Number(el.value);
  // Sons: [data-snd="campo"] no geral e [data-snd="campo"][data-kind] em cada tipo de aviso.
  const snd = (d.sounds = clone(d.sounds || {}));
  snd.cats ||= {};
  for (const el of $$('#dialog [data-snd]')) {
    const v = el.localName === 'wa-switch' ? el.checked : el.dataset.snd === 'tone' ? el.value : Number(el.value);
    if (el.dataset.kind) (snd.cats[el.dataset.kind] ||= {})[el.dataset.snd] = v;
    else snd[el.dataset.snd] = v;
  }
}

// ----- sons dos avisos
// Mesma lista de CATEGORIES em src/main/alerts.js (o principal confere e descarta o que não conhece).
const SOUND_CATS = [
  ['watch', 'Alertas que você criou'],
  ['vote', 'Voto liberado'],
  ['attention', 'Conta precisa de você', 'Saiu do login, pediu verificação, caiu várias vezes ou foi aberta em outro lugar.'],
  ['drop', 'Quedas e recargas', 'Conta recarregada, jogo fora do ar, sem dados do servidor.'],
  ['internet', 'Internet do PC'],
  ['script', 'Scripts e extensões'],
];
const TONE_NAMES = [['sino', 'Sino'], ['bip', 'Bip'], ['alarme', 'Alarme'], ['suave', 'Suave']];

function soundsHtml(snd = {}) {
  const cats = snd.cats || {};
  const row = ([id, label, hint]) => {
    const c = cats[id] || {};
    return `<div class="sound-row">
      <wa-switch size="s" data-snd="on" data-kind="${id}" ${c.on ? 'checked' : ''} ${hint ? `hint="${esc(hint)}"` : ''}>${esc(label)}</wa-switch>
      <wa-select size="s" data-snd="tone" data-kind="${id}" value="${esc(c.tone || 'sino')}" aria-label="Som de ${esc(label)}">
        ${TONE_NAMES.map(([v, l]) => `<wa-option value="${v}">${l}</wa-option>`).join('')}
        ${c.file ? `<wa-option value="file">Arquivo escolhido</wa-option>` : ''}
      </wa-select>
      <wa-slider size="s" min="0" max="100" step="5" value="${Number(c.volume ?? 100)}" data-snd="volume" data-kind="${id}" aria-label="Volume de ${esc(label)}"></wa-slider>
      ${iconBtn('sound-test', 'play', 'Ouvir', `data-kind="${id}"`)}
      ${iconBtn('sound-pick', 'folder-open', 'Escolher um som do PC', `data-kind="${id}"`)}
      ${c.file ? iconBtn('sound-clear', 'trash', 'Tirar o som escolhido', `data-kind="${id}"`) : ''}
    </div>`;
  };
  return `<div class="form-block">
        <span class="form-label">Sons dos avisos</span>
        <wa-switch data-snd="enabled" ${snd.enabled ? 'checked' : ''} hint="Toca um som quando o aviso chega, mesmo com o IdleHub perto do relógio. Com o som ligado, a notificação do Windows fica muda.">Tocar sons nos avisos</wa-switch>
        <div class="sound-volume"><span class="meta">Volume geral</span>
          <wa-slider size="s" min="0" max="100" step="5" value="${Number(snd.volume ?? 70)}" data-snd="volume" aria-label="Volume geral"></wa-slider></div>
        <div class="sound-list">${SOUND_CATS.map(row).join('')}</div>
        <p class="meta">Pode usar um som seu (MP3, WAV, OGG ou M4A, até 2 MB): o IdleHub guarda uma cópia na pasta de dados.</p>
      </div>`;
}

// Sons gerados aqui mesmo (Web Audio): nenhum arquivo de terceiros vai junto com o app.
let audioCtx = null;
const soundFiles = new Map(); // tipo -> data URL do arquivo escolhido (o principal lê da pasta de sons)
const TONES = {
  sino: [[880, 0, 1.2, 'sine'], [1320, 0.02, 1.0, 'sine']],
  bip: [[1000, 0, 0.12, 'square'], [1000, 0.2, 0.12, 'square']],
  alarme: [[660, 0, 0.15, 'triangle'], [880, 0.18, 0.15, 'triangle'], [660, 0.36, 0.15, 'triangle'], [880, 0.54, 0.2, 'triangle']],
  suave: [[523, 0, 0.45, 'sine'], [659, 0.22, 0.6, 'sine']],
};
function playTone(tone, volume) {
  // Fone tirado ou placa de som trocada fecham o contexto: abre outro no próximo aviso.
  if (!audioCtx || audioCtx.state === 'closed') audioCtx = new AudioContext();
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  const t0 = audioCtx.currentTime + 0.02;
  for (const [freq, at, dur, type] of TONES[tone] || TONES.sino) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    // Square é mais alto que senoide: abaixa para os sons ficarem parecidos no mesmo volume.
    const peak = volume * (type === 'square' ? 0.12 : 0.35);
    gain.gain.setValueAtTime(0.0001, t0 + at);
    gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t0 + at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t0 + at);
    osc.stop(t0 + at + dur + 0.05);
  }
}
async function playSound({ kind, volume, tone }) {
  if (!(volume > 0)) return;
  if (tone === 'file') {
    if (!soundFiles.has(kind)) soundFiles.set(kind, await api.soundData(kind));
    const src = soundFiles.get(kind);
    if (src) {
      const a = new Audio(src);
      a.volume = Math.min(1, volume);
      return a.play().catch(() => playTone('sino', volume));
    }
  }
  playTone(tone, volume);
}

// ----- enquanto você estava fora
// Quem monta o resumo é o processo principal (summarize() em src/main/events.js); aqui só se desenha.
function fmtDur(ms) {
  const min = Math.round(ms / 60000);
  if (min < 1) return 'menos de 1 min';
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;
const clock = (ms) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

// Chegou numa hora ruim (configurações abertas, por exemplo)? Espera a janela fechar.
function showAway(summary) {
  S.awayPending = summary;
  showAwayPending();
}

function showAwayPending() {
  if (!S.awayPending || S.asking || !S.config) return;
  if (S.modal && S.modal.kind !== 'log' && S.modal.kind !== 'away') return;
  const summary = S.awayPending;
  S.awayPending = null;
  openModal('away', summary);
}

function awayHtml(s) {
  const t = s.totals;
  const sameDay = new Date(s.from).toDateString() === new Date(s.to).toDateString();
  const since = sameDay ? `das ${clock(s.from)} às ${clock(s.to)}` : `desde ${new Date(s.from).toLocaleString('pt-BR', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`;
  const daily = s.kind === 'daily';
  const calm = !t.drops && !t.alerts && !s.needsAttention.length;
  const tile = (ic, value, label, warn = false) =>
    `<div class="away-stat ${warn ? 'warn' : ''}">${icon(ic)}<span class="away-num num">${value}</span><span class="meta">${esc(label)}</span></div>`;
  const stats = [
    tile('rotate-right', t.drops ? `${fmt(t.resolved)} de ${fmt(t.drops)}` : '0', t.drops ? 'quedas resolvidas' : 'quedas', t.unresolved > 0),
    tile('bell', fmt(t.alerts), t.alerts === 1 ? 'alerta disparou' : 'alertas dispararam', t.alerts > 0),
    tile('hourglass-half', t.runningMs ? fmtDur(t.runningMs) : '—', t.accounts > 1 ? `rodando, somando ${fmt(t.accounts)} contas` : 'rodando'),
  ];
  if (s.offline.count) stats.push(tile('wifi', fmtDur(s.offline.ms), s.offline.count === 1 ? 'sem internet' : `sem internet (${fmt(s.offline.count)} vezes)`, true));

  const name = (r) => esc(r.game ? `${r.game} · ${r.who}` : r.who);
  const attention = s.needsAttention.length
    ? `<div class="form-block"><span class="form-label">Precisam da sua atenção agora</span>
        <div class="away-list">${s.needsAttention
          .map((a) => `<div class="away-row"><span class="who">${name(a)}</span><span class="msg">${esc(STATUS[a.status] || a.status)}</span></div>`)
          .join('')}</div></div>`
    : '';
  const busy = s.byAccount.filter((r) => r.drops || r.alerts);
  const detail = busy.length
    ? `<div class="form-block"><span class="form-label">O que aconteceu</span>
        <div class="away-list">${busy
          .map((r) => {
            const bits = [];
            if (r.drops) bits.push(`${plural(r.drops, 'queda', 'quedas')}${r.unresolved ? (r.unresolved === r.drops ? ' (sem resolver)' : ` (${r.unresolved} sem resolver)`) : r.drops === 1 ? ' (resolvida)' : ' (resolvidas)'}`);
            if (r.alerts) bits.push(`${plural(r.alerts, 'alerta', 'alertas')}${r.alertNames.length ? `: ${r.alertNames.slice(0, 3).map((n) => `${n.name}${n.count > 1 ? ` ×${n.count}` : ''}`).join(', ')}` : ''}`);
            return `<div class="away-row"><span class="who">${name(r)}</span><span class="msg">${esc(bits.join(' · '))}</span></div>`;
          })
          .join('')}</div></div>`
    : '';
  const intro = daily ? `Resumo das últimas ${esc(fmtDur(s.durationMs))} (${esc(since)}).` : `Você ficou fora por ${esc(fmtDur(s.durationMs))} (${esc(since)}).`;
  return `<div class="form">
      <p class="meta" style="margin:0">${intro}</p>
      ${calm ? `<wa-callout variant="success" size="s"><wa-icon slot="icon" name="circle-check"></wa-icon>Tudo certo: nenhuma conta caiu nem pediu atenção ${daily ? 'nesse período' : 'nesse tempo'}.</wa-callout>` : ''}
      <div class="away-stats">${stats.join('')}</div>
      ${attention}${detail}
    </div>
    <wa-button slot="footer" appearance="plain" data-action="open-log"><wa-icon slot="start" name="bell"></wa-icon>Ver atividade</wa-button>
    <wa-button slot="footer" variant="brand" data-dialog="close">Fechar</wa-button>`;
}

// ----- extensões do Chrome (TAG-34 e TAG-36)
// Quem baixa, confere e analisa é o processo principal (src/main/extensions.js e extrisk.js); aqui só se desenha.
const COMPAT = {
  tested: ['success', 'Testada no IdleHub'],
  ok: ['neutral', 'Deve funcionar'],
  limited: ['warning', 'Funciona em parte'],
  incompatible: ['danger', 'Não compatível'],
};
const RISK = { low: ['success', 'Risco baixo'], medium: ['warning', 'Risco médio'], high: ['warning', 'Risco alto'] };
const LEVEL = { low: ['neutral', 'baixo'], medium: ['warning', 'médio'], high: ['warning', 'alto'] };
const badge = ([variant, text]) => `<wa-badge pill variant="${variant}" appearance="outlined">${esc(text)}</wa-badge>`;

// Contas de cada jogo, com um controle por conta (interruptor na lista, caixa de marcar na instalação).
const accountPicker = (control) =>
  S.config.games
    .map(
      (g) => `<div class="ext-game"><span class="meta"><span class="game-badge" style="background:${g.color}">${esc(g.short)}</span>${esc(g.name)}</span>
        <div class="ext-accounts">${g.accounts.map((a) => control(g, a)).join('')}</div></div>`
    )
    .join('');

// Bloco "Contas onde ela roda" do card de extensão ou script: o resumo (em quantas contas está ligada) e um botão
// que abre e fecha a lista. Abrir e fechar mexe só no card (toggleAccounts), sem refazer a janela.
// attr: data-ext-account ou data-us-account (o change de cada caixa liga ou desliga na hora).
const accountsBlock = (x, label, attr) => {
  const total = S.config.games.reduce((n, g) => n + g.accounts.length, 0);
  const open = S.extOpen.has(x.id);
  return `<div class="form-block">
      <div class="acc-head">
        <span class="form-label">${label}</span>
        <span class="meta" data-acc-count>${accCount(x.accounts.length, total, attr === 'data-us-account')}</span>
        <wa-button size="s" appearance="plain" data-action="acc-toggle" data-id="${esc(x.id)}" aria-expanded="${open}">${accToggleLabel(open)}</wa-button>
      </div>
      <div class="acc-list" ${open ? '' : 'hidden'}>
        ${accountPicker((g, a) => `<wa-checkbox size="s" ${attr}="${esc(x.id)}" data-key="${esc(keyOf(g, a))}" ${x.accounts.includes(keyOf(g, a)) ? 'checked' : ''}>${esc(a.name)}</wa-checkbox>`)}
      </div>
    </div>`;
};
// script: true para o script de usuário ("ligado"), false para a extensão ("ligada").
const accCount = (on, total, script) => {
  const o = script ? 'o' : 'a';
  return on ? `ligad${o} em ${fmt(on)} de ${fmt(total)} ${total === 1 ? 'conta' : 'contas'}` : `desligad${o} em todas as contas`;
};
const accToggleLabel = (open) => `<wa-icon slot="start" name="chevron-${open ? 'up' : 'down'}"></wa-icon>${open ? 'Esconder contas' : 'Mostrar contas'}`;

function toggleAccounts(btn) {
  const id = btn.dataset.id;
  const open = !S.extOpen.has(id);
  if (open) S.extOpen.add(id);
  else S.extOpen.delete(id);
  btn.closest('.form-block').querySelector('.acc-list').hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  btn.innerHTML = accToggleLabel(open);
}

// Depois de ligar ou desligar uma conta, o resumo do card acompanha.
function updateAccCount(el, list) {
  const x = list.find((i) => i.id === (el.dataset.extAccount || el.dataset.usAccount));
  const total = S.config.games.reduce((n, g) => n + g.accounts.length, 0);
  const out = el.closest('.form-block')?.querySelector('[data-acc-count]');
  if (x && out) out.textContent = accCount(x.accounts.length, total, !!el.dataset.usAccount);
}

// Abas da janela Extensões: o que se instala (extensão do Chrome ou script de usuário).
const extTabs = () => `<wa-button-group label="O que instalar">
    ${[['ext', 'Extensões do Chrome', 'puzzle-piece'], ['scripts', 'Scripts de usuário', 'code']]
      .map(([tab, name, ic]) => `<wa-button size="s" variant="${S.extTab === tab ? 'brand' : 'neutral'}" appearance="${S.extTab === tab ? 'filled' : 'outlined'}" data-action="ext-tab" data-tab="${tab}"><wa-icon slot="start" name="${ic}"></wa-icon>${name}</wa-button>`)
      .join('')}
  </wa-button-group>`;

function extensionsHtml() {
  if (S.extTab === 'scripts') return scriptsHtml();
  const list = S.ext || [];
  const card = (x) => `<div class="ext-card">
      <div class="ext-head">
        <span class="ext-name">${esc(x.name)}</span><span class="meta num">v${esc(x.version)}</span>
        ${badge(COMPAT[x.compat] || COMPAT.ok)}${badge(RISK[x.risk] || RISK.low)}
        <span class="meta">${x.source === 'store' ? 'Chrome Web Store' : 'Pasta do PC'}</span>
      </div>
      <p class="meta" style="margin:0">Versão travada (código ${esc(x.hash.slice(0, 8))}): só muda quando você pedir. ${x.previousVersion ? `Guardei também a versão ${esc(x.previousVersion)}.` : ''}</p>
      ${x.page ? `<p class="meta" style="margin:0">Tem ${PAGE_KIND[x.page].slice(2)}: expanda a conta e clique em <b>${esc(x.name)}</b> no topo dela.</p>` : ''}
      ${accountsBlock(x, 'Contas onde ela roda', 'data-ext-account')}
      <div class="ext-actions">
        <wa-button size="s" variant="brand" appearance="outlined" data-action="ext-update" data-id="${esc(x.id)}" data-source="${x.source}"><wa-icon slot="start" name="rotate-right"></wa-icon>${x.source === 'store' ? 'Procurar atualização' : 'Atualizar da pasta'}</wa-button>
        ${x.previousVersion ? `<wa-button size="s" appearance="plain" data-action="ext-rollback" data-id="${esc(x.id)}" data-version="${esc(x.previousVersion)}"><wa-icon slot="start" name="clock-rotate-left"></wa-icon>Voltar para a versão ${esc(x.previousVersion)}</wa-button>` : ''}
        <wa-button size="s" appearance="plain" data-action="ext-remove" data-id="${esc(x.id)}" data-name="${esc(x.name)}"><wa-icon slot="start" name="trash"></wa-icon>Remover</wa-button>
      </div>
    </div>`;
  return `<div class="form">
      ${extTabs()}
      <wa-callout variant="neutral" size="s"><wa-icon slot="icon" name="circle-info"></wa-icon>
        Cada extensão roda só nas contas que você ligar, e a conta recarrega ao ligar ou desligar. Extensão com popup, painel lateral ou janela própria ganha um botão no topo
        da conta expandida, que abre a tela dela. Notificações e outras janelas da extensão não funcionam aqui.</wa-callout>
      ${list.length ? list.map(card).join('') : `<div class="empty">${icon('puzzle-piece')}<h2>Nenhuma extensão instalada</h2><p>Instale uma pela Chrome Web Store ou de uma pasta. Antes, você vê o que ela faz.</p></div>`}
    </div>
    <wa-button slot="footer" variant="neutral" appearance="outlined" data-dialog="close">Fechar</wa-button>
    <wa-button slot="footer" variant="brand" data-action="ext-add"><wa-icon slot="start" name="plus"></wa-icon>Instalar extensão</wa-button>`;
}

function extAddHtml() {
  return `<div class="form">
      <div class="form-block">
        <span class="form-label">Da Chrome Web Store</span>
        <wa-input label="Link da extensão (ou o ID)" data-f="ext-input" placeholder="https://chromewebstore.google.com/detail/…" hint="Abra a extensão na Chrome Web Store e copie o endereço da página."></wa-input>
        <div><wa-button variant="brand" data-action="ext-analyze"><wa-icon slot="start" name="magnifying-glass"></wa-icon>Ver o que ela faz</wa-button></div>
      </div>
      <div class="form-block">
        <span class="form-label">De uma pasta do PC</span>
        <p class="meta">Para extensões descompactadas (a pasta onde fica o manifest.json). O IdleHub guarda uma cópia.</p>
        <div><wa-button variant="brand" appearance="outlined" data-action="ext-folder"><wa-icon slot="start" name="folder-open"></wa-icon>Escolher pasta…</wa-button></div>
      </div>
      <wa-callout variant="neutral" size="s"><wa-icon slot="icon" name="circle-info"></wa-icon>
        Nada é instalado agora: primeiro você vê as permissões, os sites que ela alcança e os sinais de automação, e escolhe em quais contas ligar.</wa-callout>
    </div>
    <wa-button slot="footer" appearance="plain" data-action="open-ext">Voltar</wa-button>`;
}

// ----- importar do IdleDeck (src/main/idledeck.js): cada conta achada escolhe para onde vai (nova, uma do PokeIdle ou nenhuma).
const pokeGame = () => S.config.games.find((g) => g.preset === 'pokeidle') || null;

// Sugestão inicial: a conta do PokeIdle com o mesmo nome, depois as que estão deslogadas, e o resto vira conta nova.
function idledeckPlan(found) {
  const g = pokeGame();
  const free = g ? g.accounts.filter((a) => rtOf(keyOf(g, a), a).status === 'logged-out') : [];
  const plan = {};
  for (const f of found) {
    const same = g?.accounts.find((a) => a.name.toLowerCase() === f.nick.toLowerCase() && !Object.values(plan).includes(a.id));
    const pick = same || free.find((a) => !Object.values(plan).includes(a.id));
    plan[f.id] = f.expired ? 'skip' : pick ? pick.id : 'new';
  }
  return plan;
}

function idledeckHtml(d) {
  const cancel = `<wa-button slot="footer" appearance="plain" data-dialog="close">Fechar</wa-button>`;
  if (d.loading) return `<div class="form"><p class="meta"><wa-spinner></wa-spinner> Procurando as contas do IdleDeck…</p></div>${cancel}`;
  if (d.error) return `<div class="form"><wa-callout variant="danger" size="s"><wa-icon slot="icon" name="circle-exclamation"></wa-icon>${esc(d.error)}</wa-callout></div>${cancel}`;
  if (!d.installed) return `<div class="form"><wa-callout variant="neutral" size="s"><wa-icon slot="icon" name="circle-info"></wa-icon>Não encontrei o IdleDeck neste PC.</wa-callout></div>${cancel}`;
  if (!d.accounts.length) return `<div class="form"><wa-callout variant="neutral" size="s"><wa-icon slot="icon" name="circle-info"></wa-icon>Achei o IdleDeck, mas nenhuma conta com o PokeIdle logado.</wa-callout></div>${cancel}`;
  const g = pokeGame();
  const p = g ? presetOf(g) : S.presets.find((x) => x.preset === 'pokeidle');
  const news = Object.values(d.plan).filter((v) => v === 'new').length;
  const total = (g ? g.accounts.length : 0) + news;
  const opts = (f) => [
    `<wa-option value="skip">Não importar</wa-option>`,
    `<wa-option value="new">Conta nova</wa-option>`,
    ...(g ? g.accounts.map((a) => `<wa-option value="${esc(a.id)}">${esc(a.name)} (trocar login)</wa-option>`) : []),
  ].join('');
  const row = (f) => `<div class="deck-row">
      <div class="deck-who"><b>${esc(f.nick)}</b>
        <span class="meta">${f.expired ? 'Login vencido: entre de novo no jogo depois' : f.exp ? `Login vale até ${fmtWhen(f.exp * 1000)}` : 'Login salvo'} · pasta ${esc(f.label)}</span></div>
      <wa-select size="s" data-f="deck-target" data-id="${esc(f.id)}" value="${esc(d.plan[f.id])}" aria-label="Para onde vai ${esc(f.nick)}">${opts(f)}</wa-select>
    </div>`;
  return `<div class="form">
      ${d.running ? `<wa-callout variant="warning" size="s"><wa-icon slot="icon" name="triangle-exclamation"></wa-icon>
        O IdleDeck está aberto. Feche ele antes de importar: a mesma conta aberta nos dois apps derruba as duas.</wa-callout>` : ''}
      <p class="meta">Escolha para onde vai cada conta do IdleDeck. Só o login do PokeIdle vem junto; a conta do IdleHub reabre já logada.</p>
      <div class="deck-list">${d.accounts.map(row).join('')}</div>
      ${p?.maxAccounts && total > p.maxAccounts ? `<wa-callout variant="warning" size="s"><wa-icon slot="icon" name="triangle-exclamation"></wa-icon>
        Assim o PokeIdle fica com ${total} contas. ${esc(p.banWarning || `O limite recomendado é ${p.maxAccounts}.`)}</wa-callout>` : ''}
    </div>
    ${cancel}
    <wa-button slot="footer" variant="brand" data-action="idledeck-import" ${Object.values(d.plan).every((v) => v === 'skip') ? 'disabled' : ''}><wa-icon slot="start" name="file-import"></wa-icon>Importar</wa-button>`;
}

async function idledeckOpen() {
  openModal('idledeck', { loading: true });
  const r = await api.idledeckScan();
  if (S.modal?.kind !== 'idledeck') return;
  S.modal.draft = r.ok ? { ...r, plan: idledeckPlan(r.accounts) } : { error: r.error };
  renderModalBody();
}

async function idledeckImport(el) {
  const d = S.modal.draft;
  const plan = Object.entries(d.plan).filter(([, t]) => t !== 'skip').map(([id, target]) => ({ id, target }));
  const g = pokeGame();
  const total = (g ? g.accounts.length : 0) + plan.filter((x) => x.target === 'new').length;
  const p = g ? presetOf(g) : S.presets.find((x) => x.preset === 'pokeidle');
  if (!(await askOverLimit('PokeIdle', p, total))) return;
  const swaps = plan.filter((x) => x.target !== 'new').length;
  if (swaps && !(await ask({ title: 'Trocar o login dessas contas?', text: `${swaps === 1 ? 'Uma conta do IdleHub vai' : `${swaps} contas do IdleHub vão`} sair do login de agora e entrar com a do IdleDeck.`, ok: 'Trocar' }))) return;
  el.loading = true;
  const r = await api.idledeckImport(plan);
  el.loading = false;
  if (r.config) S.config = r.config;
  if (!r.ok) return toast(r.error);
  closeModal();
  S.view = { kind: 'game', gameId: r.gameId };
  render();
  toast(`Pronto! Entraram: ${r.done.join(', ')}.${r.failed.length ? ` Não deu certo: ${r.failed.join('; ')}.` : ''}`, 'info');
}

// ----- scripts de usuário (TAG-35): mesma janela das extensões, outra aba. Análise e instalação: src/main/userscript-store.js.
const RUN_AT = { 'document-start': 'antes de o jogo carregar', 'document-body': 'quando a página começa a aparecer', 'document-end': 'quando a página termina de ler', 'document-idle': 'depois de a página carregar', 'context-menu': 'depois de a página carregar' };
const MODE = { isolated: ['neutral', 'Mundo à parte'], main: ['warning', 'Mundo da página'] };

function scriptsHtml() {
  const list = S.us || [];
  const card = (x) => `<div class="ext-card">
      <div class="ext-head">
        <span class="ext-name">${esc(x.name)}</span><span class="meta num">v${esc(x.version)}</span>
        ${badge(MODE[x.mode] || MODE.main)}${badge(RISK[x.risk] || RISK.low)}
        <span class="meta">${x.source === 'url' ? 'Instalado por link' : 'Código colado'}</span>
      </div>
      <p class="meta" style="margin:0">Versão travada (código ${esc(x.hash.slice(0, 8))}): só muda quando você pedir. Roda ${RUN_AT[x.runAt] || RUN_AT['document-idle']}. ${x.previousVersion ? `Guardei também a versão ${esc(x.previousVersion)}.` : ''}</p>
      ${accountsBlock(x, 'Contas onde ele roda', 'data-us-account')}
      <div class="ext-actions">
        ${x.canUpdateByUrl ? `<wa-button size="s" variant="brand" appearance="outlined" data-action="us-update" data-id="${esc(x.id)}"><wa-icon slot="start" name="rotate-right"></wa-icon>Procurar atualização</wa-button>` : ''}
        <wa-button size="s" variant="${x.canUpdateByUrl ? 'neutral' : 'brand'}" appearance="outlined" data-action="us-update-paste" data-id="${esc(x.id)}" data-name="${esc(x.name)}"><wa-icon slot="start" name="paste"></wa-icon>Atualizar colando o código</wa-button>
        ${x.previousVersion ? `<wa-button size="s" appearance="plain" data-action="us-rollback" data-id="${esc(x.id)}" data-version="${esc(x.previousVersion)}"><wa-icon slot="start" name="clock-rotate-left"></wa-icon>Voltar para a versão ${esc(x.previousVersion)}</wa-button>` : ''}
        <wa-button size="s" appearance="plain" data-action="us-remove" data-id="${esc(x.id)}" data-name="${esc(x.name)}"><wa-icon slot="start" name="trash"></wa-icon>Remover</wa-button>
      </div>
    </div>`;
  return `<div class="form">
      ${extTabs()}
      <wa-callout variant="neutral" size="s"><wa-icon slot="icon" name="circle-info"></wa-icon>
        Scripts de usuário (<b>.user.js</b>, como os do Tampermonkey) rodam só nos sites dos seus jogos e só nas contas que você ligar; a conta recarrega ao ligar ou desligar.
        Nunca rodam no login do Google. Não dá para instalar scripts que baixam código de outros sites (<b>@require</b>).</wa-callout>
      ${list.length ? list.map(card).join('') : `<div class="empty">${icon('code')}<h2>Nenhum script instalado</h2><p>Instale um pelo link do Greasy Fork ou do OpenUserJS, ou colando o código. Antes, você vê o que ele faz.</p></div>`}
    </div>
    <wa-button slot="footer" variant="neutral" appearance="outlined" data-dialog="close">Fechar</wa-button>
    <wa-button slot="footer" variant="brand" data-action="us-add"><wa-icon slot="start" name="plus"></wa-icon>Instalar script</wa-button>`;
}

// `d.updateId`: atualizando um script já instalado (só dá para colar o código novo).
function usAddHtml(d) {
  const paste = `<div class="form-block">
        <span class="form-label">${d.updateId ? `Código novo de ${esc(d.name)}` : 'Colando o código'}</span>
        <wa-textarea label="Código do script" data-f="us-code" rows="8" resize="vertical" placeholder="// ==UserScript==&#10;// @name ...&#10;// ==/UserScript=="></wa-textarea>
        <div><wa-button variant="brand" ${d.updateId ? '' : 'appearance="outlined"'} data-action="us-analyze-code"><wa-icon slot="start" name="magnifying-glass"></wa-icon>Ver o que ele faz</wa-button></div>
      </div>`;
  return `<div class="form">
      ${d.updateId ? '' : `<div class="form-block">
        <span class="form-label">Por um link</span>
        <wa-input label="Link do script" data-f="us-input" placeholder="https://greasyfork.org/pt-BR/scripts/…" hint="Página do Greasy Fork ou do OpenUserJS, ou o link de um arquivo .user.js do GitHub."></wa-input>
        <div><wa-button variant="brand" data-action="us-analyze-url"><wa-icon slot="start" name="magnifying-glass"></wa-icon>Ver o que ele faz</wa-button></div>
      </div>`}
      ${paste}
      <wa-callout variant="neutral" size="s"><wa-icon slot="icon" name="circle-info"></wa-icon>
        Nada é instalado agora: primeiro você vê os sites onde ele roda, os endereços de rede que ele pode acessar e os sinais de automação, e escolhe em quais contas ligar.</wa-callout>
    </div>
    <wa-button slot="footer" appearance="plain" data-action="open-ext">Voltar</wa-button>`;
}

// Descarta a análise de extensão ou de script que ficou esperando.
const discardDraft = (d) => (d.summary?.kind === 'script' ? api.usDiscard(d.token) : api.extDiscard(d.token));

function extRiskHtml(d) {
  const s = d.summary;
  const update = d.mode === 'update';
  const sc = s.kind === 'script'; // script de usuário: mesma tela, com "ele" em vez de "ela"
  const li = (tag, text, hint) => `<li>${tag ? `<wa-badge pill variant="${tag[0]}" appearance="outlined">${esc(tag[1])}</wa-badge>` : ''}<span>${text}${hint ? ` <span class="meta">${esc(hint)}</span>` : ''}</span></li>`;
  const section = (title, items, empty) =>
    `<div class="form-block"><span class="form-label">${title}</span>${items.length ? `<ul class="ext-list">${items.join('')}</ul>` : `<p class="meta">${esc(empty)}</p>`}</div>`;
  const files = (name, arr) => (arr.length ? `<li><span><b>${name}:</b> <span class="meta">${arr.slice(0, 8).map(esc).join(', ')}${arr.length > 8 ? ` e mais ${arr.length - 8}` : ''}</span></span></li>` : '');

  const head = `<div class="ext-head"><span class="ext-name">${esc(s.name)}</span><span class="meta num">v${esc(s.version)}</span>${sc ? badge(MODE[s.mode] || MODE.main) : badge(COMPAT[s.compat.level] || COMPAT.ok)}${badge(RISK[s.risk] || RISK.low)}</div>
    ${sc ? `<p class="meta" style="margin:0">Roda ${RUN_AT[s.runAt] || RUN_AT['document-idle']}.</p>` : ''}
    ${s.description ? `<p class="meta" style="margin:0">${esc(s.description)}</p>` : ''}`;
  if (s.blocked) {
    return `<div class="form">${head}
      <wa-callout variant="danger" size="s"><wa-icon slot="icon" name="circle-xmark"></wa-icon>
        <b>O IdleHub não ${update ? 'atualiza para' : 'instala'} ${update ? 'esta versão' : sc ? 'este script' : 'esta extensão'}</b>, por segurança:
        <ul class="ext-list">${s.errors.map((e) => `<li><span>${esc(e)}</span></li>`).join('')}</ul></wa-callout>
      ${update ? '<p class="meta">Você continua na versão que já tem.</p>' : ''}
    </div>
    <wa-button slot="footer" variant="brand" data-action="ext-cancel">Voltar</wa-button>`;
  }

  const diff = d.diff;
  const changes = diff
    ? `<div class="form-block"><span class="form-label">O que mudou (v${esc(diff.from)} → v${esc(diff.to)})</span>
        ${diff.needsConfirm ? `<wa-callout variant="warning" size="s"><wa-icon slot="icon" name="triangle-exclamation"></wa-icon><b>A versão nova ganha mais acesso do que a atual.</b> Só atualize se confiar em quem faz ${sc ? 'o script' : 'a extensão'}.</wa-callout>` : '<p class="meta" style="margin:0">Sem permissões, sites ou sinais de automação novos.</p>'}
        <ul class="ext-list">
          ${diff.newPermissions.length ? li(['warning', 'novo'], `Permissões: ${diff.newPermissions.map(esc).join(', ')}`) : ''}
          ${diff.newSites.length ? li(['warning', 'novo'], `Sites: ${diff.newSites.map(esc).join(', ')}`) : ''}
          ${diff.newCodeSites.length ? li(['warning', 'novo'], `Endereços de fora no código: ${diff.newCodeSites.map(esc).join(', ')}`) : ''}
          ${diff.newAutomation.length ? li(['warning', 'novo'], 'Sinais de automação novos no código') : ''}
          ${diff.removedPermissions.length ? li(['neutral', 'saiu'], `Permissões: ${diff.removedPermissions.map(esc).join(', ')}`) : ''}
          ${sc ? li(null, `<b>Código:</b> <span class="meta">${diff.code ? `${diff.code.added} ${diff.code.added === 1 ? 'linha nova' : 'linhas novas'}, ${diff.code.removed} ${diff.code.removed === 1 ? 'linha removida' : 'linhas removidas'}` : 'mudou'}</span>`) : `${files('Arquivos novos', diff.files.added)}${files('Arquivos mudados', diff.files.changed)}${files('Arquivos removidos', diff.files.removed)}`}
        </ul></div>`
    : '';

  const perms = s.permissions.map((p) => li(LEVEL[p.level] || LEVEL.low, `<b>${esc(p.name)}</b>`, p.label));
  const sites = [
    ...s.scriptSites.map((x) => li(null, `Roda em ${esc(x)}`)),
    ...s.hostSites.filter((x) => !s.scriptSites.includes(x)).map((x) => li(null, `Pode acessar ${esc(x)}`)),
    ...s.codeSites.map((x) => li(['warning', 'fora do jogo'], esc(x), (s.connectSites || []).includes(x) ? 'o script pode enviar e receber dados desse endereço (@connect)' : 'aparece no código: pode ser só um link, ou um servidor que recebe dados')),
    ...s.network.map((x) => li(null, esc(x))),
  ];
  const auto = s.automation.map((x) => li(['warning', 'automação'], esc(x.label)));
  const accounts = update
    ? `<p class="meta">Se ${sc ? 'ele' : 'ela'} já roda em alguma conta, essa conta recarrega ao atualizar.</p>`
    : `<div class="form-block"><span class="form-label">Em quais contas ligar?</span>
        ${accountPicker((g, a) => `<wa-checkbox size="s" data-ext-pick data-key="${esc(keyOf(g, a))}">${esc(a.name)}</wa-checkbox>`)}
        <p class="meta">Nenhuma marcada = fica instalada e desligada. Dá para ligar depois, conta por conta.</p></div>`;

  return `<div class="form">${head}
      ${s.compat.notes.length ? `<wa-callout variant="${s.compat.level === 'incompatible' ? 'warning' : 'neutral'}" size="s"><wa-icon slot="icon" name="circle-info"></wa-icon>${s.compat.notes.map(esc).join(' ')}</wa-callout>` : ''}
      ${s.warnings.length ? `<ul class="ext-list">${s.warnings.map((w) => li(['warning', 'atenção'], esc(w))).join('')}</ul>` : ''}
      ${changes}
      ${section(sc ? 'O que ele pode fazer' : 'O que ela pode fazer', perms, 'Não pede nenhuma permissão especial.')}
      ${section('Sites e rede', sites, sc ? 'Não encontrei nenhum site no cabeçalho nem no código.' : 'Não encontrei nenhum site no manifesto nem no código.')}
      ${section('Sinais de automação no código', auto, `Nenhum encontrado. Isso não garante que ${sc ? 'ele' : 'ela'} não jogue por você: o código pode estar escondido.`)}
      ${accounts}
    </div>
    <wa-button slot="footer" appearance="plain" data-action="ext-cancel">Cancelar</wa-button>
    <wa-button slot="footer" variant="brand" data-action="ext-confirm">${update ? 'Atualizar' : 'Instalar'}</wa-button>`;
}

// Mostra o resultado de uma análise (ou o erro) vindo do processo principal.
function showExtResult(r, mode) {
  if (r.canceled) return;
  if (!r.ok) return toast(r.error);
  if (r.upToDate) return toast('Já está na versão mais recente que o IdleHub achou. Nada mudou.', 'info');
  openModal('ext-risk', { ...r, mode });
}

async function backToExtensions() {
  [S.ext, S.us] = await Promise.all([api.extensionsList(), api.userscriptsList()]);
  openModal('extensions');
}


// ----- atividade
function logHtml() {
  const items = [...S.runtime.log].reverse();
  const t = (ms) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `<p class="meta" style="margin:0 0 var(--wa-space-s)">Recargas automáticas, logouts e alertas desde que o IdleHub abriu.</p>
    ${
      items.length
        ? `<div class="log">${items.map((l) => `<div class="log-item ${l.level}"><span class="meta num">${t(l.t)}</span><span class="who">${esc(l.who)}</span><span class="msg">${esc(l.text)}${l.count > 1 ? ` <wa-badge variant="neutral" pill class="log-count">×${l.count}</wa-badge>` : ''}</span></div>`).join('')}</div>`
        : `<div class="empty">${icon('bell')}<p>Nada aconteceu ainda. Quando uma conta for recarregada ou um alerta disparar, aparece aqui.</p></div>`
    }
    <wa-button slot="footer" variant="brand" data-dialog="close">Fechar</wa-button>`;
}

// ----- desempenho (CPU e memória)
// O histórico só vem do app com a janela aberta, no máximo a cada 5 s (o "state" não carrega isso).
async function refreshPerf() {
  if (Date.now() - S.perfAt < 5000) return;
  S.perfAt = Date.now();
  const h = await api.metricsHistory();
  if (S.modal?.kind !== 'perf') return;
  S.perf = h;
  renderModalBody();
}

// Teto "redondo" (1, 2, 5 × 10^n) acima do maior valor, para o gráfico não pular a cada ponto novo.
function niceMax(v, floor) {
  const x = Math.max(v * 1.1, floor);
  const p = 10 ** Math.floor(Math.log10(x));
  return [1, 2, 5, 10].map((m) => m * p).find((m) => m >= x);
}

// Gráfico de linha feito à mão em SVG. idx: 1 = CPU, 2 = memória nos pontos [t, cpu, mem].
// Os textos ficam em HTML (o SVG estica); a linha usa vector-effect para não engrossar ao esticar.
function lineChart(points, idx, h, { title, floor, fmtV, xLabels = ['há 60 min', 'há 30 min', 'agora'], emptyText }) {
  const W = 600, H = 120;
  const vals = points.map((p) => p[idx]);
  const peak = vals.length ? Math.max(...vals) : 0;
  const cur = vals.length ? vals[vals.length - 1] : 0;
  const head = `<div class="chart-head"><span class="form-label">${title}</span><span class="meta num">agora <b>${fmtV(cur)}</b> · pico ${fmtV(peak)}</span></div>`;
  if (points.length < 2) return `<div class="chart">${head}<p class="meta chart-empty">${emptyText || `Ainda sem dados: o gráfico enche a cada ${Math.round(h.sampleMs / 1000)} segundos.`}</p></div>`;
  const max = niceMax(peak, floor);
  const t0 = h.now - h.historyMs;
  const xy = points.map((p) => [Math.max(0, ((p[0] - t0) / h.historyMs) * W), H - (p[idx] / max) * H]);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  const area = `${line}L${xy[xy.length - 1][0].toFixed(1)},${H}L${xy[0][0].toFixed(1)},${H}Z`;
  const grid = [0.25, 0.5, 0.75].map((f) => `<line class="chart-grid" x1="0" x2="${W}" y1="${H * f}" y2="${H * f}"/>`).join('');
  return `<div class="chart">${head}
    <div class="chart-plot">
      <span class="chart-y meta num" style="top:0">${fmtV(max)}</span><span class="chart-y meta num" style="bottom:0">0</span>
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(title)} na última hora">${grid}<path class="chart-area" d="${area}"/><path class="chart-line" d="${line}"/></svg>
    </div>
    <div class="chart-x meta">${xLabels.map((l) => `<span>${esc(l)}</span>`).join('')}</div></div>`;
}

// ----- estatísticas do PokeIdle (src/main/pokestats.js): lidas das mensagens que a página já recebe, sem mexer nela.
const fmtBig = (n) => {
  const a = Math.abs(n);
  const f = (v, s) => `${(Math.round(v * 10) / 10).toLocaleString('pt-BR')} ${s}`;
  return a >= 1e9 ? f(n / 1e9, 'bi') : a >= 1e6 ? f(n / 1e6, 'mi') : a >= 1e4 ? f(n / 1e3, 'mil') : Math.round(n).toLocaleString('pt-BR');
};
const fmtBuffLeft = (ms) => {
  const m = Math.ceil(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
};

async function refreshPoke(force = false) {
  if (!force && Date.now() - S.pokeAt < 10000) return;
  S.pokeAt = Date.now();
  const key = S.modal?.draft?.key;
  const r = await api.pokeStats(key);
  if (S.modal?.kind !== 'poke' || S.modal.draft.key !== key) return;
  S.poke = r;
  renderModalBody();
}

function pokeHtml(d) {
  const r = S.poke;
  const close = `<wa-button slot="footer" variant="brand" data-dialog="close">Fechar</wa-button>`;
  if (!r) return `<div class="empty">${icon('chart-line')}<p>Carregando…</p></div>${close}`;
  const s = r.summary;
  if (!s || !s.lastAt)
    return `<div class="form"><wa-callout variant="neutral" size="s"><wa-icon slot="icon" name="circle-info"></wa-icon>
      Ainda não chegou nada do jogo nesta conta. Os números aparecem com a conta acordada e jogando (o IdleHub só lê as mensagens que o jogo já manda para a página).</wa-callout></div>${close}`;
  const stat = (label, v, sub = '') => `<div class="poke-stat"><span class="form-label">${label}</span><b class="num">${v}</b>${sub ? `<span class="meta">${sub}</span>` : ''}</div>`;
  const pts = r.series.map((p) => [p.t, p.xp, p.net]);
  const h = { now: r.now, historyMs: 6 * 3600000, sampleMs: 600000 };
  const xl = ['há 6 h', 'há 3 h', 'agora'];
  const empty = 'Ainda sem dados: o gráfico enche a cada 10 minutos de jogo.';
  return `<div class="form">
      ${s.live ? '' : `<wa-callout variant="warning" size="s"><wa-icon slot="icon" name="triangle-exclamation"></wa-icon>Sem mensagens do jogo há alguns minutos: os números abaixo podem estar parados.</wa-callout>`}
      <div class="poke-stats">
        ${stat('XP por hora', fmtBig(s.rate.xp), `${fmtBig(s.hour.xp)} na última hora`)}
        ${stat('Lucro por hora', fmtBig(s.rate.net), `ganhou ${fmtBig(s.hour.gold)}, gastou ${fmtBig(s.hour.spent)}`)}
        ${stat('Abates por hora', fmtBig(s.rate.kills), `${fmtBig(s.day.kills)} em 24 h`)}
        ${stat('Capturas por hora', fmtBig(s.rate.caps), `${Math.round(s.capRate * 100)}% dos abates${s.day.shiny ? ` · ${s.day.shiny} shiny em 24 h` : ''}`)}
      </div>
      <p class="meta">${[s.gold != null ? `Ouro agora: <b class="num">${fmtBig(s.gold)}</b>` : '', s.level != null ? `Nível do treinador: <b class="num">${s.level}</b>` : '', s.hunt ? `Hunt: <b>${esc(s.hunt)}</b>` : ''].filter(Boolean).join(' · ')}</p>
      <div class="form-block">
        <span class="form-label">Buffs ativos</span>
        ${s.buffs.length ? `<div class="poke-buffs">${s.buffs.map((b) => `<span class="poke-buff">${icon('bolt')}<b>${esc(b.name)}</b><span class="meta num">faltam ${fmtBuffLeft(b.leftMs)}</span></span>`).join('')}</div>` : '<p class="meta">Nenhum buff ativo agora.</p>'}
      </div>
      ${lineChart(pts, 1, h, { title: 'XP a cada 10 min', floor: 10, fmtV: fmtBig, xLabels: xl, emptyText: empty })}
      ${lineChart(pts, 2, h, { title: 'Lucro a cada 10 min', floor: 10, fmtV: fmtBig, xLabels: xl, emptyText: empty })}
      <p class="meta">Contado desde que o IdleHub abriu, com a conta acordada. Lucro = ouro dos abates e vendas automáticas menos bolas, poções e reviver usados.</p>
      ${marketHtml(r.market || [])}
    </div>${close}`;
}

// ----- PvP do PokeIdle (src/main/pvpadvisor.js): tracker do jogo + meta + tops + coleção. Tela própria, sem contas
// por cima (scope() fica vazio). O cálculo é todo do processo principal; aqui só se desenha.
const pvpAccounts = () => S.config.games.filter((g) => g.preset === 'pokeidle').flatMap((g) => g.accounts.map((a) => ({ g, a, key: keyOf(g, a) })));
const PVP_NICKS = 'idlehub.pvpNicks'; // nick digitado por conta, para quando o jogo ainda não mandou o dele
const pvpNicks = () => {
  try {
    return JSON.parse(localStorage.getItem(PVP_NICKS)) || {};
  } catch {
    return {};
  }
};
function pvpNickSave(key, nick) {
  try {
    localStorage.setItem(PVP_NICKS, JSON.stringify({ ...pvpNicks(), [key]: nick }));
  } catch {}
}

// Pasta escolhida para as sugestões, por conta (fica na interface, como o nick).
const PVP_POOLS = 'idlehub.pvpPools';
const pvpPools = () => {
  try {
    return JSON.parse(localStorage.getItem(PVP_POOLS)) || {};
  } catch {
    return {};
  }
};
function pvpPoolSave(key, pool) {
  try {
    localStorage.setItem(PVP_POOLS, JSON.stringify({ ...pvpPools(), [key]: pool }));
  } catch {}
}

async function loadPvp(key, { refresh = false } = {}) {
  S.pvp = { key, loading: true, data: S.pvp?.key === key ? S.pvp.data : null };
  if (S.view.kind === 'pvp') renderContent();
  const r = await api.pokePvp({ key, nick: pvpNicks()[key] || '', refresh, pool: pvpPools()[key] || null });
  if (S.view.kind !== 'pvp' || S.view.key !== key) return;
  S.pvp = { key, data: r };
  renderContent();
}

// Os números do elo ficam no topo do conteúdo (pvpHero), maiores; o cabeçalho só tem o título e as abas.
const pvpStats = () => '';

const TYPE_PT = {
  NORMAL: 'Normal', FIRE: 'Fogo', WATER: 'Água', ELECTRIC: 'Elétrico', GRASS: 'Planta', ICE: 'Gelo', FIGHTING: 'Lutador', POISON: 'Veneno', GROUND: 'Terra',
  FLYING: 'Voador', PSYCHIC: 'Psíquico', BUG: 'Inseto', ROCK: 'Pedra', GHOST: 'Fantasma', DRAGON: 'Dragão', DARK: 'Sombrio', STEEL: 'Aço', FAIRY: 'Fada',
};
const TYPE_ORDER = Object.keys(TYPE_PT);
const typeName = (t) => TYPE_PT[t] || t;
const typeChips = (types = []) => `<span class="pvp-types">${types.map((t) => `<span class="pvp-type">${esc(typeName(t))}</span>`).join('')}</span>`;
const pct = (v) => `${Math.round((v || 0) * 100)}%`;
const cap = (t) => String(t).charAt(0).toUpperCase() + String(t).slice(1); // frase começa com maiúscula
const pvpName = (name, shiny) => `<span class="pvp-name">${shiny ? `<wa-icon name="star" class="pvp-shiny" label="Shiny"></wa-icon>` : ''}<b>${esc(name)}</b></span>`;
const pvpList = (list) => list.map(esc).join(', ');
// Etiqueta discreta (ícone + texto, sem fundo): warn, ok, muted, brand.
const pvpTag = (kind, ico, text, title = '') => `<span class="pvp-tag ${kind}"${title ? ` title="${esc(title)}"` : ''}>${icon(ico)}${esc(text)}</span>`;

function renderPvp(c) {
  c.style.gridTemplateColumns = '1fr';
  c.style.gridTemplateRows = '1fr';
  const key = S.view.key;
  const st = S.pvp?.key === key ? S.pvp : null;
  const empty = (ico, title, text, extra = '') => `<div class="empty">${icon(ico)}<h2>${title}</h2>${text ? `<p>${text}</p>` : ''}${extra}</div>`;
  if (!pvpAccounts().some((x) => x.key === key)) return (c.innerHTML = empty('trophy', 'Nenhuma conta do PokeIdle', 'Adicione uma conta do PokeIdle para ver as sugestões de PvP.'));
  const d = st?.data;
  if (st?.askNick || (d && !d.ok && d.needNick)) {
    const nick = pvpNicks()[key] || '';
    c.innerHTML = `<div class="pvp"><div class="pvp-nick">
      ${icon('trophy')}<h2>Qual é o seu nick no PokeIdle?</h2>
      <p class="meta">O IdleHub pega o nick sozinho quando a conta está acordada e carregada. Enquanto isso, digite aqui: os números vêm do tracker público do jogo (pokeidle.io/tracker).</p>
      ${d?.error ? `<wa-callout variant="warning" size="s"><wa-icon slot="icon" name="triangle-exclamation"></wa-icon>${esc(d.error)}</wa-callout>` : ''}
      <div class="pvp-nick-row"><wa-input id="pvp-nick" label="Nick" value="${esc(nick)}" placeholder="Ex.: loro7"></wa-input>
      <wa-button variant="brand" data-action="pvp-nick"><wa-icon slot="start" name="magnifying-glass"></wa-icon>Ver análise</wa-button></div>
    </div></div>`;
    return;
  }
  if (!d)
    return (c.innerHTML = empty('hourglass-half', 'Lendo o tracker do PokeIdle…', 'Na primeira vez demora um pouco: o IdleHub lê o seu histórico, o meta do seu elo e os times dos 100 primeiros do ranking. Depois fica guardado por 1 hora.'));
  if (!d.ok)
    return (c.innerHTML = empty('triangle-exclamation', 'Não deu para montar a análise', esc(d.error), `<wa-button variant="brand" data-action="pvp-refresh"><wa-icon slot="start" name="rotate-right"></wa-icon>Tentar de novo</wa-button>`));
  const top = c.querySelector('.pvp')?.scrollTop || 0; // trocar de pasta não volta a tela para o topo
  c.innerHTML = `<div class="pvp">${pvpBody(d, st.loading)}</div>`;
  c.querySelector('.pvp').scrollTop = top;
}

// Explicação de cada card: botão (i) no título abre e fecha (S.pvpInfo lembra enquanto o app está aberto).
S.pvpInfo = new Set();
const PVP_INFO = {
  team: [
    'Os 5 são os da sua <b>última partida ranqueada</b> no tracker (pode ser um time diferente do da hunt).',
    'Cada um é ligado ao pokémon da sua mochila: se você tem duas cópias da espécie, vale a da equipe; se nenhuma estiver na equipe, a mais forte.',
    '<b>Nível</b> vem do jogo. <b>Parte do dano</b>, <b>Sobrevive</b> e <b>Abates por luta</b> vêm do tracker, somando todas as partidas da temporada com aquele pokémon.',
    '<b>Força</b>: estimada pelo IdleHub com a fórmula do próprio jogo. O PvP luta num nível comprimido (até 150 fica igual; acima, 150 × (nível ÷ 150)<sup>0,45</sup>: o nível 2.444 vira 527) e a força cresce com o maior ataque × HP × a média das defesas nesse nível. O golpe usado fica de fora, porque ele não vem nas mensagens do jogo. Por isso ela serve para comparar os seus pokémon entre si (100% = o mais forte do time), mas não é o número ⚔ do jogo.',
    '<b>Nota</b>: 100 é a média do time. A parte do dano pesa 60%, sobreviver 20% e abater 20%. Com menos de 50 partidas fica sem nota. <b>Elo fraco</b> é quem tem a menor nota.',
  ],
  cand: [
    'Olha os pokémon da pasta escolhida no topo (uma linha por espécie, a cópia mais forte), tirando quem já está no time.',
    'Fica de fora quem tem menos da metade da força de quem sai.',
    'A ordem multiplica três coisas: a <b>força</b> comparada com quem sai; os <b>tipos contra os seus counters</b> (quanto ele aguenta os ataques deles e quanto bate forte neles, na média de todos); e o <b>dano dessa espécie no seu elo</b>, comparado com a espécie do meio do meta (entre metade e o dobro).',
    'Os motivos embaixo de cada nome explicam a posição.',
  ],
  megas: [
    'Cruza a pasta escolhida (e sempre o seu time) com a lista de Megas do jogo.',
    '<b>Quanto o Mega rende</b>: no meta do seu elo, o dano por luta da forma Mega dividido pelo da forma normal. Se o Mega não aparece no meta, conta 3x (a média da temporada).',
    'A pedra e os fragmentos vêm da sua mochila. Pokémon shiny usa a pedra e os fragmentos de shiny.',
    'A ordem é força × quanto o Mega rende. Quem já está no time pesa 20% a mais: o Mega dele não precisa de vaga nem de upar outro pokémon do zero.',
  ],
  counters: [
    'São os adversários contra quem você ganha <b>menos de 47%</b> (número do tracker).',
    '<b>Pega forte em</b>: quem do seu time toma dano dobrado de algum tipo do adversário, pela tabela de tipos do PokeIdle.',
    'Embaixo, os tipos que pegam forte em 2 ou mais do seu time. O botão <b>Tabela de tipos</b> no topo mostra tudo.',
  ],
  levels: [
    'Compara o seu time e o melhor candidato pelo ganho de força a cada nível (média dos próximos 100 níveis).',
    'Atributo alto com nível baixo sobe mais rápido. O primeiro fica com 100 e os outros em relação a ele.',
  ],
  tops: [
    'Os pokémon que cada um dos 100 primeiros do ranking (o top que paga gemas) usou em pelo menos 200 partidas.',
    'A ordem é por quantos deles usam, depois pelo dano por luta. As vitórias são a média entre eles.',
    '<b>Você possui</b>: você tem a espécie, ou a forma normal de um Mega.',
  ],
};

function pvpBody(d, loading = false) {
  const r = d.result;
  const card = (id, title, body) => {
    const open = S.pvpInfo.has(id);
    return `<section class="pvp-card"><header><h2>${title}</h2>
      <button class="pvp-info-btn ${open ? 'on' : ''}" data-action="pvp-info" data-id="${id}" aria-expanded="${open}" title="${open ? 'Esconder' : 'Como funciona'}">${icon('circle-info', 'Como funciona')}</button></header>
      ${open ? `<wa-callout variant="neutral" size="s" class="pvp-explain"><wa-icon slot="icon" name="circle-info"></wa-icon><ul>${PVP_INFO[id].map((x) => `<li>${x}</li>`).join('')}</ul></wa-callout>` : ''}
      ${body}</section>`;
  };
  const row = (cells, cls = '') => `<div class="pvp-row ${cls}">${cells.map((x) => `<span>${x}</span>`).join('')}</div>`;
  const dash = '<span class="meta">—</span>';
  const notes = r.notes.map((n) => `<wa-callout variant="neutral" size="s"><wa-icon slot="icon" name="circle-info"></wa-icon>${esc(n)}</wa-callout>`).join('');

  const team = card(
    'team',
    'Seu time no PvP',
    `<div class="pvp-table pvp-team">${row(['Pokémon', 'Nível', 'Força', 'Parte do dano', 'Sobrevive', 'Abates por luta', 'Nota'], 'pvp-head meta')}
      ${r.team
        .map((t) =>
          row(
            [
              `${pvpName(t.name, t.shiny)}${typeChips(t.types)}${t.weak ? pvpTag('warn', 'triangle-exclamation', 'Elo fraco', 'Menor nota do time') : ''}`,
              t.level ? `<span class="num">${fmt(t.level)}</span>` : dash,
              t.forcePct ? `<span class="num">${t.forcePct}%</span>` : dash,
              `<span class="num">${pct(t.share)}</span>`,
              `<span class="num">${pct(t.survival)}</span>`,
              `<span class="num">${fmt(Math.round(t.kpe * 10) / 10)}</span>`,
              t.score != null ? `<b class="num">${t.score}</b>` : '<span class="meta" title="Poucas partidas para dar nota">—</span>',
            ],
            t.weak ? 'weak' : '',
          ),
        )
        .join('')}</div>`,
  );

  const counters = r.counters.length
    ? card(
        'counters',
        'Contra quem você mais perde',
        `<div class="pvp-table pvp-counters">${row(['Adversário', 'Partidas', 'Suas vitórias', 'Pega forte em'], 'pvp-head meta')}
        ${r.counters.map((x) => row([`${pvpName(x.name)}${typeChips(x.types)}`, `<span class="num">${fmt(x.matches)}</span>`, `<span class="num">${pct(x.winrate)}</span>`, x.hits.length ? pvpList(x.hits) : '<span class="meta">Ninguém</span>'])).join('')}</div>
        ${r.teamWeak.length ? `<p class="meta">Tipos que pegam forte em 2 ou mais do time: ${r.teamWeak.map((w) => `<b>${esc(typeName(w.type))}</b> (${pvpList(w.members)})`).join(' · ')}.</p>` : ''}
        ${r.gameChart ? '' : '<p class="meta">Tipos pela tabela dos jogos de Pokémon: com a conta acordada, o IdleHub usa a tabela do próprio PokeIdle.</p>'}`,
      )
    : '';

  const cand = r.weakest
    ? card(
        'cand',
        `Quem entraria no lugar do ${esc(r.weakest)}`,
        r.candidates.length
          ? `<ol class="pvp-list">${r.candidates
              .map((x) => `<li><div class="pvp-li-head">${pvpName(x.name, x.shiny)}${typeChips(x.types)}</div>
                <span class="meta">${esc([`Nível ${fmt(x.level)}`, `força ${x.forcePct}% do mais forte do time (${x.powerVsOut}% de quem sai)`, ...x.reasons].map(cap).join(' · '))}</span></li>`)
              .join('')}</ol>`
          : `<p class="meta">${r.hasGame ? 'Ninguém da pasta escolhida chega perto da força dele. Escolha outra pasta no topo ou, por enquanto, upe quem já está no time.' : 'Acorde a conta do PokeIdle e espere ela carregar: a lista sai da sua mochila.'}</p>`,
      )
    : '';

  const megas = r.megas.length
    ? card(
        'megas',
        'Megas que mais valem a pena',
        `<ol class="pvp-list">${r.megas
          .map((m) => {
            const parts = [`Força ${m.forcePct}% do mais forte do time`, `O Mega bate cerca de ${fmt(m.gain)}x a forma normal${m.megaDpe ? ` (${fmtBig(m.megaDpe)} de dano por luta no seu elo)` : ''}`];
            if (m.tops) parts.push(`${m.tops} dos ${r.topsCount} primeiros usam`);
            if (m.stone) parts.push(`Pedra: ${m.stone}`);
            if (m.fragments?.cost) parts.push(`${m.fragments.name || 'Fragmentos'}: ${fmt(m.fragments.have)} de ${fmt(m.fragments.cost)}`);
            return `<li><div class="pvp-li-head">${pvpName(m.name, m.shiny)}<span class="pvp-arrow">${icon('arrow-right')}</span><b>${esc(m.mega)}</b>
                ${m.hasStone ? pvpTag('ok', 'check', 'Tem a pedra') : pvpTag('muted', 'gem', 'Sem a pedra')}${m.inTeam ? pvpTag('brand', 'users', 'No time') : ''}</div>
              <span class="meta">${esc(parts.join(' · '))}</span></li>`;
          })
          .join('')}</ol>`,
      )
    : '';

  const levels = r.levels.length
    ? card(
        'levels',
        'Ordem para upar nas casas',
        `<ol class="pvp-list">${r.levels.map((x) => `<li><div class="pvp-li-head"><b>${esc(x.name)}</b>${x.inTeam ? '' : pvpTag('muted', 'user-plus', 'Candidato', 'Melhor candidato para entrar no time')}</div><span class="meta num">${esc(`Ganho por nível: ${x.gainPct}${x.gainPct === 100 ? ' (o que mais sobe)' : ''} · Nível ${fmt(x.level)}`)}</span></li>`).join('')}</ol>
        ${r.housed.length ? `<p class="meta">Nas casas agora: ${pvpList(r.housed)}.</p>` : ''}`,
      )
    : '';

  const tops = r.topPicks.length
    ? card(
        'tops',
        `O que os ${r.topsCount} primeiros do ranking usam`,
        `<div class="pvp-table pvp-tops">${row(['#', 'Pokémon', 'Jogadores', 'Dano por luta', 'Vitórias', 'Você possui'], 'pvp-head meta')}
        ${r.topPicks.map((x, i) => row([`<span class="num meta">${i + 1}</span>`, `${pvpName(x.name)}${typeChips(x.types)}`, `<span class="num">${x.players} de ${r.topsCount}</span>`, `<span class="num">${fmtBig(x.dpe)}</span>`, `<span class="num">${pct(x.winrate)}</span>`, x.owned ? `<span class="pvp-check">${icon('check', 'Você possui')}</span>` : dash])).join('')}</div>`,
      )
    : '';

  const at = new Date(d.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `${pvpHero(d, loading)}${notes}${team}<div class="pvp-cols">${cand}${megas}</div><div class="pvp-cols">${counters}${levels}</div>${tops}
    <p class="meta pvp-foot">Nick <b>${esc(d.nick)}</b> (${d.fromGame ? 'lido do jogo' : `digitado · <a href="#" data-action="pvp-nick-change">trocar</a>`}) · Dados do tracker do PokeIdle às ${at} ·
      <a href="#" data-action="notice-open" data-link="https://pokeidle.io/tracker/j/${encodeURIComponent(d.nick)}">Abrir no tracker</a>.
      Sugestões, não garantia: o jogo junta pessoas de poder parecido.</p>`;
}

// Topo do conteúdo: o elo grande e os números da temporada, a pasta das sugestões e o mapa de tipos.
function pvpHero(d, loading) {
  const rk = d.rank;
  const r = d.result;
  const label = rk.label ? rk.label.replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : '—';
  const stat = (name, value, sub = '') => `<div class="pvp-stat"><span class="form-label">${name}</span><b class="num">${value}</b>${sub ? `<span class="meta num">${sub}</span>` : ''}</div>`;
  const poolSel = r.pools?.length
    ? `<wa-select size="s" id="pvp-pool" label="Pokémon para as sugestões" value="${esc(r.pool ? `${r.pool.kind}:${r.pool.id ?? ''}` : 'all:')}" ${loading ? 'disabled' : ''}>
        ${r.pools.map((p) => `<wa-option value="${esc(`${p.kind}:${p.id ?? ''}`)}">${esc(p.label)} (${fmt(p.count)})</wa-option>`).join('')}</wa-select>`
    : '';
  return `<section class="pvp-hero">
    <div class="pvp-tier">${icon('trophy')}<div><span class="form-label">Elo</span><b>${esc(label)}</b></div></div>
    ${rk.points != null ? stat('Pontos', fmt(rk.points)) : ''}
    ${rk.position != null ? stat('Posição', `#${fmt(rk.position)}`) : ''}
    ${rk.winrate != null ? stat('Vitórias', pct(rk.winrate), `${fmt(rk.wins || 0)} V · ${fmt(rk.losses || 0)} D`) : ''}
    <div class="pvp-hero-actions">${poolSel}
      <wa-button size="s" appearance="outlined" variant="brand" data-action="pvp-types"><wa-icon slot="start" name="table-cells"></wa-icon>Tabela de tipos</wa-button></div>
  </section>`;
}

// ----- Tabela de tipos (janela): escolha um tipo ou um pokémon do time e veja contra quem ele é forte ou fraco.
function pvpTypesHtml(dr) {
  const r = S.pvp?.data?.result;
  const chart = r?.typeChart || {};
  const mult = (atk, def) => def.reduce((m, t) => {
    const v = chart?.[atk]?.[t];
    return m * (v === undefined || v === null ? 1 : Number(v));
  }, 1);
  const sel = dr.sel || { types: [r?.team?.[0]?.types?.[0] || 'FIRE'], label: '' };
  const isSel = (types) => types.join() === sel.types.join();
  const chipBtn = (types, label, extra = '') =>
    `<button class="pvp-tchip ${isSel(types) ? 'on' : ''}" data-action="pvp-types-pick" data-types="${types.join(',')}" data-label="${esc(label)}">${extra}${esc(label)}</button>`;
  const teamBtns = (r?.team || []).filter((t) => t.types?.length).map((t) => chipBtn(t.types, t.name, t.shiny ? icon('star') : '')).join('');
  const typeBtns = TYPE_ORDER.map((t) => chipBtn([t], typeName(t))).join('');

  // Defesa: quanto cada tipo de ataque causa nesse tipo (ou dupla de tipos do pokémon).
  const def = TYPE_ORDER.map((a) => [a, mult(a, sel.types)]);
  const group = (title, list, cls) => `<div class="pvp-tgroup ${cls}"><span class="form-label">${title}</span>${list.length ? `<div class="pvp-types">${list.map((t) => `<span class="pvp-type">${esc(typeName(t))}</span>`).join('')}</div>` : '<span class="meta">Nenhum</span>'}</div>`;
  const defBlock = `${group('Toma 4x de', def.filter(([, m]) => m >= 4).map(([a]) => a), 'bad')}
    ${group('Toma 2x de', def.filter(([, m]) => m === 2).map(([a]) => a), 'bad')}
    ${group('Aguenta (½ ou menos)', def.filter(([, m]) => m > 0 && m < 1).map(([a]) => a), 'good')}
    ${group('Não toma dano de', def.filter(([, m]) => m === 0).map(([a]) => a), 'good')}`;
  // Ataque: com os tipos dele, contra quem bate forte (o melhor dos tipos).
  const best = (d) => Math.max(...sel.types.map((a) => mult(a, [d])));
  const atkBlock = `${group('Bate 2x em', TYPE_ORDER.filter((d) => best(d) >= 2), 'good')}
    ${group('Bate fraco (½) em', TYPE_ORDER.filter((d) => best(d) > 0 && best(d) < 1), 'bad')}
    ${group('Não causa dano em', TYPE_ORDER.filter((d) => best(d) === 0), 'bad')}`;

  // Tabela completa: linha = quem ataca, coluna = quem defende. Linha e colunas do escolhido ficam acesas.
  const cell = (a, d) => {
    const m = mult(a, [d]);
    const cls = m >= 2 ? 'x2' : m === 0 ? 'x0' : m < 1 ? 'xh' : '';
    const txt = m >= 2 ? '2' : m === 0 ? '0' : m < 1 ? '½' : '';
    return `<span class="pvp-cell ${cls} ${sel.types.includes(a) ? 'row-on' : ''} ${sel.types.includes(d) ? 'col-on' : ''}" title="${esc(`${typeName(a)} atacando ${typeName(d)}: ${m === 0.5 ? '½' : fmt(m)}x`)}">${txt}</span>`;
  };
  const head = TYPE_ORDER.map((d) => `<span class="pvp-th ${sel.types.includes(d) ? 'col-on' : ''}" title="${esc(typeName(d))}">${esc(typeName(d).slice(0, 3))}</span>`).join('');
  const grid = TYPE_ORDER.map((a) => `<span class="pvp-th row ${sel.types.includes(a) ? 'row-on' : ''}">${esc(typeName(a))}</span>${TYPE_ORDER.map((d) => cell(a, d)).join('')}`).join('');

  const name = sel.label || sel.types.map(typeName).join(' / ');
  return `<div class="form pvp-typemap">
      ${teamBtns ? `<div class="form-block"><span class="form-label">Seu time</span><div class="pvp-tchips">${teamBtns}</div></div>` : ''}
      <div class="form-block"><span class="form-label">Tipos</span><div class="pvp-tchips">${typeBtns}</div></div>
      <div class="pvp-tsum">
        <div class="pvp-tcol"><h3>${esc(name)} defendendo</h3>${defBlock}</div>
        <div class="pvp-tcol"><h3>${esc(name)} atacando</h3>${atkBlock}</div>
      </div>
      <div class="form-block"><span class="form-label">Tabela completa: linha ataca, coluna defende</span>
        <div class="pvp-grid"><span class="pvp-th corner"></span>${head}${grid}</div>
        <p class="meta">2 = dano dobrado · ½ = metade · 0 = não causa dano · vazio = normal. ${r?.gameChart ? 'Tabela do próprio PokeIdle.' : 'Tabela dos jogos de Pokémon (com a conta acordada, o IdleHub usa a do PokeIdle).'}</p>
      </div>
    </div>
    <wa-button slot="footer" variant="brand" data-dialog="close">Fechar</wa-button>`;
}

// Precificador (src/main/pokemarket.js): faixas das vendas vistas no histórico do Mercado.
const TREND = { up: ['arrow-trend-up', 'subindo'], down: ['arrow-trend-down', 'caindo'], flat: ['minus', 'estável'] };
function marketHtml(list) {
  const head = `<span class="form-label">Preços no Mercado</span>`;
  if (!list.length)
    return `<div class="form-block">${head}<p class="meta">Abra o histórico do Mercado no jogo (em qualquer conta): o IdleHub guarda as vendas que aparecem e mostra aqui quanto pedir.</p></div>`;
  const cur = (c) => (c === 'orb' ? 'orbs' : 'ouro');
  const row = (m) => `<div class="mkt-row">
      <span class="mkt-name">${m.shiny ? `${icon('star', 'Shiny')} ` : ''}${esc(m.name)}</span>
      <span class="num" title="Vender rápido">${fmtBig(m.p25)}</span>
      <span class="num" title="Preço justo"><b>${fmtBig(m.p50)}</b></span>
      <span class="num" title="Lucro máximo">${fmtBig(m.p75)}</span>
      <span class="meta">${cur(m.cur)}</span>
      <span class="meta num" title="${m.liquid ? 'Vende fácil' : 'Poucas vendas: os preços são só uma ideia'}">${m.week} em 7 dias</span>
      <span class="meta mkt-trend ${m.trend}">${icon(TREND[m.trend][0])}${TREND[m.trend][1]}</span>
    </div>`;
  return `<div class="form-block">${head}
      <div class="mkt-row mkt-head meta"><span>Espécie ou item</span><span>Rápido (P25)</span><span>Justo (P50)</span><span>Máximo (P75)</span><span>Moeda</span><span>Vendas</span><span>Tendência</span></div>
      ${list.map(row).join('')}
      <p class="meta">Das vendas vistas nos últimos 30 dias. Pokémon de nível, IV e qualidade bem diferentes podem valer outra coisa.</p>
    </div>`;
}

function perfHtml(d) {
  const h = S.perf;
  if (!h) return `<div class="empty">${icon('gauge-high')}<p>Carregando…</p></div>`;
  const cur = h.current;
  const limit = Number(S.config.settings.memoryLimitMB) || 0;
  const memHeavy = limit > 0 ? Math.round(limit * 0.8) : 1024;
  const cpuHeavy = Math.max(1, Math.round(80 / (h.cores || 1)));

  const cells = (v, live = true) =>
    live ? `<span class="num">${fmtCpu(v.cpu)}</span><span class="num">${fmtMem(v.mem)}</span>` : '<span class="meta num">—</span><span class="meta num">—</span>';
  const row = ({ sel, name, v, live = true, heavy = false, sub = false, note = '' }) =>
    `<button class="perf-row ${sub ? 'sub' : ''} ${heavy ? 'heavy' : ''}" data-action="perf-select" data-sel="${esc(sel)}" aria-pressed="${sel === d.sel}">
      <span class="perf-name">${name}${heavy ? '<wa-badge variant="warning" pill>Pesada</wa-badge>' : ''}${note ? `<span class="meta">${esc(note)}</span>` : ''}</span>${cells(v, live)}</button>`;

  const labels = { '@app': 'App inteiro', '@other': 'Janela, Painel e outros processos' };
  let rows = row({ sel: '@app', name: '<b>App inteiro</b>', v: cur.app });
  for (const g of S.config.games) {
    const badge = `<span class="game-badge" style="background:${g.color}">${esc(g.short)}</span>`;
    labels[`@game:${g.id}`] = g.name;
    rows += row({ sel: `@game:${g.id}`, name: `${badge}<b>${esc(g.name)}</b>`, v: cur.games[g.id] || { cpu: 0, mem: 0 } });
    for (const a of g.accounts) {
      const key = keyOf(g, a);
      const r = rtOf(key, a);
      labels[key] = `${g.name} · ${a.name}`;
      const live = !asleep(g, a) && !!r.live;
      const note = live ? '' : g.off ? 'jogo desligado' : a.sleeping ? 'dormindo' : STATUS[r.status] || '';
      rows += row({ sel: key, name: esc(a.name), v: cur.accounts[key] || { cpu: 0, mem: 0 }, live, heavy: !!r.heavy, sub: true, note });
    }
  }
  rows += row({ sel: '@other', name: esc(labels['@other']), v: cur.other });

  const sel = labels[d.sel] ? d.sel : '@app';
  const pts = h.series[sel] || [];
  return `<div class="form">
    <div class="perf-table">
      <div class="perf-row perf-head"><span class="form-label">Quem</span><span class="form-label">CPU</span><span class="form-label">Memória</span></div>
      ${rows}
    </div>
    <div class="form-block">
      <span class="form-label">Última hora · ${esc(labels[sel])}</span>
      ${lineChart(pts, 1, h, { title: 'CPU (% do PC)', floor: 5, fmtV: fmtCpu })}
      ${lineChart(pts, 2, h, { title: 'Memória', floor: 256, fmtV: fmtMem })}
    </div>
    <wa-callout variant="neutral" size="s"><wa-icon slot="icon" name="circle-info"></wa-icon>
      A CPU é a parte do PC inteiro que a conta usa (como no Gerenciador de Tarefas). Clique numa linha para ver o gráfico dela.
      Uma conta aparece como <b>Pesada</b> (em amarelo) quando passa de <b>${fmt(memHeavy)} MB</b> de memória
      ${limit > 0 ? '(80% do limite das Configurações)' : '(sem limite nas Configurações)'} ou quando usa em média
      <b>${cpuHeavy}% do PC</b> (quase um núcleo cheio) por um minuto. O histórico se apaga ao fechar o IdleHub.</wa-callout>
  </div>
  <wa-button slot="footer" variant="brand" data-dialog="close">Fechar</wa-button>`;
}

// ---------------------------------------------------------------- ações
// Qualquer erro inesperado vira um aviso (em vez de falhar calado) e o botão nunca fica preso carregando.
async function onAction(act, el) {
  try {
    await runAction(act, el);
  } catch (err) {
    console.error(err);
    toast('Algo deu errado. Tente de novo.');
  } finally {
    if (el.loading) el.loading = false;
  }
}

async function runAction(act, el) {
  const key = el.dataset.key || el.closest('[data-key]')?.dataset.key;
  const id = el.dataset.id;
  switch (act) {
    case 'view-panel':
      S.view = { kind: 'panel' };
      return render();
    case 'panel-restart':
      S.idlelive = await api.idleliveAction('restart');
      return render();
    case 'idledeck-open':
      return idledeckOpen();
    case 'idledeck-import':
      return idledeckImport(el);
    case 'idlelive-import': {
      el.loading = true;
      const r = await api.idleliveImport();
      el.loading = false;
      if (r.canceled) return;
      if (!r.ok) return toast(r.error);
      if (r.autostartMoved) S.openAtLogin = true;
      closeModal();
      S.view = { kind: 'panel' };
      render();
      return toast(`Pronto! Importei ${r.files.length} arquivos. O Painel está abrindo com as suas contas.`, 'info');
    }
    case 'view-all':
      S.view = { kind: 'all' };
      return render();
    case 'view-game':
      S.view = { kind: 'game', gameId: id };
      return render();
    case 'view-pvp': {
      const list = pvpAccounts();
      const k = key && list.some((x) => x.key === key) ? key : S.view.kind === 'pvp' ? S.view.key : list[0]?.key;
      if (!k) return;
      S.view = { kind: 'pvp', key: k };
      render();
      return loadPvp(k);
    }
    case 'pvp-refresh':
      return S.view.kind === 'pvp' && loadPvp(S.view.key, { refresh: true });
    case 'pvp-nick': {
      const nick = $('#pvp-nick')?.value?.trim();
      if (!nick || S.view.kind !== 'pvp') return;
      pvpNickSave(S.view.key, nick);
      return loadPvp(S.view.key, { refresh: true });
    }
    case 'pvp-info':
      S.pvpInfo.has(id) ? S.pvpInfo.delete(id) : S.pvpInfo.add(id);
      return renderContent();
    case 'pvp-types':
      return openModal('pvp-types', { sel: null });
    case 'pvp-types-pick':
      S.modal.draft.sel = { types: el.dataset.types.split(','), label: el.dataset.label };
      return renderModalBody();
    case 'pvp-nick-change':
      if (S.view.kind !== 'pvp') return;
      S.pvp = { key: S.view.key, askNick: true };
      return renderContent();
    case 'poke-stats':
      S.poke = null;
      openModal('poke', { key });
      return refreshPoke(true);
    case 'layout':
      setLayoutPref({ mode: id });
      renderTop();
      renderContent();
      return updateRuntime();
    case 'feature':
      setLayoutPref({ featured: key });
      renderContent();
      return updateRuntime();
    case 'focus':
      return focusAccount(key);
    case 'rail-focus':
      return focusAccount(key);
    case 'game-up':
      return moveGame(id, -1);
    case 'game-down':
      return moveGame(id, 1);
    case 'rail-game':
      // Clicar no jogo mostra as contas dele lado a lado e, com a barra aberta, abre (ou fecha) a lista dele.
      if (S.view.kind !== 'game' || S.view.gameId !== id) {
        S.view = { kind: 'game', gameId: id };
        render();
      }
      return railToggleGame(id);
    case 'rail-toggle':
      return railSetExpanded(!railX.expanded);
    case 'back':
      S.view = S.view.back || { kind: 'all' };
      return render();
    case 'acc-toggle':
      return toggleAccounts(el);
    case 'ext-page': {
      const r = await api.extPage(key, id);
      return r.ok ? undefined : toast(r.error);
    }
    case 'reload':
    case 'optimize':
    case 'home':
    case 'devtools':
    case 'clear-cache':
    case 'sleep':
    case 'wake':
    case 'popout':
    case 'popin':
      await api.accountAction(key, act);
      if (act === 'optimize') toast('Otimizando a conta…', 'info');
      if (act === 'clear-cache') toast('Cache do site limpo. Recarregando a conta…', 'info');
      if (act === 'sleep' || act === 'wake') await refreshConfig();
      if (act === 'sleep' && S.view.kind === 'focus') S.view = S.view.back || { kind: 'all' };
      return render();
    case 'game-wake':
    case 'game-sleep':
    case 'game-reload':
    case 'game-optimize':
      el.loading = true;
      await api.gameAction(id || null, { 'game-wake': 'wake-all', 'game-sleep': 'sleep-all', 'game-reload': 'reload-all', 'game-optimize': 'optimize-all' }[act]);
      if (act === 'game-optimize') toast('Otimizando as contas, uma por vez…', 'info');
      await refreshConfig();
      return render();
    case 'game-off':
    case 'game-on': {
      const g = gameById(id);
      if (!g) return;
      el.loading = true;
      await api.gameAction(g.id, act === 'game-off' ? 'off' : 'on');
      await refreshConfig();
      // A conta aberta era deste jogo: volta para a tela de antes (lá aparece o aviso de jogo desligado).
      if (act === 'game-off' && S.view.kind === 'focus' && S.view.gameId === g.id) S.view = S.view.back || { kind: 'all' };
      toast(act === 'game-off' ? `${g.name} desligado. As contas pararam.` : `${g.name} ligado. As contas estão abrindo…`, 'info');
      return render();
    }
    case 'add-game':
      return openModal('game', blankGame());
    case 'edit-game':
      return openModal('game', clone(gameById(id)));
    case 'open-settings':
      S.remote = await api.remoteStatus();
      await refreshConfig(); // o Mini-HUD pode ter sido ligado ou desligado pela bandeja ou pelo X dele
      return openModal('settings', { ...clone(S.config.settings), openAtLogin: S.openAtLogin });
    case 'remote-save': {
      const tg = el.dataset.channel === 'telegram';
      const ch = tg ? 'telegram' : 'discord';
      const input = $(`#dialog [data-remote-input="${ch}"]`);
      if (!input?.value.trim()) {
        input?.focus();
        return toast(tg ? 'Cole o token do bot do Telegram.' : 'Cole o link do webhook do Discord.');
      }
      collectSettings();
      const m = S.modal;
      el.loading = true;
      const r = await api.remoteSet(ch, input.value);
      el.loading = false;
      if (!r.ok) return toast(r.error);
      if (S.modal !== m) return; // a janela foi fechada enquanto salvava
      S.remote = r.status;
      S.config.settings = r.settings;
      S.modal.draft[tg ? 'notifyTelegram' : 'notifyDiscord'] = true;
      renderModalBody();
      return toast(tg ? 'Token salvo. Agora abra o bot no Telegram, mande /start e clique em Procurar conversa.' : 'Link salvo. Clique em Enviar teste para conferir.', 'info');
    }
    case 'remote-find': {
      collectSettings();
      const m = S.modal;
      el.loading = true;
      const r = await api.remoteFind('telegram');
      el.loading = false;
      if (!r.ok) return toast(r.error);
      if (S.modal !== m) return; // a janela foi fechada enquanto procurava
      S.remote = r.status;
      S.config.settings = r.settings;
      S.modal.draft.notifyTelegram = !!r.settings.notifyTelegram;
      renderModalBody();
      return toast('Conversa encontrada! Clique em Enviar teste para conferir.', 'info');
    }
    case 'remote-test': {
      const tg = el.dataset.channel === 'telegram';
      collectSettings();
      const m = S.modal;
      el.loading = true;
      const r = await api.remoteTest(tg ? 'telegram' : 'discord');
      el.loading = false;
      if (tg && r.status) {
        S.remote = r.status; // o teste pode ter achado a conversa sozinho
        S.config.settings = r.settings;
        if (S.modal === m) { // se a janela fechou no meio do teste, só o aviso abaixo
          S.modal.draft.notifyTelegram = !!r.settings.notifyTelegram;
          renderModalBody();
        }
      }
      return r.ok ? toast(`Teste enviado! Veja ${tg ? 'a conversa com o bot no Telegram' : 'o canal no Discord'}.`, 'info') : toast(r.error);
    }
    case 'remote-clear': {
      const tg = el.dataset.channel === 'telegram';
      if (!(await ask({
        title: tg ? 'Remover o token do Telegram?' : 'Remover o link do Discord?',
        text: tg
          ? 'Os avisos deixam de ir para o Telegram. Para voltar, é só colar o token de novo (ou criar outro bot no @BotFather).'
          : 'Os avisos deixam de ir para o Discord. Para voltar, é só colar o link de novo (ou criar outro webhook).',
        ok: 'Remover',
        danger: true,
      }))) return;
      collectSettings();
      const r = await api.remoteClear(tg ? 'telegram' : 'discord');
      if (!r.ok) return toast(r.error);
      S.remote = r.status;
      S.config.settings = r.settings;
      S.modal.draft[tg ? 'notifyTelegram' : 'notifyDiscord'] = false;
      renderModalBody();
      return toast(tg ? 'Token removido.' : 'Link removido.', 'info');
    }
    case 'daily-view': {
      collectSettings();
      el.loading = true;
      const s = await api.dailyPreview();
      el.loading = false;
      S.reopen = S.modal; // com o que a pessoa já mexeu: volta para cá ao fechar o resumo
      return openModal('away', s);
    }
    case 'daily-send': {
      el.loading = true;
      const r = await api.dailySend();
      el.loading = false;
      return r.ok ? toast('Resumo enviado! Veja o Discord ou o Telegram.', 'info') : toast(r.error);
    }
    case 'open-log':
      S.seenLog = Date.now();
      updateRail();
      return openModal('log');
    case 'open-perf':
      S.perf = await api.metricsHistory();
      S.perfAt = Date.now();
      return openModal('perf', { sel: '@app' });
    case 'perf-select':
      S.modal.draft.sel = el.dataset.sel;
      return renderModalBody();
    case 'open-data':
      return api.openData();


    case 'open-ext':
    case 'ext-cancel': {
      if (act === 'ext-cancel') await discardDraft(S.modal.draft);
      return backToExtensions();
    }
    case 'ext-tab':
      S.extTab = el.dataset.tab === 'scripts' ? 'scripts' : 'ext';
      return renderModalBody();
    case 'ext-add':
      return openModal('ext-add');
    case 'us-add':
      return openModal('us-add', {});
    case 'us-analyze-url': {
      const input = $('#dialog [data-f="us-input"]');
      if (!input?.value.trim()) {
        input?.focus();
        return toast('Cole o link do script (Greasy Fork, OpenUserJS ou GitHub).');
      }
      el.loading = true;
      const r = await api.usPrepareUrl(input.value);
      el.loading = false;
      return showExtResult(r, 'install');
    }
    case 'us-analyze-code': {
      const d = S.modal.draft;
      const code = $('#dialog [data-f="us-code"]');
      if (!code?.value.trim()) {
        code?.focus();
        return toast('Cole o código do script.');
      }
      el.loading = true;
      const r = d.updateId ? await api.usPrepareUpdateCode(d.updateId, code.value) : await api.usPrepareCode(code.value);
      el.loading = false;
      return showExtResult(r, d.updateId ? 'update' : 'install');
    }
    case 'us-update': {
      el.loading = true;
      const r = await api.usPrepareUpdate(id);
      el.loading = false;
      return showExtResult(r, 'update');
    }
    case 'us-update-paste':
      return openModal('us-add', { updateId: id, name: el.dataset.name });
    case 'us-rollback': {
      if (!(await ask({ title: `Voltar para a versão ${el.dataset.version}?`, text: 'As contas onde o script roda recarregam. Dá para voltar para a versão nova depois.', ok: 'Voltar para ela' }))) return;
      const r = await api.usRollback(id);
      if (!r.ok) return toast(r.error);
      await backToExtensions();
      return toast('Voltei para a versão anterior.', 'info');
    }
    case 'us-remove': {
      if (!(await ask({ title: `Remover ${el.dataset.name}?`, text: 'Ele sai de todas as contas (que recarregam) e o arquivo e os dados guardados dele são apagados. Dá para instalar de novo depois.', ok: 'Remover', danger: true }))) return;
      const r = await api.usRemove(id);
      if (!r.ok) return toast(r.error);
      await backToExtensions();
      return toast('Script removido.', 'info');
    }
    case 'ext-analyze': {
      const input = $('#dialog [data-f="ext-input"]');
      if (!input?.value.trim()) {
        input?.focus();
        return toast('Cole o link da extensão na Chrome Web Store.');
      }
      el.loading = true;
      const r = await api.extPrepareStore(input.value);
      el.loading = false;
      return showExtResult(r, 'install');
    }
    case 'ext-folder':
      return showExtResult(await api.extPickFolder(null), 'install');
    case 'ext-update': {
      el.loading = true;
      const r = el.dataset.source === 'store' ? await api.extPrepareUpdate(id) : await api.extPickFolder(id);
      el.loading = false;
      return showExtResult(r, 'update');
    }
    case 'ext-confirm': {
      const d = S.modal.draft;
      el.loading = true;
      const keys = $$('#dialog [data-ext-pick]').filter((c) => c.checked).map((c) => c.dataset.key);
      const sc = d.summary.kind === 'script';
      const r = d.mode === 'update' ? await (sc ? api.usConfirmUpdate : api.extConfirmUpdate)(d.token) : await (sc ? api.usConfirm : api.extConfirm)(d.token, keys);
      el.loading = false;
      if (!r.ok) return toast(r.error);
      S.extTab = sc ? 'scripts' : 'ext';
      await refreshConfig();
      await backToExtensions();
      render();
      if (sc) return toast(d.mode === 'update' ? 'Script atualizado.' : keys.length ? `Script instalado e ligado em ${keys.length} ${keys.length === 1 ? 'conta' : 'contas'}.` : 'Script instalado, desligado. Ligue nas contas que quiser.', 'info');
      return toast(d.mode === 'update' ? 'Extensão atualizada.' : keys.length ? `Extensão instalada e ligada em ${keys.length} ${keys.length === 1 ? 'conta' : 'contas'}.` : 'Extensão instalada, desligada. Ligue nas contas que quiser.', 'info');
    }
    case 'ext-rollback': {
      if (!(await ask({ title: `Voltar para a versão ${el.dataset.version}?`, text: 'As contas onde a extensão roda recarregam. Dá para voltar para a versão nova depois.', ok: 'Voltar para ela' }))) return;
      const r = await api.extRollback(id);
      if (!r.ok) return toast(r.error);
      await backToExtensions();
      return toast('Voltei para a versão anterior.', 'info');
    }
    case 'ext-remove': {
      if (!(await ask({ title: `Remover ${el.dataset.name}?`, text: 'Ela sai de todas as contas (que recarregam) e os arquivos dela são apagados. Dá para instalar de novo depois.', ok: 'Remover', danger: true }))) return;
      const r = await api.extRemove(id);
      if (!r.ok) return toast(r.error);
      await backToExtensions();
      return toast('Extensão removida.', 'info');
    }

    case 'onboard-done': {
      collectOnboard();
      const sel = S.modal.draft.filter((p) => p.on);
      for (const s of sel) if (!(await askOverLimit(s.name, S.presets.find((x) => x.preset === s.preset), s.accounts))) return;
      S.config = await api.onboard(sel);
      S.modal = null;
      S.view = { kind: 'all' };
      return render();
    }

    case 'preset-fill': {
      collectGame();
      const p = S.presets.find((x) => x.preset === el.dataset.preset);
      const d = S.modal.draft;
      Object.assign(d, {
        preset: p.preset, name: p.name, short: p.short, color: p.color, url: p.url || d.url,
        loggedOut: clone(p.loggedOut), sessionTaken: clone(p.sessionTaken), reconnecting: clone(p.reconnecting), watchers: clone(p.watchers),
        accounts: Array.from({ length: p.suggestedAccounts }, (_, i) => ({ id: '', name: `Conta ${i + 1}`, sleeping: false })),
      });
      return renderModalBody();
    }
    case 'acc-add':
      collectGame();
      if (!(await askOverLimit(S.modal.draft.name || 'este jogo', presetOf(S.modal.draft), S.modal.draft.accounts.length + 1))) return;
      S.modal.draft.accounts.push({ id: '', name: `Conta ${S.modal.draft.accounts.length + 1}`, sleeping: false, subpages: [] });
      return renderModalBody();
    case 'sub-toggle': {
      collectGame();
      const a = S.modal.draft.accounts[Number(el.dataset.i)];
      a.subOpen = !a.subOpen;
      return renderModalBody();
    }
    case 'sub-add': {
      collectGame();
      const a = S.modal.draft.accounts[Number(el.dataset.i)];
      a.subpages ||= [];
      if (a.subpages.length < MAX_SUBPAGES) a.subpages.push({ id: '', title: '', url: '', icon: 'globe' });
      return renderModalBody();
    }
    case 'sub-del':
      collectGame();
      S.modal.draft.accounts[Number(el.dataset.i)].subpages.splice(Number(el.dataset.s), 1);
      return renderModalBody();
    case 'sub-copy': {
      collectGame();
      const d = S.modal.draft;
      if (!(await ask({ title: 'Copiar para as outras contas?', text: 'As subpáginas das outras contas deste jogo são trocadas por estas. Vale quando você salvar o jogo.', ok: 'Copiar' }))) return;
      const from = d.accounts[Number(el.dataset.i)];
      for (const a of d.accounts) if (a !== from) a.subpages = from.subpages.map((sp) => ({ id: '', title: sp.title, url: sp.url, icon: sp.icon }));
      return renderModalBody();
    }
    // Abas da conta: o jogo ou uma subpágina. O processo principal cria a subpágina na primeira vez.
    case 'sub-tab':
    case 'sub-close': {
      const r = await (act === 'sub-tab' ? api.subpageSelect(key, id) : api.subpageClose(key, id));
      const acc = S.runtime.accounts[key];
      if (r && acc) {
        Object.assign(acc, r);
        refreshTiles();
      }
      return;
    }
    case 'acc-del': {
      collectGame();
      const d = S.modal.draft;
      const i = Number(el.dataset.i);
      const a = d.accounts[i];
      if (d.accounts.length <= 1) return toast('O jogo precisa de pelo menos uma conta.');
      if (a.id && !(await ask({ title: `Remover ${a.name}?`, text: 'O login salvo dessa conta é apagado quando você salvar o jogo. Dá para adicionar a conta de novo, mas vai ser preciso entrar nela outra vez.', ok: 'Remover', danger: true }))) return;
      d.accounts.splice(i, 1);
      return renderModalBody();
    }
    case 'w-add':
      collectGame();
      S.modal.draft.watchers.push({ id: '', name: 'Novo alerta', kind: 'text', selector: '', pattern: '', op: '>=', value: 0, enabled: true });
      return renderModalBody();
    case 'w-del':
      collectGame();
      S.modal.draft.watchers.splice(Number(el.dataset.i), 1);
      S.modal.pickInfo = null; // os números das linhas mudaram
      return renderModalBody();
    case 'w-pick': {
      collectGame();
      const d = S.modal.draft;
      if (!d.id) return toast('Salve o jogo primeiro. Depois é só editar o jogo e usar Escolher na tela.');
      const key = pickAccountKey(d);
      if (!key) return toast('Acorde uma conta deste jogo (e salve o jogo, se acabou de criar a conta) para escolher na tela.');
      return startPick(key, Number(el.dataset.i));
    }
    case 'pick-cancel':
      return api.pickCancel();
    case 'game-save': {
      collectGame();
      const d = S.modal.draft;
      if (!d.name) {
        const input = $('#dialog [data-f="name"]');
        input?.focus();
        return toast('Dê um nome para o jogo.');
      }
      const subError = checkSubpages(d);
      if (subError) return toast(subError);
      const isNew = !d.id;
      el.loading = true;
      S.config = await api.saveGame(d);
      closeModal();
      if (isNew) S.view = { kind: 'game', gameId: S.config.games[S.config.games.length - 1].id };
      render();
      return toast(isNew ? `${d.name} adicionado.` : 'Jogo salvo.', 'info');
    }
    case 'game-delete': {
      const d = S.modal.draft;
      if (!(await ask({ title: `Excluir ${d.name}?`, text: 'Todas as contas dele saem do IdleHub e os logins salvos são apagados. Não dá para desfazer.', ok: 'Excluir', danger: true }))) return;
      S.config = await api.deleteGame(d.id);
      closeModal();
      S.view = { kind: 'all' };
      return render();
    }
    case 'sound-test': {
      collectSettings();
      const snd = S.modal.draft.sounds;
      const c = snd.cats[el.dataset.kind] || {};
      // Testa com o volume da tela, mesmo com o som desligado (é o "ouvir antes de ligar").
      return playSound({ kind: el.dataset.kind, tone: c.tone, volume: ((snd.volume ?? 70) / 100) * ((c.volume ?? 100) / 100) || 0.5 });
    }
    case 'sound-pick':
    case 'sound-clear': {
      collectSettings();
      const kind = el.dataset.kind;
      const r = await (act === 'sound-pick' ? api.soundPick(kind) : api.soundClear(kind));
      if (!r.ok) return r.cancelled ? undefined : toast(r.error || 'Não deu certo. Tente de novo.');
      soundFiles.delete(kind);
      // O arquivo fica salvo na hora; o resto da tela continua como a pessoa deixou.
      const draft = S.modal.draft.sounds;
      draft.cats[kind] = { ...draft.cats[kind], file: r.sounds.cats[kind].file, tone: r.sounds.cats[kind].tone, on: r.sounds.cats[kind].on };
      S.config.settings.sounds = r.sounds;
      renderModalBody();
      return toast(act === 'sound-pick' ? 'Som escolhido. Clique em ▶ para ouvir.' : 'Som tirado. Voltou para o som do app.', 'info');
    }
    case 'notice-dismiss':
      S.notices = await api.noticeDismiss(id);
      return renderNotices();
    case 'notice-open':
      return window.open(el.dataset.link, '_blank'); // vai para o navegador do PC (setWindowOpenHandler)
    case 'settings-save': {
      collectSettings();
      S.openAtLogin = !!S.modal.draft.openAtLogin;
      S.config = await api.saveSettings(S.modal.draft);
      closeModal();
      render();
      return toast('Configurações salvas.', 'info');
    }
  }
}

function focusAccount(key) {
  if (!key || S.picking) return;
  railCtxClose(); // o menu do botão direito não deve ficar aberto depois de trocar de conta pelo atalho
  const back = S.view.kind === 'focus' ? S.view.back : S.view;
  S.view = { kind: 'focus', key, gameId: key.split(':')[0], back };
  if (S.modal) closeModal();
  render();
}

// ---------------------------------------------------------------- atalhos de teclado
// Contas que valem para Ctrl+1…9 e Ctrl+Tab: as do jogo aberto ou, nas outras telas, todas (na ordem do mosaico).
function shortcutAccounts() {
  const base = S.view.kind === 'focus' ? S.view.back : S.view;
  const gid = base?.kind === 'game' ? base.gameId : null;
  const out = [];
  for (const g of S.config.games) {
    if ((gid && g.id !== gid) || g.off) continue;
    for (const a of g.accounts) out.push({ g, a, key: keyOf(g, a) });
  }
  return out;
}

async function onShortcut(s) {
  // Janela ou confirmação aberta: as contas estão escondidas e o jogador está no meio de outra coisa.
  if (S.modal || S.asking || !S.config) return;
  if (s.action === 'goto' || s.action === 'next' || s.action === 'prev') {
    const list = shortcutAccounts();
    if (!list.length) return;
    let i;
    if (s.action === 'goto') i = s.index;
    else {
      const cur = S.view.kind === 'focus' ? list.findIndex((x) => x.key === S.view.key) : -1;
      i = s.action === 'next' ? cur + 1 : cur < 0 ? list.length - 1 : cur - 1;
      i = (i + list.length) % list.length;
    }
    if (list[i] && !(S.view.kind === 'focus' && S.view.key === list[i].key)) focusAccount(list[i].key);
  } else if (s.action === 'focus') {
    // Clique numa conta do Mini-HUD.
    const [gid, aid] = String(s.key || '').split(':');
    if (gameById(gid)?.accounts.some((a) => a.id === aid)) focusAccount(s.key);
  } else if (s.action === 'reload') {
    // Vindo de dentro de uma conta, recarrega essa; senão, a que está expandida.
    const key = s.from || (S.view.kind === 'focus' ? S.view.key : null);
    const [gid, aid] = (key || '').split(':');
    const g = gameById(gid);
    const a = g?.accounts.find((x) => x.id === aid);
    if (!a || asleep(g, a)) return;
    // Com uma subpágina na frente, F5 recarrega ela e não o jogo.
    const tab = S.runtime.accounts[key]?.tab;
    if (tab && tab !== 'game') {
      await api.subpageReload(key, tab);
      return toast(`Página de ${a.name} recarregando…`, 'info');
    }
    await api.accountAction(key, 'reload');
    toast(`${a.name} recarregando…`, 'info');
  } else if (s.action === 'mute') {
    const st = { ...S.config.settings, openAtLogin: S.openAtLogin };
    st.muteAll = !st.muteAll;
    S.config = await api.saveSettings(st);
    toast(st.muteAll ? 'Todas as contas sem som.' : 'Som liberado: só a conta expandida toca.', 'info');
  }
}

// Conta acordada ou dormindo por fora da interface (bandeja, "Acordar todas"):
// busca a config de novo. Com janela aberta, só o fundo se refaz (refazer a janela apagaria o que a pessoa digitou).
let syncing = false;
async function syncConfig(d) {
  if (syncing || !S.config) return;
  // Mesmo formato de sleepingKeys() em accounts.js: contas dormindo e `off:<jogo>` dos jogos desligados.
  const mine = S.config.games
    .flatMap((g) => [...(g.off ? [`off:${g.id}`] : []), ...g.accounts.filter((a) => a.sleeping).map((a) => keyOf(g, a))])
    .sort()
    .join();
  if (d.rev === S.rev && [...(d.sleeping || [])].sort().join() === mine) return;
  syncing = true;
  try {
    S.rev = d.rev;
    await refreshConfig();
    if (S.modal) {
      renderRail();
      renderTop();
      renderContent();
    } else render();
  } finally {
    syncing = false;
  }
}

async function refreshConfig() {
  const st = await api.getState();
  S.config = st.config;
  S.runtime = st.runtime;
}

// ---------------------------------------------------------------- início
async function init() {
  const st = await api.getState();
  Object.assign(S, { config: st.config, presets: st.presets, runtime: st.runtime, version: st.version, openAtLogin: st.openAtLogin, rev: st.rev, notices: st.notices || [] });
  if (st.idlelive) S.idlelive = st.idlelive;
  [S.ext, S.us] = await Promise.all([api.extensionsList(), api.userscriptsList()]);
  // Espera a janela (já na página) ficar pronta, para as boas-vindas abrirem. O carregador do Web Awesome
  // só busca um componente quando ele aparece na página, então não dá para esperar os que ainda não foram desenhados.
  await Promise.race([customElements.whenDefined('wa-dialog'), new Promise((r) => setTimeout(r, 2000))]);
  if (!S.config.onboarded) S.modal = { kind: 'onboard', draft: onboardDraft() };
  render();

  api.onState((d) => {
    S.runtime = d.runtime;
    S.totalMem = d.totalMem;
    S.totalCpu = d.totalCpu || 0;
    if (d.idlelive) S.idlelive = d.idlelive;
    updateRuntime();
    syncConfig(d);
  });
  // Jogos novos (ou atualizados) do catálogo na internet: atualiza a lista sem esperar ninguém reabrir o app.
  api.onCatalog((d) => {
    S.presets = d.presets;
    S.config = d.config;
    if (!S.modal && !S.asking) render();
  });
  api.onFocusAccount(focusAccount);
  api.onPlaySound?.((d) => playSound(d).catch(() => {}));
  api.onNotices?.((list) => {
    S.notices = list;
    renderNotices();
  });
  api.onEconomySnap?.(({ key, url }) => {
    if (!key || !url) return;
    S.snaps.set(key, url);
    const img = $(`[data-eco-img="${CSS.escape(key)}"]`);
    if (img) {
      img.src = url;
      img.hidden = false;
      const empty = img.parentElement?.querySelector('[data-eco-empty]');
      if (empty) empty.hidden = true;
    }
  });
  api.onShortcut(onShortcut);
  api.onAwaySummary(showAway);
  api.onDailySummary(showAway);

  // Um ouvinte só para todos os botões (data-action), como pede o DESIGN.md.
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (el?.tagName === 'A') e.preventDefault(); // link de ação (ex.: "trocar" na tela de PvP): não navega
    if (el && !el.disabled) onAction(el.dataset.action, el);
  });
  // Enter no nick da tela de PvP = Ver análise.
  document.addEventListener('keydown', (e) => e.key === 'Enter' && e.target.id === 'pvp-nick' && onAction('pvp-nick', e.target));
  document.addEventListener('dblclick', (e) => {
    const head = e.target.closest('.tile-head');
    if (head && !e.target.closest('wa-button') && S.view.kind !== 'focus') focusAccount(head.closest('[data-key]').dataset.key);
  });
  document.addEventListener('change', async (e) => {
    try {
      await onChange(e);
    } catch (err) {
      console.error(err);
      toast('Algo deu errado. Tente de novo.');
    }
  });
  async function onChange(e) {
    // Tela de PvP: pasta de onde saem as sugestões (vale para esta conta e fica lembrada).
    if (e.target.id === 'pvp-pool' && S.view.kind === 'pvp') {
      const [kind, id] = String(e.target.value).split(':');
      pvpPoolSave(S.view.key, { kind, id: id === '' ? null : Number(id) });
      return loadPvp(S.view.key);
    }
    // Ícone da subpágina: o escolhido aparece no próprio seletor.
    const dk = e.target.closest?.('[data-f="deck-target"]');
    if (dk && S.modal?.kind === 'idledeck') {
      S.modal.draft.plan[dk.dataset.id] = dk.value;
      return renderModalBody();
    }
    const si = e.target.closest?.('[data-f="sub-icon"]');
    if (si) return si.querySelector('wa-icon[slot="start"]')?.setAttribute('name', si.value || 'globe');
    const sw = e.target.closest?.('[data-ext-account]');
    if (sw) {
      const r = await api.extSetAccount(sw.dataset.extAccount, sw.dataset.key, sw.checked).catch(() => null);
      if (!r?.ok) {
        sw.checked = !sw.checked;
        return toast(r?.error || 'Algo deu errado. Tente de novo.');
      }
      S.ext = await api.extensionsList();
      updateAccCount(sw, S.ext);
      const [gid, aid] = sw.dataset.key.split(':');
      const gg = gameById(gid);
      const stopped = asleep(gg, gg?.accounts.find((x) => x.id === aid));
      return toast(stopped ? 'Pronto. Vale quando a conta voltar a rodar.' : `${sw.checked ? 'Ligada' : 'Desligada'}. A conta está recarregando.`, 'info');
    }
    const usw = e.target.closest?.('[data-us-account]');
    if (usw) {
      const r = await api.usSetAccount(usw.dataset.usAccount, usw.dataset.key, usw.checked).catch(() => null);
      if (!r?.ok) {
        usw.checked = !usw.checked;
        return toast(r?.error || 'Algo deu errado. Tente de novo.');
      }
      S.us = await api.userscriptsList();
      updateAccCount(usw, S.us);
      const [gid, aid] = usw.dataset.key.split(':');
      const gg = gameById(gid);
      const stopped = asleep(gg, gg?.accounts.find((x) => x.id === aid));
      return toast(stopped ? 'Pronto. Vale quando a conta voltar a rodar.' : `${usw.checked ? 'Ligado' : 'Desligado'}. A conta está recarregando.`, 'info');
    }
    const f = e.target.dataset?.f || '';
    // Tipo/condição do alerta liga e desliga os campos ao lado.
    if (S.modal?.kind === 'game' && /^w-(kind|op)$/.test(f)) {
      collectGame();
      renderModalBody();
    }
    if (S.modal?.kind === 'onboard' && f === 'on') e.target.closest('.pick').classList.toggle('off', !e.target.checked);
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && S.picking) return api.pickCancel(); // com o foco na interface; dentro do jogo quem trata é a página
    if (e.key === 'Escape' && !S.modal && !S.asking && S.view.kind === 'focus') onAction('back', document.body);
  });

  // Abas de votação: acendem sozinhas quando chega a hora do voto, sem esperar o estado do app.
  setInterval(() => {
    if (!document.hidden) for (const tab of $$('.sub-tab[data-due]:not([data-due=""])')) paintVoteTab(tab);
  }, 30000);
  let resizeTimer;
  new ResizeObserver(() => {
    scheduleLayout();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      // Mesmo número de colunas: o mosaico não muda, só a posição das contas (scheduleLayout acima).
      const n = scope().length;
      const same = S.view.kind !== 'panel' && n && $$('[data-live]').length === n && $('#content').dataset.cols === gridFor(n).sig;
      if (same) return;
      renderContent();
      updateRuntime();
    }, 120);
  }).observe($('#content'));
}

init();
