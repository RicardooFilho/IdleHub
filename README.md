# IdleHub

Painel para jogos idle de navegador: várias contas por jogo numa janela só,
watchdog que recarrega conta travada, contas "dormindo" para liberar memória e
alertas lendo valores da página. Tudo roda no PC de cada pessoa; não há servidor.

Inclui o **Painel** (o [IdleLive](idlelive/README.md)): contas da Twitch e da Kick
juntando pontos do canal nas lives dos parceiros (Pokeidle, LoLdle, One Piece, CraftIdle, NarutoIdle e DigiIdle) e histórico. As contas dos
jogos continuam rodando enquanto você usa o Painel.

## Rodar no seu PC (desenvolvimento)

```powershell
npm install
npm start
```

Mexendo no código, use `npm run dev` no lugar de `npm start`: mudou algo da tela (`src/renderer/`), a interface se
recarrega sozinha e as contas continuam rodando. Mudou o processo principal ou um preload (`src/main/`, `src/preload/`),
só vale fechando e abrindo o app (ele não avisa). Esse modo nunca liga no app instalado. Rodando da pasta do código, **Abrir com o
Windows** já abre nesse modo, e abrir com `--dev` com o app já aberto liga o modo nele, sem fechar as contas.

Antes de enviar mudanças: `npm run check` (sintaxe), `npm test` (testes do app) e
`npm run test:idlelive` (testes do Painel). O GitHub Actions roda os três a cada push.
Regras do projeto: [AGENTS.md](AGENTS.md) · visual: [DESIGN.md](DESIGN.md) · mudanças: [CHANGELOG.md](CHANGELOG.md).

## Gerar o instalador para os amigos

```powershell
npm run dist
```

Sai em `dist/IdleHub Setup <versão>.exe`. Sem certificado de assinatura, o
Windows mostra "O Windows protegeu o computador" na primeira vez: é só clicar em
**Mais informações → Executar assim mesmo**.

### Publicar uma versão nova (atualização automática)

O app de cada amigo verifica os releases de `RicardooFilho/IdleHub` ao abrir e a
cada 6 horas, baixa a versão nova e instala ao fechar.

1. Aumente `version` no `package.json` (ex.: `0.1.0` → `0.2.0`).
2. Rode, com um token do GitHub:
   ```powershell
   $env:GH_TOKEN = (gh auth token); npm run release
   ```
3. Assine o instalador e suba a assinatura no rascunho:
   ```powershell
   npm run assinar
   ```
4. Publique o rascunho de release que aparece em GitHub → Releases.

**Releases assinadas (Ed25519, `src/main/updatesig.js`).** Com a chave pública em `src/main/update-key.json`, o app
só instala a atualização baixada se o `<instalador>.sig` da release bater com ela (assinatura sobre a versão, o nome
e o SHA-512 do instalador). Sem `.sig`, ou com ele errado, a atualização é recusada e aparece um aviso. Sem chave
pública (`"publicKey": null`), tudo funciona como antes, sem conferir.

- **Gerar a chave (uma vez só):** `npm run gerar-chave`. A chave privada vai para `%USERPROFILE%\.idlehub-assinatura\chave-privada.pem`
  e a pública para `src/main/update-key.json` (faça o commit dela). Guarde cópias da privada numa Nota segura do
  gerenciador de senhas e num pendrive: perdida, os apps instalados não aceitam mais nenhuma versão nova
  (todos teriam de reinstalar). Nunca coloque a privada no repositório.
- `npm run assinar` confere se o instalador em `dist/` bate com o `latest.yml` e se a chave privada é a par da pública,
  e envia o `.sig` com o `gh`.

## Como funciona

