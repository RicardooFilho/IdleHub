// Modo de desenvolvimento (npm run dev): vigia a pasta src/ e, quando um arquivo muda, recarrega só a interface
// (as contas dos jogos e o Painel são outras páginas e continuam rodando). Mudança no processo principal ou num
// preload não faz nada: só vale reabrindo o app, e a pessoa reabre quando quiser (um aviso a cada mudança incomodava).
// Nunca roda no app instalado.
const fs = require('fs');
const path = require('path');

const WAIT_MS = 300; // o editor costuma gravar o arquivo em mais de um passo: espera assentar

// O que fazer com um lote de arquivos mudados (caminhos relativos a src/, com / ou \).
// ui: recarregar a interface. restart: o código do processo principal ou de um preload mudou.
function classify(files) {
  const out = { ui: false, restart: false };
  for (const f of files) {
    const top = String(f).split(/[\\/]/)[0];
    if (top === 'renderer') out.ui = true;
    else if (top === 'main' || top === 'preload') out.restart = true;
  }
  return out;
}

// onUi() é chamado no máximo uma vez por lote. Devolve uma função que para de vigiar.
function watchSource({ root, onUi, log = () => {} }) {
  let pending = new Set();
  let timer = null;
  const flush = () => {
    const r = classify(pending);
    pending = new Set();
    if (r.ui) onUi();
  };
  let watcher;
  try {
    watcher = fs.watch(root, { recursive: true }, (_event, file) => {
      if (!file) return;
      pending.add(file);
      clearTimeout(timer);
      timer = setTimeout(flush, WAIT_MS);
    });
  } catch (e) {
    log(`Não consegui vigiar ${path.basename(root)}: ${e.message}`);
    return () => {};
  }
  return () => {
    clearTimeout(timer);
    watcher.close();
  };
}

module.exports = { classify, watchSource, WAIT_MS };
