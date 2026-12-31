const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, Notification, shell, dialog, protocol, net, powerMonitor } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const config = require('./config');
const { BUNDLED, PRESETS, gameFromPreset, sanitizeGame, makeAccounts, migrateSessionTaken, migrateReconnecting, reorderGames } = require('./games');
const { createCatalog, syncGame, baseOf } = require('./catalog');
const { AccountManager } = require('./accounts');
const { VoteStore } = require('./votetimer');
const { IdleLive } = require('./idlelive');
const { PanelView } = require('./panel');
const { setupPower } = require('./power');
const { attachShortcuts } = require('./shortcuts');
const devreload = require('./devreload');
const { createRemote } = require('./remote');
const { MetricsTracker } = require('./metrics');
const { createEventLog, summarize } = require('./events');
const { setupAway } = require('./away');
const daily = require('./daily');
const { ExtensionStore } = require('./extensions');
const { UserScriptStore } = require('./userscript-store');
const { createManualFetch } = require('./netfetch');
const { resolveUiPath } = require('./uipath');
const alerts = require('./alerts');
const { createNotices, activeNotices } = require('./notices');
const { createIdleDeckImporter } = require('./idledeck');
const { createMiniHud } = require('./minihud');
const updatesig = require('./updatesig');
const { createPokeStats } = require('./pokestats');
const { createMarket } = require('./pokemarket');
const { createCollector } = require('./pokecollect');
const { createTracker, bandOf, TrackerError } = require('./pvptracker');
const { analyze: analyzePvp } = require('./pvpadvisor');

// Pasta de dados alternativa (útil para testar sem mexer na sua config real).
if (process.env.IDLEHUB_DATA) app.setPath('userData', process.env.IDLEHUB_DATA);

// Jogos precisam continuar rodando mesmo com a janela escondida/minimizada.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
// Recursos do Chromium que o app não usa e que seguram páginas antigas/serviços na RAM.
app.commandLine.appendSwitch('disable-features', 'BackForwardCache,Translate,MediaRouter');

const APP_ID = 'com.idlehub.app';
// Em dev (npm start) não define o ID: assim a barra de tarefas usa o ícone da janela.
if (app.isPackaged) app.setAppUserModelId(APP_ID);
// User-agent de Chrome comum (alguns sites recusam o "Electron" no UA).
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
app.userAgentFallback = app.userAgentFallback
  .replace(/\sElectron\/\S+/i, '')
  .replace(new RegExp(`\\s${escapeRe(app.getName())}\\/\\S+`, 'i'), '');

// Ícone: pixel art do IdleLive. .ico (vários tamanhos) para janela e bandeja; .png para notificações.
const ICON = path.join(__dirname, '../../build/icon.png');
const ICON_ICO = path.join(__dirname, '../../build/icon.ico');

