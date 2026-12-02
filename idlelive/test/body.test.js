import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { readJsonBody, BodyError, MAX_BODY } from '../src/body.js';

const stream = (...parts) => Readable.from(parts.map((p) => Buffer.from(p)));

test('corpo vazio vira objeto vazio e JSON válido é lido (mesmo em vários pedaços)', async () => {
  assert.deepEqual(await readJsonBody(stream()), {});
  assert.deepEqual(await readJsonBody(stream('{"canal":', '"fulano"}')), { canal: 'fulano' });
});

test('JSON quebrado ou que não é objeto dá 400', async () => {
  for (const bad of ['{quebrado', 'null', '[1]', '"texto"', '42']) {
    await assert.rejects(readJsonBody(stream(bad)), (e) => e instanceof BodyError && e.status === 400, bad);
  }
});

test('corpo acima do limite dá 413, sem ler o resto', async () => {
  await assert.rejects(readJsonBody(stream('x'.repeat(MAX_BODY + 1))), (e) => e instanceof BodyError && e.status === 413);
  await assert.rejects(readJsonBody(stream('{"a":"', 'x'.repeat(50), '"}'), 20), (e) => e.status === 413);
  assert.deepEqual(await readJsonBody(stream('{"a":1}'), 7), { a: 1 });
});
