// Gerencia as contas: uma WebContentsView por conta, cada uma com sua própria
// sessão (cookies/login separados), mais o watchdog e os alertas.
const { BaseWindow, BrowserWindow, WebContentsView, session, shell } = require('electron');
const { attachWire } = require('./pokewire');
const fs = require('fs');
const path = require('path');
const { attachShortcuts } = require('./shortcuts');
const { normalizeCpu } = require('./metrics');
const { isUserInput, isDangerousFile, shouldAllowPopup, shouldAllowDownload } = require('./guard');
const {
  CHALLENGE_NOTIFY_MS, backoffMs, recordFailure, tooManyFailures, reconnectingTooLong, classifyPage, checkInternet, watchdogGap,
} = require('./recovery');
const { AUTO_GAP_MS, ALL_GAP_MS, sameSite, pickReturnUrl, staggerDelays, autoOptimizeReason } = require('./optimize');
const {
  RELOAD_GAP_MS, createConnection, noteHttp, noteSockets, restartDropWait, connectionState, silentAfterMs,
  shouldNotifySilence, countsAsActivity, fmtIdle,
} = require('./connection');
const { ISSUE_TYPES } = require('./events');
const { GAME_TAB, initialTabs, selectTab, closeTab, pruneTabs, mosaicClick } = require('./subpages');
const { PICK_CODE, PICK_CANCEL_CODE } = require('./selector');
const { extensionPage } = require('./extrisk');
const { isAsleep } = require('./games');
const { safeRelPath } = require('./crx');
const { parseVoteWait, isNewReading, VoteStore, keyOf: voteKey, isTopIdleGamesUrl, topIdleWait } = require('./votetimer');
const { mergeLog } = require('./alerts');
const { ECONOMY_INTERVAL_MS, ECONOMY_THUMB_WIDTH, ECONOMY_JPEG_QUALITY, shouldCaptureEconomy, economySnapGap, shouldPauseCss } = require('./economy');

const safeHost = (url) => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

const PROBE_TIMEOUT_MS = 15000;
const LOADING_GRACE_MS = 90000;
const MIN_RELOAD_GAP_MS = 60000;
// Conta aberta em outro lugar: o watchdog fica longe dela por esse tempo, para
// não derrubar a outra sessão recarregando por cima.
const SESSION_TAKEN_PAUSE_MS = 10 * 60 * 1000;
const BLOCKED_LOG_GAP_MS = 60000; // aviso de janela bloqueada: no máximo 1 por minuto por conta

// Quem recebe o último clique/tecla de cada página (conta ou pop-up), para o
// controle de janelas e downloads. E as sessões que já escutam downloads.
const inputOf = new WeakMap();
const downloadGuarded = new WeakSet();
const connectionGuarded = new WeakSet(); // sessões que já escutam os pedidos do jogo (connection.js)

const partitionFor = (gameId, accountId) => `persist:acc-${gameId}-${accountId}`;

// O Google recusa login em apps baseados em Chromium/Electron ("Esse navegador
// ou app pode não ser seguro"). Só nas páginas de login dele, o painel se
// apresenta como Firefox. Mesmo valor em src/preload/game.js.
const GOOGLE_LOGIN_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0';
const GOOGLE_LOGIN_URLS = ['https://accounts.google.com/*', 'https://accounts.youtube.com/*'];

function setupGoogleLogin(ses) {
  ses.webRequest.onBeforeSendHeaders({ urls: GOOGLE_LOGIN_URLS }, (details, cb) => {
    const h = details.requestHeaders;
    for (const k of Object.keys(h)) if (/^sec-ch-ua/i.test(k)) delete h[k];
    h['User-Agent'] = GOOGLE_LOGIN_UA;
    cb({ requestHeaders: h });
  });
}

// Roda DENTRO da página do jogo. Precisa ser autocontida.
function probeInPage(a) {
  const body = document.body;
  const text = body ? body.innerText || '' : '';
  const blank =
    !body || (text.trim().length === 0 && !document.querySelector('canvas,img,video,iframe,svg'));
  const low = text.toLowerCase();
  const href = location.href.toLowerCase();
  const loggedOut =
    a.lo.url.some((p) => p && href.includes(p.toLowerCase())) ||
    a.lo.text.some((p) => p && low.includes(p.toLowerCase()));
  const sessionTaken = (a.st || []).some((p) => p && low.includes(p.toLowerCase()));
  const reconnecting = (a.rc || []).some((p) => p && low.includes(p.toLowerCase()));

  const parseNum = (s) => {
    const m = String(s).match(/-?\d[\d.,\s]*\s*[kmbtKMBT]?/);
    if (!m) return null;
    let tok = m[0].trim();
    let mult = 1;
    const suf = tok.slice(-1).toLowerCase();
    if ('kmbt'.includes(suf)) {
      mult = { k: 1e3, m: 1e6, b: 1e9, t: 1e12 }[suf];
      tok = tok.slice(0, -1).trim();
    }
    tok = tok.replace(/\s/g, '');
    const dots = (tok.match(/\./g) || []).length;
    const commas = (tok.match(/,/g) || []).length;
    if (dots && commas) {
      const dec = tok.lastIndexOf('.') > tok.lastIndexOf(',') ? '.' : ',';
      tok = tok.split(dec === '.' ? ',' : '.').join('').replace(',', '.');
    } else if (dots + commas > 0) {
      const sep = dots ? '.' : ',';
      const parts = tok.split(sep);
      const thousands = parts.length > 2 || (parts[1].length === 3 && mult === 1);
      tok = thousands ? parts.join('') : parts.join('.');
    }
    const n = parseFloat(tok);
    return Number.isFinite(n) ? n * mult : null;
  };

  const watchers = a.w.map((w) => {
    let src = text;
    if (w.selector) {
      let el = null;
      try {
        el = document.querySelector(w.selector);
      } catch {}
      if (!el) return { id: w.id, found: false };
      src = el.innerText || el.textContent || el.value || '';
    }
    if (w.kind === 'text') {
      const needle = (w.pattern || '').toLowerCase();
      if (!needle) return { id: w.id, found: false };
      return { id: w.id, found: true, value: src.toLowerCase().includes(needle) };
    }
    let s = src;
    if (w.pattern) {
      try {
        const m = src.match(new RegExp(w.pattern, 'i'));
        s = m ? (m[1] ?? m[0]) : null;
      } catch {
        s = null;
      }
    } else if (!w.selector) {
      return { id: w.id, found: false };
    }
    const v = s == null ? null : parseNum(s);
    return { id: w.id, found: v != null, value: v };
  });

  // title e o começo do texto servem para reconhecer telas do Cloudflare e erros 52x (recovery.js).
  // Conexão do jogo (preload/game.js): só horários dos WebSockets, nada do conteúdo.
  let net = null;
  try {
    if (typeof window !== 'undefined' && typeof window.__idleHubNet === 'function') net = window.__idleHubNet();
  } catch {}

  return { url: location.href, blank, loggedOut, sessionTaken, reconnecting, watchers, title: document.title || '', head: text.slice(0, 1500), len: text.length, net };
}

function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}

function fmtNum(v) {
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  if (typeof v !== 'number') return String(v);
  return v.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}

class AccountManager {
  constructor({ win, getConfig, saveConfig, notify, onChange, onShortcut, onEconomySnap, events, extensions, userscripts, votes, onWire }) {
    this.win = win;
    this.getConfig = getConfig;
    this.saveConfig = saveConfig;
    this.notify = notify;
    this.onChange = onChange;
    this.onShortcut = onShortcut || (() => {});
    this.onEconomySnap = onEconomySnap || (() => {});
    this.events = events || { add() {} }; // registro de eventos (events.js): alimenta os resumos
    this.extensions = extensions || null; // extensões do Chrome por conta (extensions.js)
    this.userscripts = userscripts || null; // scripts de usuário por conta (userscript-store.js)
    this.votes = votes || null; // quando o voto libera em cada subpágina de votação (votetimer.js)
    this.onWire = onWire || null; // mensagens do PokeIdle lidas pelo pokewire.js (estatísticas)
    this.rt = new Map(); // key -> runtime
    this.layout = [];
    this.logs = [];
    this.timer = null;
    this.ticking = false;
    this.windowShown = !!(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized());
    this.trayDetached = false; // true enquanto a janela está na bandeja com trayEconomy ligado
    this.economyTimer = null; // ciclo de fotos do modo econômico (economy.js)
    this.economySnapTimers = new Set();
    this.internetDown = false; // um aviso só para o app inteiro, não um por conta
    this.nextOptimizeAt = 0; // otimização automática: uma por vez, com espaço entre elas
    this.nextConnReloadAt = 0; // recarga por conexão caída: uma por vez, com espaço entre elas
    this.optimizeTimers = new Set(); // fila do "Otimizar todas"
    this.picking = null; // "Escolher na tela": { key, wc, finish } da conta em que a pessoa está clicando
    this.popups = new Map(); // "conta|extensão" -> janela da extensão aberta (popup ou painel, uma por extensão em cada conta)
    this.popupTabs = new Map(); // webContents de janela de extensão -> id da página do jogo (preload/extpopup.js pergunta)
  }

  // ---------- helpers ----------
  find(key) {
    const [gid, aid] = key.split(':');
    const g = this.getConfig().games.find((x) => x.id === gid);
    const a = g?.accounts.find((x) => x.id === aid);
    return { g, a };
  }

  label(rt) {
    const { g, a } = this.find(rt.key);
    return g && a ? `${g.name} · ${a.name}` : rt.key;
  }

  log(rt, text, level = 'info') {
    // Linha igual à última (mesma conta e texto) só conta mais uma (alerts.js), em vez de encher a Atividade.
    mergeLog(this.logs, { t: Date.now(), key: rt?.key || null, who: rt ? this.label(rt) : 'IdleHub', text, level });
    if (this.logs.length > 300) this.logs.splice(0, this.logs.length - 300);
    rt && (rt.lastEvent = text);
    this.onChange();
  }

