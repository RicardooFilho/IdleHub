// Precificador do PokeIdle: junta as vendas que o jogo manda para a página quando alguém abre o histórico do
// Mercado (mensagem "market", aba "historicoGlobal") e calcula as faixas de preço por espécie:
// P25 = vender rápido, P50 = preço justo, P75 = lucro máximo. Só lê (nada é pedido ao jogo).
// As vendas ficam num arquivo (30 dias), para não começar do zero a cada vez.
// Também guarda o que a coleta do Mercado (pokecollect.js) traz: os anúncios de Pokémon abertos (a última volta
// completa) e o resumo de cada item (menor preço e média), com um ponto por hora por 7 dias. Sem o nick de quem
// vende nem de quem capturou: para preço e sugestão de time não precisa.
const fs = require('fs');

const KEEP_MS = 30 * 24 * 3600 * 1000;
const WEEK_MS = 7 * 24 * 3600 * 1000;
const MAX_SALES = 20000;
const MAX_LISTINGS = 50000;
const SERIES_MS = 7 * 24 * 3600 * 1000;
const SERIES_STEP_MS = 3600 * 1000;

// Percentil com interpolação linear (p de 0 a 1) numa lista já ordenada.
function percentile(sorted, p) {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

// Mesma chave para a venda vinda do histórico e da planilha (CSV) do jogo: assim ela não conta duas vezes.
const saleId = (kind, id, at, total, qty = 1) => (kind === 'pokemon' ? `p:${id}:${at}:${total}` : `i:${id}:${at}:${total}:${qty}`);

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
    return { id: saleId('pokemon', species, at, total), at, kind: 'pokemon', species, shiny: !!f.shiny, level: Number(f.level) || 0, price: total, cur, qty: 1 };
  }
  if (l.tipo === 'item') {
    const item = Number(l.itemId);
    if (!item) return null;
    return { id: saleId('item', item, at, total, qty), at, kind: 'item', item, price: total / qty, cur, qty };
  }
  return null;
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const numOrNull = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

// Um anúncio de Pokémon (mensagem "market", aba "vitrine") vira só o que serve para preço e força.
function parseListing(a) {
  if (!a || typeof a !== 'object' || a.tipo !== 'pokemon' || !a.ficha || typeof a.ficha !== 'object' || a.ficha.leilao) return null;
  const f = a.ficha;
  const id = Number(a.id);
  const species = Number(f.speciesId);
  const price = Number(a.preco);
  if (!id || !species || !(price > 0)) return null;
  const st = f.stats && typeof f.stats === 'object' ? f.stats : {};
  return {
    id,
    species,
    name: typeof f.nome === 'string' ? f.nome.slice(0, 40) : '',
    shiny: !!f.shiny,
    level: num(f.level),
    quality: num(f.quality),
    potency: num(f.potencia),
    nota: num(f.nota),
    ivTotal: num(f.ivTotal),
    refino: num(f.refinoTotal),
    types: Array.isArray(f.tipos) ? f.tipos.filter((t) => typeof t === 'string').slice(0, 2) : [],
    tmAoe: !!f.tmAoe,
    tmElemental: typeof f.tmElemental === 'string' ? f.tmElemental.slice(0, 20) : null,
    stats: { hp: num(st.hp), atk: num(st.atk), def: num(st.def), spAtk: num(st.spAtk), spDef: num(st.spDef), speed: num(st.speed) },
    price,
    cur: a.moeda === 'orb' ? 'orb' : 'gold',
  };
}

