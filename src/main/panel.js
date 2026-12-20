// Mostra a página do IdleLive (http://127.0.0.1:3000) dentro da janela do IdleHub.
// Enquanto ela aparece, as contas dos jogos só ficam escondidas: continuam rodando.
const { WebContentsView, shell } = require('electron');
const { attachShortcuts } = require('./shortcuts');

class PanelView {
  constructor({ win, idlelive, onShortcut }) {
    this.win = win;
    this.idlelive = idlelive;
    this.onShortcut = onShortcut || (() => {});
    this.view = null;
    this.loaded = false;
    this.visible = false;
    this.windowShown = win.isVisible() && !win.isMinimized(); // "Iniciar minimizado": só aparece no 'show'
    this.paused = false; // o que a página do Painel sabe (idleLivePause)
  }

  isPanelUrl(url) {
    try {
      const u = new URL(url);
      return ['127.0.0.1', 'localhost'].includes(u.hostname) && Number(u.port) === this.idlelive.port;
    } catch {
      return false;
    }
  }

  ensure() {
    if (this.view) return;
    const view = new WebContentsView({
      webPreferences: { partition: 'persist:idlelive-panel', sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    view.setBackgroundColor('#1b1d22');
    view.setVisible(false);
    this.win.contentView.addChildView(view);
    const wc = view.webContents;
    attachShortcuts(wc, this.onShortcut); // o foco dentro do Painel não chega na interface
    // Links de fora (Twitch, Kick, Hub…) abrem no navegador do PC.
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https?:/.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    wc.on('will-navigate', (e, url) => {
      if (this.isPanelUrl(url)) return;
      e.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    });
    // Página nova (ou recarregada por ela mesma) começa atualizando: avisa se estiver fora da tela.
    wc.on('did-finish-load', () => this.syncPause(true));
    wc.on('did-fail-load', (_e, code, _desc, _url, isMain) => {
      if (isMain && code !== -3) this.loaded = false;
    });
    this.view = view;
  }

  // rect = área da página na janela, ou null para esconder.
  setRect(rect) {
    if (!rect || this.idlelive.status !== 'running') return this.hide();
    this.ensure();
    this.view.setBounds({
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.max(1, Math.round(rect.w)),
      height: Math.max(1, Math.round(rect.h)),
    });
    if (!this.loaded) {
      this.loaded = true;
      this.view.webContents.loadURL(this.idlelive.panelUrl).catch(() => (this.loaded = false));
    }
    if (!this.visible) {
      this.view.setVisible(true);
      this.visible = true;
    }
    this.syncPause();
  }

  hide() {
    if (this.view && this.visible) this.view.setVisible(false);
    this.visible = false;
    this.syncPause();
  }

  // Janela na bandeja ou minimizada: a página do Painel também não precisa se atualizar.
  setWindowShown(shown) {
    this.windowShown = !!shown;
    this.syncPause();
  }

  // Fora da tela, a página do Painel para de pedir o estado a cada 5 s e de redesenhar (idleLivePause, em
  // idlelive/public/index.html). O servidor do IdleLive continua juntando pontos do mesmo jeito.
  syncPause(force = false) {
    const paused = !(this.visible && this.windowShown);
    if (!this.view || (!force && paused === this.paused)) return;
    this.paused = paused;
    const wc = this.view.webContents;
    if (!wc.isDestroyed()) wc.executeJavaScript(`window.idleLivePause && window.idleLivePause(${paused})`, true).catch(() => {});
  }

  reload() {
    if (!this.view) return;
    this.loaded = true;
    this.view.webContents.loadURL(this.idlelive.panelUrl).catch(() => (this.loaded = false));
  }

  // Servidor voltou depois de cair ou de ficar com a porta ocupada: recarrega se a página tinha falhado.
  onServerReady() {
    if (this.view && !this.loaded && this.visible) this.reload();
  }
}

module.exports = { PanelView };
