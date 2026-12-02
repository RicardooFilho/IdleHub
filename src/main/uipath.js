const path = require('path');

// Resolve o caminho de um idlehub://app/… para um arquivo dentro das pastas permitidas, ou null.
// No Windows a barra invertida também separa pastas, mas o `path.posix.normalize` não a enxerga:
// "..%5c..%5c" passava no prefixo e saía do app. Por isso recusamos `\`, `:` (letra de drive) e
// `\0`, e ainda conferimos o caminho final contra a pasta do prefixo.
const resolveUiPath = (pathname, root, allowed) => {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null; // %-sequência inválida (ex.: %E0)
  }
  if (decoded.includes('\\') || decoded.includes('\0') || decoded.includes(':')) return null;
  const rel = path.posix.normalize(decoded.replace(/^\/+/, ''));
  if (rel.startsWith('..') || path.posix.isAbsolute(rel)) return null;
  const prefix = allowed.find((p) => rel.startsWith(p));
  if (!prefix) return null;
  const abs = path.resolve(root, rel);
  const base = path.resolve(root, prefix);
  return abs === base || abs.startsWith(base + path.sep) ? abs : null;
};

module.exports = { resolveUiPath };
