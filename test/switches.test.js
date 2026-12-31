const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

// As chaves do Chromium e a bandeja ficam no main.js (precisam do Electron), então o teste lê o arquivo.
const src = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const code = src.split(/\r?\n/).filter((l) => !l.trim().startsWith('//')).join('\n');

test('os jogos continuam rodando com a janela escondida, minimizada ou coberta', () => {
  for (const k of ['disable-renderer-backgrounding', 'disable-background-timer-throttling', 'disable-backgrounding-occluded-windows']) {
    assert.ok(code.includes(`appendSwitch('${k}')`), k);
  }
});

test('o app desenha a no máximo ~60 quadros/s, mesmo em monitor de 240 Hz', () => {
  const m = code.match(/appendSwitch\('fake-vsync-rate', '(\d+)'\)/);
  assert.ok(m, 'fake-vsync-rate');
  // Abaixo de ~64 o mosaico não chega aos 30 quadros/s (o Chromium entrega ~6% menos que o pedido).
  assert.ok(Number(m[1]) >= 64 && Number(m[1]) <= 75, m[1]);
});

test('fechar para a bandeja só minimiza com a economia ligada; senão a janela só é escondida', () => {
  const fn = code.match(/function hideToTray\(\) \{[\s\S]*?\n\}/);
  assert.ok(fn, 'hideToTray');
  const body = fn[0];
  // Desligada (padrão): win.hide(), as contas seguem desenhando a 30 quadros/s.
  assert.match(body, /if \(!cfg\.settings\.trayEconomy\) return win\.hide\(\);/);
  // Ligada: minimiza e tira da barra de tarefas (para de desenhar; rAF a ~1 quadro/s).
  assert.ok(body.includes('win.setSkipTaskbar(true)') && body.includes('win.minimize()'));
  // O X e "Começar minimizado" passam por ela.
  assert.match(code, /e\.preventDefault\(\);\s*hideToTray\(\);/);
  assert.match(code, /else if \(cfg\.settings\.trayEconomy\) hideToTray\(\);/);
});

test('ao voltar da bandeja, o botão da barra de tarefas volta junto', () => {
  assert.match(code, /function showWindow\(\) \{[\s\S]*?win\.setSkipTaskbar\(false\)[\s\S]*?\n\}/);
  // Pelo Alt+Tab (a janela minimizada aparece lá) não passa por showWindow.
  assert.match(code, /win\.on\('restore', \(\) => \{\s*win\.setSkipTaskbar\(false\)/);
});

test('o limite da conta expandida é validado ao salvar as configurações', () => {
  assert.ok(code.includes('focusFps: num(s.focusFps, d.focusFps, 0, 240)'));
});
