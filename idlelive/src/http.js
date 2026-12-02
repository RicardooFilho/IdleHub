// fetch com prazo: o do Node pode ficar uns 5 minutos esperando uma conexão que travou, e o laço da conta
// ficaria parado todo esse tempo. Passar o próprio `signal` desliga o prazo padrão.
export const FETCH_TIMEOUT = 30 * 1000;

export async function fetchWithTimeout(url, options = {}, ms = FETCH_TIMEOUT) {
  if (options.signal) return fetch(url, options);
  try {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(ms) });
  } catch (err) {
    // Estourar o prazo conta como falha de rede (sem internet): quem chama já trata assim, sem mensagem estranha.
    if (err?.name === 'TimeoutError') throw new TypeError('fetch failed', { cause: err });
    throw err;
  }
}
