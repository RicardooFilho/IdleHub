// Canal de avisos: um arquivo (catalog/avisos.json) no repositório que o app baixa a cada 30 minutos. Serve para
// falar com todo mundo sem lançar versão ("saiu a 0.9", "o jogo mudou, a compra automática está pausada") e
// como interruptor remoto: "switches" desliga uma função em todos os apps se ela começar a errar.
// É só DADOS, como o catálogo: nada daqui é executado, e tudo é conferido antes de valer.
// Sem internet, vale a última cópia boa (um interruptor desligado continua desligado).
const fs = require('fs');
const path = require('path');

const NOTICES_URL = 'https://raw.githubusercontent.com/RicardooFilho/IdleHub/main/catalog/avisos.json';
const REFRESH_MS = 30 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15000;
const MAX_BYTES = 64 * 1024;
const MAX_NOTICES = 20;
const KINDS = ['info', 'ok', 'warning', 'danger'];

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
// Texto sem caracteres de controle (quebra de linha é permitida no corpo do aviso).
const text = (v, max, { lines = false } = {}) => {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  // eslint-disable-next-line no-control-regex
  const bad = lines ? /[\u0000-\u0009\u000b-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/;
  return s && s.length <= max && !bad.test(s) ? s : null;
};
const httpsUrl = (v) => {
  const s = text(v, 500);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && u.hostname.includes('.') && !u.username && !u.password ? s : null;
  } catch {
    return null;
  }
};
const semver = (v) => (typeof v === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v) ? v : null);
function cmpVersion(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  return 0;
}

// Um aviso. null se tiver algo errado (o aviso inteiro é ignorado, nunca "consertado").
function validateNotice(n) {
  if (!isObj(n)) return null;
  const id = text(n.id, 60);
  const title = text(n.title, 80);
  const body = text(n.text, 400, { lines: true });
  if (!id || !/^[a-z0-9][a-z0-9.-]*$/.test(id) || !title || !body) return null;
  const kind = n.kind === undefined ? 'info' : KINDS.includes(n.kind) ? n.kind : null;
  if (!kind) return null;
  const out = { id, title, text: body, kind };
  if (n.link !== undefined) {
    if (!(out.link = httpsUrl(n.link))) return null;
  }
  if (n.until !== undefined) {
    if (typeof n.until !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(n.until) || Number.isNaN(Date.parse(n.until))) return null;
    out.until = n.until;
  }
  for (const k of ['minVersion', 'maxVersion']) {
    if (n[k] === undefined) continue;
    if (!(out[k] = semver(n[k]))) return null;
  }
  return out;
}

// O arquivo todo. null se não for um arquivo de avisos.
function validateNotices(data) {
  if (!isObj(data) || !Number.isInteger(data.version) || data.version < 1) return null;
  if (data.notices !== undefined && !Array.isArray(data.notices)) return null;
  const notices = [];
  for (const n of (data.notices || []).slice(0, MAX_NOTICES)) {
    const v = validateNotice(n);
    if (v && !notices.some((x) => x.id === v.id)) notices.push(v);
  }
  // Interruptores: só "desligado" (false) tem efeito. Nome curto, como "pokeidle.compras".
  const switches = {};
  if (isObj(data.switches)) {
    for (const [k, v] of Object.entries(data.switches)) if (/^[a-z0-9][a-z0-9.-]{0,60}$/.test(k) && v === false) switches[k] = false;
  }
  return { version: data.version, notices, switches };
}

// Avisos que valem agora para esta versão do app. "until" vale até o fim do dia (hora do PC).
function activeNotices(data, { now = Date.now(), appVersion = '0.0.0' } = {}) {
  return (data?.notices || []).filter((n) => {
    if (n.until && now > new Date(`${n.until}T23:59:59`).getTime()) return false;
    if (n.minVersion && cmpVersion(appVersion, n.minVersion) < 0) return false;
    if (n.maxVersion && cmpVersion(appVersion, n.maxVersion) > 0) return false;
    return true;
  });
}

function createNotices({ file, bundled = null, getFetch = () => require('electron').net.fetch, url = NOTICES_URL, onChange = () => {}, log = () => {}, timeoutMs = FETCH_TIMEOUT_MS }) {
  // Vale o de maior "version" entre o baixado, a cópia salva e o que vem no app.
  let current = validateNotices(bundled) || { version: 0, notices: [], switches: {} };
  let timer = null;
  const take = (cand) => {
    if (!cand || cand.version < current.version) return false;
    const changed = JSON.stringify(cand) !== JSON.stringify(current);
    current = cand;
    return changed;
  };

  const load = () => {
    try {
      take(validateNotices(JSON.parse(fs.readFileSync(file, 'utf8'))));
    } catch {}
    return current;
  };

  const save = () => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(current, null, 2));
      fs.renameSync(`${file}.tmp`, file);
    } catch (err) {
      log('não guardei a cópia dos avisos:', err.message);
    }
  };

  // Nunca lança: sem internet ou arquivo ruim, segue com o que já tem.
  const refresh = async () => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await getFetch()(url, { cache: 'no-store', signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.text();
      if (body.length > MAX_BYTES) throw new Error('arquivo grande demais');
      const valid = validateNotices(JSON.parse(body));
      if (!valid) throw new Error('formato inválido');
      if (take(valid)) {
        save();
        onChange(current);
        return { ok: true, changed: true };
      }
      return { ok: true, changed: false };
    } catch (err) {
      log('avisos não atualizados:', err.name === 'AbortError' ? 'demorou demais' : err.message);
      return { ok: false, error: err.message };
    } finally {
      clearTimeout(t);
    }
  };

  return {
    load,
    refresh,
    start() {
      refresh();
      timer = setInterval(refresh, REFRESH_MS);
      timer.unref?.();
    },
    stop: () => clearInterval(timer),
    get: () => current,
    // Função desligada à distância? (ex.: isOff('pokeidle.compras'))
    isOff: (name) => current.switches[name] === false,
  };
}

module.exports = { validateNotice, validateNotices, activeNotices, createNotices, cmpVersion, NOTICES_URL };