// A interface abre por idlehub://app/… em vez de file://: assim ela pode buscar os ícones e a fonte
// que vêm junto com o app (o Chromium não deixa uma página file:// usar fetch). Só estas pastas são servidas.
const APP_ROOT = path.join(__dirname, '..', '..');
const UI_ALLOWED = [
  'src/renderer/',
  'node_modules/@awesome.me/webawesome/dist-cdn/',
  'node_modules/@fortawesome/fontawesome-free/svgs/',
  'node_modules/@fontsource/montserrat/',
];
protocol.registerSchemesAsPrivileged([{ scheme: 'idlehub', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

function serveUi() {
  protocol.handle('idlehub', (req) => {
    const abs = resolveUiPath(new URL(req.url).pathname, APP_ROOT, UI_ALLOWED);
    if (!abs) return new Response('Não encontrado', { status: 404 });
    return net.fetch(pathToFileURL(abs).toString());
  });
}

// Abrir com o Windows: em dev o exe é o electron.exe genérico, e sem a pasta do app ele abriria a
// tela vazia do Electron no lugar do IdleHub. Empacotado, o exe já é o app. Fora do instalador, abre
// em modo dev: senão a cópia aberta no login ocupa o lugar (uma cópia só) e o atalho dev só a mostra.
const loginItem = () => (app.isPackaged ? {} : { path: process.execPath, args: [path.resolve(APP_ROOT), '--dev'] });
const getOpenAtLogin = () => app.getLoginItemSettings(loginItem()).openAtLogin;
const setOpenAtLogin = (on) => app.setLoginItemSettings({ openAtLogin: !!on, ...loginItem() });

// Versões antigas gravaram em dev só o electron.exe, ou ele com a pasta mas sem --dev: troca pela entrada certa.
function fixLoginItem() {
  if (app.isPackaged || getOpenAtLogin()) return;
  const old = [[], [path.resolve(APP_ROOT)]].some((args) => app.getLoginItemSettings({ path: process.execPath, args }).openAtLogin);
  if (old) setOpenAtLogin(true);
}

let cfg;
let win = null;
let tray = null;
let mgr = null;
let idlelive = null;
let panel = null;
let remote = null;
let extensions = null; // extensões do Chrome por conta (extensions.js)
let userscripts = null; // scripts de usuário por conta (userscript-store.js)
const tracker = new MetricsTracker(); // histórico de CPU e memória (metrics.js)
let events = null;
let away = null;
let dailyJob = null;
let catalog = null; // lista de jogos prontos (do app + baixada da internet)
let notices = null; // canal de avisos e interruptores remotos (notices.js)
let idledeck = null; // importar contas do IdleDeck (idledeck.js)
let hud = null; // Mini-HUD (minihud.js)
const poke = createPokeStats(); // estatísticas do PokeIdle lidas das mensagens do jogo (pokestats.js)
let market = null; // preços vistos no histórico do Mercado do PokeIdle (pokemarket.js)
let collector = null; // busca o Mercado do PokeIdle de tempos em tempos (pokecollect.js)
let quitting = false;
// npm run dev: a interface se recarrega sozinha quando o código dela muda (devreload.js). Nunca no app instalado.
// let: abrir o atalho dev com o app já aberto sem --dev liga o modo na hora (second-instance).
let DEV = !app.isPackaged && process.argv.includes('--dev');
let trayHintShown = false;
let emitQueued = false;
let rev = 0; // sobe quando a config muda por fora da interface (bandeja): ela vê e busca de novo

const saveConfig = () => config.save(cfg);

// Só a página da interface recarrega: as contas e o Painel são outras páginas e seguem rodando.
let devWatching = false;
function startDevReload() {
  if (devWatching) return;
  devWatching = true;
  devreload.watchSource({
    root: path.join(__dirname, '..'),
    onUi: () => win && !win.isDestroyed() && win.webContents.reloadIgnoringCache(),
    log: (m) => console.warn('[dev]', m),
  });
}

// Abriram o app de novo (atalho, menu Iniciar). Veio com --dev e esta cópia abriu sem: liga o modo
// dev aqui mesmo, sem fechar as contas, e recarrega a interface para pegar o código de agora.
function onSecondInstance(_e, argv) {
  if (!app.isPackaged && !DEV && argv.includes('--dev')) {
    DEV = true;
    startDevReload();
    win?.webContents.reloadIgnoringCache();
  }
  showWindow();
}

function showWindow() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// phone=false: avisos só do app (ex.: "continua rodando") não vão para o Discord e afins.
// kind: tipo do aviso (alerts.js), que escolhe o som. Avisos que chegam juntos viram um só por tipo (fila abaixo).
function notify(title, body, key, { phone = true, onClick, kind = 'app' } = {}) {
  notifyQueue.push({ title, body, key, phone, onClick, kind });
}

const notifyQueue = alerts.createNotifyQueue({ show: showNotification });

function showNotification({ title, body, key, phone, onClick, kind }) {
  if (phone) remote?.sendAll({ title, body }); // não espera e não lança; vale mesmo com notifyWindows desligado
  const volume = alerts.soundFor(cfg.settings.sounds, kind);
  const sound = cfg.settings.sounds?.cats?.[kind];
  if (volume > 0 && win && !win.isDestroyed()) win.webContents.send('play-sound', { kind, volume, tone: sound.tone });
  if (!cfg.settings.notifyWindows || !Notification.isSupported()) return;
  // Com o som do IdleHub tocando, a notificação fica muda (senão tocam os dois).
  const n = new Notification({ title, body, icon: ICON, silent: volume > 0 });
  n.on('click', () => {
    if (!win || win.isDestroyed()) return; // janela já fechada: não há o que mostrar
    showWindow();
    if (onClick) onClick();
    else if (key) win.webContents.send('focus-account', key);
  });
  n.show();
}

// Atalhos de teclado: a interface decide o que fazer (ela sabe a ordem das contas e qual está aberta).
function sendShortcut(shortcut) {
  if (win && !win.isDestroyed()) win.webContents.send('shortcut', shortcut);
}

// Resumo do que aconteceu com as contas entre from e to (para o cartão "Enquanto você estava fora" e afins).
function summaryFor(from, to) {
  return summarize(events.all(), from, to, { accounts: mgr.accountStates() });
}

// A pessoa voltou depois de horas: manda o resumo para a interface (ela mostra quando a janela abrir).
function onBack({ from, to }) {
  if (win && !win.isDestroyed()) win.webContents.send('away-summary', summaryFor(from, to));
}

// Resumo do dia: o texto vai para os canais ligados; no app, o cartão abre na hora se a janela estiver à vista,
// senão a notificação do Windows (curta) abre o resumo ao clicar.
function showDailyInApp(summary) {
  if (!win || win.isDestroyed()) return;
  showWindow();
  win.webContents.send('daily-summary', { ...summary, kind: 'daily' });
}

function onDailyDue({ from, to }) {
  const summary = summaryFor(from, to);
  remote?.sendAll(daily.formatDaily(summary)); // não espera e não lança
  if (win && !win.isDestroyed() && win.isVisible() && !win.isMinimized()) {
    win.webContents.send('daily-summary', { ...summary, kind: 'daily' });
  } else {
    notify(daily.TITLE, daily.shortLine(summary), undefined, { phone: false, onClick: () => showDailyInApp(summary) });
  }
}

function emitState() {
  emitQueued = false;
  if (!win || win.isDestroyed()) return;
  const metrics = app.getAppMetrics();
  mgr.updateMetrics(metrics, tracker);
  const totalMem = Math.round(metrics.reduce((s, m) => s + (m.memory?.workingSetSize || 0), 0) / 1024);
  const snap = mgr.snapshot();
  // PokeIdle: o resumo curto (XP/h e lucro/h) vai no topo de cada conta; o resto só com a janela Estatísticas aberta.
  for (const k of poke.keys()) {
    const s = poke.summary(k);
    if (snap.accounts[k] && s) snap.accounts[k].poke = { live: s.live, xpH: s.rate.xp, netH: s.rate.net };
  }
  hud?.update(); // o Mini-HUD vale justamente com a janela na bandeja
  // As métricas acima continuam sendo guardadas (Desempenho, contas pesadas). Só a interface, que ninguém está vendo
  // na bandeja ou minimizada, não é redesenhada; 'show' e 'restore' chamam emitState na hora.
  if (win.isVisible() && !win.isMinimized()) {
    win.webContents.send('state', { runtime: snap, sleeping: mgr.sleepingKeys(), rev, totalMem, totalCpu: tracker.latest.app.cpu, idlelive: idlelive.snapshot() });
  }
  updateTrayMenu();
  if (process.env.IDLEHUB_DEBUG) {
    const line = Object.entries(snap.accounts).map(([k, a]) => `${k.split(':')[1]}=${a.status}${a.conn ? `+${a.conn.state}` : ''}/${a.mem}MB`).join(' ');
    console.log(`[state] idlelive=${idlelive.status} total=${totalMem}MB ${line}`);
  }
}

function scheduleEmit() {
  if (emitQueued) return;
  emitQueued = true;
  setTimeout(emitState, 150);
}

function updateTrayMenu() {
  if (!tray) return;
  const snap = mgr.snapshot().accounts;
  const all = Object.values(snap);
  const running = all.filter((a) => a.live).length;
  tray.setToolTip(`IdleHub — ${running}/${all.length} contas rodando`);
}

// Chaves "idDoJogo:idDaConta" de todas as contas (as mesmas de accounts.js e da interface).

// Menu da bandeja.
function buildTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Abrir painel', click: showWindow },
      { label: 'Mini-HUD', type: 'checkbox', checked: !!cfg.settings.miniHud, click: (item) => setMiniHud(item.checked) },
      { type: 'separator' },
      { label: 'Acordar todas as contas', click: () => mgr.gameAction(null, 'wake-all') },
      { label: 'Dormir todas as contas', click: () => mgr.gameAction(null, 'sleep-all') },
      { type: 'separator' },
      { label: 'Sair', click: () => { quitting = true; app.quit(); } },
    ])
  );
}

