# Design do IdleHub

Como a interface do IdleHub (`src/renderer/`) é desenhada. Ela usa a mesma base do Painel (o IdleLive, regras em [idlelive/DESIGN.md](idlelive/DESIGN.md)), para o app inteiro ter uma cara só. Siga estas regras ao criar ou mudar uma tela. As regras gerais estão no [AGENTS.md](AGENTS.md).

## Base

- **Web Awesome 3.14.0**, tema escuro fixo (`<html class="wa-dark">`), fonte **Montserrat** e ícones do **Font Awesome grátis 7.3.0**. Os três vêm junto com o app (não da internet), para a janela funcionar offline. Tamanhos dos componentes: use `size="s"` (o `size="small"` está obsoleto no 3.14).
- Fundo da janela: `--wa-color-surface-lowered`; barra lateral, cards das contas e janelas: `--wa-color-surface-default`; bordas: `--wa-color-surface-border`.
- Texto secundário (dicas, memória, horários) usa `--wa-color-text-quiet`, de preferência pela classe `.meta` (12px).
- Números que mudam (memória, valores dos alertas, contagens) usam `.num` (`tabular-nums`) e `fmt()` (separador de milhar do pt-BR).
- Cantos: 8px nos botões da barra lateral, 10px nos cards das contas e no Painel, 16px na barra lateral. Os componentes do Web Awesome ficam com o padrão deles.
- Títulos: `h1` do cabeçalho em 20px; `h2` dos estados vazios em 15px. Rótulos de grupo (`.form-label`) são 11px, maiúsculos e espaçados (`letter-spacing: .08em`).

## Cores

