// Voto liberado nas subpáginas de votação: lê o tempo que a página mostra ("O próximo voto libera em
// 12 h 26 min"), guarda a hora em que o voto libera e diz quando já dá para votar. A aba da subpágina
// acende na tela e sai um aviso. Só lê números do texto da página: nada da página é executado.
// Fica em %APPDATA%/IdleHub/votes.json: { "jogo:conta:subpágina": { dueAt, notified } }.
const fs = require('fs');
const path = require('path');

const MAX_WAIT_MS = 31 * 24 * 3600 * 1000; // mais que isso não é tempo de voto
const MAX_TEXT = 50000;
// O tempo vem logo depois de uma destas frases, na mesma linha.
const KEYWORDS = /(pr[óo]ximo voto|novo voto|votar (?:de novo|novamente)|vote again|next vote)/i;
const UNIT = '(dias?|days?|d|horas?|hours?|hrs?|h|minutos?|minutes?|mins?|m|segundos?|seconds?|secs?|s)(?![a-zà-ú])';
const TOKEN = `(\\d+)\\s*${UNIT}`;
// Uma sequência só ("12 h 26 min", "1d 2h", "3 horas e 5 minutos"): números mais à frente na linha não somam.
const RUN = new RegExp(`${TOKEN}(?:[\\s,]*(?:e|and)?\\s*${TOKEN})*`, 'i');
const MS = { d: 86400000, h: 3600000, m: 60000, s: 1000 };

// Milissegundos até o próximo voto, ou null se a página não mostra esse tempo (ex.: já dá para votar).
// Frases de regra, não de contagem ("Novo voto a cada 12 horas", no TopIdle): pula e procura a próxima.
const INTERVAL = /^[\s:,-]*(?:a cada|every|each|per|por)\s/i;

function parseVoteWait(text) {
  const s = String(text ?? '').slice(0, MAX_TEXT);
  let tail = null;
  for (const k of s.matchAll(new RegExp(KEYWORDS.source, 'gi'))) {
    const t = s.slice(k.index + k[0].length).split('\n')[0].slice(0, 120);
    if (INTERVAL.test(t)) continue;
    tail = t;
    break;
  }
  if (tail == null) return null;
  let ms = null;
  const run = RUN.exec(tail);
  if (run) {
    ms = 0;
    for (const t of run[0].matchAll(new RegExp(TOKEN, 'gi'))) ms += Number(t[1]) * MS[t[2][0].toLowerCase()];
  } else {
    // Contagem em relógio: "03:12:45" ou "12:45" (horas e minutos).
    const c = /(\d{1,3}):(\d{2})(?::(\d{2}))?/.exec(tail);
    if (c) ms = c[3] != null ? (Number(c[1]) * 3600 + Number(c[2]) * 60 + Number(c[3])) * 1000 : (Number(c[1]) * 3600 + Number(c[2]) * 60) * 1000;
  }
  if (ms == null || !Number.isFinite(ms) || ms < 0 || ms > MAX_WAIT_MS) return null;
  return ms;
}

// TopIdle: a página mostra só horas cheias ("Volte em 13h"), mas a resposta de /api/games que ela mesma pede traz a
// hora exata (nextVoteAt, em segundos) e a hora do servidor (agora). O jogo é o do link da página
// (/jogo/<id> ou /en/game/<id>). Só lê esses números; nada é pedido a mais ao site.
const isTopIdleGamesUrl = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /(^|\.)topidle\.com$/i.test(u.hostname) && u.pathname === '/api/games';
  } catch {
    return false;
  }
};
const topIdleGameId = (pageUrl) => {
  try {
    const u = new URL(pageUrl);
    if (!/(^|\.)topidle\.com$/i.test(u.hostname)) return null;
    const m = /\/(?:jogo|game)\/([a-z0-9-]+)\/?$/i.exec(u.pathname);
    return m ? m[1].toLowerCase() : null;
  } catch {
    return null;
  }
};
// Milissegundos até o próximo voto, ou null (jogo não está na resposta, já dá para votar ou número estranho).
function topIdleWait(body, pageUrl) {
  const id = topIdleGameId(pageUrl);
  if (!id) return null;
  let j;
  try {
    j = typeof body === 'string' ? JSON.parse(body) : body;
  } catch {
    return null;
  }
  const g = Array.isArray(j?.games) ? j.games.find((x) => String(x?.id).toLowerCase() === id) : null;
  if (!g || g.canVote !== false) return null;
  const next = Number(g.nextVoteAt);
  const now = Number(j.agora);
  if (!Number.isFinite(next) || !Number.isFinite(now) || next <= 0 || now <= 0) return null;
  const ms = Math.max(0, (next - now) * 1000); // conta pela hora do servidor: relógio do PC errado não atrapalha
  return ms > MAX_WAIT_MS ? null : ms;
}

// O tempo no texto costuma ser uma foto de quando a página carregou ("libera em 12 h 26 min" não desconta sozinho).
// Reler o mesmo tempo e somar à hora de agora empurraria o voto para frente a cada rodada. Só vale uma leitura
// nova: tempo diferente do da leitura anterior (contagem que anda) ou página recarregada (prev undefined).
const isNewReading = (prevWait, wait) => wait != null && wait !== prevWait;

const keyOf = (accountKey, subId) => `${accountKey}:${subId}`;

class VoteStore {
  constructor(file) {
    this.file = file;
    this.data = {};
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const [k, v] of Object.entries(raw || {})) {
        if (Number.isFinite(v?.dueAt)) this.data[k] = { dueAt: v.dueAt, notified: !!v.notified };
      }
    } catch {}
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, this.file);
    } catch {}
  }

  // A página mostrou o tempo: guarda quando libera. Só grava se mudou mais de 2 minutos (a leitura é por minuto).
  // Devolve true se mudou.
  seen(accountKey, subId, waitMs, now = Date.now()) {
    const k = keyOf(accountKey, subId);
    const dueAt = now + waitMs;
    const cur = this.data[k];
    if (cur && Math.abs(cur.dueAt - dueAt) < 2 * 60000) return false;
    this.data[k] = { dueAt, notified: false };
    this.save();
    return true;
  }

  dueAt(accountKey, subId) {
    return this.data[keyOf(accountKey, subId)]?.dueAt ?? null;
  }

  // Votos que acabaram de liberar e ainda não avisaram. Marca como avisados.
  takeNewlyDue(now = Date.now()) {
    const out = [];
    for (const [k, v] of Object.entries(this.data)) {
      if (v.dueAt <= now && !v.notified) {
        v.notified = true;
        out.push(k);
      }
    }
    if (out.length) this.save();
    return out;
  }

  // Esquece subpáginas que não existem mais (conta, jogo ou subpágina removidos).
  prune(validKeys) {
    const keep = new Set(validKeys);
    let changed = false;
    for (const k of Object.keys(this.data)) {
      if (!keep.has(k)) {
        delete this.data[k];
        changed = true;
      }
    }
    if (changed) this.save();
  }
}

module.exports = { isNewReading, isTopIdleGamesUrl, topIdleGameId, topIdleWait, parseVoteWait, VoteStore, keyOf, MAX_WAIT_MS };