| Parte | Onde |
|---|---|
| Janela, bandeja, notificações, IPC | `src/main/main.js` |
| Contas (uma sessão isolada por conta), watchdog, alertas | `src/main/accounts.js` |
| Perfis prontos dos jogos (lê o catálogo) | `src/main/games.js` |
| Catálogo de jogos: lista que vem no app (`catalog/games.json`), é baixada da internet e conferida | `src/main/catalog.js` |
| Avisos fora do PC (Discord e Telegram; cofre de segredos criptografado) | `src/main/remote.js` |
| Configuração local (`%APPDATA%/IdleHub/config.json`) | `src/main/config.js` |
| "Sempre visível" + limitador de FPS injetado no jogo | `src/preload/game.js` |
| Interface (Web Awesome, Font Awesome e Montserrat vêm junto, servidos por `idlehub://`) | `src/renderer/` |
| Testes (`node:test`) | `test/` |
| Inicia, vigia e reinicia o IdleLive; importa dados do IdleLive avulso | `src/main/idlelive.js` |
| Página do IdleLive dentro da janela | `src/main/panel.js` |
| Subpáginas da conta (validação e abas) | `src/main/subpages.js` |
| Voto liberado nas subpáginas de votação (`%APPDATA%/IdleHub/votes.json`) | `src/main/votetimer.js` |
| Atalhos de teclado (lidos também dentro das contas e do Painel) | `src/main/shortcuts.js` |
| `npm run dev`: recarrega a interface quando o código dela muda e o resto só vale reabrindo | `src/main/devreload.js` |
| Histórico de CPU e memória (última hora) e regra de conta "pesada" | `src/main/metrics.js` |
| Registro de eventos das contas (`%APPDATA%/IdleHub/events.jsonl`) e resumo de um período | `src/main/events.js` |
| Conexão de cada conta com o servidor do jogo (conectada, sem dados, caiu) | `src/main/connection.js` |
| Percebe a volta ao PC depois de horas fora ("Enquanto você estava fora") | `src/main/away.js` |
| Resumo do dia: horário marcado, texto para os canais e recuperação se o PC estava dormindo | `src/main/daily.js` |
| Extensões do Chrome por conta: instalar da loja ou de uma pasta, versão travada, ligar por conta | `src/main/extensions.js` |
| Leitor de extensão da loja (`.crx`: assinatura, SHA-256, zip seguro, sem pacote novo) | `src/main/crx.js` |
| Aviso de risco da extensão (permissões, sites, automação) e diferença entre versões | `src/main/extrisk.js` |
| Scripts de usuário (`.user.js`) por conta: instalar por link ou colando, versão travada, ligar por conta, dados e rede dos `GM_*` | `src/main/userscript-store.js` |
| Scripts de usuário: ler o cabeçalho, `@match`/`@include`, risco antes de instalar e as funções `GM_*` que vão para a página | `src/main/userscripts.js` |
| `fetch` dos scripts (confere cada redirecionamento antes de seguir) | `src/main/netfetch.js` |
| O IdleLive em si (servidor Node + painel web) | `idlelive/` (veja `idlelive/AGENTS.md`) |

- **Logins:** cada conta tem sua própria pasta de cookies (`persist:acc-<jogo>-<conta>`).
  O painel não guarda senhas por conta própria: você entra uma vez em cada conta e o login fica salvo na sessão.
- **Watchdog:** a cada N segundos verifica cada conta. Recarrega se parar de responder,
  ficar em branco, cair ou ficar carregando demais (no máximo 1 recarga por minuto
  por conta). Avisa quando a conta sai do login.
- **Conexão:** cada conta rodando mostra **Conectada**, **Sem dados há N min** ou **Conexão caiu**, conforme o jogo continua recebendo dados do servidor
  (`src/main/connection.js`). O IdleHub só anota quando chega dado (WebSocket e pedidos do site do jogo), nunca o conteúdo. Se o WebSocket cair e não voltar
  em 2 minutos, recarrega a conta pelas mesmas regras de segurança do watchdog. **Configurações → Watchdog → Avisar se ficar sem dados por (minutos)** avisa quando o jogo fica parado (0 = desligado).
- **Otimizar:** fecha a conta e abre de novo num processo novo, no mesmo login e na mesma
  página, para liberar mais memória do que recarregar. À mão (**Otimizar** na conta, **Otimizar todas**
  no jogo) ou sozinho: quando a conta passa do limite de memória e/ou a cada N horas
  (**Configurações → Watchdog**), uma conta por vez.
- **Alertas:** "Texto" (palavra aparece na página) ou "Número" (seletor CSS e/ou regex + condição).
  Clique no alvo (**Escolher na tela**) no fim da linha do alerta e depois no valor dentro do jogo: o IdleHub preenche o seletor sozinho
  e mostra o que leu (precisa de uma conta acordada e do jogo já salvo). Também dá para usar **🔍 Inspecionar** numa conta expandida para achar o seletor à mão.
