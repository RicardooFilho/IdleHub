// Ouvir o PokeIdle (só leitura): as mensagens do WebSocket que a página da conta já troca com o servidor,
// pelo depurador do Chromium (domínio Network do CDP). A página não vê nada disso e nada é enviado: o IdleHub
// só lê os quadros que passam, para as estatísticas (XP/h, lucro/h, buffs). Sem depender do HTML do jogo.

const HOST_RE = /(^|\.)pokeidle\.io$/i;
const MAX_FRAME = 512 * 1024; // quadro maior que isso é ignorado (não deveria existir)

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

// Parte pura: recebe os eventos do CDP e entrega só os quadros de texto dos sockets do PokeIdle, já em JSON.
// onFrame(dir, msg, at): dir 'in' (do servidor) ou 'out' (da página); at em ms.
function createWireListener({ onFrame, onSocket = () => {}, hostRe = HOST_RE, now = Date.now }) {
  const sockets = new Map(); // requestId -> url
  return function handle(method, params) {
    switch (method) {
      case 'Network.webSocketCreated':
        if (hostRe.test(hostOf(params?.url))) {
          sockets.set(params.requestId, params.url);
          onSocket('open', params.url);
        }
        return;
      case 'Network.webSocketClosed':
        if (sockets.delete(params?.requestId)) onSocket('close');
        return;
      case 'Network.webSocketFrameReceived':
      case 'Network.webSocketFrameSent': {
        if (!sockets.has(params?.requestId)) return;
        const r = params.response || {};
        if (r.opcode !== 1 || typeof r.payloadData !== 'string' || r.payloadData.length > MAX_FRAME) return; // só texto
        let msg;
        try {
          msg = JSON.parse(r.payloadData);
        } catch {
          return;
        }
        // O CDP manda o tempo em segundos (monotônico); vale o relógio do PC, que é o que a interface mostra.
        onFrame(method === 'Network.webSocketFrameReceived' ? 'in' : 'out', msg, now());
        return;
      }
    }
  };
}

// Liga o ouvinte na página (webContents). Devolve { detach } ou null se não deu (outro depurador já ligado).
// A conta segue rodando igual: o Network do CDP não pausa nem atrasa a página.
function attachWire(wc, { onFrame, onSocket, log = () => {}, hostRe = HOST_RE }) {
  const dbg = wc.debugger;
  const handle = createWireListener({ onFrame, onSocket, hostRe });
  try {
    if (!dbg.isAttached()) dbg.attach('1.3');
  } catch (err) {
    log(`não deu para ouvir a conta: ${err.message}`);
    return null;
  }
  const onMessage = (_e, method, params) => handle(method, params);
  const onDetach = (_e, reason) => log(`parou de ouvir a conta (${reason})`);
  dbg.on('message', onMessage);
  dbg.on('detach', onDetach);
  // Buffers mínimos: não guardamos corpo de nenhuma resposta, só olhamos os quadros do socket.
  dbg.sendCommand('Network.enable', { maxTotalBufferSize: 1024, maxResourceBufferSize: 1024 }).catch((err) => log(`Network.enable falhou: ${err.message}`));
  return {
    detach() {
      dbg.removeListener('message', onMessage);
      dbg.removeListener('detach', onDetach);
      try {
        if (!wc.isDestroyed() && dbg.isAttached()) dbg.detach();
      } catch {}
    },
  };
}

module.exports = { HOST_RE, createWireListener, attachWire };
