// Preload das janelas de extensão (popup, painel lateral e as páginas que eles abrem; accounts.js, openExtensionPage).
// Não expõe nada para a página.
// No Chrome, o popup fica "por cima" da aba e chrome.tabs.query({ active: true }) devolve a aba do jogo. No Electron,
// a aba ativa é a página com o foco do teclado: quando a pessoa clica no popup, ele mesmo vira a aba ativa e a
// extensão manda as mensagens para o lugar errado. Aqui, toda busca pela aba ativa devolve a conta dona do popup.
const { contextBridge, ipcRenderer } = require('electron');

// Id da página do jogo (o mesmo que chrome.tabs usa). -1 se o processo principal não reconhecer esta janela.
const tabId = ipcRenderer.sendSync('ext-popup:tab');

contextBridge.executeInMainWorld({
  args: [tabId],
  func: (gameTab) => {
    const tabs = globalThis.chrome?.tabs;
    if (!tabs?.query || gameTab < 0) return;
    const query = tabs.query.bind(tabs);
    // Filtros que no Chrome dependem de qual aba e janela estão na frente.
    const FOCUS = ['active', 'currentWindow', 'lastFocusedWindow', 'highlighted'];
    tabs.query = (info = {}, callback) => {
      const byFocus = FOCUS.some((k) => info[k] === true);
      let result;
      if (!byFocus) result = query(info);
      else {
        const rest = { ...info };
        for (const k of FOCUS) delete rest[k];
        result = query(rest).then((list) => list.filter((t) => t.id === gameTab).map((t) => ({ ...t, active: true, highlighted: true })));
      }
      if (typeof callback !== 'function') return result;
      result.then(callback, () => callback([]));
    };
  },
});