  // Registro estruturado (events.js), ao lado do log de texto. Sem links nem texto de página: só o tipo e um detalhe curto.
  record(rt, type, detail) {
    const { g, a } = rt ? this.find(rt.key) : {};
    if (rt && ISSUE_TYPES.has(type)) rt.openIssue = true; // 'recovered' fecha quando a conta voltar a ficar ok
    this.events.add({ key: rt?.key || null, game: g?.name, who: a?.name, type, detail });
  }

  // kind: tipo do aviso (alerts.js), que decide o som e agrupa as notificações.
  alert(rt, text, kind = 'drop') {
    this.log(rt, text, 'alert');
    this.notify(this.label(rt), text, rt.key, { kind });
  }

  // ---------- ciclo de vida das views ----------
  sync() {
    const cfg = this.getConfig();
    const want = new Map();
    for (const g of cfg.games) for (const a of g.accounts) want.set(`${g.id}:${a.id}`, { g, a });

    for (const [key, rt] of this.rt) {
      if (!want.has(key)) {
        if (rt.view) this.record(rt, 'live-stop');
        this.destroyView(rt);
        this.dropExtensions(key);
        this.rt.delete(key);
      }
    }
    for (const [key, { g, a }] of want) {
      let rt = this.rt.get(key);
      if (!rt) {
        rt = {
          key, view: null, status: 'sleeping', fails: 0, blank: 0, mem: 0, reloads: 0,
          lastReload: 0, values: {}, trig: {}, baseUrl: null, zoom: null, fps: undefined, cssPaused: undefined,
          muted: undefined, visible: false, detached: false, popout: null, popoutBounds: null, mode: 'hidden', lastSnapAt: 0, loadStart: 0, loggedOutNotified: false,
          pausedUntil: 0, sessionTakenNotified: false,
          lastEvent: '', title: '', failures: [], gaveUp: false, retryAttempt: 0, retryTimer: null,
          crashTimer: null, downNotified: false, challengeSince: 0, challengeNotified: false, reconnectingSince: 0,
          createdAt: 0, // quando o processo da conta nasceu (dormir/acordar e otimizar zeram)
          tabs: initialTabs(), // subpáginas (subpages.js): qual aba aparece e quais já foram abertas
          subs: new Map(), // id da subpágina -> { id, url, view, visible, zoom, muted, lastInputAt }
          net: createConnection(), conn: null, silentNotified: false, // conexão com o servidor do jogo (connection.js)
        };
        this.rt.set(key, rt);
      }
      if (isAsleep(g, a)) {
        if (rt.view) this.record(rt, 'live-stop');
        if (rt.view) {
          this.destroyView(rt);
          this.dropExtensions(key); // conta dormindo não gasta memória: nem as extensões dela ficam rodando
        }
        this.resetRecovery(rt); // dormir e acordar zera as quedas
        rt.status = 'sleeping';
      } else if (!rt.view) {
        this.createView(rt, g);
        this.record(rt, 'live-start');
      } else if (rt.baseUrl !== g.url) {
        rt.baseUrl = g.url;
        if (g.url) rt.view.webContents.loadURL(g.url).catch(() => {});
        else rt.status = 'no-url';
      }
      if (rt.view) this.syncSubs(rt, a);
    }
    this.applyLayout();
    this.onChange();
  }

