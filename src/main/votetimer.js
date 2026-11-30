// Voto liberado nas subpáginas de votação: lê o tempo que a página mostra ("O próximo voto libera em
// 12 h 26 min"), guarda a hora em que o voto libera e diz quando já dá para votar. A aba da subpágina
// acende na tela e sai um aviso. Só lê números do texto da página: nada da página é executado.
// Fica em %APPDATA%/IdleHub/votes.json: { "jogo:conta:subpágina": { dueAt, notified } }.
const fs = require('fs');
const path = require('path');

const MAX_WAIT_MS = 31 * 24 * 3600 * 1000; // mais que isso não é tempo de voto
const MAX_TEXT = 50000;
// O tempo vem logo depois de uma destas frases, na mesma linha.
const KEYWORDS = /(pr[óo]ximo voto|votar (?:de novo|novamente)|vote again|next vote)/i;
const UNIT = '(dias?|days?|d|horas?|hours?|hrs?|h|minutos?|minutes?|mins?|m|segundos?|seconds?|secs?|s)(?![a-zà-ú])';
const TOKEN = `(\\d+)\\s*${UNIT}`;
// Uma sequência só ("12 h 26 min", "1d 2h", "3 horas e 5 minutos"): números mais à frente na linha não somam.
const RUN = new RegExp(`${TOKEN}(?:[\\s,]*(?:e|and)?\\s*${TOKEN})*`, 'i');
const MS = { d: 86400000, h: 3600000, m: 60000, s: 1000 };

// Milissegundos até o próximo voto, ou null se a página não mostra esse tempo (ex.: já dá para votar).
function parseVoteWait(text) {
  const s = String(text ?? '').slice(0, MAX_TEXT);
  const k = KEYWORDS.exec(s);
  if (!k) return null;
  const tail = s.slice(k.index + k[0].length).split('\n')[0].slice(0, 120);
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

module.exports = { parseVoteWait, VoteStore, keyOf, MAX_WAIT_MS };