- **Desligar jogo:** botão direito no jogo, na barra lateral → **Desligar jogo**. Todas as contas dele param (não gastam memória, o login continua salvo), o jogo sai do mosaico de **Todas as contas** e fica apagado na barra. **Acordar todas** (no mosaico ou na bandeja) não liga jogo desligado. Para voltar, **Ligar jogo** no mesmo menu: cada conta volta como estava (as que dormiam continuam dormindo). Fica salvo no `config.json` (`off` no jogo).
- **Ordem dos jogos:** arraste o botão de um jogo na barra lateral para cima ou para baixo (ou use **Mover para cima** / **Mover para baixo** no botão direito dele). A ordem fica salva.
- **Subpáginas:** outros sites do jogo (votação, wiki, loja) abertos no **mesmo login** da conta, como abas acima do jogo. Em **Editar jogo** (botão direito no jogo, na barra lateral), clique em **Subpáginas** na conta, dê um nome e um link `https` (até 6 por conta). Cada uma só carrega quando você clica nela, o **×** da aba fecha e devolve a memória, e o jogo continua rodando por baixo. Dormir ou otimizar a conta fecha as subpáginas. Você pode escolher um ícone para cada aba.
- **Voto liberado:** se uma subpágina mostra quanto falta para votar de novo (ex.: "O próximo voto libera em 12 h 26 min"), o IdleHub guarda a hora e mostra na aba o dia e a hora do próximo voto (ex.: "21/12 10:00"; quanto falta aparece parando o mouse na aba). Quando chega, a aba fica amarela com um brilho passando da esquerda para a direita, até você votar, e sai um aviso (Windows e Atividade). No TopIdle, que só mostra horas cheias ("Volte em 13h"), a hora exata vem da resposta que o próprio site carrega (`/api/games`), sem pedido a mais. O tempo é lido sempre que a subpágina está aberta; com ela fechada, vale a última leitura. Fica em `%APPDATA%/IdleHub/votes.json`.
- **Atalhos:** com a janela em foco, **Ctrl+1…9** abre a conta 1 a 9, **Ctrl+Tab** / **Ctrl+Shift+Tab** passam para a próxima/anterior, **F5** recarrega a conta aberta e **Ctrl+M** silencia tudo.
  A lista também está em Configurações.
- **Desempenho:** o botão do velocímetro na barra lateral mostra CPU e memória do app, de cada jogo e de cada conta, com gráfico da última hora (guardado só na memória, não vai para o disco). Conta pesada (perto do limite de memória ou usando quase um núcleo inteiro da CPU por 1 minuto) fica em amarelo.
- **Enquanto você estava fora:** se você ficar parado (ou o PC dormir) por 2 horas ou mais, ao voltar o IdleHub mostra um cartão com
  as quedas (e quantas foram resolvidas), os alertas que dispararam, quanto tempo as contas rodaram, a internet que caiu e as contas que
  precisam de atenção agora. O tempo é ajustável em Configurações (0 desliga). Os pontos do IdleLive ainda não entram no resumo.
- **Registro de eventos:** o IdleHub anota o que acontece com cada conta (quedas, recargas, alertas, logout, internet) em
  `%APPDATA%/IdleHub/events.jsonl`, por 7 dias, só neste PC. Guarda o tipo, a hora, a conta e um detalhe curto; nunca links nem
  texto das páginas. Apagar o arquivo só zera os resumos.
- **Memória:** contas escondidas rodam com FPS limitado (só a animação; os temporizadores do
  jogo seguem em 100%); contas dormindo não gastam nada.

## Catálogo de jogos

Os jogos prontos (PokeIdle, LoLdle, One Piece Idle e os que vierem) ficam em `catalog/games.json`. O IdleHub:

