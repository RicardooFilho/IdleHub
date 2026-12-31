const test = require('node:test');
const assert = require('node:assert');
const { createWireListener, attachWire, shapeOf } = require('../src/main/pokewire');

test('entrega só os quadros de texto dos sockets do PokeIdle, já em JSON', () => {
  const got = [];
  const ev = [];
  const handle = createWireListener({ onFrame: (dir, msg, at) => got.push([dir, msg, at]), onSocket: (s) => ev.push(s), now: () => 42 });
  handle('Network.webSocketCreated', { requestId: 'a', url: 'wss://pokeidle.io/ws' });
  handle('Network.webSocketCreated', { requestId: 'b', url: 'wss://outro.site/ws' });
  handle('Network.webSocketCreated', { requestId: 'c', url: 'wss://api.pokeidle.io/x' });
  handle('Network.webSocketFrameReceived', { requestId: 'a', response: { opcode: 1, payloadData: '{"t":"xp","v":5}' } });
  handle('Network.webSocketFrameSent', { requestId: 'c', response: { opcode: 1, payloadData: '{"t":"ping"}' } });
  handle('Network.webSocketFrameReceived', { requestId: 'b', response: { opcode: 1, payloadData: '{"t":"de-fora"}' } });
  handle('Network.webSocketFrameReceived', { requestId: 'a', response: { opcode: 2, payloadData: 'AAAA' } }); // binário
  handle('Network.webSocketFrameReceived', { requestId: 'a', response: { opcode: 1, payloadData: 'não é json' } });
  handle('Network.webSocketClosed', { requestId: 'a' });
  handle('Network.webSocketFrameReceived', { requestId: 'a', response: { opcode: 1, payloadData: '{"t":"depois"}' } });
  assert.deepStrictEqual(got, [
    ['in', { t: 'xp', v: 5 }, 42],
    ['out', { t: 'ping' }, 42],
  ]);
  assert.deepStrictEqual(ev, ['open', 'open', 'close']);
});

test('não aceita host parecido (pokeidle.io.golpe.com, fakepokeidle.io)', () => {
  const got = [];
  const handle = createWireListener({ onFrame: (...a) => got.push(a) });
  for (const [id, url] of [['x', 'wss://pokeidle.io.golpe.com/'], ['y', 'wss://fakepokeidle.io/']]) {
    handle('Network.webSocketCreated', { requestId: id, url });
    handle('Network.webSocketFrameReceived', { requestId: id, response: { opcode: 1, payloadData: '{}' } });
  }
  assert.strictEqual(got.length, 0);
});

test('shapeOf guarda só nomes de campo e tipos, juntando os itens das listas', () => {
  const s = shapeOf({ t: 'estado', estado: { gold: 10, nick: 'fulano', pokemons: [{ id: 1, nivel: 5 }, { id: 2, shiny: true }], loja: { 200: { preco: 5 }, 201: { preco: 7 } } } });
  assert.deepEqual(s, { t: 'string', estado: { gold: 'number', nick: 'string', pokemons: { '[]': { id: 'number', nivel: 'number', shiny: 'boolean' } }, loja: { '<id>': { preco: 'number' } } } });
  assert.ok(!JSON.stringify(s).includes('fulano'));
  // Junta com o formato anterior e marca tipos diferentes no mesmo campo.
  assert.deepEqual(shapeOf({ a: null, b: [] }, { a: 'number', c: 'string' }), { a: 'number|null', b: { '[]': 'vazio' }, c: 'string' });
});

test('send: acha o socket uma vez, manda pela página, respeita a trava e procura de novo se a conexão mudou', async () => {
  const calls = [];
  let answer = 'sent';
  const dbg = {
    isAttached: () => true,
    attach() {},
    on() {},
    removeListener() {},
    detach() {},
    async sendCommand(method, params) {
      calls.push(method);
      if (method === 'Runtime.evaluate') return { result: { objectId: 'proto' } };
      if (method === 'Runtime.queryObjects') return { objects: { objectId: 'arr' } };
      if (method === 'Runtime.callFunctionOn') {
        assert.strictEqual(params.objectId, 'arr');
        assert.strictEqual(params.arguments[0].value, '{"t":"market.itens"}');
        assert.ok(params.functionDeclaration.includes('if (GUARD)'));
        return { result: { value: answer } };
      }
      return {};
    },
  };
  const wire = attachWire({ debugger: dbg, isDestroyed: () => false }, { onFrame() {} });
  assert.strictEqual(await wire.send({ t: 'market.itens' }, 'GUARD'), 'sent');
  assert.strictEqual(await wire.send({ t: 'market.itens' }, 'GUARD'), 'sent');
  assert.strictEqual(calls.filter((c) => c === 'Runtime.queryObjects').length, 1);
  answer = 'busy';
  assert.strictEqual(await wire.send({ t: 'market.itens' }, 'GUARD'), 'busy');
  answer = 'none'; // a conexão guardada fechou: esquece e só procura de novo depois do intervalo
  assert.strictEqual(await wire.send({ t: 'market.itens' }, 'GUARD'), 'none');
  assert.ok(calls.includes('Runtime.releaseObjectGroup'));
});
