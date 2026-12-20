// Senha da API (só dentro do IdleHub). Host e Origin barram sites abertos no navegador, mas não outro programa do
// próprio PC: qualquer um poderia pedir para resgatar, seguir canais ou tirar contas. O IdleHub cria uma senha
// a cada vez que abre (IDLELIVE_API_TOKEN) e abre o painel com ela uma vez (/?auth=…); o servidor troca isso por
// um cookie que o navegador não deixa a página ler, e daí em diante toda chamada da API precisa dele.
// No IdleLive avulso não há senha: tudo continua como antes.
import crypto from 'node:crypto';

export const COOKIE = 'idlelive_auth';
const HANDOFF_MS = 10 * 60 * 1000; // conta da Kick enviada pelo favorito espera até 10 min pela confirmação

const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();
// Compara sem vazar, pelo tempo de resposta, quantos caracteres bateram.
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && crypto.timingSafeEqual(digest(a), digest(b));

export function readCookie(header, name) {
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

export function createAuth(token, now = Date.now) {
  const enabled = typeof token === 'string' && token.length >= 32;
  let handoff = null; // { token, at }: conta da Kick do favorito, aberto no navegador sem a senha

  return {
    enabled,
    // O pedido tem a senha? Sem senha configurada (avulso), tudo passa.
    allows: (req) => !enabled || same(readCookie(req.headers.cookie, COOKIE), token),
    // "/?auth=<senha>" certo: devolve o cabeçalho do cookie a gravar; errado ou ausente: null.
    login: (value) => (enabled && same(value, token) ? `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/` : null),
    // O favorito "Enviar para o IdleLive" abre o painel no navegador do PC, que não tem a senha. O token da Kick
    // fica guardado aqui até o painel do IdleHub (com a senha) buscar e perguntar se pode adicionar.
    offerKick(kickToken) {
      if (typeof kickToken !== 'string' || !kickToken.trim() || kickToken.length > 4096) return false;
      handoff = { token: kickToken.trim(), at: now() };
      return true;
    },
    hasKick: () => !!handoff && now() - handoff.at < HANDOFF_MS,
    takeKick() {
      const h = handoff;
      handoff = null;
      return h && now() - h.at < HANDOFF_MS ? h.token : null;
    },
  };
}