- baixa esse arquivo de `https://raw.githubusercontent.com/RicardooFilho/IdleHub/main/catalog/games.json` ao abrir e a cada 6 horas, e guarda uma cópia em `%APPDATA%/IdleHub/catalog.json` (o IdleHub usa a maior `version` válida entre a baixada, a cópia e a que vem no app; sem internet, a cópia ou a do app);
- só usa o que passa na conferência: link `https`, cor `#rrggbb`, textos curtos, no máximo 12 contas, sem seletor nem regex nos alertas. O que for inválido é ignorado e nada do catálogo é executado;
- atualiza os jogos que você já criou, mas só nos campos que você não mudou (nome, sigla, cor, link e os textos de logout, de conta aberta em outro lugar e de reconectando). Contas e alertas ficam como estão.

**Para adicionar um jogo** (sem lançar versão): inclua um item em `games` no `catalog/games.json`, suba a `version` e faça o merge na `main`. Todo mundo recebe em até 6 horas.

```jsonc
{
  "id": "meujogo",                 // letras minúsculas, números e "-"; não muda depois
  "name": "Meu Jogo", "short": "MJ", "color": "#3e7bfa",
  "url": "https://meujogo.com/entrar",
  "suggestedAccounts": 2,
  "maxAccounts": 4,                // opcional: limite recomendado (1 a 12)
  "banWarning": "Mais de 4 contas bane todas.",   // opcional: aviso mostrado na tela do jogo e ao passar do limite
  "loggedOut": { "urlIncludes": ["login"], "textIncludes": [] },
  "sessionTaken": { "textIncludes": ["aberta em outra aba"] },
  "reconnecting": { "textIncludes": ["reconectando"] }
}
```

Ao passar de `maxAccounts`, o IdleHub avisa com o `banWarning` e pede confirmação; não bloqueia. Os testes (`test/catalog.test.js`) mostram o que é aceito.

## Extensões do Chrome

- **Extensões** (peça de quebra-cabeça na barra lateral) → **Instalar extensão**: cole o link da Chrome Web Store (ou o ID de 32 letras) ou escolha uma pasta
  de extensão descompactada. Antes de instalar, uma tela mostra as permissões, os sites que a extensão alcança e os sinais de automação.
  A extensão nasce **desligada**: você escolhe em quais contas ela roda (**Mostrar contas** e uma caixa de marcar por conta;
  a conta recarrega ao ligar ou desligar).
- Só entram extensões **Manifest V3** que agem **só nos sites dos seus jogos** (adicione o jogo antes). Ficam de fora as que querem
  qualquer site, os cookies, os pedidos de rede (`webRequest`), `debugger` ou programas do PC (`nativeMessaging`).
  Exceção: algumas APIs conhecidas (lista `KNOWN_APIS` em `src/main/extrisk.js`, hoje só a API de PvP da guilda BRUTALITY) são aceitas
  em `host_permissions`, só pelo endereço exato e por `https`, com aviso na tela de risco. Nos content scripts, nunca.
- **Popup, painel lateral e janela:** extensão com popup, painel lateral ou janela própria (a página que ela abre ao clicar no ícone,
  como o cockpit da Rotom Sniper) ganha um botão com o nome dela no topo da conta **expandida**.
  Ele abre a tela da extensão numa janela própria, ligada àquela conta (a extensão vê a conta como a aba ativa). Páginas que ela
  abre ganham outra janela. Fecham sozinhas quando a conta dorme.
- **Não há ícone, notificações nem janela de opções** de extensão (o Electron não tem essa interface). Extensões que dependem de
  `contextMenus`, `downloads`, `webNavigation` ou atalhos de extensão aparecem como "Não compatível"; as que usam `notifications`,
  como "Funciona em parte".
  A **/hunt for PokeIdle** é a que já foi testada (veja [docs/extensoes.md](docs/extensoes.md)).
- **Versão travada:** nada se atualiza sozinho. **Procurar atualização** mostra o que mudou e só troca com o seu "sim"; a versão anterior
  fica guardada (**Voltar para a versão…**). Os arquivos são conferidos pelo SHA-256 a cada vez que a conta abre.
- Os arquivos ficam em `%APPDATA%/IdleHub/extensions/<id>/<versão>`; quais contas usam cada extensão fica no `config.json` (`extensions`).
  Nada disso entra no git. Os dados de cada extensão (`chrome.storage`) ficam na sessão de cada conta.
- Cada conta com extensão ganha um processo a mais de extensão (memória). Veja em **Desempenho** antes de ligar em todas as contas.

## Scripts de usuário (.user.js)

