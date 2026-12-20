// Precificador do PokeIdle: junta as vendas que o jogo manda para a página quando alguém abre o histórico do
// Mercado (mensagem "market", aba "historicoGlobal") e calcula as faixas de preço por espécie:
// P25 = vender rápido, P50 = preço justo, P75 = lucro máximo. Só lê (nada é pedido ao jogo).
// As vendas ficam num arquivo (30 dias), para não começar do zero a cada vez.
const fs = require('fs');

const KEEP_MS = 30 * 24 * 3600 * 1000;
const WEEK_MS = 7 * 24 * 3600 * 1000;
const MAX_SALES = 20000;

// Percentil com interpolação linear (p de 0 a 1) numa lista já ordenada.
function percentile(sorted, p) {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

// Uma linha do histórico vira { id, at, kind, species, shiny, level, price, cur, qty } (preço por unidade).
function parseSale(l) {
  if (!l || typeof l !== 'object') return null;
  const at = Number(l.em);
  const total = Number(l.bruto ?? l.preco);
  const qty = Math.max(1, Number(l.qtd) || 1);
  const cur = l.moeda === 'orb' ? 'orb' : 'gold';
  if (!(at > 1e12) || !(total > 0)) return null;
  if (l.tipo === 'pokemon') {
    const f = l.ficha || {};
    const species = Number(f.speciesId);
    if (!species) return null;
    return { id: `p:${l.pokemonId ?? ''}:${at}:${total}`, at, kind: 'pokemon', species, shiny: !!f.shiny, level: Number(f.level) || 0, price: total, cur, qty: 1 };
  }
  if (l.tipo === 'item') {
    const item = Number(l.itemId);
    if (!item) return null;
    return { id: `i:${item}:${at}:${total}:${qty}`, at, kind: 'item', item, price: total / qty, cur, qty };
  }
  return null;
}

// Faixas de um grupo de vendas (mesma espécie e mesmo shiny, ou mesmo item), na moeda mais usada.
function bands(sales, now = Date.now()) {
  if (!sales.length) return null;
  const orbs = sales.filter((s) => s.cur === 'orb').length;
  const cur = orbs > sales.length - orbs ? 'orb' : 'gold';
  const list = sales.filter((s) => s.cur === cur);
  const sorted = list.map((s) => s.price).sort((a, b) => a - b);
  const recent = list.filter((s) => s.at >= now - WEEK_MS).map((s) => s.price).sort((a, b) => a - b);
  const older = list.filter((s) => s.at < now - WEEK_MS).map((s) => s.price).sort((a, b) => a - b);
  let trend = 'flat';
  if (recent.length >= 3 && older.length >= 3) {
    const r = percentile(recent, 0.5) / percentile(older, 0.5);
    trend = r > 1.05 ? 'up' : r < 0.95 ? 'down' : 'flat';
  }
  const week = list.filter((s) => s.at >= now - WEEK_MS).length;
  return {
    cur,
    n: list.length,
    week,
    p25: percentile(sorted, 0.25),
    p50: percentile(sorted, 0.5),
    p75: percentile(sorted, 0.75),
    trend,
    liquid: week >= 8 || list.length >= 20,
    last: Math.max(...list.map((s) => s.at)),
  };
}

function createMarket({ file = null, now = Date.now, log = () => {} } = {}) {
  let sales = [];
  const seen = new Set();
  const names = new Map(); // speciesId -> nome (do catálogo que vem no "welcome")
  const items = new Map(); // itemId -> nome
  let dirty = false;

  if (file) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const s of Array.isArray(data.sales) ? data.sales : []) add(s);
      for (const [id, n] of Object.entries(data.names || {})) names.set(Number(id), String(n).slice(0, 40));
    } catch {}
    dirty = false;
  }

  function add(s) {
    if (!s || seen.has(s.id) || s.at < now() - KEEP_MS) return false;
    seen.add(s.id);
    sales.push(s);
    dirty = true;
    return true;
  }

  function prune() {
    const min = now() - KEEP_MS;
    if (sales.length > MAX_SALES || (sales[0] && sales[0].at < min)) {
      sales = sales.filter((s) => s.at >= min).sort((a, b) => a.at - b.at).slice(-MAX_SALES);
      seen.clear();
      for (const s of sales) seen.add(s.id);
    }
  }

  function feed(dir, msg) {
    if (dir !== 'in' || !msg || typeof msg !== 'object') return;
    if (msg.t === 'welcome') {
      const list = Array.isArray(msg.especies) ? msg.especies : Object.values(msg.especies || {});
      for (const e of list) {
        const id = Number(e?.pokeId ?? e?.id);
        const n = e?.name ?? e?.nome;
        if (id && typeof n === 'string') names.set(id, n.slice(0, 40));
      }
      for (const it of [...(Array.isArray(msg.itensCompraveis) ? msg.itensCompraveis : []), ...(Array.isArray(msg.itensNossos) ? msg.itensNossos : [])]) {
        const id = Number(it?.id);
        const n = it?.name ?? it?.nome;
        if (id && typeof n === 'string') items.set(id, n.slice(0, 40));
      }
      return;
    }
    if (msg.t !== 'market' || msg.aba !== 'historicoGlobal' || !Array.isArray(msg.linhas)) return;
    let added = 0;
    for (const l of msg.linhas.slice(0, 500)) if (add(parseSale(l))) added++;
    if (added) prune();
  }

  // Resumo para a tela: espécies e itens com mais vendas, com as faixas.
  function summary({ limit = 30 } = {}) {
    const groups = new Map();
    for (const s of sales) {
      const k = s.kind === 'pokemon' ? `p:${s.species}:${s.shiny ? 1 : 0}` : `i:${s.item}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(s);
    }
    const t = now();
    return [...groups.entries()]
      .map(([k, list]) => {
        const s = list[0];
        const name = s.kind === 'pokemon' ? names.get(s.species) || `Pokémon #${s.species}` : items.get(s.item) || `Item #${s.item}`;
        return { key: k, kind: s.kind, name, shiny: !!s.shiny, ...bands(list, t) };
      })
      .sort((a, b) => b.week - a.week || b.n - a.n)
      .slice(0, limit);
  }

  function save() {
    if (!file || !dirty) return;
    dirty = false;
    try {
      fs.writeFileSync(file + '.tmp', JSON.stringify({ sales, names: Object.fromEntries(names) }));
      fs.renameSync(file + '.tmp', file);
    } catch (err) {
      log(`não salvei o mercado: ${err.message}`);
    }
  }

  return { feed, summary, save, count: () => sales.length };
}

module.exports = { percentile, parseSale, bands, createMarket };
