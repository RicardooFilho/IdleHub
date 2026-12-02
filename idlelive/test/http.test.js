import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { fetchWithTimeout } from '../src/http.js';
import { isNetworkError } from '../src/twitch.js';

// Servidor local que aceita a conexão e nunca responde (/ok responde na hora). Sem internet.
const sockets = new Set();
const server = http.createServer((req, res) => {
  if (req.url === '/ok') res.end('oi');
});
server.on('connection', (socket) => sockets.add(socket));
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => {
  for (const socket of sockets) socket.destroy();
  server.close();
});

test('fetchWithTimeout devolve a resposta quando o servidor responde', async () => {
  const res = await fetchWithTimeout(`${base}/ok`, {}, 1000);
  assert.equal(await res.text(), 'oi');
});

test('fetchWithTimeout desiste de servidor que nunca responde e conta como falha de rede', async () => {
  const started = Date.now();
  await assert.rejects(fetchWithTimeout(`${base}/trava`, {}, 100), (err) => {
    assert.equal(isNetworkError(err), true);
    assert.match(err.message, /fetch failed/);
    return true;
  });
  assert.ok(Date.now() - started < 5000);
});

test('fetchWithTimeout respeita o signal de quem chamou', async () => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 50);
  await assert.rejects(fetchWithTimeout(`${base}/trava`, { signal: controller.signal }, 10000), (err) => err.name === 'AbortError');
});

test('isNetworkError também reconhece o TimeoutError solto', () => {
  assert.equal(isNetworkError(new DOMException('The operation timed out', 'TimeoutError')), true);
  assert.equal(isNetworkError(new Error('Token inválido')), false);
});