- **Extensões** (peça de quebra-cabeça na barra lateral) → aba **Scripts de usuário** → **Instalar script**: cole o link de uma página do
  Greasy Fork ou do OpenUserJS (ou de um `.user.js` do GitHub) ou o código do script. Antes de instalar, uma tela mostra os sites onde ele
  roda, as funções `GM_*` que ele pede, os endereços de rede (`@connect`) e os sinais de automação.
  O script nasce **desligado**: você escolhe em quais contas ele roda (**Mostrar contas** e uma caixa de marcar por conta; a conta recarrega ao ligar ou desligar).
- Só roda em **sites dos seus jogos** e **nunca no login do Google**. Ficam de fora os scripts que baixam código de outros sites
  (`@require`, `@resource`), os que pedem `@connect *` ou `GM_cookie` e os que querem rodar em qualquer site.
- Funções: `GM_getValue/setValue/deleteValue/listValues` (dados por script e por conta), `GM_addStyle`, `GM_notification`,
  `GM_xmlhttpRequest` (só para os endereços do `@connect`, sem os cookies da conta) e `GM_info`, mais as versões `GM.*`.
  Com `@grant none` (ou sem `@grant`) o script roda junto com o jogo; com `GM_*` roda num mundo à parte. Não há menu do script nem `unsafeWindow`
  junto com `GM_*`, e scripts em `iframe` não rodam.
- **Versão travada:** nada se atualiza sozinho. **Procurar atualização** (ou **Atualizar colando o código**) mostra o que mudou e só troca com o seu
  "sim"; a versão anterior fica guardada. O arquivo é conferido pelo SHA-256 a cada vez que a conta abre.
- Os arquivos ficam em `%APPDATA%/IdleHub/userscripts/<id>` (o script e os dados dele por conta); quais contas usam cada script fica no
  `config.json` (`userscripts`). Nada disso entra no git.

## Estatísticas do PokeIdle

Nas contas do PokeIdle, o IdleHub ouve as mensagens que a página já troca com o servidor (`src/main/pokewire.js`, pelo depurador do Chromium, domínio `Network`), sem mandar nada e sem abrir outra conexão:

- `src/main/pokestats.js`: XP, ouro, gastos, abates, capturas e buffs ativos, em baldes de 1 minuto (24 h, só na memória). Ignora tudo o que sai da página (tem o token) e o `sessao.renovada`;
- `src/main/pokemarket.js`: vendas vistas no histórico do Mercado e as faixas P25/P50/P75, em `%APPDATA%/IdleHub/pokemercado.json` (30 dias). No mesmo arquivo: os anúncios de Pokémon abertos (a última volta completa) e o resumo de cada item (menor preço e média), com um ponto por hora por 7 dias. Sem nick de quem vende ou capturou.
- `src/main/pokecollect.js`: a busca do Mercado (ligada por padrão, liberada pelo dono do jogo; Ajustes > "Buscar o Mercado do PokeIdle" e "Conta que busca o Mercado", vazio = a primeira conectada). Usa a conexão que a página já tem (`send` em `pokewire.js`, via `Runtime.queryObjects` do CDP), um pedido por vez, a cada 3 s. O servidor manda 24 anúncios por página e responde mais ou menos uma página a cada 3 s por conta (páginas maiores e o lote do `market.atualizar` não aceleram), então são duas buscas: a **rápida**, a cada 15 minutos (`market.itens`, as primeiras páginas de `market.listar` até achar uma já conhecida, e `market.historicoGlobal`), e a **completa**, a cada 3 horas contadas do começo da anterior (todas as páginas, uns 40 minutos com ~18 mil anúncios, que substitui os anúncios guardados). Não manda nada com o Mercado aberto na conta da busca nem por 3 minutos depois que a pessoa mexe nele por ela; o log (`[coleta]`) diz o motivo de cada pausa. Uma vez por dia (respeitando a espera que o servidor manda) também pede a planilha de vendas da tabela de preços (`csv.pedir`, tipo `mercado`: até 5.000 vendas de 30 dias, com o nome da espécie ou do item, que vira número pelo catálogo do `welcome` e pelo arquivo público de itens do jogo, `pokeidle.io/assets/items.json`, lido uma vez por dia sem cookies); a página tenta baixar o arquivo e o IdleHub cancela esse download em silêncio (`expectQuietCsv` em `accounts.js`).

