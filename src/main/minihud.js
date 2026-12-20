// Mini-HUD: janelinha sempre por cima com o estado de cada conta (conectada ou caiu, alertas, voto liberado)
// e os pontos do PokeIdle no IdleLive. Serve para acompanhar com o IdleHub na bandeja ou jogando outra coisa.
// O resumo (hudModel, pointsSummary) é montado aqui; a página (src/renderer/hud.html) só desenha.
const path = require('path');
const http = require('http');

const WIDTH = 280;
const POINTS_EVERY_MS = 60 * 1000;

// Status da conta em 4 grupos (as cores da bolinha): ok, warn (carregando, reconectando, sem dados), down
// (caiu, deslogou, pede você) e sleep.
const DOWN = new Set(['crashed', 'unresponsive', 'logged-out', 'session-taken', 'server-down', 'no-internet', 'challenge', 'attention']);
function hudStatus(r, sleeping) {
  if (sleeping || !r || r.status === 'sleeping') return 'sleep';
  if (r.status === 'ok') {
    if (r.conn?.state === 'dropped') return 'down';
    if (r.conn?.state === 'silent') return 'warn';
    return 'ok';
  }
  return DOWN.has(r.status) ? 'down' : 'warn';
}

// games: cfg.games; runtime: mgr.snapshot().accounts. Uma linha por conta, na ordem da barra.
function hudModel({ games, runtime, points = null, now = Date.now() }) {
  const rows = [];
  for (const g of games || []) {
    for (const a of g.accounts || []) {
      const key = `${g.id}:${a.id}`;
      const r = runtime?.[key];
      const votes = Object.values(r?.votes || {});
      rows.push({
        key,
        short: g.short,
        color: g.color,
        name: a.name,
        st: hudStatus(r, a.sleeping),
        alerts: Object.values(r?.trig || {}).filter(Boolean).length,
        vote: votes.some((due) => Number(due) <= now),
        popout: !!r?.popout,
      });
    }
  }
  const down = rows.filter((x) => x.st === 'down').length;
  return { rows, down, points };
}

// Pontos do PokeIdle por conta da Twitch e da Kick, a partir do /api/state do IdleLive.
function pointsSummary(state) {
  const sum = (acc, plat) => {
    const chans = acc.channels || [];
    const known = chans.filter((c) => typeof c.balance === 'number');
    return {
      plat,
      login: String(acc.login || '?'),
      total: known.length ? known.reduce((s, c) => s + c.balance, 0) : null,
      gained: chans.reduce((s, c) => s + (Number(c.gained) || 0), 0),
      watching: (acc.watching || []).length,
      relink: !!acc.needsRelink,
    };
  };
  const tw = state?.points?.accounts || [];
  const kk = state?.kick?.points?.accounts || [];
  return [...tw.map((a) => sum(a, 'Twitch')), ...kk.map((a) => sum(a, 'Kick'))];
}

// Lê o estado do IdleLive pela porta local, com a senha da API no cookie (idlelive/src/auth.js).
function fetchIdleLiveState({ port, token, timeoutMs = 5000 }) {
  return new Promise((resolve) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: '/api/state', headers: { host: `127.0.0.1:${port}`, cookie: `idlelive_auth=${token}` }, timeout: timeoutMs },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return resolve(null);
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (d) => {
          body += d;
          if (body.length > 4 * 1024 * 1024) req.destroy(); // estado grande demais: desiste
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch {
            resolve(null);
          }
        });
      },
    );
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

// electron: { BrowserWindow, screen }. getModel(): { games, runtime }. idlelive: o gerenciador (src/main/idlelive.js).
// saveBounds(b): guarda a posição na config. onFocus(key): abre o IdleHub na conta.
function createMiniHud({ electron, getModel, idlelive, getBounds, saveBounds, onFocus, onClosed = () => {} }) {
  const { BrowserWindow, screen } = electron;
  let win = null;
  let points = null;
  let pointsTimer = null;
  let height = 120;

  const send = () => {
    if (!win || win.isDestroyed()) return;
    win.webContents.send('hud', hudModel({ ...getModel(), points }));
  };

  async function refreshPoints() {
    if (!idlelive || idlelive.status !== 'running') {
      points = null;
      return send();
    }
    const st = await fetchIdleLiveState({ port: idlelive.port, token: idlelive.apiToken });
    points = st ? pointsSummary(st) : null;
    send();
  }

  // Posição guardada, se ainda couber numa tela; senão, canto superior direito da tela principal.
  function startBounds() {
    const b = getBounds();
    const fits = b && screen.getAllDisplays().some((d) => {
      const w = d.workArea;
      return b.x >= w.x - 40 && b.y >= w.y - 10 && b.x + 60 <= w.x + w.width && b.y + 30 <= w.y + w.height;
    });
    if (fits) return { x: b.x, y: b.y };
    const wa = screen.getPrimaryDisplay().workArea;
    return { x: wa.x + wa.width - WIDTH - 16, y: wa.y + 16 };
  }

  function open() {
    if (win && !win.isDestroyed()) return win.showInactive();
    win = new BrowserWindow({
      ...startBounds(),
      width: WIDTH,
      height,
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      backgroundColor: '#0f1117',
      title: 'Mini-HUD · IdleHub',
      webPreferences: { preload: path.join(__dirname, '../preload/hud.js'), sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    win.setAlwaysOnTop(true, 'floating');
    win.loadURL('idlehub://app/src/renderer/hud.html');
    win.once('ready-to-show', () => {
      if (!process.env.IDLEHUB_HIDDEN_WINDOWS) win.showInactive(); // não rouba o foco do jogo
      // Teste visual: IDLEHUB_SCREENSHOT_HUD=arquivo.png salva um print do Mini-HUD.
      if (process.env.IDLEHUB_SCREENSHOT_HUD) setTimeout(() => win?.webContents.capturePage().then((img) => require('fs').writeFileSync(process.env.IDLEHUB_SCREENSHOT_HUD, img.toPNG())), 4000);
      send();
    });
    win.on('moved', () => {
      const [x, y] = win.getPosition();
      saveBounds({ x, y });
    });
    win.on('closed', () => {
      win = null;
      clearInterval(pointsTimer);
      pointsTimer = null;
      onClosed();
    });
    refreshPoints();
    pointsTimer = setInterval(refreshPoints, POINTS_EVERY_MS);
  }

  function close() {
    if (win && !win.isDestroyed()) win.close();
  }

  // A página pede a altura certa para o conteúdo (contas a mais, pontos).
  function setHeight(h) {
    const n = Math.max(60, Math.min(900, Math.round(Number(h) || 0)));
    if (!win || win.isDestroyed() || n === height) return;
    height = n;
    const [x, y] = win.getPosition();
    win.setBounds({ x, y, width: WIDTH, height: n });
  }

  return {
    open,
    close,
    isOpen: () => !!win && !win.isDestroyed(),
    update: send,
    setHeight,
    focus: (key) => onFocus(String(key)),
    owns: (wc) => !!win && !win.isDestroyed() && win.webContents === wc,
    window: () => win,
  };
}

module.exports = { hudStatus, hudModel, pointsSummary, fetchIdleLiveState, createMiniHud };
