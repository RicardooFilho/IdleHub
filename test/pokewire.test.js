const test = require('node:test');
const assert = require('node:assert');
const { createWireListener } = require('../src/main/pokewire');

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