- O IdleHub é a seção "o resto" do Painel: destaque **laranja** (`--orange`, #fc5e03), que vira a cor "brand" do Web Awesome. Use `--brand`, `--brand-soft`, `--brand-text` em CSS próprio e `variant="brand"` nos componentes.
- **Cor de cada jogo**: vem da configuração do jogo (o jogador escolhe) e só aparece na sigla (`.game-badge`) e no texto do botão do jogo na barra lateral. Nunca use a cor do jogo em botões ou avisos.
- Não escreva cores direto no CSS. Se precisar de uma cor nova que se repete, crie uma variável no `:root`.
- Cores que não mudam:
  - `--live` (verde): conta rodando (bolinha brilhando).
  - `--error-text` / `--error-fill`: erros (conta que travou, aviso de erro).
  - `--wa-color-*` do Web Awesome (`success`, `warning`, `danger`, `neutral`) para estados: conta sem resposta, deslogada ou sem internet é `warning`.
  - `--game-bg`: fundo atrás das contas enquanto elas carregam.

## Espaçamento

Todo espaço (`gap`, `padding`, `margin`) vem da escala do Web Awesome (`--wa-space-3xs` 2px até `--wa-space-3xl` 48px), como no Painel. Use as variáveis, não o número. O espaço dentro de um grupo é menor que o espaço entre grupos.

Fora da escala só: bordas, tamanhos (larguras, alturas, ícones, fontes), a altura do cabeçalho (`--head-h`) e do topo dos cards (`--tile-head-h`), que o cálculo do mosaico usa. Nesses casos, deixe um comentário dizendo de onde vem o número.

## Layout

- **Barra lateral** à esquerda, só com ícones (76px, a mesma largura da sidebar recolhida do Painel), solta da borda como no Painel. Passar o mouse não faz nada: só o último botão da barra (**Expandir**/**Recolher**, `angles-right`/`angles-left`, separado por uma `.rail-sep` como Todas as contas) abre ou fecha (`#rail.expanded`, 248px, `--rail-open-w`), com o nome de cada item, como a sidebar aberta do Painel. Aberta, ela ocupa o lugar no layout e o mosaico fica mais estreito (sem animar a largura, porque as contas são redesenhadas pelo app). O app sempre abre com ela fechada (não fica lembrado). Clique num jogo mostra o mosaico dele (a tela do jogo); a barra não abre sozinha. Com a barra já aberta, o clique também abre a árvore das contas dele, como `.nav-sub` do IdleLive: várias podem ficar abertas, e clicar no jogo de novo fecha só a dele (bolinha de status, nome e a memória da conta, `.rail-acc-mem`, pequena e apagada no fim da linha; o texto do status só quando há problema). O pé da barra (`.rail-foot`, das Extensões ao botão de abrir/fechar) fica preso embaixo (`sticky`): com muitas árvores abertas, só o resto rola. Clicar numa conta foca só ela. O botão direito numa conta da árvore, ou numa aba de conta no topo da conta aberta (`.acc-tab`, menu aberto embaixo da aba), mostra as ações só daquela conta. O mosaico do jogo fica no botão direito (veja abaixo). Cada jogo tem `--wa-space-xs` a mais embaixo, para o selo não encostar no próximo. De cima para baixo: **Painel** (ícone do IdleLive), **Todas as contas**, **PvP do PokeIdle** (`trophy`, só com conta do PokeIdle), um botão por jogo (sigla na cor do jogo, com o selo `rodando/total`), **+** (adicionar jogo); no pé, **Extensões** (peça de quebra-cabeça), **Desempenho** (velocímetro), **Atividade** (sino) e **Configurações** (engrenagem). O item aberto fica com `--brand-soft` e a faixa laranja à esquerda. Os jogos mudam de ordem arrastando o botão deles (`draggable`): o arrastado fica com 40% de opacidade e uma linha de 2px em `--brand` mostra onde ele cai (`.drop-before`/`.drop-after`); a ordem é a do `config.json` e vale também para Todas as contas.
- **Cabeçalho** (64px): título (`h1`), números de resumo e ações à direita. Na conta aberta, com mais de uma conta no jogo, o título vira a sigla do jogo seguida das **abas das contas** (`.acc-tabs`, `.acc-tab`): bolinha de status e nome, 14px; a aberta com `--brand-soft` e texto normal em negrito (como o item aberto da barra), as outras apagadas, com hover `--wa-color-neutral-fill-quiet`. Clique troca de conta (`focusAccount`). Muitas contas rolam de lado. Os números são só texto (`metric()`, `.metric`): rótulo de 11px em maiúsculas e apagado, como os títulos de seção da sidebar do Painel, e o valor em 13px, sem selo, borda nem cantos redondos. Nas telas dos jogos: **RAM** (contas mostradas), **App** e **CPU**. No Painel, o título é **IdleLive** com a bolinha de status ao lado (o texto do status só no `title`, sem ações à direita), e os números são **Contas** rodando e **App**. Rodando, dormindo e problemas não vão no cabeçalho: já aparecem em cada conta e na barra lateral.
- **Conteúdo**: o mosaico de contas, ou o Painel ocupando tudo.
- **Mosaico**: grade calculada em `bestCols()` para cada conta ficar o maior possível em 16:9. Cada conta é um card com topo de 36px (bolinha de status, sigla do jogo, nome, valores dos alertas, memória e botões). O status em texto e a CPU não aparecem no card: ficam no `title` da bolinha e da memória, para sobrar lugar para os botões no mosaico cheio e o jogo embaixo, reduzido a partir de `tileBaseWidth`. Duplo clique no topo expande a conta. Com o **Modo econômico no mosaico** ligado no jogo, o corpo do card (`.eco-body`) mostra a última foto da conta (`.eco-img`) com o selo discreto `.eco-pill` no canto inferior esquerdo; clicar no corpo abre a conta ao vivo.
- **Contas e Painel ficam por cima da página** (são desenhados pelo app, não pelo HTML). Por isso:
  - nada pode ficar por cima de `[data-live]` ou `[data-panel]`: nem menus suspensos (`wa-dropdown`), nem dicas, nem avisos. Use botões diretos;
  - exceção: o **menu do botão direito na barra** (`#rail-ctx`). No jogo: **Ver todas no mosaico** (a tela do jogo) e, separados por uma linha, Acordar todas, Dormir todas, Recarregar todas, Otimizar todas e **Desligar jogo** (com o jogo desligado, só **Ligar jogo** no lugar dessas ações) e, depois de outra linha, **Mover para cima**/**Mover para baixo** (só os que fazem sentido) e Editar jogo. Numa conta da árvore: **Abrir só esta conta**, Início, Recarregar, Otimizar (liberar memória), Limpar cache do site, Inspecionar e Dormir (ou só **Acordar**, se ela dorme, ou **Ligar** o jogo, se ele está desligado). Essas ações ficam só nele: o cabeçalho da tela do jogo só tem título e resumo, e o da conta aberta não tem botões (sem **Voltar**: a barra leva a qualquer tela, e **Esc** volta); o de **Todas as contas** mantém os botões, que valem para todos os jogos. Abre ao lado do botão do jogo, no visual do menu dos jogos do Painel recolhido (`--wa-color-surface-raised`, cantos de 12px, título pequeno em maiúsculas). `sendLayout` tira da tela as contas que ele cobre;
  - toda janela esconde as contas enquanto está aberta (`S.modal`/`S.asking`). Exceção: **Escolher na tela** (`S.picking`), em que a janela do jogo se esconde mas a conta escolhida aparece sozinha, em tamanho cheio (visão `focus`), para a pessoa clicar nela;
  - a resposta rápida (`toast`) aparece no topo, sobre o cabeçalho.

## Componentes

### Botões (`wa-button`)

| Uso | Como |
|---|---|
| Ação principal da janela ou do estado vazio | `variant="brand"` |
| Ações do cabeçalho (Acordar todas, Recarregar, Otimizar…) e secundárias (Adicionar conta) | `variant="brand" appearance="outlined"` |
| Ação discreta (Voltar, Cancelar, Abrir no navegador) | `appearance="plain"` |
| Botão só com ícone (topo das contas, remover) | `iconBtn()`: `appearance="plain"` + `<wa-icon label>` + `title` |

- Botões do cabeçalho e das contas são `size="s"`. Tamanho normal só nas janelas.
- Ícone de apoio: `slot="start"` para a ação, `slot="end"` para link externo (`arrow-up-right-from-square`).
- Enquanto o app trabalha, use `loading` no botão.
- Não há botão vermelho. Ações destrutivas (excluir jogo, remover conta) pedem confirmação com `ask({ danger: true })`.
- Botões levam `data-action="…"` e são tratados por um único ouvinte de cliques. Não use `onclick` no HTML.

### Avisos

| O quê | Como |
|---|---|
| Dica ou informação numa janela | `<wa-callout variant="neutral" size="s">` com `<wa-icon slot="icon" name="circle-info">` |
| Resposta rápida de uma ação (salvo, erro) | `toast(msg)` (erro) ou `toast(msg, 'info')` |
| O que aconteceu com as contas (recargas, logouts, alertas) | Lista de **Atividade** (sino), alimentada pelo `log()` do `AccountManager`, e notificação do Windows. Não crie outra lista. A mesma linha repetida em 10 minutos ganha o selo `.log-count` (×N) em vez de outra linha. |
| Recado para todo mundo (canal de avisos) | Faixa `#notice-bar` entre o cabeçalho e as contas, no fluxo da página (empurra o mosaico, nunca fica por cima): um `wa-callout size="s"` por aviso, com ícone por tipo, título em negrito, texto e os botões **Saber mais** (`outlined brand`) e **Entendi** (`plain`). |

- **Notificações do Windows** passam por `notify(…, { kind })`: o `kind` é um tipo de `CATEGORIES` (`src/main/alerts.js`) e decide o som. Tipo novo de aviso: acrescente lá, com o som desligado por padrão se não pedir a pessoa.
- **Sons**: gerados com Web Audio (sino, bip, alarme, suave), curtos (menos de 1 s). Na tela, cada tipo é uma linha `.sound-row`: interruptor, nome, tom, volume, ▶ para ouvir e botão de arquivo próprio.

### Aviso do jogo

- Jogo com limite de contas ou aviso de punição (vindos do catálogo) mostra uma faixa `#game-note` entre o cabeçalho e as contas: ícone `triangle-exclamation`, texto de 12px, fundo `surface-lowered`; em `warning` quando a pessoa já passou do limite. Na janela do jogo, o mesmo aviso vira `wa-callout variant="warning"` em Contas. Passar do limite pede confirmação com `ask()` ("Adicionar mesmo assim"), nunca bloqueia.

### Selos

- `wa-badge pill`: não use para os números do cabeçalho (são texto, veja Layout); `warning` para problema ou alerta disparado; `danger` para contagem de problemas na barra lateral; `success` para o Painel rodando.

### Janelas

- Uma janela só (`#dialog`, `wa-dialog`, `light-dismiss`, largura `min(960px, 94vw)`), com o conteúdo trocado pelo `renderModalBody()`. Botões no `slot="footer"`; Cancelar e Fechar usam `data-dialog="close"`.
- Exceção: as **boas-vindas** não fecham clicando fora nem com Esc (sem jogo nenhum o app fica vazio).
- Confirmação: sempre `ask({ title, text, ok, danger })`, nunca `confirm()` ou `alert()`. O título é uma pergunta curta ("Remover Conta 2?"), o texto diz o que acontece e se dá para voltar atrás, e o botão repete o verbo ("Remover", não "OK").
- **Enquanto você estava fora** (`awayHtml()`): janela normal (`S.modal`, esconde as contas) aberta sozinha quando a pessoa volta. Se outra janela estiver aberta, espera ela fechar (`S.awayPending`). Frase com o tempo fora, quadradinhos de números (`.away-stat`: quedas resolvidas, alertas, tempo rodando, internet) e listas `.away-list` do que aconteceu e do que precisa de atenção. Tudo vem pronto do `summarize()` de `src/main/events.js`; o botão **Ver atividade** abre a lista.
- **Resumo do dia**: o mesmo cartão do "Enquanto você estava fora" (`awayHtml()`), com `kind: 'daily'` no resumo: título **Resumo do dia** e frase "Resumo das últimas …". Abre sozinho no horário marcado (ou ao clicar na notificação do Windows). Nas Configurações, o bloco **Resumo do dia** tem o interruptor, o horário (`wa-input type="time"`) e os botões **Ver resumo agora** (abre o cartão e volta para as Configurações ao fechar, com o que já foi digitado) e **Enviar resumo agora**. O texto para Discord/Telegram sai de `formatDaily()` em `src/main/daily.js`.
- **Escolher na tela** (`startPick()`, botão com `crosshairs` no fim da linha de cada alerta): a janela de Editar jogo some (o rascunho fica guardado em `S.modal`), a conta aparece em tamanho cheio e o cabeçalho vira o aviso (`.pick-hint`: "Clique no número ou texto que você quer vigiar. Esc cancela.") com só o botão **Cancelar**; a barra lateral fica apagada e sem clique (`body.picking`). Dentro da conta, a página ganha uma camada transparente e um contorno laranja no item sob o cursor (`runPicker()` em `src/main/selector.js`): o clique nunca chega no jogo. Ao terminar, a janela volta com o seletor preenchido e uma `wa-callout` `.pick-note` embaixo da linha com o que foi lido (`success`; `warning` se o seletor depende da posição na página e pode quebrar).
- Formulários: `wa-input` com `label` e `hint`, `wa-select`, `wa-switch` (ligar/desligar) e `wa-checkbox` (escolher itens). Grupos com `.form-block` e rótulo `.form-label`. A descrição de um campo (`hint`) não aparece embaixo dele: `hintsToTips()` a troca por um ícone `circle-info` (`.info-tip`) ao lado do nome, com o texto num `wa-tooltip` no hover (como os ícones de ajuda do Painel). Texto de **status** (ex.: "Configurado.") fica visível: marque o campo com `data-hint-keep`. Em janelas com muitas seções (Configurações), `.form.sections` põe uma linha fina (`--wa-color-surface-border`) entre um grupo e o próximo, e o título de cada grupo fica com 13px, negrito e `--brand-text`.

### Extensões do Chrome

- Três conteúdos da mesma janela (`#dialog`, `S.modal`, que esconde as contas): **Extensões** (`extensionsHtml()`), **Instalar extensão** (`extAddHtml()`) e **Revisar extensão** (`extRiskHtml()`). Sair de um para o outro troca o conteúdo sem fechar a janela. Fechar a revisão de qualquer jeito descarta a análise (nada fica instalado).
- Rodapé da janela **Extensões e scripts** (as duas abas): **Fechar** `variant="neutral" appearance="outlined"` (com borda, do mesmo tamanho) ao lado de **Instalar extensão** / **Instalar script** (`brand` cheio), os dois à direita. Em toda janela (`#dialog`), o rodapé tem uma linha fina em cima e espaço antes dos botões (`::part(footer)`), para eles não colarem no conteúdo que rola.
- A lista tem um card por extensão (`.ext-card`): nome, versão, selo de compatibilidade (`success` Testada, `neutral` Deve funcionar, `warning` Funciona em parte, `danger` Não compatível), selo de risco (`success`, `warning`), a versão travada (primeiros 8 caracteres do hash), o bloco **Contas onde ela roda** (`accountsBlock()`): rótulo, resumo "ligada em N de M contas" e o botão `plain` **Mostrar contas** / **Esconder contas** (`chevron-down` / `chevron-up`; começa fechado, `S.extOpen` lembra o que foi aberto enquanto o app está aberto). Aberto, mostra um `wa-checkbox` **por conta**, com cada jogo numa caixa com borda (`.ext-game`) e a sigla na cor do jogo e os botões **Procurar atualização** (`brand` com contorno), **Voltar para a versão…** e **Remover** (`plain`; remover pede `ask({ danger: true })`). Marcar ou desmarcar vale na hora, a conta recarrega e o resumo acompanha.
- Não há aviso de banimento nem caixa de "entendi o risco" (nem na lista nem na revisão). A revisão mostra, nesta ordem: o que ela pode fazer (permissões, com selo baixo/médio/alto), sites e rede, sinais de automação e as contas para ligar (`wa-checkbox`, nenhuma marcada). As contas ficam por jogo (`accountPicker()`): cada jogo numa caixa com borda, sigla de largura fixa e nome do jogo (13px, peso 600) da mesma altura da sigla, contas começando na borda da sigla, em colunas iguais (`.ext-accounts`, grid) alinhadas de um jogo para o outro. Na atualização entra o bloco **O que mudou** antes das permissões, com callout `warning` quando a versão nova ganha acesso. Extensão que o IdleHub recusa mostra só um callout `danger` com os motivos e o botão **Voltar**.
- Tudo é calculado no processo principal (`src/main/extrisk.js`); a interface só desenha.
- **Scripts de usuário** usam a mesma janela, em outra aba. Duas abas no topo da janela **Extensões e scripts** (`extTabs()`: `wa-button-group` com `wa-button size="s"`, o da aba aberta `variant="brand"` cheio e o outro `neutral` com contorno, `S.extTab`). A aba **Scripts de usuário** (`scriptsHtml()`) repete o card da extensão (`.ext-card`): nome, versão, selo do mundo em que roda (`neutral` Mundo à parte, `warning` Mundo da página), selo de risco, versão travada, **Roda …** (`@run-at` em palavras), o mesmo bloco de contas ("ligado em N de M contas") e **Procurar atualização** (só se o script veio de um link), **Atualizar colando o código** (`wa-textarea`), **Voltar para a versão…** e **Remover**. **Instalar script** abre `usAddHtml()`: `wa-input` do link e `wa-textarea` do código, cada um com **Ver o que ele faz**. A revisão é a mesma `extRiskHtml()` (o `summary.kind === 'script'` troca "ela" por "ele" e mostra `@connect` como endereço "fora do jogo"); na atualização o bloco **O que mudou** mostra as linhas novas e removidas do código em vez da lista de arquivos. Ícones: `code` (aba de scripts), `paste` (atualizar colando).

### Botões do cabeçalho

- **Ações do cabeçalho da tela** (Acordar/Dormir/Recarregar/Otimizar todas): `.head-btn.top-btn`, o mesmo botão discreto, com 34px e texto de 14px como as abas do topo (`.acc-tab`). Não use `wa-button` com contorno laranja ali: quatro botões laranja competiam com as contas.
- **Botões do topo da conta expandida** (`headBtn()`, `.head-btn`): sem borda nem fundo, 26px de altura (cabem no cabeçalho do card), texto de 12px apagado e ícone laranja; só acendem no hover (`--wa-color-neutral-fill-quiet`). Nome longo corta com reticências (máx. 220px; o nome inteiro vai no `title`). Não use `wa-button` com borda ali: competia com o jogo e passava da altura do cabeçalho.
- **Popup ou painel de extensão** (`puzzle-piece` + nome da extensão): um `.head-btn` por extensão com popup, painel lateral ou janela própria ligada na conta, no topo do card da conta **expandida** (`.tile-actions.spaced`). Ali eles seguem o visual das abas da conta: ocupam a altura toda do cabeçalho, encostados na borda direita, separados por uma linha fina (inclusive do uso de memória), ícone e nome a 4px, e acendem inteiros no hover. Abre a tela da extensão numa janela própria do sistema (não é desenhada por cima das contas); erro sai em `toast`.

### PvP do PokeIdle

- Tela própria (`S.view.kind === 'pvp'`), aberta pelo troféu da barra ou pelo botão `trophy` do topo de cada conta do PokeIdle. Não mostra contas (`scope()` vazio), então pode rolar e ter tabelas largas.
- Cabeçalho: título **PvP do PokeIdle**, as abas das contas do PokeIdle (`.acc-tab`, como a conta aberta) quando há mais de uma, e o botão **Atualizar** (`rotate-right`, `.top-btn`). Os números do elo não ficam no cabeçalho: ficam no topo do conteúdo.
- Topo do conteúdo (`.pvp-hero`, card): o elo grande (`trophy` em `--brand`, 22px), quadradinhos `.pvp-stat` (Pontos, Posição, Vitórias com V · D, números de 20px, fundo `surface-lowered`) e, à direita, o `wa-select` **Pokémon para as sugestões** (mochila toda, só a Coleção ou cada pasta, com a contagem) e **Tabela de tipos** (`table-cells`, `brand` com contorno).
- Conteúdo em cards (`.pvp-card`, fundo `surface-default`, borda, 10px): título de 13px em `--brand-text` e o botão (i) (`.pvp-info-btn`, `circle-info`, 22px, sem borda; aceso com `neutral-fill-quiet`) que abre a explicação do card num `wa-callout neutral` com lista. Tabelas em grade (`.pvp-row`, linha fina embaixo, cabeçalho `.pvp-head` de 11px em maiúsculas). Listas numeradas (`.pvp-list`) para as sugestões, com os motivos em `.meta`, cada parte começando com maiúscula e separada por ` · `. Os cards de sugestão ficam lado a lado (`.pvp-cols`, quebram abaixo de 420px).
- Tipos dos pokémon: etiqueta neutra (`.pvp-type`, 10px, maiúsculas, `neutral-fill-quiet`), com o nome em português (`TYPE_PT`). Sem cor por tipo. Shiny: `star` pequena em `--brand`.
- Etiquetas de estado (`pvpTag()`, `.pvp-tag`): ícone + texto de 11px, sem fundo nem pílula. **Elo fraco** (`warn`, `triangle-exclamation`; a linha ganha `warning-fill-quiet` e uma faixa de 2px à esquerda), **Tem a pedra** (`ok`, `check`), **Sem a pedra** (`muted`, `gem`), **No time** (`brand`, `users`), **Candidato** (`muted`, `user-plus`). Não use `wa-badge` pill ali.
- Ranking dos tops: coluna `#` e **Você possui** com `check` em `success` (ou —).
- **Tabela de tipos** (janela `pvp-types`): botões `.pvp-tchip` com o time e os 18 tipos (o escolhido com `--brand-soft` e borda `--brand`); dois blocos lado a lado (**defendendo** e **atacando**) com grupos `.pvp-tgroup` de borda à esquerda verde (bom para o escolhido) ou vermelha (ruim); e a tabela completa (`.pvp-grid`, linha ataca, coluna defende): 2 em `success`, ½ em `danger`, 0 em `neutral` cheio, normal vazio; linha e colunas do escolhido com contorno `--brand`.
- Sem nick (conta ainda não carregou): estado com `wa-input` **Nick** e **Ver análise**; o nick digitado e a pasta escolhida ficam no `localStorage` da interface, por conta. Erro do tracker: estado vazio com o texto do erro e **Tentar de novo**.

### Atalhos de teclado

- Valem só com a janela do IdleHub em foco (nada global) e são tratados no processo principal (`src/main/shortcuts.js`), porque o foco dentro de uma conta ou do Painel não chega na página da interface. A interface só reage ao que chega por `window.idle.onShortcut`.
- Não há lista dos atalhos na interface (saiu das Configurações). Atalho novo entra em `matchShortcut()` e no teste dele.
- Com janela ou confirmação aberta (`S.modal`/`S.asking`), os atalhos são ignorados.

### Abas da conta (subpáginas)

- Conta com subpáginas ganha uma faixa de 28px entre o topo e o jogo (`.sub-tabs`): a aba **Jogo** (`gamepad`) e uma aba por subpágina (`.sub-tab`, texto de 12px, sem botões do Web Awesome para caber no mosaico), cada uma com o ícone escolhido. As abas dividem a faixa inteira em partes iguais, de ponta a ponta e na altura toda, separadas por uma linha fina; ícone e nome ficam centralizados, a 4px um do outro. As de trás ficam apagadas e acendem no hover; a da frente fica com `--brand-soft`, texto normal, ícone `--brand-text` e uma linha `--brand` de 2px embaixo, ligando a aba ao jogo. A aba de uma subpágina já carregada fica com o ícone aceso e ganha um **×** (`xmark`, `.sub-close`), um quadradinho de 16px que acende no hover e fecha a página; ele só aparece na aba da frente ou com o mouse em cima (nas outras fica transparente, sem mudar a largura da aba).
- **Voto liberado** (`votetimer.js`): quando o tempo que a página de votação mostrou acaba, a aba ganha `.due`: fundo `warning` e linha `warning` embaixo, texto e ícone `--wa-color-warning-on-quiet`, uma bolinha `warning` parada depois do nome e um brilho `warning` que passa pela aba da esquerda para a direita (3,2 s, descansando no fim; desligado com `prefers-reduced-motion`). Nada de piscar a aba toda. Fica assim até a página mostrar o tempo de novo (a pessoa votou). O `title` da aba diz "Já dá para votar de novo" ou "Próximo voto: hoje às 14:30 (falta 3h 10m)". Enquanto não libera, a aba mostra o dia e a hora do próximo voto depois do nome (`.sub-left`: selo de 10px, "21/12 10:00"), apagado e laranja na aba da frente; quanto falta vai na dica ("Próximo voto: amanhã às 10:00 (falta 22h)"). A aba confere a cada 30 s se a hora já chegou.
- A subpágina é desenhada no mesmo espaço `[data-live]` do jogo, por cima dele; o jogo segue rodando por baixo. No mosaico, clicar na subpágina abre a conta nessa aba (`mosaicClick` em `src/main/subpages.js`), e o clique não chega ao site. Ela se esconde com janelas e confirmações abertas, como as contas.
- Na janela do jogo, o botão **Subpáginas** (`globe`) de cada conta abre a lista (`.sub-edit`): ícone da aba (`wa-select` com o ícone de cada opção, `SUB_ICONS`; a mesma lista de `SUBPAGE_ICONS` em `src/main/subpages.js`, que descarta qualquer outro), nome da aba, link e remover (`trash`), mais **Adicionar subpágina** e **Copiar para as outras contas** (`clone`).

### Layouts do mosaico

- Grupo `.layout-switch` no fim das ações do cabeçalho (**Todas as contas** e tela do jogo, só com 2 contas ou mais): um `.head-btn.top-btn` de 34px por layout, só com ícone (`title` e `label` dizem o nome), e o escolhido com `--brand-soft`. Ícones: `wand-magic-sparkles` (Automático), `table-cells-large` (Grade), `grip-lines-vertical` (Colunas), `grip-lines` (Linhas), `table-columns` (Destaque ao lado), `window-maximize` (Destaque em cima). São botões diretos, nunca menu suspenso (ficaria por cima das contas).
- Nos layouts de destaque, a conta grande tem borda `--brand` (`.tile.featured`) e as outras ganham a estrela (`star`, **Destacar esta conta**) no topo do card.
- A escolha vale por tela e fica no `localStorage` da interface (`idlehub.layouts`).

### Conta em outra janela

- Botão `up-right-from-square` (**Abrir em outra janela**) no topo do card ao vivo e no botão direito da conta na barra. No lugar do card fica o estado vazio `up-right-from-square` **Em outra janela**, com **Trazer de volta** (`arrow-right-to-bracket`).
- A janela da conta é do sistema (`BaseWindow`), com o nome da conta no título e o jogo ocupando tudo (zoom 1, sem limite de FPS, como a conta expandida).

### Mini-HUD

- Janela de 280px, sem moldura, sempre por cima e fora da barra de tarefas (`src/renderer/hud.html`, `hud.css`): topo de 30px (arrasta a janela) com **IdleHub**, o resumo ("Tudo certo" ou "N com problema", em `danger`) e o X; uma linha de 26px por conta (bolinha, sigla na cor do jogo, nome, `check-to-slot` com voto liberado e `bell` com o número de alertas disparados, em `--brand`); embaixo, os pontos do PokeIdle (título pequeno em maiúsculas, plataforma, login, saldo em negrito e o ganho em `success`).
- Bolinhas: `success` conectada, `warning` carregando ou sem dados, `danger` caiu ou precisa de você, contorno vazio dormindo. Texto de 12px. A altura acompanha o conteúdo.

### Estados

- Jogo desligado (`.rail-btn.off`): na barra, ícone apagado e sem cor, nome riscado e selo `off`; ele sai do mosaico de **Todas as contas**, e a tela dele e os cards das contas mostram o aviso com **Ligar jogo**.
- Lista vazia, conta dormindo, jogo sem link e Painel abrindo: `<div class="empty">` com ícone, `h2`, uma frase que diz o que fazer e o botão da ação.
- Conta: `.dot.ok` (verde brilhando), `.loading` (laranja piscando), `.unresponsive`/`.no-internet`/`.server-down`/`.challenge`/`.attention`/`.logged-out`/`.session-taken`/`.reconnecting`/`.no-data`/`.conn-dropped` (amarelo), `.crashed` (vermelho), `.sleeping`/`.no-url` (cinza). Status em texto ao lado. Rodando bem, o texto é a conexão com o servidor do jogo (regra em `src/main/connection.js`): "Conectada" (bolinha verde), "Sem dados há N min" e "Conexão caiu" (amarelo); sem sinal de conexão ainda (jogo recém-aberto ou sem conexão contínua), fica vazio.
- Conta com alerta disparado: borda `warning` no card (`.alerting`).
- Conta **pesada** (muita CPU ou memória, regra em `src/main/metrics.js`): a memória no topo do card ganha fundo amarelo (`.tile-mem.heavy`, tokens `warning`); a borda continua sendo só dos alertas. Na janela Desempenho a linha ganha o mesmo tom e o selo `warning` "Pesada".

### Gráficos

- Gráficos são SVG inline feitos à mão (sem biblioteca): `lineChart()` em `app.js`. Linha `--brand` de 2px com `vector-effect: non-scaling-stroke`, área `--brand-soft`, grade `--wa-color-surface-border` e fundo `--wa-color-surface-lowered`. Os números dos eixos ficam em HTML (`.meta num`), porque o SVG se estica. O teto do eixo é redondo (1, 2 ou 5 × 10ⁿ) para não pular a cada ponto.
- O histórico não vai no `state` de cada 3 s: a janela Desempenho pede `metrics:history` ao abrir e a cada 5 s enquanto estiver aberta.

## Ícones

Font Awesome grátis (`<wa-icon name="…">`), sempre com o mesmo significado. Os do Painel (tabela no [idlelive/DESIGN.md](idlelive/DESIGN.md)) valem aqui também. Os do IdleHub:

| Ícone | Significa |
|---|---|
| `table-cells-large` | todas as contas |
| `plus` | adicionar (jogo, conta, alerta) |
| `expand` | expandir a conta |
| `rotate-right` | recarregar |
| `moon` | dormir (conta parada, sem gastar memória) |
| `sun` | acordar |
| `house` | voltar ao link inicial do jogo |
| `magnifying-glass` | inspecionar a página (achar seletor de alerta); procurar a conversa do bot (Telegram) |
| `crosshairs` | escolher na tela: clicar no valor dentro do jogo para criar o alerta |
| `pen` | editar jogo |
| `trash` | remover |
| `link` | falta o link do jogo |
| `globe` | subpáginas da conta (outros sites do jogo) |
| `xmark` | fechar uma subpágina |
| `clone` | copiar as subpáginas para as outras contas |
| `bell` | atividade (recargas, logouts, alertas) |
| `gear` | configurações |
| `floppy-disk` | salvar ou atualizar o perfil com a arrumação de agora |
| `gauge-high` | desempenho (CPU e memória) |
| `hourglass-half` | tempo que as contas ficaram rodando (resumo de quem estava fora) |
| `wifi` | tempo sem internet (resumo de quem estava fora) |
| `paper-plane` | enviar teste de aviso (Discord, Telegram) |
| `file-import` | importar dados |
| `gamepad` | contas dos jogos |
| `power-off` | Painel parado |
| `puzzle-piece` | extensões do Chrome |
| `clock-rotate-left` | voltar para a versão anterior da extensão ou do script |
| `code` | aba de scripts de usuário |
| `paste` | atualizar o script colando o código |
| `trophy` | PvP do PokeIdle (sugestões para o time) |
| `table-cells` | tabela de tipos (forças e fraquezas) |

- O ícone do Painel na barra lateral é o pixel art do IdleLive (`icon.png`, `image-rendering: pixelated`).
- Ícone sem texto do lado precisa de `label` (leitor de tela) e o botão em volta precisa de `title`.

## Movimento

- Curva padrão: `cubic-bezier(0.22, 1, 0.36, 1)` (`--ease`), entre 120 e 280 ms.
- Toda animação nova precisa de uma regra em `@media (prefers-reduced-motion: reduce)` que a desliga.
- Não anime na carga da janela.

## Textos

- Português do Brasil, frases curtas, sem termos técnicos ("conta dormindo", não "WebContents destruído"; "janela preta", não "terminal").
- Fale com o jogador no imperativo e diga o caminho com setas: "Vá em **Configurações → Importar dados do IdleLive**."
- Botões começam com verbo: Adicionar jogo, Acordar todas, Recarregar, Salvar.
- Nomes de botões e seções citados no texto vão em **negrito**.
- Erro diz o que fazer, não só o que falhou: "Feche a janela preta do IdleLive e tente de novo."
