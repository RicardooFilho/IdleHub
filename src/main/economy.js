// Regras puras das otimizações de desempenho (modo econômico por foto no mosaico e
// pausa de animações CSS fora de foco). Sem Electron, para testar com node:test.
// Baseado nas medições de docs/modo-economico.md.

const ECONOMY_INTERVAL_MS = 15 * 1000; // foto atualizada a cada 15 s
const ECONOMY_THUMB_WIDTH = 320; // largura da miniatura (~15-25 KB em JPEG)
const ECONOMY_JPEG_QUALITY = 75;

// Decide se uma conta precisa de captura de foto agora:
// só contas acordadas, de jogo em modo econômico, escondidas (no mosaico econômico),
// com a janela visível na tela (na bandeja ou minimizada ninguém está vendo).
function shouldCaptureEconomy({ hasView, economyMode, visible, windowShown, trayDetached }) {
  return !!(hasView && economyMode && !visible && windowShown && !trayDetached);
}

// Intervalo entre cada captura na fila, para não fotografar todas no mesmo instante.
function economySnapGap(count, intervalMs = ECONOMY_INTERVAL_MS) {
  const n = Math.max(1, Math.floor(Number(count) || 0));
  return Math.max(100, Math.floor(intervalMs / n));
}

// Pausa animações/transições CSS quando a opção está ligada e a conta não está em foco.
function shouldPauseCss({ pauseCssAnimations, mode }) {
  return !!pauseCssAnimations && mode !== 'focus';
}

module.exports = {
  ECONOMY_INTERVAL_MS,
  ECONOMY_THUMB_WIDTH,
  ECONOMY_JPEG_QUALITY,
  shouldCaptureEconomy,
  economySnapGap,
  shouldPauseCss,
};