// Resumo dos itens (mensagem "market", aba "itens"): anúncios abertos, menor preço e média de venda por moeda.
function parseItems(resumo, medias) {
  const out = {};
  const ids = new Set([...Object.keys(resumo || {}), ...Object.keys(medias || {})]);
  for (const k of ids) {
    const id = Number(k);
    if (!id) continue;
    const r = (resumo || {})[k] || {};
    const m = (medias || {})[k] || {};
    out[id] = {
      listings: num(r.anuncios),
      units: num(r.unidades),
      minGold: numOrNull(r.minGold),
      minOrb: numOrNull(r.minOrb),
      avgGold: numOrNull(m.gold?.media),
      avgOrb: numOrNull(m.orb?.media),
      soldGold: num(m.gold?.unidades),
      soldOrb: num(m.orb?.unidades),
    };
  }
  return out;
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
  const itemAliases = new Map(); // nome (do catálogo público de itens) -> itemId, para a planilha de vendas
  let dirty = false;
  let listings = { at: 0, list: [] }; // última volta completa pelos anúncios de Pokémon
  const firstSeen = new Map(); // id do anúncio -> quando apareceu (para saber há quanto tempo está à venda)
  let itemsNow = { at: 0, map: {} };
  let csvAt = 0; // última planilha de vendas importada
  const series = new Map(); // itemId -> [{ at, minGold, minOrb, avgGold, avgOrb }], um por hora

  if (file) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const s of Array.isArray(data.sales) ? data.sales : []) add(s);
      for (const [id, n] of Object.entries(data.names || {})) names.set(Number(id), String(n).slice(0, 40));
      if (data.listings && Array.isArray(data.listings.list)) {
        listings = { at: num(data.listings.at), list: data.listings.list.filter((l) => l && l.id).slice(0, MAX_LISTINGS) };
        for (const l of listings.list) firstSeen.set(l.id, num(l.since) || listings.at);
      }
      csvAt = num(data.csvImportedAt); // (o csvAt de antes marcava até planilha com quase tudo sem nome conhecido)
      if (data.items && typeof data.items.map === 'object') itemsNow = { at: num(data.items.at), map: data.items.map || {} };
      for (const [id, pts] of Object.entries(data.series || {})) if (Array.isArray(pts)) series.set(Number(id), pts.filter((p) => p && p.at >= now() - SERIES_MS));
    } catch {}
    dirty = false;
  }

  function add(s) {
    if (s && s.kind === 'pokemon') s.id = saleId('pokemon', s.species, s.at, s.price); // arquivo antigo: chave de antes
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

  // Uma volta completa pelos anúncios: substitui a anterior (o que sumiu foi vendido ou retirado).
  function setListings(raw, at = now()) {
    const byId = new Map();
    for (const a of raw) {
      const l = parseListing(a);
      if (l && !byId.has(l.id)) byId.set(l.id, l);
    }
    const list = [...byId.values()].slice(0, MAX_LISTINGS);
    for (const l of list) l.since = firstSeen.get(l.id) || at;
    firstSeen.clear();
    for (const l of list) firstSeen.set(l.id, l.since);
    listings = { at, list };
    dirty = true;
    return list.length;
  }

  // Busca rápida: soma os anúncios novos sem mexer nos outros (quem saiu só sai na próxima volta completa).
  // Não muda `listings.at`, que marca a última volta completa.
  function addListings(raw, at = now()) {
    const have = new Set(listings.list.map((l) => l.id));
    let added = 0;
    for (const a of raw) {
      const l = parseListing(a);
      if (!l || have.has(l.id) || listings.list.length >= MAX_LISTINGS) continue;
      l.since = at;
      have.add(l.id);
      firstSeen.set(l.id, at);
      listings.list.push(l);
      added++;
    }
    if (added) dirty = true;
    return added;
  }

  function setItems(resumo, medias, at = now()) {
    const map = parseItems(resumo, medias);
    itemsNow = { at, map };
    for (const [k, v] of Object.entries(map)) {
      const id = Number(k);
      const pts = (series.get(id) || []).filter((p) => p.at >= at - SERIES_MS);
      if (!pts.length || at - pts[pts.length - 1].at >= SERIES_STEP_MS) pts.push({ at, minGold: v.minGold, minOrb: v.minOrb, avgGold: v.avgGold, avgOrb: v.avgOrb });
      series.set(id, pts);
    }
    dirty = true;
    return Object.keys(map).length;
  }

  // Planilha de vendas do jogo ("csv.pedir", tipo "mercado"): cada linha é
  // [em, tipo, descrição, qtd, moeda, bruto, vendedor, comprador, [nível, shiny, nota, iv, potência, qualidade], leilão].
  // Vem o nome, não o número da espécie ou do item: o número sai do catálogo do "welcome". Nicks são descartados.
  const norm = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  function importCsv(rows, at = now()) {
    const bySpecies = new Map([...names].map(([id, n]) => [norm(n), id]));
    const byItem = new Map([...itemAliases, ...[...items].map(([id, n]) => [norm(n), id])]);
    let added = 0;
    let unknown = 0;
    const samples = new Set(); // alguns nomes que não bateram, para o log (nomes de pokémon e itens, sem nick)
    for (const r of Array.isArray(rows) ? rows.slice(0, 20000) : []) {
      if (!Array.isArray(r)) continue;
      const [em, tipo, descricao, qtd, moeda, bruto, , , pk] = r;
      const when = Number(em);
      const total = Number(bruto);
      const qty = Math.max(1, Number(qtd) || 1);
      const cur = moeda === 'orb' ? 'orb' : 'gold';
      if (!(when > 1e12) || !(total > 0)) continue;
      let s = null;
      if (tipo === 'pokemon') {
        const name = norm(descricao).replace(/^shiny /, '');
        const species = bySpecies.get(name);
        if (species) s = { id: saleId('pokemon', species, when, total), at: when, kind: 'pokemon', species, shiny: !!(Array.isArray(pk) && pk[1]), level: Number(Array.isArray(pk) ? pk[0] : 0) || 0, price: total, cur, qty: 1 };
      } else if (tipo === 'item') {
        const item = byItem.get(norm(String(descricao ?? '').replace(/^\d+\s*[×x]\s*/, '')));
        if (item) s = { id: saleId('item', item, when, total, qty), at: when, kind: 'item', item, price: total / qty, cur, qty };
      } else continue;
      if (!s) {
        unknown++;
        if (samples.size < 8) samples.add(`${tipo}: ${String(descricao ?? '').slice(0, 60)}`);
      } else if (add(s)) added++;
    }
    if (added) prune();
    // Mais da metade sem nome conhecido: não conta como a planilha do dia (tenta de novo depois da espera do jogo).
    const known = rows.length - unknown;
    if (unknown <= known) csvAt = at;
    dirty = true;
    return { added, unknown, samples: [...samples] };
  }

  // Catálogo público de itens do jogo (/assets/items.json, o mesmo que a página baixa): { grupo: [{ id, name }] }.
  // O "welcome" só traz os itens da loja e os da mochila; a planilha de vendas tem todos (pedras, drops).
  function setItemCatalog(data) {
    const list = Array.isArray(data) ? data : Object.values(data || {}).flat();
    let n = 0;
    for (const it of list) {
      const id = Number(it?.id);
      const name = it?.name ?? it?.nome;
      if (!id || typeof name !== 'string' || !name.trim()) continue;
      itemAliases.set(norm(name.slice(0, 60)), id);
      if (!items.has(id)) items.set(id, name.slice(0, 40));
      n++;
    }
    return n;
  }

  const itemName = (id) => items.get(Number(id)) || `Item #${id}`;
  const speciesName = (id) => names.get(Number(id)) || null;

  function save() {
    if (!file || !dirty) return;
    dirty = false;
    try {
      fs.writeFileSync(file + '.tmp', JSON.stringify({ sales, names: Object.fromEntries(names), listings, items: itemsNow, series: Object.fromEntries(series), csvImportedAt: csvAt }));
      fs.renameSync(file + '.tmp', file);
    } catch (err) {
      log(`não salvei o mercado: ${err.message}`);
    }
  }

  return {
    feed,
    summary,
    save,
    count: () => sales.length,
    setListings,
    addListings,
    importCsv,
    setItemCatalog,
    csvAt: () => csvAt,
    setItems,
    listings: () => listings,
    items: () => itemsNow,
    itemSeries: (id) => series.get(Number(id)) || [],
    itemName,
    speciesName,
  };
}

module.exports = { percentile, parseSale, parseListing, parseItems, bands, createMarket };
