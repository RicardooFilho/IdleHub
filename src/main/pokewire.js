// Ouvir o PokeIdle: as mensagens do WebSocket que a página da conta já troca com o servidor, pelo depurador
// do Chromium (domínio Network do CDP). A página não vê nada disso: o IdleHub lê os quadros que passam, para as
// estatísticas (XP/h, lucro/h, buffs). Sem depender do HTML do jogo. A única coisa enviada são pedidos de
// leitura do Mercado (pokecollect.js, liberado pelo dono do jogo), pela mesma conexão da página (send abaixo).

const HOST_RE = /(^|\.)pokeidle\.io$/i;
const MAX_FRAME = 8 * 1024 * 1024; // quadro maior que isso é ignorado (a planilha de vendas do Mercado chega a uns 600 KB)
const WIRE_GROUP = 'idlehub-wire';

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

// Parte pura: recebe os eventos do CDP e entrega só os quadros de texto dos sockets do PokeIdle, já em JSON.
// onFrame(dir, msg, at): dir 'in' (do servidor) ou 'out' (da página); at em ms.
function createWireListener({ onFrame, onSocket = () => {}, onBig = () => {}, hostRe = HOST_RE, now = Date.now }) {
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
        if (r.opcode !== 1 || typeof r.payloadData !== 'string') return; // só texto
        if (r.payloadData.length > MAX_FRAME) return onBig(r.payloadData.length);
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
  const handle = createWireListener({ onFrame, onSocket, hostRe, onBig: (n) => log(`quadro de ${Math.round(n / 1024)} KB ignorado (acima do limite)`) });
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
  // Acha o WebSocket do jogo na página (Runtime.queryObjects lista as instâncias vivas) e guarda a referência.
  // Depois de recarregar ou reconectar a referência some ou fecha, e a próxima tentativa procura de novo.
  let sockets = null;
  let lastQuery = 0;
  const findSockets = async () => {
    if (sockets) return sockets;
    if (Date.now() - lastQuery < 30_000) return null; // procurar varre a memória da página: no máximo a cada 30 s
    lastQuery = Date.now();
    const { result } = await dbg.sendCommand('Runtime.evaluate', { expression: 'WebSocket.prototype', objectGroup: WIRE_GROUP });
    const { objects } = await dbg.sendCommand('Runtime.queryObjects', { prototypeObjectId: result.objectId, objectGroup: WIRE_GROUP });
    sockets = objects.objectId;
    return sockets;
  };
  const forget = () => {
    sockets = null;
    dbg.sendCommand('Runtime.releaseObjectGroup', { objectGroup: WIRE_GROUP }).catch(() => {});
  };
  return {
    // Manda uma mensagem (objeto) pela conexão aberta do jogo. `guard` é uma condição (código nosso, constante)
    // checada na página antes: se der verdadeiro, não manda. Devolve 'sent', 'busy' ou 'none' (sem conexão).
    async send(msg, guard = 'false') {
      if (wc.isDestroyed() || !dbg.isAttached()) return 'none';
      for (let tries = 0; tries < 2; tries++) {
        try {
          const id = await findSockets();
          if (!id) return 'none';
          const { result } = await dbg.sendCommand('Runtime.callFunctionOn', {
            objectId: id,
            functionDeclaration: `function (data, host) {
              if (${guard}) return 'busy';
              const re = new RegExp(host, 'i');
              const ws = Array.from(this).reverse().find((w) => w.readyState === 1 && re.test(new URL(w.url).hostname));
              if (!ws) return 'none';
              ws.send(data);
              return 'sent';
            }`,
            arguments: [{ value: JSON.stringify(msg) }, { value: hostRe.source }],
            returnByValue: true,
          });
          if (result?.value === 'sent' || result?.value === 'busy') return result.value;
          forget(); // a conexão guardada fechou (reconectou): procura a nova
        } catch {
          forget(); // a página recarregou e a referência não vale mais
        }
      }
      return 'none';
    },
    detach() {
      dbg.removeListener('message', onMessage);
      dbg.removeListener('detach', onDetach);
      try {
        if (!wc.isDestroyed() && dbg.isAttached()) dbg.detach();
      } catch {}
    },
  };
}

// Formato de uma mensagem sem nenhum valor: só nomes de campo e tipos (para estudar o protocolo sem guardar
// dados da conta). Listas viram { '[]': formato juntado dos primeiros itens }. `prev` junta com um formato anterior.
const SHAPE_DEPTH = 6;
const SHAPE_ITEMS = 25;
function shapeOf(v, prev, depth = 0) {
  if (Array.isArray(v)) {
    let item = prev && typeof prev === 'object' ? prev['[]'] : undefined;
    for (const x of v.slice(0, SHAPE_ITEMS)) item = shapeOf(x, item, depth + 1);
    return { '[]': item ?? 'vazio' };
  }
  if (v && typeof v === 'object') {
    if (depth >= SHAPE_DEPTH) return 'object';
    const out = prev && typeof prev === 'object' && !('[]' in prev) ? { ...prev } : {};
    // Chaves que são números (ids) viram uma só, para o arquivo não crescer com cada id.
    for (const [k, x] of Object.entries(v)) {
      const key = /^\d+$/.test(k) ? '<id>' : k;
      out[key] = shapeOf(x, out[key], depth + 1);
    }
    return out;
  }
  const t = v === null ? 'null' : typeof v;
  if (typeof prev === 'string' && prev !== t && !prev.split('|').includes(t)) return `${prev}|${t}`;
  return typeof prev === 'string' ? prev : t;
}

module.exports = { HOST_RE, createWireListener, attachWire, shapeOf };
