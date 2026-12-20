// Avisos: tipos (para o som de cada um), agrupamento das notificações e das linhas repetidas da Atividade.
// Só funções puras (o relógio e os timers entram por parâmetro), para testar com node:test.

// Tipos de aviso que aparecem em Configurações → Sons. "sound" é o padrão: os que pedem a pessoa ligam o som.
const CATEGORIES = [
  { id: 'watch', label: 'Alertas que você criou', sound: true },
  { id: 'vote', label: 'Voto liberado', sound: true },
  { id: 'attention', label: 'Conta precisa de você', hint: 'Saiu do login, pediu verificação, caiu várias vezes ou foi aberta em outro lugar.', sound: true },
  { id: 'drop', label: 'Quedas e recargas', hint: 'Conta recarregada, jogo fora do ar, sem dados do servidor.', sound: false },
  { id: 'internet', label: 'Internet do PC', sound: false },
  { id: 'script', label: 'Scripts e extensões', sound: false },
];
const CATEGORY_IDS = new Set(CATEGORIES.map((c) => c.id));
// Sons que o próprio app gera (renderer: playTone). "file" = arquivo escolhido pela pessoa.
const TONES = ['sino', 'bip', 'alarme', 'suave'];
const DEFAULT_TONE = { watch: 'sino', vote: 'suave', attention: 'alarme', drop: 'bip', internet: 'bip', script: 'bip' };

const clampVol = (v, def) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : def;
};

function defaultSounds() {
  return {
    enabled: true,
    volume: 70,
    cats: Object.fromEntries(CATEGORIES.map((c) => [c.id, { on: c.sound, tone: DEFAULT_TONE[c.id], volume: 100, file: null }])),
  };
}

// Junta o que veio da tela com o que estava salvo. O arquivo de som só muda pelo seletor (main.js), nunca pela tela.
function normalizeSounds(input, prev = defaultSounds()) {
  const base = defaultSounds();
  const src = input && typeof input === 'object' ? input : {};
  const out = {
    enabled: src.enabled === undefined ? prev.enabled ?? base.enabled : !!src.enabled,
    volume: clampVol(src.volume, prev.volume ?? base.volume),
    cats: {},
  };
  for (const c of CATEGORIES) {
    const p = { ...base.cats[c.id], ...(prev.cats?.[c.id] || {}) };
    const s = src.cats?.[c.id] || {};
    const tone = s.tone === 'file' && p.file ? 'file' : TONES.includes(s.tone) ? s.tone : p.tone === 'file' && !p.file ? base.cats[c.id].tone : p.tone;
    out.cats[c.id] = {
      on: s.on === undefined ? !!p.on : !!s.on,
      tone,
      volume: clampVol(s.volume, p.volume),
      file: p.file || null,
    };
  }
  return out;
}

// Volume final (0 a 1) de um tipo, ou 0 se não toca.
function soundFor(sounds, kind) {
  const c = sounds?.cats?.[kind];
  if (!sounds?.enabled || !c?.on) return 0;
  return ((sounds.volume ?? 70) / 100) * ((c.volume ?? 100) / 100);
}

// Linha igual à última (mesma conta e texto) há pouco tempo: só conta mais uma, em vez de encher a Atividade.
const LOG_MERGE_MS = 10 * 60 * 1000;
function mergeLog(logs, entry, windowMs = LOG_MERGE_MS) {
  const last = logs[logs.length - 1];
  if (last && last.key === entry.key && last.text === entry.text && last.level === entry.level && entry.t - last.t < windowMs) {
    last.count = (last.count || 1) + 1;
    last.t = entry.t;
    return false;
  }
  logs.push(entry);
  return true;
}

// Fila das notificações (Windows, som, Discord/Telegram):
// - o mesmo aviso da mesma conta não repete dentro de dedupeMs;
// - avisos que chegam juntos (ex.: a internet voltou e várias contas recarregaram) viram uma notificação por tipo.
function createNotifyQueue({ show, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, burstMs = 1500, dedupeMs = 60 * 1000 }) {
  const seen = new Map(); // assinatura -> hora
  let pending = [];
  let timer = null;

  const flush = () => {
    timer = null;
    const groups = new Map();
    for (const n of pending) groups.set(n.kind, [...(groups.get(n.kind) || []), n]);
    pending = [];
    for (const [kind, list] of groups) {
      if (list.length === 1) {
        show(list[0]);
        continue;
      }
      const lines = list.slice(0, 3).map((n) => `${n.title}: ${n.body}`);
      if (list.length > 3) lines.push(`e mais ${list.length - 3}`);
      show({ kind, title: `IdleHub · ${list.length} avisos`, body: lines.join('\n'), key: null, phone: list.some((n) => n.phone), count: list.length });
    }
  };

  return {
    push(n) {
      const t = now();
      for (const [sig, at] of seen) if (t - at >= dedupeMs) seen.delete(sig);
      const sig = `${n.kind}|${n.key || ''}|${n.title}|${n.body}`;
      if (seen.has(sig)) return false;
      seen.set(sig, t);
      pending.push({ kind: 'app', phone: true, ...n });
      if (!timer) timer = setTimer(flush, burstMs);
      return true;
    },
    flush() {
      if (timer) clearTimer(timer);
      flush();
    },
  };
}

module.exports = { CATEGORIES, CATEGORY_IDS, TONES, defaultSounds, normalizeSounds, soundFor, mergeLog, createNotifyQueue, LOG_MERGE_MS };