function createTray() {
  const img = nativeImage.createFromPath(ICON_ICO);
  tray = new Tray(img);
  tray.on('click', showWindow);
  buildTrayMenu();
  updateTrayMenu();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: '#0b0d12',
    autoHideMenuBar: true,
    icon: ICON_ICO,
    title: 'IdleHub',
    webPreferences: {
      preload: path.join(__dirname, '../preload/ui.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required', // sons dos avisos tocam com a janela escondida, sem clique antes
    },
  });
  win.removeMenu();
  attachShortcuts(win.webContents, sendShortcut); // F5 também não deve recarregar a página da interface
  win.loadURL('idlehub://app/src/renderer/index.html');
  if (process.env.IDLEHUB_DEBUG) {
    win.webContents.on('console-message', (e) => console.log(`[ui] ${e.level}: ${e.message} (${e.sourceId}:${e.lineNumber})`));
    // Teste: IDLEHUB_UI_EVAL roda um trecho na interface depois de abrir (ex.: clicar num botão antes do print).
    if (process.env.IDLEHUB_UI_EVAL) win.webContents.once('did-finish-load', () => setTimeout(() => win.webContents.executeJavaScript(process.env.IDLEHUB_UI_EVAL).catch((err) => console.log(`[ui-eval] ${err.message}`)), 3000));
  }
  win.once('ready-to-show', () => {
    if (!cfg.settings.startMinimized || !cfg.onboarded) win.show();
  });
  win.on('close', (e) => {
    if (!quitting && cfg.settings.closeToTray) {
      e.preventDefault();
      win.hide();
      if (!trayHintShown) {
        trayHintShown = true;
        notify('IdleHub continua rodando', 'As contas seguem ativas. Use o ícone perto do relógio para abrir ou sair.', undefined, { phone: false });
      }
    }
  });
  // Na bandeja ou minimizada, a interface e o Painel não recebem atualização (emitState); ao voltar, recebem na hora.
  const onShown = () => {
    panel?.setWindowShown(true);
    mgr?.setWindowShown(true);
    if (mgr) emitState();
  };
  const onHidden = () => {
    panel?.setWindowShown(false);
    mgr?.setWindowShown(false);
  };
  win.on('show', () => {
    mgr?.setTrayHidden(false);
    onShown();
  });
  win.on('restore', onShown);
  win.on('hide', () => {
    onHidden();
    mgr?.setTrayHidden(true);
  });
  win.on('minimize', onHidden);
  win.webContents.setWindowOpenHandler(({ url }) => {
    // Só http(s) vai para o navegador: outros esquemas (file:, ms-…) poderiam abrir programas.
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  // Teste visual: IDLEHUB_SCREENSHOT=arquivo.png salva um print da interface.
  if (process.env.IDLEHUB_SCREENSHOT) {
    setTimeout(async () => {
      const img = await win.webContents.capturePage();
      require('fs').writeFileSync(process.env.IDLEHUB_SCREENSHOT, img.toPNG());
      console.log('screenshot ok');
    }, Number(process.env.IDLEHUB_SCREENSHOT_DELAY || 5000));
  }
}

function registerIpc() {
  ipcMain.handle('state:get', () => ({
    config: cfg,
    presets: catalog.presets(),
    runtime: mgr.snapshot(),
    version: app.getVersion(),
    dataPath: app.getPath('userData'),
    openAtLogin: getOpenAtLogin(),
    rev,
    idlelive: idlelive.snapshot(),
    notices: visibleNotices(),
  }));

  // "Entendi" num aviso do canal de avisos: some e não volta.
  ipcMain.handle('notice:dismiss', (_e, id) => {
    cfg.noticesDismissed = [...new Set([...(cfg.noticesDismissed || []), String(id)])].slice(-100);
    saveConfig();
    return visibleNotices();
  });

  // A página do IdleLive vem com a chave "__panel"; o resto são contas dos jogos.
  ipcMain.on('layout:set', (_e, tiles) => {
    const list = Array.isArray(tiles) ? tiles : [];
    panel.setRect(list.find((t) => t.key === '__panel') || null);
    mgr.setLayout(list.filter((t) => t.key !== '__panel'));
  });

  // Histórico da última hora: só quando a janela Desempenho está aberta (não vai junto com cada "state").
  ipcMain.handle('metrics:history', () => tracker.history());
  // Tela de PvP (pvpadvisor.js): o nick vem das mensagens do jogo; sem elas, do que a pessoa digitou na tela.
  const tracker = createTracker({ fetch: (url, init) => net.fetch(url, { ...init, credentials: 'omit' }), log: (m) => console.warn('[pvp]', m) });
  ipcMain.handle('poke:pvp', async (_e, { key, nick, refresh, pool } = {}) => {
    const game = poke.pvpInputs(String(key));
    const name = String(game?.nick || nick || '').trim();
    if (!name) return { ok: false, needNick: true };
    if (!/^[\p{L}\p{N}_.\- ]{1,32}$/u.test(name)) return { ok: false, needNick: true, error: 'Esse nick tem caracteres que o PokeIdle não usa.' };
    try {
      if (refresh) tracker.clear();
      const me = await tracker.player(name);
      const band = bandOf(me.rank?.tierId);
      const [meta, tops] = await Promise.all([tracker.meta(band), tracker.tops()]);
      const r = me.rank || {};
      return {
        ok: true,
        nick: me.jogador?.nick || name,
        fromGame: !!game?.nick,
        band,
        rank: { label: r.rotulo || null, points: r.pontos ?? null, position: r.posicao ?? null, winrate: r.winrate ?? null, wins: r.vitorias ?? null, losses: r.derrotas ?? null },
        result: analyzePvp({ me, meta, tops, game, pool: pool && typeof pool === 'object' ? { kind: String(pool.kind || ''), id: pool.id } : null }),
        at: Date.now(),
      };
    } catch (err) {
      if (!(err instanceof TrackerError)) console.warn('[pvp]', err);
      return { ok: false, error: err instanceof TrackerError ? err.message : `Não deu para montar a análise (${err.message}).` };
    }
  });
  ipcMain.handle('poke:stats', (_e, key) => ({ summary: poke.summary(String(key)), series: poke.series(String(key), 6, 10), market: market.summary({ limit: 25 }), now: Date.now() }));

  ipcMain.handle('idlelive:action', async (_e, action) => {
    if (action === 'reload-page') panel.reload();
    if (action === 'open-browser') shell.openExternal(idlelive.panelUrl); // com a senha da API (idlelive/src/auth.js)
    if (action === 'restart') await idlelive.restart();
    return idlelive.snapshot();
  });

  // Mini-HUD: só a página dele pode mandar estes pedidos.
  ipcMain.on('hud:focus', (e, key) => hud.owns(e.sender) && hud.focus(key));
  ipcMain.on('hud:close', (e) => hud.owns(e.sender) && setMiniHud(false));
  ipcMain.on('hud:height', (e, h) => hud.owns(e.sender) && hud.setHeight(h));

  // Importar do IdleDeck (src/main/idledeck.js): procurar mostra nick e validade; importar grava o login nas contas.
  ipcMain.handle('idledeck:scan', async () => {
    try {
      const r = await idledeck.scan();
      return { ok: true, ...r, running: await idledeckRunning() };
    } catch (err) {
      return { ok: false, error: `Não consegui procurar as contas do IdleDeck (${err.message}).` };
    }
  });
  ipcMain.handle('idledeck:import', async (_e, plan) => {
    try {
      return await importIdleDeck(plan);
    } catch (err) {
      return { ok: false, error: `A importação parou no meio (${err.message}). As contas que já entraram continuam.` };
    }
  });

  ipcMain.handle('idlelive:import', async () => {
    const pick = await dialog.showOpenDialog(win, {
      title: 'Escolha a pasta do IdleLive (onde fica o iniciar.bat)',
      properties: ['openDirectory'],
    });
    if (pick.canceled || !pick.filePaths[0]) return { ok: false, canceled: true };
    const confirm = await dialog.showMessageBox(win, {
      type: 'question',
      buttons: ['Importar', 'Cancelar'],
      defaultId: 0,
      cancelId: 1,
      title: 'Importar dados do IdleLive',
      message: 'Trazer as contas, canais e histórico do IdleLive para o IdleHub?',
      detail:
        'Feche antes a janela preta do IdleLive. Depois de importar, use só o IdleHub: as duas versões com as mesmas contas fazem a Twitch pedir para vincular de novo.\n\nSe o IdleHub já tiver dados do IdleLive, eles ficam guardados numa cópia.',
    });
    if (confirm.response !== 0) return { ok: false, canceled: true };
    // Qualquer falha vira mensagem na tela, em vez de a promessa rejeitar.
    const result = await idlelive.importFrom(pick.filePaths[0]).catch(() => ({ ok: false, error: 'Não consegui importar os dados do IdleLive.' }));
    panel.reload();
    // O IdleLive avulso pode estar no início do Windows: ligando o PC, ele pegaria a porta 3000 antes do IdleHub.
    const link = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Painel de Lives.lnk');
    if (result.ok && require('fs').existsSync(link)) {
      const off = await dialog.showMessageBox(win, {
        type: 'question',
        buttons: ['Tirar e abrir o IdleHub com o Windows', 'Deixar como está'],
        defaultId: 0,
        cancelId: 1,
        title: 'IdleLive no início do Windows',
        message: 'O IdleLive avulso abre junto com o Windows.',
        detail: 'Assim ele ocuparia o lugar do painel do IdleHub toda vez que o PC ligar. Recomendo tirar ele do início do Windows e deixar o IdleHub abrir no lugar.',
      });
      if (off.response === 0) {
        require('fs').rmSync(link, { force: true });
        setOpenAtLogin(true);
        result.autostartMoved = true;
      }
    }
    return result;
  });
  ipcMain.handle('account:action', (_e, key, action) => mgr.action(String(key), String(action)));
  // Subpáginas: trocar de aba (jogo ou subpágina), fechar a view de uma e recarregar a que está na frente.
  ipcMain.handle('subpage:select', (_e, key, id) => mgr.selectTab(String(key), String(id)));
  ipcMain.handle('subpage:close', (_e, key, id) => mgr.closeSub(String(key), String(id)));
  ipcMain.handle('subpage:reload', (_e, key, id) => mgr.reloadSub(String(key), String(id)));
  ipcMain.handle('game:action',(_e, gameId, action) => mgr.gameAction(gameId || null, String(action)));
  // "Escolher na tela": a resposta só chega quando a pessoa clica no jogo (ou cancela).
  ipcMain.handle('pick:start', (_e, key) => mgr.pick(String(key)));
  ipcMain.handle('pick:cancel', () => mgr.cancelPick('cancelled'));

  ipcMain.handle('config:onboard', (_e, selections) => {
    for (const sel of selections || []) {
      const p = catalog.preset(sel.preset);
      if (!p) continue;
      cfg.games.push(sanitizeGame(gameFromPreset(p, { url: sel.url, accounts: Number(sel.accounts) || 1 })));
    }
    cfg.onboarded = true;
    saveConfig();
    mgr.sync();
    return cfg;
  });

  ipcMain.handle('game:save', (_e, raw) => {
    const game = sanitizeGame(raw);
    const idx = cfg.games.findIndex((g) => g.id === game.id);
    // Guarda o padrão do catálogo de quando o jogo foi criado (veja syncGame em catalog.js).
    if (game.preset && !game.catalogBase) {
      const p = catalog.preset(game.preset);
      const base = (idx >= 0 && cfg.games[idx].catalogBase) || (p ? baseOf(p) : null);
      if (base) game.catalogBase = base;
    }
    if (idx >= 0) {
      // Ligado ou desligado não se edita nesta janela: vale o estado de agora (pode ter mudado com ela aberta).
      game.off = !!cfg.games[idx].off;
      const removed = cfg.games[idx].accounts.filter((a) => !game.accounts.some((b) => b.id === a.id));
      cfg.games[idx] = game;
      removed.forEach((a) => mgr.forget(game.id, a.id));
    } else {
      cfg.games.push(game);
    }
    saveConfig();
    mgr.sync();
    extensions.pruneAccounts();
    userscripts.pruneAccounts();
    return cfg;
  });

  ipcMain.handle('game:delete', (_e, id) => {
    const g = cfg.games.find((x) => x.id === id);
    if (!g) return cfg;
    cfg.games = cfg.games.filter((x) => x.id !== id);
    saveConfig();
    mgr.sync();
    extensions.pruneAccounts();
    userscripts.pruneAccounts();
    g.accounts.forEach((a) => mgr.forget(g.id, a.id));
    return cfg;
  });

  ipcMain.handle('game:reorder', (_e, ids) => {
    cfg.games = reorderGames(cfg.games, ids);
    saveConfig();
    mgr.sync();
    return cfg;
  });

  ipcMain.handle('settings:save', (_e, s) => {
    const d = config.DEFAULT_SETTINGS;
    const num = (v, def, min, max) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
    };
    const prev = cfg.settings;
    cfg.settings = {
      ...cfg.settings,
      watchdogIntervalSec: num(s.watchdogIntervalSec, d.watchdogIntervalSec, 10, 600),
      reloadAfterFailures: num(s.reloadAfterFailures, d.reloadAfterFailures, 1, 10),
      memoryLimitMB: num(s.memoryLimitMB, d.memoryLimitMB, 0, 16000),
      optimizeEveryHours: num(s.optimizeEveryHours, d.optimizeEveryHours, 0, 168),
      connectionNotifyMin: Math.round(num(s.connectionNotifyMin, d.connectionNotifyMin, 0, 240)),
      backgroundFps: num(s.backgroundFps, d.backgroundFps, 0, 144),
      mosaicFps: num(s.mosaicFps, d.mosaicFps, 0, 144),
      trayEconomy: !!s.trayEconomy,
      pauseCssAnimations: !!s.pauseCssAnimations,
      pokeMarketScan: !!s.pokeMarketScan,
      pokeMarketAccount: /^[\w-]{1,64}:[\w-]{1,64}$/.test(String(s.pokeMarketAccount || '')) ? String(s.pokeMarketAccount) : '',
      tileBaseWidth: num(s.tileBaseWidth, d.tileBaseWidth, 480, 3840),
      muteAll: !!s.muteAll,
      closeToTray: !!s.closeToTray,
      miniHud: !!s.miniHud,
      notifyWindows: !!s.notifyWindows,
      notifyDiscord: !!s.notifyDiscord,
      notifyTelegram: !!s.notifyTelegram,
      startMinimized: !!s.startMinimized,
      awaySummaryHours: num(s.awaySummaryHours, d.awaySummaryHours, 0, 72),
      dailySummary: !!s.dailySummary,
      dailySummaryTime: daily.normalizeTime(s.dailySummaryTime, prev.dailySummaryTime),
      sounds: alerts.normalizeSounds(s.sounds, prev.sounds),
    };
    // Ligou, ou mudou o horário: o primeiro resumo é o do próximo horário (nada de mandar o de ontem agora).
    if (cfg.settings.dailySummary && (!prev.dailySummary || cfg.settings.dailySummaryTime !== prev.dailySummaryTime)) cfg.lastDailySummaryAt = Date.now();
    setOpenAtLogin(s.openAtLogin);
    saveConfig();
    mgr.startWatchdog();
    if (cfg.settings.miniHud !== hud.isOpen()) cfg.settings.miniHud ? hud.open() : hud.close();
    buildTrayMenu();
    for (const rt of mgr.rt.values()) {
      rt.fps = undefined;
      rt.cssPaused = undefined;
      rt.muted = undefined;
    }
    mgr.applyLayout();
    return cfg;
  });

  // Avisos fora do PC. O link/token nunca volta para a interface: ela só fica sabendo se está configurado.
  ipcMain.handle('remote:status', () => remote.status());
  ipcMain.handle('remote:set', async (_e, id, value) => {
    const r = await remote.connect(String(id), String(value ?? ''));
    if (!r.ok) return r;
    // Salvou o link: já liga o canal (o interruptor fica em config.json; só o link é segredo).
    cfg.settings[remote.channelOf(String(id)).settingKey] = true;
    saveConfig();
    return { ok: true, settings: cfg.settings, status: remote.status() };
  });
  ipcMain.handle('remote:clear', (_e, id) => {
    const r = remote.clear(String(id));
    if (!r.ok) return r;
    cfg.settings[remote.channelOf(String(id)).settingKey] = false;
    saveConfig();
    return { ok: true, settings: cfg.settings, status: remote.status() };
  });
  // Achou a conversa do Telegram (agora ou durante o teste): já liga o canal, como ao salvar o token.
  const withStatus = async (id, run) => {
    const key = String(id);
    const before = !!remote.status().channels[key]?.detail?.chat;
    const r = await run(key);
    const status = remote.status();
    const ch = remote.channelOf(key);
    if (ch && !before && status.channels[key]?.detail?.chat) {
      cfg.settings[ch.settingKey] = true;
      saveConfig();
    }
    return { ...r, settings: cfg.settings, status };
  };
  ipcMain.handle('remote:test', (_e, id) => withStatus(id, (k) => remote.test(k)));
  // Telegram: acha a conversa depois que a pessoa mandou /start para o bot.
  ipcMain.handle('remote:find', (_e, id) => withStatus(id, (k) => remote.findChat(k)));

  ipcMain.handle('events:summary', (_e, from, to) => {
    const t = Date.now();
    const a = Number(from);
    const b = Number(to);
    return summaryFor(Number.isFinite(a) ? a : t - 24 * 3600 * 1000, Number.isFinite(b) ? b : t);
  });

  // "Ver resumo agora" e "Enviar resumo agora": as últimas 24 h até agora (não mexe no resumo agendado).
  ipcMain.handle('daily:preview', () => {
    const { from, to } = daily.lastDayPeriod(Date.now());
    return { ...summaryFor(from, to), kind: 'daily' };
  });
  ipcMain.handle('daily:send', async () => {
    const { from, to } = daily.lastDayPeriod(Date.now());
    const results = await remote.sendAll(daily.formatDaily(summaryFor(from, to)));
    if (!results.length) return { ok: false, error: 'Nenhum canal ligado. Ligue o Discord ou o Telegram em Avisos no celular e salve.' };
    const bad = results.find((r) => !r.ok);
    return bad ? { ok: false, error: bad.error || 'Não consegui enviar.' } : { ok: true };
  });

  // Extensões do Chrome (TAG-34/36): instalar sempre passa por uma análise (prepare) e pelo "sim" da pessoa (confirm).
  // Depois de mudar o que roda numa conta, a conta é recarregada (mgr.applyExtensions).
  const applied = async (r) => {
    if (r.ok && r.accounts?.length) await mgr.applyExtensions(r.accounts);
    return r;
  };
  ipcMain.handle('ext:list', () => extensions.list());
  ipcMain.handle('ext:prepare-store', (_e, input) => extensions.prepareStore(String(input ?? '')));
  ipcMain.handle('ext:prepare-update', (_e, id) => extensions.prepareUpdate(String(id)));
  ipcMain.handle('ext:pick-folder', async (_e, id) => {
    const pick = await dialog.showOpenDialog(win, { title: 'Escolha a pasta da extensão (onde fica o manifest.json)', properties: ['openDirectory'] });
    if (pick.canceled || !pick.filePaths[0]) return { ok: false, canceled: true };
    return id ? extensions.prepareUpdateFolder(String(id), pick.filePaths[0]) : extensions.prepareFolder(pick.filePaths[0]);
  });
  ipcMain.handle('ext:confirm', async (_e, token, keys) => applied(extensions.confirmInstall(String(token), Array.isArray(keys) ? keys.map(String) : [])));
  ipcMain.handle('ext:confirm-update', async (_e, token) => applied(extensions.confirmUpdate(String(token))));
  ipcMain.handle('ext:discard', (_e, token) => extensions.discard(String(token)));
  ipcMain.handle('ext:rollback', async (_e, id) => applied(extensions.rollback(String(id))));
  ipcMain.handle('ext:remove', async (_e, id) => {
    const r = await applied(extensions.remove(String(id))); // descarrega das contas primeiro
    extensions.purgeRemoved(); // e só então apaga os arquivos
    return r;
  });
  ipcMain.handle('ext:set-account', async (_e, id, key, on) => {
    const r = extensions.setAccount(String(id), String(key), !!on);
    if (r.ok) await mgr.applyExtensions([String(key)]);
    return r;
  });
  // Popup ou painel lateral da extensão numa janela própria. O preload dela pergunta (de forma síncrona, antes da
  // página rodar) qual página do jogo é a "aba ativa"; para qualquer outra página a resposta é -1.
  ipcMain.handle('ext:page', (_e, key, id) => mgr.openExtensionPage(String(key), String(id)));
  ipcMain.on('ext-popup:tab', (e) => {
    e.returnValue = mgr.popupTabOf(e.sender);
  });

  // Scripts de usuário (TAG-35): a tela usa os canais 'us:*' com invoke; as páginas das contas usam os de baixo,
  // que só existem no mundo isolado de cada script (src/preload/game.js). Todo pedido da página é conferido:
  // a página tem de ser de uma conta (não um pop-up), de frame principal, e o script tem de estar ligado nela.
  const appliedUs = async (r) => {
    if (r.ok && r.accounts?.length) mgr.applyUserscripts(r.accounts);
    return r;
  };
  ipcMain.handle('us:list', () => userscripts.list());
  ipcMain.handle('us:prepare-url', (_e, input) => userscripts.prepareUrl(String(input ?? '')));
  ipcMain.handle('us:prepare-code', (_e, code) => userscripts.prepareCode(String(code ?? '')));
  ipcMain.handle('us:prepare-update', (_e, id) => userscripts.prepareUpdate(String(id)));
  ipcMain.handle('us:prepare-update-code', (_e, id, code) => userscripts.prepareUpdateCode(String(id), String(code ?? '')));
  ipcMain.handle('us:confirm', async (_e, token, keys) => appliedUs(userscripts.confirmInstall(String(token), Array.isArray(keys) ? keys.map(String) : [])));
  ipcMain.handle('us:confirm-update', async (_e, token) => appliedUs(userscripts.confirmUpdate(String(token))));
  ipcMain.handle('us:discard', (_e, token) => userscripts.discard(String(token)));
  ipcMain.handle('us:rollback', async (_e, id) => appliedUs(userscripts.rollback(String(id))));
  ipcMain.handle('us:remove', async (_e, id) => appliedUs(userscripts.remove(String(id))));
  ipcMain.handle('us:set-account', async (_e, id, key, on) => {
    const r = userscripts.setAccount(String(id), String(key), !!on);
    if (r.ok) mgr.applyUserscripts([String(key)]);
    return r;
  });

  const fromGame = (e) => {
    try {
      const f = e.senderFrame;
      if (!f || f.parent) return null; // só a página principal (nada de iframes)
      const key = mgr.keyOfWebContents(e.sender);
      return key ? { key, url: f.url } : null;
    } catch {
      return null;
    }
  };
  ipcMain.on('us:plan', (e) => {
    let plan = [];
    try {
      const g = fromGame(e);
      if (g) plan = userscripts.plan(g.key, g.url);
    } catch {}
    e.returnValue = plan; // sendSync: sempre responde, nem que seja vazio
  });
  ipcMain.on('us:set', (_e, id, name, json) => {
    const g = fromGame(_e);
    if (g && userscripts.authorize(g.key, String(id), g.url, 'setvalue')) userscripts.setValue(g.key, String(id), name, json);
  });
  ipcMain.on('us:del', (_e, id, name) => {
    const g = fromGame(_e);
    if (g && userscripts.authorize(g.key, String(id), g.url, 'deletevalue')) userscripts.deleteValue(g.key, String(id), name);
  });
  ipcMain.on('us:notify', (_e, id, o) => {
    const g = fromGame(_e);
    if (g) userscripts.notify(g.key, String(id), g.url, o);
  });
  ipcMain.on('us:error', (_e, id, message) => {
    const g = fromGame(_e);
    if (g) userscripts.reportError(g.key, String(id), message);
  });
  ipcMain.on('us:abort', (_e, id, reqId) => {
    const g = fromGame(_e);
    if (g) userscripts.abort(g.key, String(id), reqId);
  });
  ipcMain.handle('us:xhr', async (e, id, reqId, req) => {
    const g = fromGame(e);
    if (!g || !req || typeof req !== 'object') return { error: 'Pedido recusado.' };
    return userscripts.request(g.key, String(id), g.url, String(reqId), req);
  });

  ipcMain.handle('open:data', () => shell.openPath(app.getPath('userData')));
  setupSoundIpc();
}

