import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAuth, readCookie, COOKIE } from '../src/auth.js';

const TOKEN = 'a'.repeat(64);
const req = (cookie) => ({ headers: cookie ? { cookie } : {} });

test('readCookie acha o cookie pelo nome', () => {
  assert.equal(readCookie('x=1; idlelive_auth=abc; y=2', 'idlelive_auth'), 'abc');
  assert.equal(readCookie('', 'idlelive_auth'), null);
  assert.equal(readCookie(undefined, 'idlelive_auth'), null);
});

test('sem senha (IdleLive avulso), tudo passa e não há login', () => {
  const auth = createAuth(undefined);
  assert.equal(auth.enabled, false);
  assert.equal(auth.allows(req()), true);
  assert.equal(auth.login(TOKEN), null);
});

test('senha curta demais é ignorada', () => {
  assert.equal(createAuth('curta').enabled, false);
});

test('com senha, só o cookie certo passa', () => {
  const auth = createAuth(TOKEN);
  assert.equal(auth.allows(req()), false);
  assert.equal(auth.allows(req(`${COOKIE}=errado`)), false);
  assert.equal(auth.allows(req(`outro=1; ${COOKIE}=${TOKEN}`)), true);
});

test('login troca a senha certa por um cookie HttpOnly e SameSite', () => {
  const auth = createAuth(TOKEN);
  assert.equal(auth.login('errada'), null);
  assert.equal(auth.login(null), null);
  const cookie = auth.login(TOKEN);
  assert.match(cookie, new RegExp(`^${COOKIE}=${TOKEN};`));
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
});

test('conta da Kick do favorito: espera, é entregue uma vez e vence em 10 min', () => {
  let t = 1000;
  const auth = createAuth(TOKEN, () => t);
  assert.equal(auth.hasKick(), false);
  assert.equal(auth.offerKick(''), false);
  assert.equal(auth.offerKick(5), false);
  assert.equal(auth.offerKick('x'.repeat(5000)), false);
  assert.equal(auth.offerKick(' tok '), true);
  assert.equal(auth.hasKick(), true);
  assert.equal(auth.takeKick(), 'tok');
  assert.equal(auth.takeKick(), null);
  auth.offerKick('velho');
  t += 11 * 60 * 1000;
  assert.equal(auth.hasKick(), false);
  assert.equal(auth.takeKick(), null);
});
