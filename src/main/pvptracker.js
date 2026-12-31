// Leitura do tracker público do PokeIdle (pokeidle.io/tracker/api), a mesma API que o site do tracker usa, para a
// tela de PvP. Só GET, sem cookies e só quando a pessoa abre a tela, com cache para não pedir de novo a cada
// clique. A API não é oficial: qualquer resposta estranha vira erro com texto simples, nunca derruba o app.
const BASE = 'https://pokeidle.io/tracker/api/';
const MIN = 60 * 1000;
const TTL = { jogador: 10 * MIN, meta: 30 * MIN, ladder: 60 * MIN };
const TOP_TTL = 60 * MIN; // jogadores do topo: mudam devagar, e são muitos pedidos
const TIMEOUT_MS = 15000;
const TOPS = 100; // o top 100 do ranking é o que paga gemas: é com ele que a pessoa se compara
const TOP_PARALLEL = 4; // pedidos ao mesmo tempo para o tracker (não sobrecarregar o site)
const META_ROWS = 300; // espécies do meta (o tracker devolve as mais usadas primeiro)

// Faixas de elo do filtro do tracker. Acima de diamante (mestre, challenger…) tudo cai em "mestre" (Master+).
const BANDS = ['bronze', 'prata', 'ouro', 'platina', 'diamante', 'mestre'];
function bandOf(tierId) {
  const t = String(tierId || '').toLowerCase();
  if (!t) return '';
  return BANDS.includes(t) ? t : 'mestre';
}

class TrackerError extends Error {}

function createTracker({ fetch, now = Date.now, log = () => {} }) {
  const cache = new Map(); // url -> { at, data } ou { pending }

  async function get(route, params = {}, ttlOverride = 0) {
    const url = new URL(route, BASE);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v ?? ''));
    const key = url.toString();
    const hit = cache.get(key);
    const ttl = ttlOverride || TTL[route] || 10 * MIN;
    if (hit?.pending) return hit.pending;
    if (hit && now() - hit.at < ttl) return hit.data;
    const pending = (async () => {
      let res;
      try {
        res = await fetch(key, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch (err) {
        throw new TrackerError(`Não deu para falar com o tracker do PokeIdle (${err.message}).`);
      }
      if (res.status === 404) throw new TrackerError('O tracker não achou esse jogador. Ele precisa ter jogado PvP ranqueado nesta temporada.');
      if (!res.ok) throw new TrackerError(`O tracker do PokeIdle respondeu com erro (HTTP ${res.status}).`);
      try {
        return await res.json();
      } catch {
        throw new TrackerError('O tracker do PokeIdle mandou uma resposta que o IdleHub não entende (ele pode ter mudado).');
      }
    })();
    cache.set(key, { pending });
    try {
      const data = await pending;
      cache.set(key, { at: now(), data });
      return data;
    } catch (err) {
      // Erro com dado antigo guardado: melhor mostrar o antigo do que nada.
      if (hit?.data) {
        log(`tracker: ${err.message} (usando a cópia de ${Math.round((now() - hit.at) / MIN)} min atrás)`);
        cache.set(key, hit);
        return hit.data;
      }
      cache.delete(key);
      throw err;
    }
  }

  const player = async (nick, ttl = 0) => {
    const d = await get('jogador', { nick }, ttl);
    if (!d || typeof d !== 'object' || !d.jogador || !Array.isArray(d.pokemons)) throw new TrackerError('O tracker mandou os dados do jogador num formato diferente (ele pode ter mudado).');
    return d;
  };

  // O tracker manda no máximo 100 espécies por página: as primeiras páginas bastam (as mais usadas vêm antes).
  const meta = async (band) => {
    const out = [];
    for (let page = 0; out.length < META_ROWS; page++) {
      const d = await get('meta', { ordem: 'uso', temporada: '', limite: 100, faixa: band || '', pagina: page });
      const rows = Array.isArray(d?.linhas) ? d.linhas : [];
      out.push(...rows);
      if (rows.length < 100) break;
    }
    return out;
  };

  // Times dos primeiros do ranking: um pedido por jogador, poucos de cada vez, guardados por 1 hora. O ranking vem
  // em páginas de até 50.
  async function tops(n = TOPS) {
    const rows = [];
    for (let page = 0; rows.length < n; page++) {
      const d = await get('ladder', { pagina: page, limite: 50, temporada: '' });
      const list = Array.isArray(d?.linhas) ? d.linhas : [];
      rows.push(...list);
      if (list.length < 50) break;
    }
    const todo = rows.slice(0, n).filter((r) => typeof r?.nick === 'string');
    const out = new Array(todo.length);
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        const i = next++;
        const row = todo[i];
        try {
          const p = await player(row.nick, TOP_TTL);
          out[i] = { nick: row.nick, position: row.posicao, winrate: row.winrate, pokemons: p.pokemons };
        } catch (err) {
          log(`tracker: jogador do topo ${row.nick}: ${err.message}`);
        }
      }
    };
    await Promise.all(Array.from({ length: TOP_PARALLEL }, worker));
    return out.filter(Boolean);
  }

  return { get, player, meta, tops, clear: () => cache.clear() };
}

module.exports = { createTracker, bandOf, TrackerError, BANDS, TOPS };