// Som próprio de um tipo de aviso: a pessoa escolhe um arquivo do PC e o IdleHub guarda uma cópia em
// %APPDATA%/IdleHub/sons (nada é baixado da internet). A tela pede o som pronto para tocar (data URL).
const SOUND_TYPES = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4' };
const SOUND_MAX_BYTES = 2 * 1024 * 1024;
const soundsDir = () => path.join(app.getPath('userData'), 'sons');

function setupSoundIpc() {
  const fs = require('fs');
  const inSoundsDir = (file) => typeof file === 'string' && path.dirname(path.resolve(file)) === path.resolve(soundsDir());
  const removeOld = (kind) => {
    for (const ext of Object.keys(SOUND_TYPES)) fs.rmSync(path.join(soundsDir(), kind + ext), { force: true });
  };
  ipcMain.handle('sound:pick', async (_e, kind) => {
    if (!alerts.CATEGORY_IDS.has(kind)) return { ok: false, error: 'Tipo de aviso desconhecido.' };
    const pick = await dialog.showOpenDialog(win, {
      title: 'Escolha um som (MP3, WAV, OGG ou M4A)',
      properties: ['openFile'],
      filters: [{ name: 'Sons', extensions: ['mp3', 'wav', 'ogg', 'm4a'] }],
    });
    if (pick.canceled || !pick.filePaths[0]) return { ok: false, cancelled: true };
    const src = pick.filePaths[0];
    const ext = path.extname(src).toLowerCase();
    if (!SOUND_TYPES[ext]) return { ok: false, error: 'Escolha um arquivo MP3, WAV, OGG ou M4A.' };
    try {
      if (fs.statSync(src).size > SOUND_MAX_BYTES) return { ok: false, error: 'O som é grande demais (máximo 2 MB). Escolha um som curto.' };
      fs.mkdirSync(soundsDir(), { recursive: true });
      removeOld(kind);
      const dest = path.join(soundsDir(), kind + ext);
      fs.copyFileSync(src, dest);
      const sounds = cfg.settings.sounds;
      sounds.cats[kind] = { ...sounds.cats[kind], file: dest, tone: 'file', on: true };
      saveConfig();
      return { ok: true, sounds };
    } catch {
      return { ok: false, error: 'Não consegui copiar o som. Tente outro arquivo.' };
    }
  });
  ipcMain.handle('sound:clear', (_e, kind) => {
    if (!alerts.CATEGORY_IDS.has(kind)) return { ok: false };
    removeOld(kind);
    const sounds = cfg.settings.sounds;
    sounds.cats[kind] = { ...sounds.cats[kind], file: null };
    cfg.settings.sounds = alerts.normalizeSounds({}, sounds); // "arquivo" sem arquivo volta para o som do app
    saveConfig();
    return { ok: true, sounds: cfg.settings.sounds };
  });
  ipcMain.handle('sound:data', (_e, kind) => {
    const file = cfg.settings.sounds?.cats?.[kind]?.file;
    const type = SOUND_TYPES[path.extname(String(file)).toLowerCase()];
    // Só lê de dentro da pasta de sons: um caminho mexido à mão no config.json não lê outro arquivo do PC.
    if (!type || !inSoundsDir(file)) return null;
    try {
      return `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
    } catch {
      return null;
    }
  });
}

function checkUpdates() {
  // Só existe quando o "publish" (GitHub Releases) estiver configurado no package.json.
  if (!app.isPackaged || !require('fs').existsSync(path.join(process.resourcesPath, 'app-update.yml'))) return;
  try {
    const { autoUpdater } = require('electron-updater');
    const key = updatesig.loadPublicKey();
    autoUpdater.on('error', () => {});
    if (key) {
      // Releases assinadas (updatesig.js): baixa, confere a assinatura e só então deixa instalar ao fechar.
      autoUpdater.autoInstallOnAppQuit = false;
      autoUpdater.on('update-downloaded', (info) => verifyUpdate(autoUpdater, key, info));
    }
    const check = () => (key ? autoUpdater.checkForUpdates() : autoUpdater.checkForUpdatesAndNotify()).catch(() => {});
    check();
    setInterval(check, 6 * 60 * 60 * 1000);
  } catch {}
}

async function verifyUpdate(autoUpdater, key, info) {
  const version = info.version;
  const file = info.path || info.files?.[0]?.url;
  try {
    const res = await net.fetch(`https://github.com/RicardooFilho/IdleHub/releases/download/v${version}/${encodeURIComponent(file)}.sig`);
    if (!res.ok) throw new Error(`a versão veio sem assinatura (HTTP ${res.status})`);
    const sig = (await res.text()).slice(0, 200);
    const sha512 = await updatesig.sha512File(info.downloadedFile);
    if (!updatesig.verifyRelease(key, updatesig.releaseMessage({ version, file, sha512 }), sig)) throw new Error('a assinatura não confere');
    autoUpdater.autoInstallOnAppQuit = true;
    notify('IdleHub', `A versão ${version} foi baixada e conferida. Ela entra quando você fechar o IdleHub.`, 'update', { phone: false });
  } catch (err) {
    autoUpdater.autoInstallOnAppQuit = false;
    try {
      require('fs').unlinkSync(info.downloadedFile);
    } catch {}
    mgr?.log(null, `Atualização ${version} recusada: ${err.message}`, 'alert');
    notify('IdleHub', `A atualização ${version} foi recusada (${err.message}). Continue nesta versão e avise quem te passou o IdleHub.`, 'update', { phone: false, kind: 'attention' });
  }
}

// "LoL Idle" virou "LoLdle", o mesmo nome do Painel (IdleLive). Só troca se o nome não foi mudado à mão.
function migrateConfig() {
  let changed = false;
  const presets = catalog.presets();
  for (const g of cfg.games) {
    if (g.preset === 'lolidle' && g.name === 'LoL Idle') {
      g.name = 'LoLdle';
      changed = true;
    }
    if (migrateSessionTaken(g, presets)) changed = true;
    if (migrateReconnecting(g, presets)) changed = true;
  }
  if (changed) saveConfig();
}

// Põe no jogo o que o catálogo atualizou (só o que a pessoa não mudou) e avisa a interface.
function syncCatalog() {
  let changed = false;
  for (const g of cfg.games) {
    const p = catalog.preset(g.preset);
    const factory = PRESETS.find((x) => x.preset === g.preset); // jogo sem cópia do padrão: vale o de fábrica
    if (p && syncGame(g, p, factory)) changed = true;
  }
  if (changed) saveConfig();
  return changed;
}

function onCatalogChange() {
  syncCatalog();
  if (win && !win.isDestroyed()) win.webContents.send('catalog', { presets: catalog.presets(), config: cfg });
}

function start() {
  cfg = config.load();
  catalog = createCatalog({
    bundled: BUNDLED,
    file: path.join(process.env.IDLEHUB_DATA || app.getPath('userData'), 'catalog.json'),
    onChange: onCatalogChange,
    log: (...a) => console.warn('[catalog]', ...a),
  });
  catalog.load();
  notices = createNotices({
    file: path.join(process.env.IDLEHUB_DATA || app.getPath('userData'), 'avisos.json'),
    bundled: require('../../catalog/avisos.json'),
    onChange: () => onNoticesChange(),
    log: (...a) => console.warn('[avisos]', ...a),
  });
  notices.load();
  idledeck = createIdleDeckImporter({
    electron: require('electron'),
    tmpRoot: path.join(process.env.IDLEHUB_DATA || app.getPath('userData'), 'idledeck-tmp'),
    log: (...a) => console.warn('[idledeck]', ...a),
  });
  market = createMarket({ file: path.join(process.env.IDLEHUB_DATA || app.getPath('userData'), 'pokemercado.json'), log: (...a) => console.warn('[mercado]', ...a) });
  // Nomes de todos os itens do PokeIdle (arquivo público do jogo, sem cookies), para ler a planilha de vendas.
  // Só dado: vira um mapa nome -> número. Uma vez por dia.
  const loadItemCatalog = () => net.fetch('https://pokeidle.io/assets/items.json', { credentials: 'omit' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((d) => console.warn('[mercado]', `catálogo de itens: ${market.setItemCatalog(d)} itens`))
    .catch((err) => console.warn('[mercado]', `catálogo de itens não veio: ${err.message}`));
  loadItemCatalog();
  setInterval(loadItemCatalog, 24 * 3600 * 1000);
  setInterval(() => market.save(), 5 * 60 * 1000);
  idledeck.cleanup(); // cópias da última vez (as sessões abertas prendem os arquivos até o app fechar)
  migrateConfig();
  syncCatalog();
  fixLoginItem();
  serveUi();
  createWindow();
  remote = createRemote({ getSettings: () => cfg.settings });
  events = createEventLog({ dir: app.getPath('userData') });
  events.add({ type: 'app-start' });
  extensions = new ExtensionStore({
    root: path.join(config.dataDir(), 'extensions'),
    getConfig: () => cfg,
    saveConfig,
    fetch: (url, init) => net.fetch(url, init),
    chromeVersion: process.versions.chrome,
  });
  // O cofre de logins saiu do app: apaga o arquivo dele, para logins criptografados não ficarem esquecidos no PC.
  require('fs').rm(path.join(config.dataDir(), 'vault.json'), { force: true }, () => {});
  userscripts = new UserScriptStore({
    root: path.join(config.dataDir(), 'userscripts'),
    getConfig: () => cfg,
    saveConfig,
    fetch: createManualFetch(net), // cada redirecionamento é conferido pelo store (net.fetch não deixa)
    appVersion: app.getVersion(),
    // GM_notification passa pelo mesmo caminho dos avisos do app, mas não vai para o Discord/Telegram.
    notify: (key, script, title, text) => notify(title ? `${script} · ${title}` : script, text, key, { phone: false, kind: 'script' }),
    onProblem: (key, text) => mgr?.log(mgr.rt.get(key), text, 'warn'),
  });
  const votes = new VoteStore(path.join(config.dataDir(), 'votes.json'));
  const onEconomySnap = (key, url) => {
    if (win && !win.isDestroyed()) win.webContents.send('economy-snap', { key, url });
  };
  // Estudo do protocolo: IDLEHUB_POKE_SHAPE=arquivo.json grava só os nomes dos campos e os tipos das mensagens
  // do PokeIdle, nas duas direções (nenhum valor). Os pedidos da página ficam com "out:" no nome.
  const shapeFile = process.env.IDLEHUB_POKE_SHAPE;
  const shapes = {};
  let shapeTimer = null;
  const recordShape = (dir, msg) => {
    if (!shapeFile || !msg || typeof msg !== 'object') return;
    const t = (dir === 'out' ? 'out:' : '') + (typeof msg.t === 'string' ? msg.t : '?');
    shapes[t] = require('./pokewire').shapeOf(msg, shapes[t]);
    // No máximo a cada 3 s: as mensagens de batalha não param, então esperar o silêncio nunca gravaria.
    if (!shapeTimer) shapeTimer = setTimeout(() => {
      shapeTimer = null;
      require('fs').writeFile(shapeFile, JSON.stringify(shapes, null, 1), () => {});
    }, 3000);
  };
  mgr = new AccountManager({ win, getConfig: () => cfg, saveConfig, notify, onChange: scheduleEmit, onShortcut: sendShortcut, onEconomySnap, events, extensions, userscripts, votes, onWire: (key, dir, msg, at) => {
    poke.feed(key, dir, msg, at);
    market.feed(dir, msg);
    collector?.feed(key, dir, msg);
    recordShape(dir, msg);
  } });
  collector = createCollector({
    send: (key, msg, guard) => mgr.pokeSend(key, msg, guard),
    store: market,
    enabled: () => cfg.settings.pokeMarketScan !== false,
    account: () => cfg.settings.pokeMarketAccount || '',
    expectCsv: (key, ms) => mgr.expectQuietCsv(key, ms),
    log: (m) => console.warn('[coleta]', m),
  });
  collector.start();
  idlelive = new IdleLive({ onChange: scheduleEmit, onReady: () => panel?.onServerReady() });
  panel = new PanelView({ win, idlelive, onShortcut: sendShortcut });
  hud = createMiniHud({
    electron: require('electron'),
    getModel: () => ({ games: cfg.games, runtime: mgr.snapshot().accounts }),
    idlelive,
    getBounds: () => cfg.settings.miniHudPos,
    saveBounds: (b) => {
      cfg.settings.miniHudPos = b;
      saveConfig();
    },
    onFocus: (key) => {
      showWindow();
      sendShortcut({ action: 'focus', key });
    },
    // Fechou pelo X do Mini-HUD: fica desligado (ao sair do app, continua ligado para a próxima vez).
    onClosed: () => {
      if (quitting || !cfg.settings.miniHud) return;
      cfg.settings.miniHud = false;
      saveConfig();
      buildTrayMenu();
    },
  });
  registerIpc();
  idlelive.start();
  mgr.sync();
  mgr.startWatchdog();
  setupPower({ powerMonitor, mgr, net, events });
  away = setupAway({ powerMonitor, getHours: () => cfg.settings.awaySummaryHours, onBack });
  dailyJob = daily.setupDaily({
    getSettings: () => cfg.settings,
    getLastAt: () => cfg.lastDailySummaryAt || 0,
    setLastAt: (t) => {
      cfg.lastDailySummaryAt = t;
      saveConfig();
    },
    onDue: onDailyDue,
    powerMonitor,
  });
  // Teste (com IDLEHUB_DEBUG): IDLEHUB_AWAY_DEMO=3 mostra o cartão como se a pessoa tivesse voltado após 3 h.
  if (process.env.IDLEHUB_DEBUG && process.env.IDLEHUB_AWAY_DEMO) {
    win.webContents.once('did-finish-load', () => setTimeout(() => onBack({ from: Date.now() - Number(process.env.IDLEHUB_AWAY_DEMO) * 3600 * 1000, to: Date.now() }), 3000));
  }
  createTray();
  if (DEV) startDevReload();
  setInterval(emitState, 3000);
  checkUpdates();
  catalog.start(); // baixa a lista de jogos agora e a cada 6 horas
  onNoticesChange(); // avisos que vieram com o app ou da cópia salva também avisam uma vez
  notices.start(); // baixa os avisos agora e a cada 30 minutos
  if (cfg.settings.miniHud) hud.open();
}

// Liga ou desliga o Mini-HUD (Configurações e bandeja) e guarda a escolha.
function setMiniHud(on) {
  cfg.settings.miniHud = !!on;
  saveConfig();
  if (on) hud.open();
  else hud.close();
  buildTrayMenu();
}

// O IdleDeck aberto com a mesma conta derruba as duas ("aberta em outro lugar"): a tela avisa para fechar antes.
function idledeckRunning() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(false);
    require('child_process').execFile('tasklist', ['/FI', 'IMAGENAME eq IdleDeck.exe', '/NH'], { windowsHide: true, timeout: 5000 }, (err, out) =>
      resolve(!err && /idledeck\.exe/i.test(String(out))),
    );
  });
}

// plan: [{ id: conta do IdleDeck, target: id da conta do PokeIdle ou 'new' }]. As contas dormem enquanto o login é
// gravado (a página aberta gravaria por cima) e as novas levam o nick como nome.
async function importIdleDeck(plan) {
  const items = (Array.isArray(plan) ? plan : [])
    .filter((p) => p && typeof p.id === 'string' && typeof p.target === 'string')
    .slice(0, 12);
  if (!items.length) return { ok: false, error: 'Escolha pelo menos uma conta para importar.' };
  const used = items.filter((p) => p.target !== 'new').map((p) => p.target);
  if (new Set(used).size !== used.length) return { ok: false, error: 'Duas contas do IdleDeck estão indo para a mesma conta do IdleHub.' };

  const news = items.filter((p) => p.target === 'new').length;
  let g = cfg.games.find((x) => x.preset === 'pokeidle');
  let fresh = [];
  if (!g) {
    const p = catalog.preset('pokeidle');
    if (!p) return { ok: false, error: 'O PokeIdle não está no catálogo.' };
    g = sanitizeGame(gameFromPreset(p, { accounts: Math.max(1, news) }));
    g.catalogBase = baseOf(p);
    fresh = [...g.accounts];
    cfg.games.push(g);
  } else if (news) {
    if (g.accounts.length + news > 12) return { ok: false, error: 'O IdleHub aceita até 12 contas por jogo.' };
    fresh = makeAccounts(news, g.accounts.length + 1);
    g.accounts.push(...fresh);
  }

  const jobs = [];
  for (const p of items) {
    const a = p.target === 'new' ? fresh.shift() : g.accounts.find((x) => x.id === p.target);
    if (!a) continue;
    jobs.push({ id: p.id, a, wake: p.target === 'new' || !a.sleeping });
    a.sleeping = true;
  }
  saveConfig();
  mgr.sync(); // fecha as páginas dessas contas antes de gravar
  const done = [];
  const failed = [];
  for (const j of jobs) {
    try {
      const { nick } = await idledeck.apply(j.id, `persist:acc-${g.id}-${j.a.id}`);
      if (/^Conta \d+$/.test(j.a.name)) j.a.name = nick.slice(0, 30);
      done.push(nick);
      if (j.wake) j.a.sleeping = false;
    } catch (err) {
      failed.push(`${j.a.name}: ${err.message}`);
      if (j.wake) j.a.sleeping = false;
    }
  }
  saveConfig();
  mgr.sync();
  mgr.log(null, `Importei do IdleDeck: ${done.join(', ') || 'nenhuma conta'}${failed.length ? ` (falharam: ${failed.join('; ')})` : ''}`);
  idledeck.forget(); // o token não fica na memória depois de importar
  return { ok: done.length > 0, done, failed, gameId: g.id, config: cfg, error: done.length ? null : `Nenhuma conta entrou. ${failed.join('; ')}` };
}

// Avisos do canal (notices.js) que valem para esta versão e a pessoa ainda não dispensou.
function visibleNotices() {
  const dismissed = new Set(cfg.noticesDismissed || []);
  return activeNotices(notices.get(), { appVersion: app.getVersion() }).filter((n) => !dismissed.has(n.id));
}

// Aviso novo: uma linha na Atividade e uma notificação, uma vez só por aviso. A faixa fica até o "Entendi".
function onNoticesChange() {
  const seen = new Set(cfg.noticesSeen || []);
  const fresh = visibleNotices().filter((n) => !seen.has(n.id));
  if (fresh.length) {
    for (const n of fresh) {
      mgr.log(null, `Aviso do IdleHub: ${n.title}. ${n.text}`, n.kind === 'danger' || n.kind === 'warning' ? 'alert' : 'info');
      notify(n.title, n.text, undefined, { phone: false });
    }
    cfg.noticesSeen = [...seen, ...fresh.map((n) => n.id)].slice(-100);
    saveConfig();
  }
  if (win && !win.isDestroyed()) win.webContents.send('notices', visibleNotices());
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', onSecondInstance);
  app.whenReady().then(start);
  app.on('before-quit', () => {
    quitting = true;
    away?.dispose();
    dailyJob?.dispose();
    catalog?.stop();
    notices?.stop();
    collector?.stop();
    market?.save();
    mgr?.closePopouts(); // janelas de contas separadas fecham sem devolver nada
    events?.add({ type: 'app-stop' });
    events?.close(); // grava o que faltava antes de fechar
    userscripts?.flush(); // grava os dados dos scripts (GM_setValue) que ainda não foram para o disco
    mgr?.shutdown();
    idlelive?.stop();
  });
  app.on('window-all-closed', () => app.quit());
}