  // `startUrl`: página em que a conta abre (ao otimizar, a que ela estava). Sem ela, o link do jogo.
  createView(rt, g, startUrl) {
    const [gid, aid] = rt.key.split(':');
    const webPreferences = {
      partition: partitionFor(gid, aid),
      preload: path.join(__dirname, '../preload/game.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      spellcheck: false,
    };
    const view = new WebContentsView({ webPreferences });
    setupGoogleLogin(view.webContents.session);
    view.setBackgroundColor('#0f1117');
    view.setVisible(false);
    if (!this.trayDetached) this.win.contentView.addChildView(view);
    rt.view = view;
    rt.visible = false;
    rt.detached = this.trayDetached;
    rt.zoom = null;
    rt.fps = undefined;
    rt.cssPaused = undefined;
    rt.muted = undefined;
    rt.lastSnapAt = 0;
    rt.fails = 0;
    rt.blank = 0;
    rt.baseUrl = g.url;
    rt.createdAt = Date.now();
    rt.challengeSince = 0;
    rt.challengeNotified = false;
    this.resetConnection(rt);

    const wc = view.webContents;
    attachShortcuts(wc, (s) => this.onShortcut({ ...s, from: rt.key })); // o foco dentro do jogo não chega na interface
    this.guardWindows(rt, wc, rt, webPreferences);
    this.guardDownloads(wc.session, rt.key);
    this.guardConnection(wc.session, rt.key);
    // PokeIdle: ouve as mensagens que a página troca com o servidor (pokewire.js), só leitura, para as estatísticas.
    if (g.preset === 'pokeidle' && this.onWire && this.getConfig().settings.pokeListen !== false) {
      rt.wire = attachWire(wc, {
        onFrame: (dir, msg, at) => this.onWire(rt.key, dir, msg, at),
        onSocket: (state) => this.onWire(rt.key, 'socket', state, Date.now()),
        log: (m) => console.warn('[pokewire]', rt.key, m),
      });
    }
    // Página nova = conexões novas: a contagem recomeça (a recarga não pode herdar a "queda" da página anterior).
    wc.on('did-start-navigation', (details) => {
      if (details?.isMainFrame && !details.isSameDocument) this.resetConnection(rt);
    });
    wc.on('did-start-loading', () => {
      if (this.picking?.wc === wc) this.cancelPick('reload'); // a página nova não tem mais o modo de escolha
      rt.status = 'loading';
      rt.loadStart = Date.now();
      this.onChange();
    });
    wc.on('did-stop-loading', () => {
      if (rt.status === 'loading') rt.status = 'ok';
      rt.fps = undefined;
      rt.cssPaused = undefined;
      rt.zoom = null;
      this.applyLayout();
      this.onChange();
      if (this.find(rt.key).g?.economyMode && !rt.visible && this.windowShown && !this.trayDetached) {
        this.scheduleEconomySnap(rt.key, 800);
      }
    });
    wc.on('page-title-updated', (_e, title) => {
      rt.title = title;
    });
    wc.on('did-fail-load', (_e, code, desc, _url, isMain) => {
      if (!isMain || code === -3) return; // -3 = navegação cancelada
      // Conta pausada (aberta em outro lugar): só tenta de novo quando a pausa acabar.
      if (rt.pausedUntil > Date.now()) {
        rt.status = 'server-down'; // fora do "ok" até lá; o check() não mexe em conta pausada
        this.log(rt, `Falha ao carregar (${desc}). A conta está pausada: tento de novo quando a pausa acabar.`, 'warn');
        clearTimeout(rt.retryTimer);
        rt.retryTimer = setTimeout(() => {
          rt.retryTimer = null;
          if (rt.status !== 'server-down' || !rt.view) return; // já recuperou, dormiu ou mudou: não faz nada
          this.loadFailed(rt);
        }, rt.pausedUntil - Date.now());
        return;
      }
      this.loadFailed(rt);
    });
    wc.on('render-process-gone', (_e, details) => {
      rt.status = 'crashed';
      this.record(rt, 'crash', details.reason);
      // Conta pausada (aberta em outro lugar): só recarrega depois da pausa.
      const wait = Math.max(3000, rt.pausedUntil - Date.now());
      this.log(rt, wait > 3000 ? `A página caiu (${details.reason}). A conta está pausada: recarrego quando a pausa acabar.` : `A página caiu (${details.reason}).`, 'warn');
      clearTimeout(rt.crashTimer);
      rt.crashTimer = setTimeout(() => this.autoReload(rt, 'a página tinha travado'), wait);
    });
    wc.on('unresponsive', () => {
      rt.status = 'unresponsive';
      this.onChange();
    });
    wc.on('responsive', () => {
      if (rt.status === 'unresponsive') rt.status = 'ok';
      this.onChange();
    });

    const start = () => {
      if (rt.view !== view || wc.isDestroyed()) return; // dormiu ou foi removida enquanto as extensões carregavam
      if (g.url) {
        rt.status = 'loading';
        rt.loadStart = Date.now();
        wc.loadURL(startUrl || g.url).catch(() => {});
      } else {
        rt.status = 'no-url';
      }
      this.applyLayout();
    };
    // Extensões só valem na próxima página: carregam na sessão ANTES da primeira navegação. Conta sem extensão
    // não espera nada (caminho de sempre).
    if (this.hasExtensions(rt.key, wc.session)) {
      if (g.url) rt.status = 'loading';
      rt.loadStart = Date.now();
      this.syncExtensions(rt, wc.session).then(start, start);
    } else {
      start();
    }
    this.applyLayout();
  }

  dropExtensions(key) {
    if (!this.extensions) return;
    try {
      const [gid, aid] = key.split(':');
      const ses = session.fromPartition(partitionFor(gid, aid));
      for (const x of ses.extensions.getAllExtensions()) ses.extensions.removeExtension(x.id);
    } catch {}
  }

  hasExtensions(key, ses) {
    return !!this.extensions && (this.extensions.forAccount(key).loads.length > 0 || ses.extensions.getAllExtensions().length > 0);
  }

  // Deixa na sessão da conta só as extensões ligadas para ela (carrega as novas, troca as que mudaram de
  // versão e descarrega as desligadas). Só o IdleHub põe extensões nessas sessões.
  async syncExtensions(rt, ses) {
    const { loads, problems } = this.extensions.forAccount(rt.key);
    const want = new Map(loads.map((x) => [x.id, x]));
    for (const p of problems) this.log(rt, `Não carreguei a extensão ${p.name}: os arquivos dela foram alterados depois de instalada. Reinstale pela tela Extensões.`, 'warn');
    for (const cur of ses.extensions.getAllExtensions()) {
      const x = want.get(cur.id);
      if (!x || path.resolve(cur.path) !== path.resolve(x.dir)) {
        this.closeExtensionPopups(rt.key, cur.id); // popup de extensão desligada ou de versão antiga fecha junto
        ses.extensions.removeExtension(cur.id);
      }
    }
    for (const x of loads) {
      if (ses.extensions.getExtension(x.id)) continue;
      try {
        await ses.extensions.loadExtension(x.dir, { allowFileAccess: false });
      } catch (e) {
        this.log(rt, `Não consegui carregar a extensão ${x.name}: ${e.message}`, 'warn');
      }
    }
  }

  // Ligou ou desligou extensões numas contas: ajusta a sessão e recarrega só essas contas (a página
  // precisa ser recarregada para a extensão entrar ou sair). Conta dormindo pega na próxima vez que acordar.
  async applyExtensions(keys) {
    for (const key of keys) {
      const rt = this.rt.get(key);
      if (!rt?.view) continue;
      try {
        await this.syncExtensions(rt, rt.view.webContents.session);
      } catch {}
      if (this.rt.get(key)?.view) this.action(key, 'reload');
    }
  }

  // Tela de uma extensão: o popup (a janelinha do ícone no Chrome) ou o painel lateral. Abre numa janela própria, na
  // sessão da conta, com a página que o manifest indica. O preload faz a extensão enxergar a conta como a aba ativa.
  // Uma janela por extensão em cada conta: clicar de novo só traz a janela para a frente.
  openExtensionPage(key, extId) {
    const rt = this.rt.get(key);
    if (!rt?.view) return { ok: false, error: 'A conta está dormindo. Acorde a conta para abrir a extensão.' };
    const id = `${key}|${extId}`;
    const open = this.popups.get(id);
    if (open && !open.isDestroyed()) {
      open.show();
      open.focus();
      return { ok: true };
    }
    const ses = rt.view.webContents.session;
    const ext = ses.extensions.getExtension(String(extId));
    if (!ext) return { ok: false, error: 'Essa extensão não está ligada nesta conta. Ligue em Extensões e scripts.' };
    // O código de fundo é lido da pasta que o IdleHub carregou (só para achar a página que o ícone abriria).
    const readText = (rel) => {
      try {
        return fs.readFileSync(path.join(ext.path, safeRelPath(rel)), 'utf8');
      } catch {
        return '';
      }
    };
    const page = extensionPage(ext.manifest, readText);
    if (!page) return { ok: false, error: 'Essa extensão não tem uma tela para abrir (popup, painel ou janela).' };
    const { a } = this.find(key);
    const popupKind = page.kind === 'popup';
    const webPreferences = {
      session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false,
      enablePreferredSizeMode: popupKind, // só o popup segue o tamanho da página; o painel ocupa a janela toda
      preload: path.join(__dirname, '../preload/extpopup.js'),
    };
    const win = new BrowserWindow({
      // Popup: tamanho do Chrome até a página dizer o dela (até 800 × 600). Painel lateral: estreito e alto, como no
      // Chrome. Janela (a página que o ícone abriria): o tamanho que a extensão pede.
      ...(popupKind
        ? { width: 400, height: 500, minWidth: 200, minHeight: 120 }
        : page.kind === 'window'
          ? { width: page.width, height: page.height, minWidth: 400, minHeight: 300 }
          : { width: 420, height: 760, minWidth: 320, minHeight: 300 }),
      useContentSize: true,
      title: `${ext.name} · ${a?.name || 'conta'}`,
      parent: this.win, // fica na frente do IdleHub, como o popup fica na frente da aba
      autoHideMenuBar: true, show: false, backgroundColor: '#ffffff',
      webPreferences,
    });
    this.popups.set(id, win);
    win.on('closed', () => this.popups.delete(id));
    this.guardExtensionWindow(win, `chrome-extension://${ext.id}/`, rt.view.webContents.id, webPreferences);
    const wc = win.webContents;
    if (popupKind) {
      wc.on('preferred-size-changed', (_e, { width, height }) => {
        if (!win.isDestroyed()) win.setContentSize(Math.min(800, Math.max(200, width)), Math.min(600, Math.max(120, height)));
      });
    }
    // Só aparece depois de carregar (sem piscar em branco).
    const show = () => !win.isDestroyed() && !win.isVisible() && win.show();
    wc.once('did-finish-load', show);
    win.loadURL(`chrome-extension://${ext.id}/${page.page}`).catch(show);
    return { ok: true };
  }

  // Regras de toda janela de extensão (a tela e as que ela abrir): só navega dentro da própria extensão, links para
  // fora abrem no navegador da pessoa e outra página da extensão (ex.: um planner) abre em janela nova, com as mesmas
  // regras e a mesma conta como aba ativa. Fechar a janela fecha as que ela abriu.
  guardExtensionWindow(win, base, tabId, webPreferences) {
    const wc = win.webContents;
    this.popupTabs.set(wc, tabId);
    win.on('closed', () => this.popupTabs.delete(wc));
    const title = win.getTitle();
    win.on('page-title-updated', (e) => e.preventDefault()); // mantém extensão · conta no título
    const outside = (url) => {
      if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    };
    wc.on('will-navigate', (e, url) => {
      if (url.startsWith(base)) return;
      e.preventDefault();
      outside(url);
    });
    wc.setWindowOpenHandler(({ url }) => {
      if (!url.startsWith(base)) {
        outside(url);
        return { action: 'deny' };
      }
      return { action: 'allow', overrideBrowserWindowOptions: { parent: win, title, autoHideMenuBar: true, backgroundColor: '#ffffff', webPreferences } };
    });
    wc.on('did-create-window', (child) => this.guardExtensionWindow(child, base, tabId, webPreferences));
  }

  // Id da página do jogo dona desta janela de extensão (para o preload/extpopup.js). -1 se não for uma aberta por aqui.
  popupTabOf(wc) {
    return this.popupTabs.get(wc) ?? -1;
  }

  closeExtensionPopups(key, extId) {
    for (const [id, win] of this.popups) {
      const [k, x] = id.split('|');
      if (k === key && (!extId || x === extId) && !win.isDestroyed()) win.close();
    }
  }

  // Qual conta é dona desta página (o jogo ou uma subpágina)? null para pop-ups e qualquer outra janela.
  keyOfWebContents(wc) {
    for (const rt of this.rt.values()) {
      if (rt.view?.webContents === wc) return rt.key;
      for (const sub of rt.subs.values()) if (sub.view.webContents === wc) return rt.key;
    }
    return null;
  }

  // Ligou ou desligou scripts de usuário numas contas: recarrega só essas (o script entra ou sai na página nova).
  applyUserscripts(keys) {
    for (const key of keys) {
      this.userscripts?.stop(key);
      if (this.rt.get(key)?.view) this.action(key, 'reload');
    }
  }

  // Só abre janela nova o que a pessoa clicou (anúncios que abrem sozinhos são
  // barrados). Vale também dentro dos pop-ups que foram permitidos. `owner`
  // guarda o último clique da página (a própria conta ou o pop-up).
  guardWindows(rt, wc, owner, webPreferences) {
    inputOf.set(wc, owner);
    wc.on('input-event', (_e, input) => {
      if (isUserInput(input)) owner.lastInputAt = Date.now();
    });
    wc.setWindowOpenHandler(({ url }) => {
      const now = Date.now();
      if (shouldAllowPopup({ url, now, lastInputAt: owner.lastInputAt })) {
        return {
          action: 'allow',
          // Pop-ups (ex.: login com Google) usam a mesma sessão e o mesmo preload da conta.
          overrideBrowserWindowOptions: { width: 520, height: 720, autoHideMenuBar: true, webPreferences },
        };
      }
      if (!rt.blockedLogAt || now - rt.blockedLogAt >= BLOCKED_LOG_GAP_MS) {
        rt.blockedLogAt = now;
        this.log(rt, 'Bloqueei uma janela que o jogo tentou abrir sozinho (provável anúncio).', 'info');
      }
      return { action: 'deny' };
    });
    wc.on('did-create-window', (win) => {
      // O pop-up nasce de um clique; herda o último para o que ele abrir logo em seguida.
      this.guardWindows(rt, win.webContents, { lastInputAt: owner.lastInputAt }, webPreferences);
    });
  }

  // Downloads só com clique; programas (.exe e parecidos) nunca. Uma vez por
  // sessão: a sessão da conta é a mesma quando ela dorme e acorda.
  guardDownloads(ses, key) {
    if (downloadGuarded.has(ses)) return;
    downloadGuarded.add(ses);
    ses.on('will-download', (e, item, wc) => {
      const rt = this.rt.get(key);
      const filename = item.getFilename();
      // Planilha que a busca do Mercado pediu (pokecollect.js): a página tenta baixar, o IdleHub só queria os dados.
      if (rt?.quietCsvUntil > Date.now() && /\.csv$/i.test(filename)) {
        e.preventDefault();
        item.cancel();
        return;
      }
      const lastInputAt = Math.max(rt?.lastInputAt || 0, inputOf.get(wc)?.lastInputAt || 0);
      if (shouldAllowDownload({ filename, now: Date.now(), lastInputAt })) return; // segue o padrão: janela de "salvar como"
      e.preventDefault();
      item.cancel();
      if (!rt) return;
      if (isDangerousFile(filename)) {
        this.alert(rt, `Bloqueei o download de um programa (${filename}). O IdleHub nunca baixa programas dentro dos jogos.`, 'attention');
      } else {
        this.log(rt, `Bloqueei um download que o jogo tentou fazer sozinho (${filename}).`, 'info');
      }
    });
  }

  resetConnection(rt) {
    rt.net = createConnection();
    rt.conn = null;
    rt.silentNotified = false;
  }

  // Anota (só o horário) cada resposta de pedido XHR/fetch do site do jogo. Fica na sessão da conta,
  // que é a mesma quando ela dorme e acorda. Não lê o endereço nem o conteúdo: só compara o site.
  guardConnection(ses, key) {
    if (connectionGuarded.has(ses)) return;
    connectionGuarded.add(ses);
    ses.webRequest.onCompleted({ urls: ['http://*/*', 'https://*/*'] }, (d) => {
      if (!countsAsActivity(d)) return;
      const rt = this.rt.get(key);
      if (!rt?.view) return;
      try {
        if (d.webContentsId !== rt.view.webContents.id || !sameSite(d.url, rt.baseUrl)) return;
      } catch {
        return;
      }
      noteHttp(rt.net, Date.now());
    });
  }

  destroyView(rt) {
    if (this.picking?.key === rt.key) this.cancelPick('closed');
    this.closeExtensionPopups(rt.key); // sem a página do jogo, o popup não tem com quem falar
    clearTimeout(rt.retryTimer);
    clearTimeout(rt.crashTimer);
    rt.retryTimer = rt.crashTimer = null;
    this.destroySubs(rt); // dormir, otimizar e fechar a conta também fecham as subpáginas
    this.userscripts?.stop(rt.key); // e cancelam os pedidos de rede dos scripts de usuário
    if (!rt.view) return;
    const view = rt.view;
    this.closePopout(rt, false);
    rt.wire?.detach();
    rt.wire = null;
    rt.view = null;
    rt.visible = false;
    rt.detached = false;
    rt.lastSnapAt = 0;
    rt.mem = 0;
    rt.createdAt = 0;
    rt.pausedUntil = 0;
    rt.sessionTakenNotified = false;
    rt.reconnectingSince = 0;
    this.resetConnection(rt);
    try {
      this.win.contentView.removeChildView(view);
    } catch {}
    try {
      if (!view.webContents.isDestroyed()) view.webContents.close();
    } catch {}
  }

  // ---------- subpáginas ----------
  // Cada subpágina é uma view própria na MESMA sessão da conta (mesmo login), criada só no primeiro
  // clique. Fica por cima do jogo, no mesmo espaço: o jogo continua desenhado e rodando por baixo
  // (nada de esconder ou parar), então o tempo dele não muda.
  createSub(rt, cfg) {
    const [gid, aid] = rt.key.split(':');
    const webPreferences = {
      partition: partitionFor(gid, aid),
      // Mesmo preload do jogo: dá o login do Google e o login sem chave de acesso. O limitador de FPS
      // só age se alguém o ligar, e nada disso expõe algo para a página.
      preload: path.join(__dirname, '../preload/game.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    };
    const view = new WebContentsView({ webPreferences });
    view.setBackgroundColor('#0f1117');
    view.setVisible(false);
    if (!this.trayDetached) this.win.contentView.addChildView(view);
    const sub = { id: cfg.id, url: cfg.url, view, visible: false, detached: this.trayDetached, zoom: null, muted: undefined, lastInputAt: 0 };
    rt.subs.set(cfg.id, sub);

    const wc = view.webContents;
    attachShortcuts(wc, (s) => this.onShortcut({ ...s, from: rt.key }));
    this.guardWindows(rt, wc, sub, webPreferences);
    this.guardDownloads(wc.session, rt.key);
    // No mosaico, clicar na subpágina abre a conta nessa aba, sem o clique chegar à página (mosaicClick).
    let swallowUntil = 0;
    wc.on('before-mouse-event', (e, input) => {
      const r = mosaicClick({ type: input.type, mode: rt.mode, now: Date.now(), swallowUntil });
      swallowUntil = r.swallowUntil;
      if (r.block) e.preventDefault();
      if (r.focus && this.win && !this.win.isDestroyed()) this.win.webContents.send('focus-account', rt.key);
    });
    this.watchVoteApi(rt, sub);
    wc.on('did-stop-loading', () => {
      sub.zoom = null;
      this.applyLayout();
      // Página de votação: o tempo costuma aparecer depois que a página termina de montar.
      sub.lastWait = undefined; // página nova: o tempo que ela mostrar vale de novo, mesmo se for igual ao de antes
      setTimeout(() => this.readVote(rt, sub), 2000);
    });
    wc.on('render-process-gone', () => {
      this.destroySub(rt, cfg.id); // subpágina que travou fecha; o jogo segue
      this.applyLayout();
      this.onChange();
    });
    wc.loadURL(cfg.url).catch(() => {});
  }

  destroySub(rt, id) {
    const sub = rt.subs.get(id);
    rt.subs.delete(id);
    rt.tabs = closeTab(rt.tabs, id);
    if (!sub) return;
    try {
      this.win.contentView.removeChildView(sub.view);
    } catch {}
    try {
      if (!sub.view.webContents.isDestroyed()) sub.view.webContents.close();
    } catch {}
  }

  destroySubs(rt) {
    for (const id of [...rt.subs.keys()]) this.destroySub(rt, id);
    rt.tabs = initialTabs();
  }

  // Subpáginas tiradas da conta, ou com o link trocado, fecham.
  syncSubs(rt, a) {
    const list = a.subpages || [];
    for (const [id, sub] of rt.subs) {
      const cfg = list.find((s) => s.id === id);
      if (!cfg || cfg.url !== sub.url) this.destroySub(rt, id);
    }
    rt.tabs = pruneTabs(rt.tabs, list);
  }

  tabState(rt) {
    return { tab: rt.tabs.active, openTabs: rt.tabs.open };
  }

  // Aba do jogo ou de uma subpágina (cria a view na primeira vez). Devolve o estado das abas.
  selectTab(key, id) {
    const rt = this.rt.get(key);
    const { a } = this.find(key);
    if (!rt?.view || !a) return null;
    const list = a.subpages || [];
    rt.tabs = selectTab(rt.tabs, id, list);
    const cfg = rt.tabs.active === GAME_TAB ? null : list.find((s) => s.id === rt.tabs.active);
    if (cfg && !rt.subs.has(cfg.id)) this.createSub(rt, cfg);
    this.applyLayout();
    this.onChange();
    return this.tabState(rt);
  }

  // Fecha a view da subpágina (devolve a memória); a aba continua lá e abre de novo no próximo clique.
  closeSub(key, id) {
    const rt = this.rt.get(key);
    if (!rt) return null;
    this.destroySub(rt, id);
    this.applyLayout();
    this.onChange();
    return this.tabState(rt);
  }

  // ---------- voto liberado (votetimer.js) ----------
  // TopIdle: escuta (sem pedir nada a mais) a resposta de /api/games que a própria página busca e tira dela a hora
  // exata do próximo voto (topIdleWait). Com isso, o texto "Volte em 13h", que só mostra horas cheias, é ignorado.
  watchVoteApi(rt, sub) {
    const wc = sub.view.webContents;
    if (!this.votes || !/(^|\.)topidle\.com$/i.test(safeHost(sub.url))) return;
    const dbg = wc.debugger;
    try {
      dbg.attach('1.3');
    } catch {
      return; // DevTools ou outro depurador já ligado: fica só a leitura do texto
    }
    const pending = new Set();
    dbg.on('message', async (_e, method, params) => {
      if (method === 'Network.responseReceived') {
        if (isTopIdleGamesUrl(params.response?.url) && params.response.status === 200) pending.add(params.requestId);
      } else if (method === 'Network.loadingFinished' && pending.delete(params.requestId)) {
        try {
          const { body, base64Encoded } = await dbg.sendCommand('Network.getResponseBody', { requestId: params.requestId });
          const wait = topIdleWait(base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body, wc.getURL());
          if (wait == null || rt.subs.get(sub.id) !== sub) return;
          sub.exactVote = true;
          if (this.votes.seen(rt.key, sub.id, wait)) this.onChange();
        } catch {}
      } else if (method === 'Network.loadingFailed') pending.delete(params.requestId);
    });
    dbg.sendCommand('Network.enable').catch(() => {});
  }

  // Lê o texto da subpágina aberta e guarda quando o próximo voto libera. Só o texto: nada da página roda aqui.
  async readVote(rt, sub) {
    if (!this.votes || rt.subs.get(sub.id) !== sub) return;
    // Já veio a hora exata (watchVoteApi) e ela ainda não passou: o texto, menos preciso, não a troca.
    if (sub.exactVote && (this.votes.dueAt(rt.key, sub.id) ?? 0) > Date.now()) return;
    const wc = sub.view.webContents;
    if (wc.isDestroyed()) return;
    let text = '';
    try {
      text = await withTimeout(wc.executeJavaScript('document.body ? document.body.innerText.slice(0, 50000) : ""', true), PROBE_TIMEOUT_MS);
    } catch {
      return;
    }
    const wait = parseVoteWait(typeof text === 'string' ? text : '');
    const fresh = isNewReading(sub.lastWait, wait);
    sub.lastWait = wait;
    if (fresh && this.votes.seen(rt.key, sub.id, wait)) this.onChange();
  }

  // A cada rodada do watchdog: relê as subpáginas abertas, esquece as que sumiram e avisa o voto que liberou.
  async checkVotes() {
    if (!this.votes) return;
    await Promise.all([...this.rt.values()].flatMap((rt) => [...rt.subs.values()].map((sub) => this.readVote(rt, sub).catch(() => {}))));
    const subs = new Map();
    for (const g of this.getConfig().games || []) {
      for (const a of g.accounts || []) for (const sp of a.subpages || []) subs.set(voteKey(`${g.id}:${a.id}`, sp.id), { g, a, sp });
    }
    this.votes.prune([...subs.keys()]);
    for (const k of this.votes.takeNewlyDue()) {
      const s = subs.get(k);
      const rt = s && this.rt.get(`${s.g.id}:${s.a.id}`);
      if (!s) continue;
      const text = `Já dá para votar de novo (${s.sp.title}).`;
      if (rt) this.alert(rt, text, 'vote');
      else this.notify(`${s.g.name} · ${s.a.name}`, text, undefined, { kind: 'vote' });
    }
  }

  // Hora em que o voto libera em cada subpágina da conta (só as que já mostraram o tempo).
  voteState(key, a) {
    if (!this.votes) return {};
    const out = {};
    for (const sp of a?.subpages || []) {
      const due = this.votes.dueAt(key, sp.id);
      if (due != null) out[sp.id] = due;
    }
    return out;
  }

  reloadSub(key, id) {
    const wc = this.rt.get(key)?.subs.get(id)?.view.webContents;
    if (wc && !wc.isDestroyed()) wc.reload();
  }

  // ---------- escolher na tela (criar alerta clicando no valor) ----------
  // Liga o modo de escolha na página da conta e espera o clique. Resolve com
  // { ok: true, selector, fragile, text, number } | { ok: false, cancelled?, error? }.
  // O código roda na página só enquanto a pessoa escolhe e se remove sozinho (selector.js).
  pick(key) {
    const rt = this.rt.get(key);
    const wc = rt?.view?.webContents;
    if (!wc || wc.isDestroyed()) return Promise.resolve({ ok: false, error: 'closed' });
    if (rt.tabs && rt.tabs.active !== GAME_TAB) this.selectTab(key, GAME_TAB); // uma subpágina na frente cobriria o jogo
    this.cancelPick('replaced');
    return new Promise((resolve) => {
      const p = { key, wc, finish: resolve };
      this.picking = p;
      wc.executeJavaScript(PICK_CODE, true).then(
        async (res) => {
          if (this.picking !== p) return; // cancelada: quem cancelou já respondeu
          this.picking = null;
          if (!res || res.cancelled) return resolve({ ok: false, cancelled: true });
          if (!res.ok || typeof res.selector !== 'string' || !res.selector) return resolve({ ok: false, error: 'no-selector' });
          const text = String(res.text || '').slice(0, 80);
          resolve({ ok: true, selector: res.selector.slice(0, 300), fragile: !!res.fragile, text, number: await this.readNumber(wc, res.selector) });
        },
        () => {
          if (this.picking !== p) return;
          this.picking = null;
          resolve({ ok: false, cancelled: true });
        }
      );
    });
  }

  cancelPick(reason = 'cancelled') {
    const p = this.picking;
    if (!p) return;
    this.picking = null;
    try {
      if (!p.wc.isDestroyed()) p.wc.executeJavaScript(PICK_CANCEL_CODE, true).catch(() => {});
    } catch {}
    p.finish({ ok: false, cancelled: true, reason });
  }

  // O número que o alerta leria agora nesse seletor: o mesmo código do watchdog, para a prévia bater com o alerta.
  async readNumber(wc, selector) {
    try {
      const args = { lo: { url: [], text: [] }, st: [], rc: [], w: [{ id: 'pick', kind: 'number', selector, pattern: '' }] };
      const res = await withTimeout(wc.executeJavaScript(`(${probeInPage.toString()})(${JSON.stringify(args)})`, true), PROBE_TIMEOUT_MS);
      const r = res?.watchers?.[0];
      return r?.found && typeof r.value === 'number' ? r.value : null;
    } catch {
      return null;
    }
  }

  // Apaga os arquivos que o site guardou nesta conta (cache do navegador, Cache Storage e service workers) e
  // recarrega. Login, cookies e o localStorage ficam: a conta continua entrando sozinha. Serve para site que
  // guardou um arquivo quebrado e passa a falhar em toda abertura (ex.: DigiIdle "Unexpected token '<'").
  async clearSiteCache(rt) {
    const [gid, aid] = rt.key.split(':');
    const ses = session.fromPartition(partitionFor(gid, aid));
    try {
      await ses.clearStorageData({ storages: ['cachestorage', 'serviceworkers', 'shadercache'] });
      await ses.clearCache();
    } catch (e) {
      this.log(rt, `Não consegui limpar o cache do site: ${e.message}`, 'warn');
      return;
    }
    this.log(rt, 'Limpei o cache do site (o login continua salvo) e recarreguei a conta.');
    rt.lastReload = 0;
    this.reload(rt, null);
  }

  // Conta removida de vez: também apaga o login salvo dela.
  async forget(gameId, accountId) {
    try {
      await session.fromPartition(partitionFor(gameId, accountId)).clearStorageData();
    } catch {}
  }

  // ---------- layout (posição das contas na janela) ----------
  setLayout(tiles) {
    this.layout = Array.isArray(tiles) ? tiles : [];
    this.applyLayout();
    this.triggerFreshEconomySnaps();
  }

  setWindowShown(shown) {
    this.windowShown = !!shown;
    if (this.windowShown) this.triggerFreshEconomySnaps();
  }

  // Bandeja econômica (opt-in nas Configurações): tira as views da janela enquanto na bandeja,
  // parando o desenho a 30 fps (docs/modo-economico.md). Ao abrir a janela, recoloca tudo.
  setTrayHidden(hidden) {
    if (hidden) {
      if (!this.getConfig().settings.trayEconomy || this.trayDetached) return;
      this.trayDetached = true;
      for (const rt of this.rt.values()) {
        if (rt.view && !rt.detached && !rt.popout) {
          try {
            this.win.contentView.removeChildView(rt.view);
          } catch {}
          rt.detached = true;
          rt.visible = false;
        }
        for (const sub of rt.subs.values()) {
          if (!sub.detached) {
            try {
              this.win.contentView.removeChildView(sub.view);
            } catch {}
            sub.detached = true;
            sub.visible = false;
          }
        }
      }
      return;
    }
    if (!this.trayDetached) return;
    this.trayDetached = false;
    for (const rt of this.rt.values()) {
      if (rt.view && rt.detached) {
        try {
          this.win.contentView.addChildView(rt.view);
        } catch {}
        rt.detached = false;
      }
      for (const sub of rt.subs.values()) {
        if (sub.detached) {
          try {
            this.win.contentView.addChildView(sub.view);
          } catch {}
          sub.detached = false;
        }
      }
    }
    this.applyLayout();
  }

  applyLayout() {
    const s = this.getConfig().settings;
    const vis = new Map(this.layout.map((t) => [t.key, t]));
    for (const rt of this.rt.values()) {
      if (!rt.view) continue;
      const wc = rt.view.webContents;
      if (wc.isDestroyed()) continue;
      if (rt.popout) {
        this.layoutPopout(rt, s);
        continue;
      }
      const t = this.trayDetached ? null : vis.get(rt.key);
      if (t) {
        rt.view.setBounds({
          x: Math.round(t.x),
          y: Math.round(t.y),
          width: Math.max(1, Math.round(t.w)),
          height: Math.max(1, Math.round(t.h)),
        });
        if (rt.zoom !== t.zoom) {
          rt.zoom = t.zoom;
          wc.setZoomFactor(t.zoom);
        }
        if (!rt.visible) {
          rt.view.setVisible(true);
          rt.visible = true;
        }
        rt.mode = t.focus ? 'focus' : 'mosaic';
      } else {
        if (rt.visible) {
          rt.view.setVisible(false);
          rt.visible = false;
        }
        rt.mode = 'hidden';
      }
      const fps = rt.mode === 'focus' ? 0 : rt.mode === 'mosaic' ? s.mosaicFps : s.backgroundFps;
      if (rt.fps !== fps) {
        rt.fps = fps;
        wc.executeJavaScript(`window.__idleHubSetFps && window.__idleHubSetFps(${Number(fps) || 0})`, true).catch(() => {});
      }
      const cssPaused = shouldPauseCss({ pauseCssAnimations: s.pauseCssAnimations, mode: rt.mode });
      if (rt.cssPaused !== cssPaused) {
        rt.cssPaused = cssPaused;
        wc.executeJavaScript(`window.__idleHubSetCssPause && window.__idleHubSetCssPause(${cssPaused})`, true).catch(() => {});
      }
      // Subpágina na frente: só ela toca. O jogo segue rodando por baixo, no mesmo lugar.
      const front = t && rt.tabs.active !== GAME_TAB ? rt.subs.get(rt.tabs.active) : null;
      const muted = s.muteAll || rt.mode !== 'focus' || !!front;
      if (rt.muted !== muted) {
        rt.muted = muted;
        wc.setAudioMuted(muted);
      }
      for (const sub of rt.subs.values()) this.layoutSub(rt, sub, sub === front ? t : null, s);
    }
  }

  // ---------- conta em outra janela ----------
  // A view da conta muda de janela (sai do mosaico e entra numa janela só dela): a página não recarrega, então o
  // jogo segue do mesmo ponto e os temporizadores não param. Fechar essa janela devolve a conta ao mosaico.
  popOut(rt) {
    if (!rt.view || rt.popout) return rt.popout?.focus();
    const b = rt.popoutBounds || { width: 1280, height: 760 };
    // IDLEHUB_HIDDEN_WINDOWS=1: testes sem abrir janela na tela de ninguém.
    const w = new BaseWindow({ ...b, show: !process.env.IDLEHUB_HIDDEN_WINDOWS, minWidth: 480, minHeight: 320, title: `${this.label(rt)} · IdleHub`, backgroundColor: '#0f1117', autoHideMenuBar: true, icon: path.join(__dirname, '../../build/icon.ico') });
    try {
      if (!rt.detached) this.win.contentView.removeChildView(rt.view);
    } catch {}
    for (const sub of rt.subs.values()) {
      sub.view.setVisible(false); // subpáginas ficam no mosaico, escondidas, até a conta voltar
      sub.visible = false;
    }
    rt.detached = false;
    w.contentView.addChildView(rt.view);
    rt.popout = w;
    const relayout = () => this.layoutPopout(rt, this.getConfig().settings);
    w.on('resize', relayout);
    w.on('close', () => this.closePopout(rt, true, true));
    this.log(rt, 'Abriu em outra janela');
    this.applyLayout();
    this.onChange();
  }

  // back: devolve a view ao mosaico (fechou a janela). Sem back, a view vai ser fechada (dormir, otimizar).
  closePopout(rt, back, closing = false) {
    const w = rt.popout;
    if (!w) return;
    rt.popout = null;
    try {
      if (!w.isDestroyed()) rt.popoutBounds = w.getBounds();
    } catch {}
    try {
      if (rt.view) w.contentView.removeChildView(rt.view);
    } catch {}
    if (back && rt.view) {
      rt.visible = false;
      rt.zoom = null;
      if (this.trayDetached) rt.detached = true;
      else {
        try {
          this.win.contentView.addChildView(rt.view);
        } catch {}
      }
    }
    try {
      if (!closing && !w.isDestroyed()) {
        w.removeAllListeners('close');
        w.close();
      }
    } catch {}
    if (back) {
      this.applyLayout();
      this.onChange();
    }
  }

  // A janela separada é tratada como conta aberta: sem limite de FPS, com som (se não estiver tudo mudo).
  layoutPopout(rt, s) {
    const w = rt.popout;
    const wc = rt.view.webContents;
    if (!w || w.isDestroyed()) return;
    const { width, height } = w.getContentBounds();
    rt.view.setBounds({ x: 0, y: 0, width: Math.max(1, width), height: Math.max(1, height) });
    if (rt.zoom !== 1) {
      rt.zoom = 1;
      wc.setZoomFactor(1);
    }
    if (!rt.visible) {
      rt.view.setVisible(true);
      rt.visible = true;
    }
    rt.mode = 'focus';
    if (rt.fps !== 0) {
      rt.fps = 0;
      wc.executeJavaScript('window.__idleHubSetFps && window.__idleHubSetFps(0)', true).catch(() => {});
    }
    if (rt.cssPaused !== false) {
      rt.cssPaused = false;
      wc.executeJavaScript('window.__idleHubSetCssPause && window.__idleHubSetCssPause(false)', true).catch(() => {});
    }
    const muted = !!s.muteAll;
    if (rt.muted !== muted) {
      rt.muted = muted;
      wc.setAudioMuted(muted);
    }
  }

  // Ao fechar o app: as janelas separadas fecham sem devolver nada.
  closePopouts() {
    for (const rt of this.rt.values()) this.closePopout(rt, false);
  }

  // `t`: o espaço da conta, se esta subpágina é a que aparece; senão fica escondida (continua carregada).
  layoutSub(rt, sub, t, s) {
    const wc = sub.view.webContents;
    if (wc.isDestroyed()) return;
    if (t) {
      sub.view.setBounds({ x: Math.round(t.x), y: Math.round(t.y), width: Math.max(1, Math.round(t.w)), height: Math.max(1, Math.round(t.h)) });
      if (sub.zoom !== t.zoom) {
        sub.zoom = t.zoom;
        wc.setZoomFactor(t.zoom);
      }
      if (!sub.visible) {
        this.win.contentView.addChildView(sub.view); // de novo = vai para o topo, acima do jogo
        sub.view.setVisible(true);
        sub.visible = true;
      }
    } else if (sub.visible) {
      sub.view.setVisible(false);
      sub.visible = false;
    }
    const muted = !t || s.muteAll || rt.mode !== 'focus';
    if (sub.muted !== muted) {
      sub.muted = muted;
      wc.setAudioMuted(muted);
    }
  }

  // ---------- ações ----------
  setSleeping(key, sleeping) {
    const { a } = this.find(key);
    if (!a) return;
    a.sleeping = sleeping;
    this.saveConfig();
    this.sync();
  }

  // Chaves das contas dormindo e `off:<jogo>` dos jogos desligados: a interface compara com o que ela tem e se
  // atualiza (a bandeja também acorda e dorme).
  sleepingKeys() {
    return this.getConfig().games.flatMap((g) => [
      ...(g.off ? [`off:${g.id}`] : []),
      ...g.accounts.filter((a) => a.sleeping).map((a) => `${g.id}:${a.id}`),
    ]);
  }

  action(key, act) {
    const rt = this.rt.get(key);
    if (!rt) return;
    const { g } = this.find(key);
    switch (act) {
      case 'sleep':
        return this.setSleeping(key, true);
      case 'wake':
        return this.setSleeping(key, false);
      case 'popout':
        return this.popOut(rt);
      case 'popin':
        return this.closePopout(rt, true);
      case 'reload':
        rt.lastReload = 0;
        this.resetRecovery(rt); // recarregar à mão zera as quedas
        return this.reload(rt, null);
      case 'optimize':
        this.resetRecovery(rt); // otimizar à mão é escolha da pessoa, como recarregar
        return this.optimize(rt, 'a pedido seu');
      case 'home':
        this.resetRecovery(rt);
        if (rt.view && g?.url) rt.view.webContents.loadURL(g.url).catch(() => {});
        return;
      case 'devtools':
        if (rt.view) rt.view.webContents.openDevTools({ mode: 'detach' });
        return;
      case 'clear-cache':
        this.resetRecovery(rt);
        return this.clearSiteCache(rt);
    }
  }

  gameAction(gameId, act) {
    const cfg = this.getConfig();
    const games = gameId ? cfg.games.filter((g) => g.id === gameId) : cfg.games;
    const optimizeKeys = [];
    for (const g of games) {
      // Desligar e ligar o jogo: as contas param (ou voltam) todas juntas, e cada uma guarda se estava dormindo.
      if (act === 'off' || act === 'on') {
        g.off = act === 'off';
        continue;
      }
      // "Acordar todas" de todos os jogos (bandeja, mosaico) não liga jogo desligado; no menu do próprio jogo, liga.
      if (act === 'wake-all' && g.off) {
        if (!gameId) continue;
        g.off = false;
      }
      for (const a of g.accounts) {
        const key = `${g.id}:${a.id}`;
        if (act === 'sleep-all') a.sleeping = true;
        else if (act === 'wake-all') a.sleeping = false;
        else if (act === 'reload-all') this.action(key, 'reload');
        else if (act === 'optimize-all' && !isAsleep(g, a) && this.rt.get(key)?.view) optimizeKeys.push(key);
      }
    }
    if (act === 'optimize-all') this.optimizeAll(optimizeKeys);
    else if (act !== 'reload-all') {
      this.saveConfig();
      this.sync();
    }
  }

  // Otimiza uma conta por vez, com espaço entre elas, para o PC não travar.
  optimizeAll(keys) {
    staggerDelays(keys.length, ALL_GAP_MS).forEach((delay, i) => {
      const timer = setTimeout(() => {
        this.optimizeTimers.delete(timer);
        const rt = this.rt.get(keys[i]);
        if (!rt?.view) return; // dormiu ou foi removida enquanto esperava
        this.resetRecovery(rt);
        this.optimize(rt, 'a pedido seu');
      }, delay);
      this.optimizeTimers.add(timer);
    });
  }

  // Fecha a conta e abre de novo num processo novo (a sessão guarda o login) e volta
  // na página em que ela estava. Devolve mais memória que recarregar, porque o
  // processo antigo some de vez. Não conta como queda e não passa pelo intervalo
  // mínimo de recarga.
  optimize(rt, reason) {
    const { g, a } = this.find(rt.key);
    if (!g?.url || !a || isAsleep(g, a) || !rt.view) return;
    const wc = rt.view.webContents;
    let current = '';
    try {
      if (!wc.isDestroyed()) current = wc.getURL();
    } catch {}
    const url = pickReturnUrl(current, g.url, g.loggedOut?.urlIncludes);
    const before = rt.mem;
    const pidBefore = process.env.IDLEHUB_DEBUG && !wc.isDestroyed() ? wc.getOSProcessId() : 0;
    this.destroyView(rt);
    this.createView(rt, g, url);
    if (process.env.IDLEHUB_DEBUG) {
      rt.view.webContents.once('did-stop-loading', () =>
        console.log(`[optimize] ${rt.key}: processo ${pidBefore} -> ${rt.view?.webContents.getOSProcessId()}`));
    }
    this.log(rt, `Otimizei a conta (${reason}): reabri num processo novo${before ? ` (estava com ${before} MB)` : ''}.`);
  }

  // Otimização do watchdog: confere a internet antes (reabrir sem rede só mostra erro).
  async autoOptimize(rt, reason) {
    const view = rt.view;
    if (!(await this.internetUp()) || rt.view !== view) return;
    this.optimize(rt, reason);
  }

  reload(rt, reason) {
    const now = Date.now();
    if (now - rt.lastReload < MIN_RELOAD_GAP_MS) return;
    if (reason && this.countFailure(rt, now)) return; // recarga automática: passou do limite de quedas
    rt.lastReload = now;
    rt.fails = 0;
    rt.blank = 0;
    const { g, a } = this.find(rt.key);
    if (!g || !a || isAsleep(g, a)) return;
    if (reason) {
      rt.reloads++;
      this.record(rt, 'reload', reason);
      this.alert(rt, `Recarreguei a conta: ${reason}.`);
    }
    const wc = rt.view?.webContents;
    if (!wc || wc.isDestroyed() || wc.isCrashed()) {
      this.destroyView(rt);
      this.createView(rt, g);
    } else if (g.url) {
      // Volta na página em que a conta estava (ex.: a tela do jogo), não na página de entrada do site.
      // Para ir ao link do jogo existe o "Início".
      wc.loadURL(pickReturnUrl(wc.getURL(), g.url, g.loggedOut?.urlIncludes)).catch(() => {});
    }
  }

  // Contas ligadas (com página). Contas dormindo ficam de fora.
  // PokeIdle: manda um pedido de leitura do Mercado pela conexão que a página da conta já tem (pokecollect.js).
  // Devolve 'sent', 'busy' (o Mercado está aberto na conta) ou 'none' (conta sem conexão ou sem o ouvinte).
  pokeSend(key, msg, guard) {
    const rt = this.rt.get(key);
    return rt?.view && rt.wire?.send ? rt.wire.send(msg, guard) : Promise.resolve('none');
  }

  // A busca do Mercado vai pedir a planilha de vendas: o download que a página tentar nesse tempo é cancelado em silêncio.
  expectQuietCsv(key, ms) {
    const rt = this.rt.get(key);
    if (rt) rt.quietCsvUntil = Date.now() + ms;
  }

  liveKeys() {
    return [...this.rt.values()].filter((rt) => rt.view).map((rt) => rt.key);
  }

  // Volta da suspensão (power.js): ignora o intervalo mínimo e não conta como queda
  // nem manda notificação, só entra na Atividade.
  reloadForResume(key, reason) {
    const rt = this.rt.get(key);
    const { g, a } = this.find(key);
    if (!rt || !g || !a || isAsleep(g, a)) return;
    if (rt.pausedUntil > Date.now()) return; // aberta em outro lugar: não derruba a outra sessão
    rt.lastReload = 0;
    this.reload(rt, null);
    this.log(rt, `Recarreguei a conta: ${reason}.`);
  }

  // ---------- recuperação (sem loops; regras em recovery.js) ----------
  resetRecovery(rt) {
    clearTimeout(rt.retryTimer);
    rt.retryTimer = null;
    rt.failures = [];
    rt.gaveUp = false;
    rt.retryAttempt = 0;
    rt.downNotified = false;
    rt.challengeSince = 0;
    rt.challengeNotified = false;
    rt.reconnectingSince = 0;
    rt.pausedUntil = 0; // recarregar à mão é escolha da pessoa: tira a pausa de "aberta em outro lugar"
    rt.sessionTakenNotified = false;
  }

  // Conta mais uma queda. Devolve true (e desiste) se passou do limite.
  countFailure(rt, now) {
    rt.failures = recordFailure(rt.failures, now);
    if (!tooManyFailures(rt.failures, now)) return false;
    clearTimeout(rt.retryTimer);
    rt.retryTimer = null;
    rt.status = 'attention';
    if (!rt.gaveUp) {
      rt.gaveUp = true;
      this.record(rt, 'gave-up');
      this.alert(rt, 'Esta conta caiu várias vezes seguidas e parei de recarregar. Precisa da sua atenção.', 'attention');
    }
    return true;
  }

  // Toda recarga automática passa por aqui: sem internet não adianta recarregar.
  async autoReload(rt, reason) {
    if (rt.gaveUp) {
      rt.status = 'attention';
      return;
    }
    const view = rt.view;
    const up = await this.internetUp();
    if (rt.view !== view) return; // conta dormiu ou foi recriada no meio
    if (!up) {
      rt.status = 'no-internet';
      return this.onChange();
    }
    this.reload(rt, reason);
  }

  // Testa a internet e avisa UMA vez (para o app todo) quando cai e quando volta.
  async internetUp() {
    const up = await checkInternet();
    if (!up && !this.internetDown) {
      this.internetDown = true;
      const text = 'A internet do PC caiu. As contas voltam sozinhas quando ela voltar.';
      this.record(null, 'offline');
      this.log(null, text, 'alert');
      this.notify('IdleHub', text, undefined, { kind: 'internet' });
    } else if (up && this.internetDown) {
      this.internetDown = false;
      this.record(null, 'online');
      this.log(null, 'A internet voltou. Recarregando as contas que estavam sem ela.');
      this.resumeAfterInternet();
    }
    return up;
  }

  // Recarrega as contas que esperavam a internet, uma por vez para não pesar.
  resumeAfterInternet() {
    let i = 0;
    const now = Date.now();
    // Os sockets caíram junto com a internet: o jogo ganha tempo para reconectar antes de contar como "caiu".
    for (const rt of this.rt.values()) restartDropWait(rt.net, now);
    for (const rt of this.rt.values()) {
      if (rt.status !== 'no-internet') continue;
      clearTimeout(rt.retryTimer);
      rt.retryTimer = setTimeout(() => {
        rt.retryTimer = null;
        if (rt.status === 'no-internet') this.reopen(rt);
      }, i++ * 1500);
    }
  }

  // Carrega a página de novo (ou refaz a conta, se o processo dela morreu).
  reopen(rt) {
    const { g, a } = this.find(rt.key);
    if (!g?.url || !a || isAsleep(g, a)) return;
    const wc = rt.view?.webContents;
    if (!wc || wc.isDestroyed() || wc.isCrashed()) {
      this.destroyView(rt);
      this.createView(rt, g);
    } else {
      wc.loadURL(g.url).catch(() => {});
    }
  }

  // A página não carregou: ou a internet caiu, ou o jogo está fora do ar.
  async loadFailed(rt) {
    const view = rt.view;
    rt.status = 'server-down'; // provisório, para o did-stop-loading e o watchdog não acharem que está ok
    const up = await this.internetUp();
    if (rt.view !== view) return;
    if (!up) {
      rt.status = 'no-internet';
      return this.onChange();
    }
    this.serverDown(rt);
  }

  // Jogo fora do ar (erro 52x ou falha de carga com internet): tenta de novo com espera crescente.
  // Fora do contador de quedas: a culpa não é da conta, e o limite de 5 em 10 min desistiria
  // antes de a espera chegar a 10 e 15 min.
  serverDown(rt) {
    rt.status = 'server-down';
    if (!rt.downNotified) {
      rt.downNotified = true;
      this.record(rt, 'server-down');
      this.alert(rt, 'O jogo está fora do ar, não é o IdleHub. Tento de novo sozinho.');
    }
    this.onChange();
    if (rt.retryTimer) return;
    rt.retryTimer = setTimeout(async () => {
      rt.retryTimer = null;
      if (rt.status !== 'server-down' || !rt.view) return;
      rt.retryAttempt++;
      if (!(await this.internetUp())) {
        if (rt.status === 'server-down') rt.status = 'no-internet';
        return this.onChange();
      }
      if (rt.status === 'server-down') this.reopen(rt);
    }, backoffMs(rt.retryAttempt));
  }

  // ---------- watchdog + alertas ----------
  startWatchdog() {
    clearInterval(this.timer);
    const sec = Math.max(10, Number(this.getConfig().settings.watchdogIntervalSec) || 30);
    this.intervalMs = sec * 1000;
    this.timer = setInterval(() => this.tick(), this.intervalMs);
    this.startEconomyLoop();
  }

  // ---------- modo econômico por foto (economy.js) ----------
  startEconomyLoop() {
    clearInterval(this.economyTimer);
    this.economyTimer = setInterval(() => this.captureEconomyAll(), ECONOMY_INTERVAL_MS);
  }

  scheduleEconomySnap(key, delayMs) {
    const timer = setTimeout(() => {
      this.economySnapTimers.delete(timer);
      const rt = this.rt.get(key);
      if (rt) this.captureEconomyOne(rt).catch(() => {});
    }, delayMs);
    this.economySnapTimers.add(timer);
  }

  // Quando a pessoa volta para a janela ou abre o mosaico, fotografa logo as contas econômicas
  // que ainda estão sem foto recente (espalhadas de leve para não travar).
  triggerFreshEconomySnaps() {
    if (!this.windowShown || this.trayDetached) return;
    const now = Date.now();
    let i = 0;
    for (const rt of this.rt.values()) {
      const { g } = this.find(rt.key);
      if (!shouldCaptureEconomy({ hasView: !!rt.view, economyMode: !!g?.economyMode, visible: rt.visible, windowShown: this.windowShown, trayDetached: this.trayDetached })) continue;
      if (now - (rt.lastSnapAt || 0) < 10000) continue;
      this.scheduleEconomySnap(rt.key, 200 + i++ * 250);
    }
  }

  captureEconomyAll() {
    if (!this.windowShown || this.trayDetached) return;
    const list = [];
    for (const rt of this.rt.values()) {
      const { g } = this.find(rt.key);
      if (shouldCaptureEconomy({ hasView: !!rt.view, economyMode: !!g?.economyMode, visible: rt.visible, windowShown: this.windowShown, trayDetached: this.trayDetached })) {
        list.push(rt.key);
      }
    }
    if (!list.length) return;
    const gap = economySnapGap(list.length, ECONOMY_INTERVAL_MS);
    list.forEach((key, i) => this.scheduleEconomySnap(key, i * gap));
  }

  async captureEconomyOne(rt) {
    const { g } = this.find(rt.key);
    if (!shouldCaptureEconomy({ hasView: !!rt.view, economyMode: !!g?.economyMode, visible: rt.visible, windowShown: this.windowShown, trayDetached: this.trayDetached })) return;
    const wc = rt.view.webContents;
    if (wc.isDestroyed()) return;
    rt.lastSnapAt = Date.now();
    try {
      const img = await withTimeout(wc.capturePage(undefined, { stayHidden: true }), 4000);
      if (!img || img.isEmpty() || !rt.view || rt.view.webContents !== wc || rt.visible) return;
      const small = img.resize({ width: ECONOMY_THUMB_WIDTH, quality: 'good' });
      const url = `data:image/jpeg;base64,${small.toJPEG(ECONOMY_JPEG_QUALITY).toString('base64')}`;
      this.onEconomySnap(rt.key, url);
    } catch {}
  }

  async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      if (this.internetDown) await this.internetUp(); // quando volta, recarrega as contas
      // Uma conta de cada vez, espalhadas (watchdogGap). Cada uma atualiza a tela assim que é lida.
      const list = [...this.rt.values()].filter((rt) => rt.view);
      const gap = watchdogGap(list.length, this.intervalMs || 30000);
      await Promise.all(
        list.map(async (rt, i) => {
          if (i) await new Promise((r) => setTimeout(r, i * gap));
          await this.check(rt).catch(() => {});
          if (i) this.onChange();
        })
      );
      await this.checkVotes().catch(() => {});
    } finally {
      this.ticking = false;
      this.onChange();
    }
  }

  async check(rt) {
    const { g, a } = this.find(rt.key);
    if (!g || !a || !rt.view || !g.url) return;
    const wc = rt.view.webContents;
    if (wc.isDestroyed()) return;
    const s = this.getConfig().settings;

    // Pausada por "aberta em outro lugar": não recarrega por nada até acabar.
    if (rt.pausedUntil > Date.now()) return;

    if (rt.gaveUp) {
      rt.status = 'attention';
      return;
    }
    if (rt.status === 'loading') {
      if (Date.now() - rt.loadStart < LOADING_GRACE_MS) return;
      return this.autoReload(rt, 'ficou carregando por tempo demais');
    }
    // Travou: tenta de novo a cada rodada se a primeira recarga foi barrada pela pausa mínima.
    if (rt.status === 'crashed') return this.autoReload(rt, 'a página tinha travado');
    // Esses esperam o próprio temporizador (a página aberta pode ser a de erro do Chromium).
    if (rt.status === 'no-internet' || rt.status === 'server-down') return;

    const args = {
      lo: { url: g.loggedOut?.urlIncludes || [], text: g.loggedOut?.textIncludes || [] },
      st: g.sessionTaken?.textIncludes || [],
      rc: g.reconnecting?.textIncludes || [],
      w: (g.watchers || []).filter((w) => w.enabled),
    };
    let res = null;
    try {
      res = await withTimeout(wc.executeJavaScript(`(${probeInPage.toString()})(${JSON.stringify(args)})`, true), PROBE_TIMEOUT_MS);
    } catch {
      res = null;
    }
    if (!rt.view || rt.view.webContents !== wc) return; // conta dormiu/recriada no meio

    if (!res) {
      rt.fails++;
      rt.status = 'unresponsive';
      if (rt.fails >= (Number(s.reloadAfterFailures) || 2)) this.autoReload(rt, 'parou de responder');
      return;
    }
    rt.fails = 0;

    // Vem antes de "em branco" e "deslogada": a tela de aviso do jogo não é nenhuma das duas.
    if (res.sessionTaken) {
      rt.blank = 0;
      rt.status = 'session-taken';
      rt.pausedUntil = Date.now() + SESSION_TAKEN_PAUSE_MS; // texto ainda lá: renova a pausa
      if (!rt.sessionTakenNotified) {
        rt.sessionTakenNotified = true;
        this.record(rt, 'session-taken');
        this.alert(rt, 'A conta foi aberta em outro lugar. Pausei o watchdog dela por 10 minutos para não derrubar a outra sessão.', 'attention');
      }
      return;
    }
    rt.sessionTakenNotified = false;
    rt.pausedUntil = 0;

    const kind = classifyPage({ title: res.title, text: res.head, length: res.len });
    if (kind === 'cloudflare') {
      // Não recarrega: a verificação costuma passar sozinha. Se demorar, a pessoa resolve na conta.
      rt.status = 'challenge';
      rt.challengeSince ||= Date.now();
      if (!rt.challengeNotified && Date.now() - rt.challengeSince >= CHALLENGE_NOTIFY_MS) {
        rt.challengeNotified = true;
        this.record(rt, 'challenge');
        this.alert(rt, 'O site pediu uma verificação. Abra a conta e clique na caixa.', 'attention');
      }
      return;
    }
    rt.challengeSince = 0;
    rt.challengeNotified = false;
    if (kind) return this.serverDown(rt);
    // Página normal de novo: a espera e o aviso de "fora do ar" recomeçam do zero.
    rt.retryAttempt = 0;
    rt.downNotified = false;

    // Vem depois da sessão tomada e dos erros do site, e antes de "em branco" e "deslogada".
    // Não recarrega de cara: o jogo costuma reconectar sozinho. Só se passar do limite,
    // e aí pelo autoReload, que conta a queda e respeita internet e pausa mínima.
    if (res.reconnecting) {
      rt.blank = 0;
      rt.status = 'reconnecting';
      rt.reconnectingSince ||= Date.now();
      if (reconnectingTooLong(rt.reconnectingSince, Date.now())) {
        rt.reconnectingSince = 0; // a nova página começa a contar do zero
        return this.autoReload(rt, 'ficou reconectando');
      }
      return;
    }
    rt.reconnectingSince = 0;

    if (res.blank) {
      rt.blank++;
      if (rt.blank >= 2) return this.autoReload(rt, 'tela em branco');
    } else rt.blank = 0;

    if (res.loggedOut) {
      rt.status = 'logged-out';
      if (!rt.loggedOutNotified) {
        rt.loggedOutNotified = true;
        this.record(rt, 'logged-out');
        this.alert(rt, 'A conta saiu do login. Entre de novo nela.', 'attention');
      }
    } else {
      rt.loggedOutNotified = false;
      rt.status = 'ok';
      if (rt.openIssue) {
        rt.openIssue = false;
        this.record(rt, 'recovered');
      }
    }

    for (const w of args.w) {
      const r = res.watchers.find((x) => x.id === w.id);
      if (!r || !r.found) {
        rt.values[w.id] = null;
        rt.trig[w.id] = false;
        continue;
      }
      const v = r.value;
      const prev = rt.values[w.id];
      rt.values[w.id] = v;
      let hit = false;
      if (w.kind === 'text') hit = !!v;
      else {
        const n = Number(w.value);
        hit =
          w.op === '>=' ? v >= n :
          w.op === '<=' ? v <= n :
          w.op === '>' ? v > n :
          w.op === '<' ? v < n :
          w.op === '=' ? v === n :
          w.op === 'change' ? prev != null && v !== prev : false;
      }
      const was = !!rt.trig[w.id];
      rt.trig[w.id] = hit;
      if (hit && (!was || w.op === 'change')) {
        this.record(rt, 'alert', w.name);
        this.alert(rt, w.kind === 'text' ? `${w.name}` : `${w.name}: ${fmtNum(v)}`, 'watch');
      }
    }

    // Conexão com o servidor do jogo (só em conta funcionando bem): avisa se ficou sem dados e
    // recarrega se a conexão caiu e não voltou. Passa pelo autoReload (sem internet não recarrega,
    // conta a queda e desiste no limite).
    if (rt.status === 'ok') {
      const reload = this.checkConnection(rt, res.net, s);
      if (reload) return this.autoReload(rt, 'a conexão com o servidor caiu');
    }

    // Conta funcionando bem: por memória ou por tempo, reabre num processo novo (otimizar.js).
    // Recarregar só a página não devolve a memória; por isso o limite agora otimiza.
    // Só uma por vez no app todo (nextOptimizeAt), para não reabrir todas juntas.
    if (rt.status !== 'ok') return;
    const now = Date.now();
    const why = autoOptimizeReason({
      now, createdAt: rt.createdAt, everyHours: s.optimizeEveryHours, mem: rt.mem, limitMB: s.memoryLimitMB,
      nextAllowedAt: this.nextOptimizeAt,
    });
    if (!why) return;
    this.nextOptimizeAt = now + AUTO_GAP_MS;
    return this.autoOptimize(rt, why);
  }

  // Atualiza rt.conn (o que aparece na tela) e avisa se ficou sem dados. Devolve true se é hora de recarregar.
  checkConnection(rt, snap, s) {
    const now = Date.now();
    noteSockets(rt.net, snap, now);
    if (this.internetDown) {
      rt.conn = null; // sem internet é outro problema (e outro aviso): não acusa o jogo
      return false;
    }
    const c = connectionState(rt.net, now, { silentAfterMs: silentAfterMs(s.connectionNotifyMin) });
    rt.conn = c.state === 'unknown' ? null : { state: c.state, idle: fmtIdle(c.idleMs) };
    if (shouldNotifySilence({ state: c.state, minutes: s.connectionNotifyMin, notified: rt.silentNotified })) {
      rt.silentNotified = true;
      this.record(rt, 'alert', 'Sem dados do servidor');
      this.alert(rt, `O jogo está sem receber dados do servidor há ${fmtIdle(c.idleMs)}.`);
    } else if (c.state === 'connected' && rt.silentNotified) {
      rt.silentNotified = false;
      this.log(rt, 'O jogo voltou a receber dados do servidor.');
    }
    if (!c.reload || now < this.nextConnReloadAt) return false;
    this.nextConnReloadAt = now + RELOAD_GAP_MS;
    return true;
  }

  // tracker (metrics.js): guarda o histórico e diz se a conta está pesada. Só números, nada caro.
  updateMetrics(metrics, tracker) {
    const byPid = new Map(metrics.map((m) => [m.pid, m]));
    for (const rt of this.rt.values()) {
      const wc = rt.view?.webContents;
      if (!wc || wc.isDestroyed()) {
        rt.mem = 0;
        rt.cpu = 0;
        continue;
      }
      const pid = wc.getOSProcessId();
      const m = byPid.get(pid);
      rt.mem = m ? Math.round(m.memory.workingSetSize / 1024) : 0;
      rt.cpu = m ? normalizeCpu(m.cpu?.percentUsage) : 0;
      // Subpáginas abertas pesam na conta (cada processo conta uma vez só).
      const seen = new Set([pid]);
      for (const sub of rt.subs.values()) {
        if (sub.view.webContents.isDestroyed()) continue;
        const sp = sub.view.webContents.getOSProcessId();
        const sm = seen.has(sp) ? null : byPid.get(sp);
        seen.add(sp);
        if (!sm) continue;
        rt.mem += Math.round(sm.memory.workingSetSize / 1024);
        rt.cpu += normalizeCpu(sm.cpu?.percentUsage);
      }
    }
    if (!tracker) return;
    const accounts = [...this.rt.values()].map((rt) => ({ key: rt.key, gameId: rt.key.split(':')[0], cpu: rt.cpu || 0, mem: rt.mem }));
    tracker.ingest({ accounts, processes: metrics });
    const limit = Number(this.getConfig().settings.memoryLimitMB) || 0;
    for (const rt of this.rt.values()) rt.heavy = !!rt.view && tracker.heavy(rt.key, rt.mem, limit);
  }

  snapshot() {
    const accounts = {};
    for (const rt of this.rt.values()) {
      accounts[rt.key] = {
        status: rt.status,
        live: !!rt.view,
        mem: rt.mem,
        cpu: rt.cpu || 0,
        heavy: !!rt.heavy,
        values: rt.values,
        trig: rt.trig,
        reloads: rt.reloads,
        lastEvent: rt.lastEvent,
        title: rt.title,
        ...this.tabState(rt),
        votes: this.voteState(rt.key, this.find(rt.key).a),
        conn: rt.conn,
        popout: !!rt.popout,
      };
    }
    return { accounts, log: this.logs.slice(-150) };
  }

  // Estado de agora de cada conta ligada, no formato que o summarize() de events.js espera.
  accountStates() {
    const out = {};
    for (const rt of this.rt.values()) {
      if (!rt.view) continue;
      const { g, a } = this.find(rt.key);
      out[rt.key] = { game: g?.name || '', who: a?.name || rt.key, status: rt.status };
    }
    return out;
  }

  shutdown() {
    clearInterval(this.timer);
    clearInterval(this.economyTimer);
    for (const t of this.economySnapTimers) clearTimeout(t);
    this.economySnapTimers.clear();
    for (const t of this.optimizeTimers) clearTimeout(t);
    this.optimizeTimers.clear();
    for (const rt of this.rt.values()) this.destroyView(rt);
  }
}

// probeInPage sai também para os testes (test/probe.test.js).
module.exports = { AccountManager, probeInPage };
