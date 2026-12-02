// Lê o corpo JSON de um pedido da API do painel. Corpo grande demais vira 413 e JSON quebrado vira 400
// (antes os dois caíam no 500 do servidor, como se o painel tivesse travado).
export const MAX_BODY = 1024 * 1024; // 1 MB: os pedidos do painel são bem menores

export class BodyError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function readJsonBody(req, max = MAX_BODY) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new BodyError(413, 'Pedido grande demais');
    chunks.push(Buffer.from(chunk));
  }
  const body = Buffer.concat(chunks).toString('utf8');
  if (!body.trim()) return {};
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    throw new BodyError(400, 'JSON inválido');
  }
  // Os pontos de entrada desestruturam o corpo: só um objeto serve.
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new BodyError(400, 'JSON inválido');
  return data;
}