- **PvP do PokeIdle** (troféu na barra lateral): `src/main/pvpadvisor.js` cruza a coleção, a tabela de tipos e o catálogo de Megas (do `welcome` do jogo, guardados pelo `pokestats.js`) com o tracker público do PokeIdle (`src/main/pvptracker.js`: `pokeidle.io/tracker/api/jogador`, `meta`, `ladder`; os times do top 100 em até 4 pedidos de cada vez). O tracker só é lido quando a tela abre, sem cookies, com cache de 10 a 60 minutos. As sugestões podem vir da mochila toda, só da Coleção (`automation.pokemonTravado`) ou de uma pasta dela (`pasta` de cada pokémon). A API não é oficial e pode mudar.

Para desligar a escuta: `"pokeListen": false` nas `settings` do `config.json`.

Para estudar o formato das mensagens do jogo sem guardar dados da conta, `IDLEHUB_POKE_SHAPE=arquivo.json` grava só os nomes dos campos e os tipos de cada mensagem, a que chega e a que a página manda (nenhum valor).

## Importar do IdleDeck

**Configurações → IdleDeck → Importar contas do IdleDeck** traz os logins do PokeIdle do IdleDeck (`src/main/idledeck.js`):

- procura em `%LOCALAPPDATA%\Packages\MacedoTI.IdleDeck_*\LocalCache\Roaming\IdleDeck\Partitions\<conta>` (Microsoft Store) e em `%APPDATA%\IdleDeck\Partitions`;
- copia só o `Local Storage` de cada conta para `%APPDATA%/IdleHub/idledeck-tmp` (apagada quando o IdleHub abre de novo), abre a cópia como sessão do Electron e lê o `localStorage` de `https://pokeidle.io` numa página em branco: todo pedido `https` dessa sessão responde a página em branco, então nada sai para a internet e o jogo não roda;
- o login é a chave `sessao` (`{ nick, token }`); a tela recebe só o nick e a validade, e o token fica no processo principal até a importação;
- para gravar, a conta do IdleHub dorme, o mesmo truque roda na partição dela (`persist:acc-<jogo>-<conta>`) e ela acorda já logada. Conta nova ganha o nick como nome.

## Avisos do IdleHub (canal de avisos)

Recados para todo mundo que usa o IdleHub (manutenção de um jogo, versão nova, um cuidado com alguma função) ficam em `catalog/avisos.json`. O IdleHub baixa esse arquivo de `https://raw.githubusercontent.com/RicardooFilho/IdleHub/main/catalog/avisos.json` ao abrir e a cada 30 minutos, guarda uma cópia em `%APPDATA%/IdleHub/avisos.json` e usa a maior `version` (como o catálogo). Cada aviso aparece numa faixa em cima das contas até a pessoa clicar em **Entendi**, entra na Atividade e aparece uma vez no Windows (não vai para o Discord nem para o Telegram).

**Para mandar um aviso** (sem lançar versão): inclua um item em `notices`, suba a `version` e faça o merge na `main`. Para tirar, apague o item e suba a `version` de novo.

```jsonc
{
  "version": 2,
  "notices": [{
    "id": "manutencao-pokeidle-2112",  // letras minúsculas, números, "." e "-"; um id novo para cada aviso
    "title": "Manutenção do PokeIdle",  // até 80 caracteres
    "text": "O jogo pode cair entre 22h e 23h.", // até 400 caracteres
    "kind": "warning",                  // info, ok, warning ou danger
    "link": "https://…",                // opcional, só https: vira o botão "Saber mais"
    "until": "2026-12-22",              // opcional: some depois desse dia
    "minVersion": "1.4.0", "maxVersion": "1.9.9" // opcionais: só para quem tem essas versões
  }],
  "switches": { "pokeidle.capture": false } // interruptores: só desligam uma função (veja abaixo)
}
```

- O arquivo é só dado: até 64 KB e 20 avisos, e o que não passa na conferência (`src/main/notices.js`) é ignorado. Nada dele é executado.
- **Interruptores (`switches`)**: servem para desligar à distância uma função automática (por exemplo, se o jogo mudar e uma automação passar a dar problema). Só aceitam `false`: o arquivo nunca liga nada. Tirar o interruptor devolve a função para a escolha de cada pessoa.

