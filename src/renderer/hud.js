// Mini-HUD: desenha o resumo que o app manda (src/main/minihud.js). Clicar numa conta abre ela no IdleHub.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => (n == null ? '—' : n >= 100000 ? `${Math.round(n / 1000)} mil` : n.toLocaleString('pt-BR'));
const ST = { ok: 'Conectada', warn: 'Carregando ou sem dados', down: 'Caiu ou precisa de você', sleep: 'Dormindo' };

function render(d) {
  const rows = d.rows || [];
  $('#sum').textContent = d.down ? `${d.down} com problema` : rows.length ? 'Tudo certo' : '';
  $('#sum').className = `hud-sum ${d.down ? 'bad' : ''}`;
  $('#rows').innerHTML = rows.length
    ? rows
        .map(
          (r) => `<li><button class="hud-row" data-key="${esc(r.key)}" title="${esc(ST[r.st])}${r.popout ? ' · em outra janela' : ''}. Clique para abrir.">
        <span class="dot ${r.st}"></span>
        <span class="badge" style="background:${esc(r.color)}">${esc(r.short)}</span>
        <span class="name">${esc(r.name)}</span>
        ${r.vote ? '<span class="tag vote" title="Voto liberado"><wa-icon name="check-to-slot"></wa-icon></span>' : ''}
        ${r.alerts ? `<span class="tag alert" title="${r.alerts} alerta(s) disparado(s)"><wa-icon name="bell"></wa-icon>${r.alerts}</span>` : ''}
      </button></li>`,
        )
        .join('')
    : '<li class="empty">Nenhuma conta ainda.</li>';
  const pts = d.points || [];
  const box = $('#points');
  box.hidden = !pts.length;
  box.innerHTML = pts.length
    ? `<div class="hud-label">Pontos do PokeIdle (IdleLive)</div>${pts
        .map(
          (p) => `<div class="pt-row" title="${p.watching ? `Assistindo ${p.watching} live(s)` : 'Sem live agora'}">
          <span class="plat">${esc(p.plat)}</span><span class="name">${esc(p.login)}</span>
          ${p.relink ? '<span class="tag bad">vincular de novo</span>' : `<span class="num">${fmt(p.total)}</span>${p.gained ? `<span class="gain">+${fmt(p.gained)}</span>` : ''}`}
        </div>`,
        )
        .join('')}`
    : '';
  // A janela acompanha a altura do conteúdo.
  requestAnimationFrame(() => window.hud.height(document.body.scrollHeight));
}

window.hud.onData(render);
$('#close').addEventListener('click', () => window.hud.close());
$('#rows').addEventListener('click', (e) => {
  const b = e.target.closest('[data-key]');
  if (b) window.hud.focus(b.dataset.key);
});