## Sons dos avisos

Em **Configurações → Sons dos avisos**: um volume geral e, para cada tipo de aviso, ligar ou desligar, escolher o som e o volume. Os sons são gerados pelo app; o som próprio (mp3, wav, ogg ou m4a, até 2 MB) é copiado para `%APPDATA%/IdleHub/sons`. Com som ligado, a notificação do Windows sai sem o som padrão dele, para não tocar dois. Os tipos estão em `CATEGORIES` de `src/main/alerts.js`.

## Avisos no celular

- **Configurações → Avisos no celular → Discord:** cole o link de um webhook (no Discord:
  Configurações do canal → Integrações → Webhooks → Copiar URL do webhook) e use **Enviar teste**.
  Os avisos do Windows (conta caiu, alerta, sem internet) passam a ir também para o canal.
- **Configurações → Avisos no celular → Telegram:** no Telegram, abra o **@BotFather**, mande `/newbot` e
  copie o token. Cole o token no IdleHub, abra o seu bot e mande `/start`, e clique em **Procurar conversa**
  (o **Enviar teste** também procura sozinho). Os mesmos avisos passam a ir para essa conversa.
- Não existe servidor nosso: o IdleHub fala direto com o Discord e com o Telegram.
- O link do webhook do Discord e o token do bot do Telegram (com o número da conversa) ficam em `%APPDATA%/IdleHub/secrets.json`,
  **criptografado** com o `safeStorage` do Electron (no Windows, só a sua conta do Windows consegue abrir).
  Nunca vão para o `config.json`, para o registro nem para o git. Trocar de PC ou de usuário do Windows exige colar de novo.
  Se o Windows não oferecer criptografia, o IdleHub não salva.
- Para adicionar um canal novo, veja a lista `CHANNELS` e a explicação no topo de `src/main/remote.js`.

## Painel (IdleLive)

- Roda num processo separado (`utilityProcess`), na porta **3000**, com
  `IDLELIVE_EMBEDDED=1`: a atualização própria e o "Iniciar com o Windows" do IdleLive
  ficam desligados, porque o IdleHub cuida disso. O "Reiniciar" (em Configurações → Geral do Painel) funciona.
- Se ele cair, o IdleHub abre de novo sozinho. Os jogos não são afetados.
- Os dados (tokens da Twitch/Kick, canais, histórico) ficam em `%APPDATA%/IdleHub/idlelive`,
  **nunca** na pasta do projeto nem no git. Os arquivos com logins (`kick.json`, `points.json`, `lolidle.json`,
  `onepiece.json`, `digiidle.json`, `craftidle.json`, `narutoidle.json`) ficam criptografados (AES-256-GCM); a chave fica em `%APPDATA%/IdleHub/idlelive-chave.bin`,
  protegida pelo `safeStorage` (só a sua conta do Windows abre). Sem a chave certa, o arquivo é guardado como `.sem-chave-…`
  e as contas precisam ser vinculadas de novo.
- O Painel só atende quem tem a senha que o IdleHub cria a cada vez que abre (vai no endereço do Painel e vira um cookie).
  Aberto direto em `localhost:3000` no navegador, ele mostra "Abra o painel pelo IdleHub". O favorito da Kick entrega a conta
  pelo `POST /api/kick-handoff`, e o Painel pega quando é aberto no IdleHub.
- **Porta 3000 ocupada** = IdleLive avulso (`iniciar.bat`) aberto. O IdleHub espera e
  assume quando ele fechar. Os dois juntos com as mesmas contas fariam a Twitch pedir
  para vincular de novo (o refresh token só vale uma vez).
- **Importar do IdleLive avulso:** Configurações → Importar dados do IdleLive.
- Testes do IdleLive: `npm run test:idlelive`. Para testar o app sem fechar o IdleLive avulso:
  `$env:IDLEHUB_IDLELIVE_PORT='3055'` (e `IDLEHUB_DATA` com uma pasta de teste).

## Testar sem mexer na sua config

```powershell
$env:IDLEHUB_DATA="$env:TEMP\idlehub-teste"; $env:IDLEHUB_DEBUG='1'; npm start
```
