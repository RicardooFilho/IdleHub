# Mudanças

Tudo que muda para quem usa o IdleHub. O histórico do IdleLive avulso, de antes de entrar no IdleHub, está em [idlelive/CHANGELOG.md](idlelive/CHANGELOG.md).

## 29/12/2026

### Novidades
- **Mercado do PokeIdle**: uma conta aberta do PokeIdle lê o Mercado sozinha: a cada 15 minutos, o preço de cada item (menor preço e média de venda), os anúncios novos e as vendas recentes; a cada 3 horas, todos os anúncios de Pokémon abertos, para tirar os que já foram vendidos. Vai devagar, um pedido por vez, nunca compra nada e para enquanto você usa o Mercado na conta. Fica guardado só no seu PC, sem o nick de quem vende. Vem ligado, com liberação do dono do jogo, e dá para desligar em Ajustes, "Buscar o Mercado do PokeIdle". Também em Ajustes dá para escolher qual conta faz a busca. Uma vez por dia ela também traz a planilha de vendas do jogo (até 5.000 vendas dos últimos 30 dias), para o histórico de preços já começar cheio. Esses dados vão alimentar a sugestão de time do PvP por orçamento.

### Mudanças
- **Extensões**: a extensão de PvP da guilda BRUTALITY ("PokeIdle PvP squares") agora pode ser instalada pela pasta. Ela fala com a API da guilda (`api-v2-production-9f90187b.up.railway.app`), e a tela de risco avisa que ela envia dados para esse endereço. Outros sites fora dos jogos continuam recusados.

## 25/12/2026

### Novidades
- **Painel (IdleLive) → CraftIdle e NarutoIdle**: dois jogos novos no menu do Painel (**Craft** e **Naruto**), iguais ao One Piece. Em cada um, até 4 contas da Twitch (vinculadas pelo código) e até 4 da Kick (pelo token) assistem em segundo plano às lives dos parceiros e juntam os pontos do canal para você resgatar o bônus. Os dois já vêm com os canais parceiros da Twitch e da Kick, têm a loja com as recompensas do jogo e o **Resgate em lote** (CraftIdle: XP, Mineração e Drop; NarutoIdle: XP, Selamento e Desperto). Use contas diferentes das dos outros jogos em cada plataforma. Dá para desligar cada um em Configurações → Jogos.

## 24/12/2026

### Novidades
- **PvP do PokeIdle**: o troféu na barra lateral (ou no topo de cada conta do PokeIdle) abre uma tela com sugestões para o seu time do PvP. Ela junta o seu histórico no tracker do PokeIdle, o meta do seu elo, os times dos 100 primeiros do ranking (o top que paga gemas) e a sua mochila, e mostra:
  - o seu time, com a parte do dano, quanto cada um sobrevive e uma nota, marcando o **elo fraco**;
  - contra quem você mais perde e quem do time apanha de cada um;
  - quem da sua coleção entraria no lugar do elo fraco, e por quê;
  - os Megas que mais valem a pena, se você já tem a pedra e quantos fragmentos faltam;
  - a ordem para upar nas casas (quem ganha mais poder por nível);
  - o que os 100 primeiros do ranking usam, marcando o que você possui.

  No topo ficam o seu elo, os pontos, a posição e as vitórias, e dá para escolher de onde saem as sugestões: a mochila toda, só a **Coleção** ou uma pasta dela (por exemplo, **TIME PVP**). O botão **Tabela de tipos** mostra, para cada tipo ou pokémon do seu time, de quem ele toma dano dobrado, o que ele aguenta e em quem bate forte, além da tabela completa. O (i) no título de cada parte explica de onde vêm os números e como a ordem é feita.

  O nick é lido do jogo com a conta acordada; antes disso, dá para digitar. O tracker não é oficial: se ele mudar, a tela mostra um aviso. São sugestões, não garantia: o jogo junta pessoas de poder parecido.

## 21/12/2026

### Mudanças
- **Painel (IdleLive) → Resgate em lote do Pokeidle na Kick**: o lote agora usa também os canais offline onde a conta tem saldo, e não só as lives no ar. Na Kick, o resgate com o canal offline funciona e o bônus chega no jogo, então os pontos parados nesses canais também entram no plano.

## 20/12/2026

### Novidades
- **Preços no Mercado (PokeIdle)**: abra o histórico do Mercado no jogo e a janela **Estatísticas** passa a mostrar, para cada pokémon e item vendido, o preço para vender rápido (P25), o justo (P50) e o máximo (P75), quantas vendas teve na semana e se o preço está subindo ou caindo. As vendas vistas ficam guardadas por 30 dias.
- **Estatísticas do PokeIdle**: cada conta do PokeIdle mostra no topo o XP/h e o ouro/h da última hora, e o botão de gráfico abre **Estatísticas**: XP, lucro (ouro ganho menos bolas, poções e reviver), abates e capturas por hora, os buffs ativos com o tempo que falta e gráficos das últimas 6 horas. O IdleHub só lê o que o jogo já manda para a página, sem mexer nela.
- **Atualizações assinadas**: o IdleHub passa a conferir a assinatura de cada versão nova antes de instalar. Se a versão baixada não for a original, ela não é instalada e aparece um aviso.
- **Layouts do mosaico**: no topo de **Todas as contas** e da tela de cada jogo, escolha como as contas ficam: **Automático** (cada conta o maior possível, como antes), **Grade**, **Colunas** (lado a lado), **Linhas** (uma embaixo da outra), **Destaque ao lado** (uma grande e as outras ao lado, o 1+3) e **Destaque em cima**. A estrela no topo de uma conta escolhe qual fica grande. Cada tela lembra o layout dela.
- **Conta em outra janela**: o botão ↗ no topo da conta (ou **Abrir em outra janela** no botão direito dela na barra) abre a conta numa janela só dela, que dá para levar para outro monitor. O jogo não recarrega nem para. Fechar essa janela, ou clicar em **Trazer de volta**, devolve a conta ao mosaico.
- **Mini-HUD**: em **Configurações → Comportamento** (ou no ícone perto do relógio), uma janelinha sempre por cima mostra cada conta (conectada, carregando ou caiu), os alertas disparados, o voto liberado e os pontos do PokeIdle no IdleLive (Twitch e Kick). Arraste pelo topo; clicar numa conta abre ela no IdleHub.
- **Importar contas do IdleDeck**: em **Configurações → IdleDeck**, o botão **Importar contas do IdleDeck** acha as contas do PokeIdle que estão logadas no IdleDeck e mostra o nick e até quando o login vale. Você escolhe para onde vai cada uma (conta nova ou trocar o login de uma conta que você já tem), e ela abre no IdleHub já logada, sem digitar senha. Feche o IdleDeck antes: a mesma conta aberta nos dois apps derruba as duas.
- **Sons dos avisos**: em **Configurações → Sons dos avisos**, cada tipo de aviso (alertas que você criou, voto liberado, conta precisa de você, quedas e recargas, internet do PC, scripts) tem o seu som, que pode ser ligado ou desligado. O volume pode ser ajustado no geral e em cada tipo, e o ▶ deixa ouvir antes. Dá para trocar o som do app por um arquivo seu (mp3, wav, ogg ou m4a, até 2 MB). Por padrão tocam só os avisos que pedem você: alertas, voto e conta precisando de ajuda.
- **Avisos do IdleHub**: quando houver algo importante (manutenção de um jogo, versão nova, um cuidado com alguma função), aparece uma faixa em cima das contas, com **Saber mais** e **Entendi**. Cada aviso também entra na **Atividade** e aparece uma vez no Windows. O IdleHub confere se há aviso novo a cada 30 minutos.
- **Painel (IdleLive) → Resgate em lote nos outros jogos**: o botão **Resgate em lote** agora também aparece em **One Piece** (Twitch e Kick: XP, Selagem e Saque), **DigiIdle** na Kick (XP, Capture Boost e UX Lure) e **LoLdle** na Kick (XP). Funciona igual ao do Pokeidle: escolha a conta, o pacote e as quantidades, confira o plano e confirme.

### Mudanças
- **Avisos agrupados**: avisos do mesmo tipo que chegam juntos viram uma notificação só ("IdleHub · 3 avisos"), e o mesmo aviso repetido em menos de 1 minuto não aparece de novo. Na **Atividade**, a mesma mensagem da mesma conta em menos de 10 minutos vira uma linha só, com um ×2, ×3…
- **Painel (IdleLive) mais protegido**: os logins da Twitch e da Kick agora ficam guardados criptografados no PC (só a sua conta do Windows consegue abrir), e o Painel só responde ao próprio IdleHub. Aberto direto no navegador, sem passar pelo IdleHub, ele mostra "Abra o painel pelo IdleHub". O favorito **Enviar para o IdleLive** da Kick continua funcionando: a conta entra quando você abrir o Painel no IdleHub. Se um dia o Windows for reinstalado, será preciso vincular as contas de novo.
- **Voto liberado**: a aba de votação não pisca mais. Agora ela fica amarela com um brilho que passa da esquerda para a direita, mais discreto.
- **Abas de votação**: em vez de quanto falta, a aba agora mostra o dia e a hora do próximo voto (ex.: "21/12 10:00"). Quanto falta aparece parando o mouse na aba.
- **Painel (IdleLive) → Resgate em lote**: cada bônus agora tem a sua linha, com o pacote (**1h**, **3h**, **5h** ou **10h**) e a quantidade. Assim dá para pedir, por exemplo, 2 XP de 10h e 3 Shiny Lure de 1h no mesmo lote. O plano usa só as recompensas do pacote escolhido em cada bônus. Se nenhuma live no ar vende um pacote, o aviso mostra o que faltou. No LoLdle, que só vende o XP de 1h, não aparece a escolha de pacote.
- **Painel (IdleLive) → Resgate em lote**: o lote só pega recompensas que citam o jogo no nome ou na descrição. Muitos canais vendem bônus de vários jogos com nomes parecidos ("TFT Idle: +15% XP", "Naruto Idle: XP"), e antes um deles podia entrar no lote do Pokeidle por engano.

### Correções
- **Tela de boas-vindas**: a caixinha de marcar e o nome de cada jogo agora ficam alinhados com as caixas de **Contas** e **Link do jogo**.
- **Aviso de voto liberado**: a aba de votação não atrasa mais quando fica aberta muito tempo sem recarregar. O tempo que a página mostra ("O próximo voto libera em 12 h 26 min") é de quando ela carregou, e o IdleHub contava esse tempo de novo a cada leitura, empurrando o voto para frente (ex.: a aba dizia 29 min enquanto o site já deixava votar).

## 19/12/2026

### Novidades
- **Desligar jogo**: no botão direito de um jogo, na barra lateral, a nova opção **Desligar jogo** para todas as contas dele de uma vez e deixa o jogo inativo: ele sai do mosaico de **Todas as contas**, fica apagado na barra e as contas não gastam memória (o login continua salvo). **Acordar todas** não liga um jogo desligado. **Ligar jogo** traz cada conta de volta como estava antes.

## 13/12/2026

### Novidades
- **Tempo até o próximo voto na aba**: as abas de votação mostram, ao lado do nome, quanto falta para votar de novo (ex.: "12h 26m"). Quando chega a hora, a aba fica amarela como antes.

### Correções
- **Aviso de voto liberado no TopIdle**: agora funciona. A página do TopIdle só mostra horas cheias ("Volte em 13h"), então o IdleHub pega a hora exata do próximo voto da resposta que o próprio site carrega, sem fazer nenhum pedido a mais. A aba de votação acende e o aviso sai no minuto certo. O aviso também não confunde mais a regra "Novo voto a cada 12 horas" com o tempo que falta.

### Mudanças
- **Extensões no topo da conta aberta**: os botões das extensões ganharam o mesmo visual das abas da conta, ocupando a altura toda do topo, separados por uma linha fina.
- **Clicar numa subpágina no mosaico** (Votação, Wiki…) agora abre aquela conta já nessa aba, como acontece ao clicar no jogo. O clique não chega ao site, para não votar sem querer na conta pequena do mosaico.
- **Abas da conta (Jogo, Votação…)**: visual novo. As abas ocupam a faixa inteira, divididas em partes iguais; a aberta fica destacada, com uma linha laranja embaixo, e o **×** de fechar só aparece nela ou quando o mouse passa por cima.

## 12/12/2026

### Correções
- **Painel (IdleLive) → Kick**: chega de "não deu para seguir (a Kick respondeu 429)". As contas da Kick de todos os jogos agora seguem os canais uma de cada vez, com intervalo entre elas, porque a Kick limita os follows de quem está na mesma internet. Se a Kick ainda pedir para ir mais devagar, os follows param por um tempo (15 min, depois mais) e tentam o mesmo canal de novo, sem aparecer como erro.

## 11/12/2026

### Novidades
- **Painel (IdleLive) → DigiIdle na Kick**: o Digimon agora tem as abas **Twitch** e **Kick**, como os outros jogos. Na Kick, até 4 contas (coladas pelo token) assistem em segundo plano as lives dos parceiros do DigiIdle e juntam os pontos do canal, com loja, histórico e o favorito **Enviar para o IdleLive**. A lista já vem com os parceiros do jogo: **ryokazera**, **eniidle**, **kuuhakugg**, **makkonha** e **ferreirinharj**.
- **Mudar a ordem dos jogos na barra lateral**: arraste o botão de um jogo para cima ou para baixo, ou use **Mover para cima** / **Mover para baixo** no botão direito do jogo. A ordem fica salva e vale também para **Todas as contas**.
- **Limpar cache do site**: nova opção no botão direito de cada conta. Apaga os arquivos que o site guardou naquela conta e recarrega, sem perder o login. Resolve jogo que trava sempre no mesmo erro ao carregar (como o "Unexpected token '<'" do DigiIdle).

### Mudanças
- **Painel (IdleLive) → Pokeidle**: listas de parceiros atualizadas com as do jogo. Twitch: entraram o **Moulazz**, o **YoDa**, o **1DrakoNz**, o **Ayellol**, o **aiai_online**, o **Minerva**, o **netenho1** e o **gabepeixe**; saíram o **luccatv** e o **surskity11**. Kick: entraram o **Minerva**, o **Rakin**, o **Darklinkzin**, o **Moulazz**, o **1DrakoNz**, o **bak**, o **netenho1**, o **Ayellol**, o **gabepeixe** e o **aiaionline**; saíram o **luccatv** e o **surskity**.
- **Painel (IdleLive) → LoLdle (Twitch)**: lista de parceiros atualizada com a do jogo, de 47 para 75 canais. Entraram 40 canais novos (como **ClovaoBengala**, **Gragolandia1**, **1victorlol** e **sagedesempregada**); saíram 12 que não estão mais no jogo (como **rober7w**, **luizluiz2** e **vannnsato**).
- **Painel (IdleLive) → LoLdle (Kick)**: lista de parceiros atualizada com a do jogo, de 39 para 56 canais. Entraram 20 canais novos (como **clovaobengalalol**, **SoerroTV**, **MathPaiva** e **sagedesempregada**); saíram o **lukssaid**, o **shadowzera4** e o **tojitensei**.

## 10/12/2026

### Correções
- **DigiIdle**: o link do jogo agora abre direto na tela do jogo (`digiidle.net/app`), e não mais na página de apresentação do site.
- **One Piece Idle**: o link do jogo agora abre direto no jogo (`oneidlepiece.com/jogar`), sem parar na tela "Continuar" do login. E o IdleHub agora percebe quando a conta saiu do login (página `/entrar`) e avisa.
- **Recarregar conta**: a conta volta na página em que estava (por exemplo, a tela do jogo), e não mais no link inicial do jogo. Para ir ao link inicial, use **Início**.

## 07/12/2026

### Mudanças
- **Painel (IdleLive) → Digimon**: lista de parceiros atualizada. Entraram o **prodbydeka**, o **lanayamazaker** e o **theanubisbr**; saíram o **nYtrok1** e o **HeryonZGamer**.

## 05/12/2026

### Novidades
- **Modo econômico no mosaico (por jogo)**: em **Editar jogo**, a nova chave **Modo econômico no mosaico (foto)** (desligada por padrão) mostra uma foto atualizada a cada 15 segundos no lugar do jogo ao vivo no mosaico, reduzindo muito o uso de CPU, GPU e RAM. Clicar na conta abre ela ao vivo na hora.
- **Economizar recursos na bandeja**: em **Configurações → Desempenho**, a nova chave **Economizar recursos na bandeja** (desligada por padrão) tira as páginas dos jogos da janela enquanto o IdleHub está perto do relógio, evitando que continuem desenhando em segundo plano.
- **Pausar animações CSS fora de foco**: em **Configurações → Desempenho**, a nova chave **Pausar animações CSS fora de foco** (desligada por padrão) pausa animações visuais das contas que não estão expandidas, aliviando a GPU sem mexer nos temporizadores dos jogos.

### Mudanças
- **Menos uso de memória do Chromium**: o IdleHub agora desativa recursos internos do navegador que não usa (`BackForwardCache`, `Translate` e `MediaRouter`), evitando que páginas antigas fiquem presas na RAM.
- **Barra lateral**: agora ela só abre e fecha clicando no botão **Expandir** / **Recolher** no fim da barra, e não mais ao clicar num espaço vazio.

## 03/12/2026

### Novidades
- **Painel (IdleLive) → Resgate em lote**: no Pokeidle, o botão **Resgate em lote** (um na Twitch e outro na Kick) pede a conta e quantos XP, Capture Boost e Shiny Lure você quer, e monta um plano com o saldo dessa conta nas lives no ar, começando pela recompensa mais barata. Você confere o plano e confirma; os resgates saem um por vez e, se um falhar, o painel tenta outra live.
- **Painel (IdleLive) → Ver todos os canais**: clique em **Canal**, **Espectadores**, **Saldo** ou **Ganho** para ordenar a lista por essa coluna. A escolha fica guardada.

### Mudanças
- **Painel (IdleLive)**: as contas de pontos (Pokeidle e One Piece na Twitch e na Kick, LoLdle na Kick) não assistem mais a live de quem não tem nenhuma recompensa do jogo na loja, já que os pontos de lá não serviriam para nada. O canal continua na lista, com o saldo e a Loja para resgatar, e aparece um ícone de "sem recompensa" ao lado dele. A loja é conferida a cada 10 minutos: se o streamer cadastrar a recompensa de novo, as contas voltam a assistir sozinhas.

## 02/12/2026

### Mudanças
- **Menos trabalho em segundo plano**: o Painel (IdleLive) para de se atualizar enquanto você está nos jogos ou com o IdleHub na bandeja, e se atualiza na hora em que você volta para ele. Os pontos e o chat continuam contando do mesmo jeito. Com a janela na bandeja ou minimizada, a interface também não se redesenha à toa, e o watchdog lê as contas uma de cada vez em vez de todas no mesmo segundo.

### Correções
- **Janelas e avisos**: ao cancelar e reabrir **Configurações** ou **Editar jogo**, os campos não guardam mais o que você tinha digitado e descartado. Avisos longos não ficam mais escondidos atrás das contas, as contas só reaparecem depois que a janela termina de fechar, e o menu do botão direito fecha quando você troca de conta pelo atalho. Fechar a janela no meio de um teste do Telegram ou do Discord não dá mais erro, e um erro inesperado mostra um aviso em vez de deixar o botão girando.
- **Extensões e scripts**: o selo **Testada** só aparece para extensões instaladas pela loja. Se uma atualização de extensão ou script falhar na hora de gravar, a versão atual e a opção de voltar para a anterior continuam funcionando. Remover uma extensão agora a desliga das contas antes de apagar os arquivos, e um arquivo em uso não atrapalha mais a remoção. Scripts que pedem permissões com maiúsculas diferentes (ex.: `GM_getvalue`) passam a funcionar.
- **Segurança**: scripts de usuário não conseguem mais falar com programas do seu próprio computador, como o Painel; um `@connect localhost` ou `127.0.0.1` bloqueia a instalação. O app só abre no navegador links da web (http e https), e a interface só carrega os arquivos dela.
- **Painel (IdleLive)**:
  - Importar os dados do IdleLive escolhendo a própria pasta do IdleHub agora é recusado com um aviso. Se a importação falhar no meio, tudo volta como estava e o Painel religa sozinho.
  - O resgate automático da Kick não dá mais a live como resgatada quando a Kick está com problema temporário: ele tenta de novo mais tarde.
  - Se a Twitch ou a Kick travarem sem responder, o Painel desiste depois de 30 segundos e tenta de novo, em vez de ficar parado. Ao reiniciar o Painel, os pontos do último minuto entram no histórico.
  - Se a conta entrar em descanso ou perder o login enquanto espera para trocar de live, ela não abre mais a live escolhida antes.
  - A Loja não perde mais o campo em que você está digitando a cada atualização, e o Painel volta a se atualizar sozinho se o servidor demorar para voltar depois de reiniciar.
  - Os avisos dentro do IdleHub não falam mais em "janela preta" nem em `iniciar.bat`.

## 01/12/2026

### Novidades
- **Mais contas na Calculadora do Pokeidle** (Painel → Pokemon → **Calculadora**): os botões no topo trocam entre **Comparar pokémons** (a de antes) e quatro contas novas, com os números dos guias do pokeidleguide.io:
  - **Captura e Shiny**: escolha a bola, o estágio do pokémon e os bônus ligados (Capture Boost, lives da Twitch e da Kick, Prey, Shiny Secret Lure, Safari) e veja a chance por corpo, quantos corpos leva cada captura, o Gold gasto em bolas e quantos corpos, em média, até um Shiny capturado.
  - **Bônus de XP**: marque VIP, XP Boosts, guild, Sacrifício, Raid Gigantamax e lives e veja quanto o treinador e o pokémon ganham, multiplicando como no jogo. Com o XP por abate da hunt, mostra o XP de cada abate.
  - **Sacrifício**: com os pontos da barra (e, se quiser, as Notas dos pokémons e os Ossos que vão ao altar), mostra o nível que você resgata, quantos pontos perde resgatando agora e quanto falta para o próximo nível.
  - **Taxas**: quanto cai para você numa venda no Mercado da Comunidade (Coins ou Gemas, item ou pokémon, com a vitrine do pokémon) e quanto o Banco queima ao mandar Coins.
  - O que você escolheu em cada uma fica guardado, como as fichas.
- **One Piece no Painel**: nova seção **One Piece**, com as abas **Twitch** e **Kick**, que funciona igual ao Pokeidle. Até **2 contas da Twitch** (vincule pelo código) e **2 contas da Kick** (cole o token) assistem em segundo plano às lives dos parceiros do One Piece, pegam os baús e juntam os pontos do canal para você resgatar o bônus. Os parceiros já vêm na lista: SageDesempregada na Twitch e Loufai e SageDesempregada na Kick. Use contas diferentes das do Pokeidle (cada plataforma só conta 2 lives por conta).
- **DigiIdle no Painel**: nova seção **Digimon**, só com a Twitch, que funciona igual ao LoLdle na Twitch: até 4 contas entram em silêncio no chat das lives dos parceiros (Zooiin, ryokazera, eniidle, KuuhakuGG, Digiidle, nYtrok1, HeryonZGamer, czardigi e xbbeni2) e saem quando a live acaba.
- **Resgate automático no LoLdle → Kick**: no card de cada conta, clique em **Ajustar** ao lado de **Resgate automático**, escolha a recompensa do LoLdle (o bônus de XP, por exemplo), o **canal** em que ela sai (ou qualquer live que a conta estiver assistindo) e **quando**: uma vez em cada live ou de tempos em tempos (de 15 min a 24 h, ex.: o boost de XP a cada 1 h). A conta resgata sozinha só essa recompensa, com uma pequena espera antes, e só com o canal ao vivo. O card mostra quando e onde ela resgata, o último resgate (e o motivo, se a Kick recusar), e cada um aparece no 🎁. Fica desligado até você ligar: resgatar sozinho pode ir contra as regras do canal ou da Kick.
- **Descanso das contas opcional**: em **Painel → Configurações → Geral**, a chave **Contas descansam das 5h às 8h** liga ou desliga a pausa diária das contas de pontos (Twitch e Kick). Vem ligada, como antes. Desligada, as contas juntam pontos o dia todo (uns 12% a mais), mas ficam menos parecidas com uma pessoa; o painel pergunta antes de desligar.
- **DigiIdle** entrou nos jogos prontos (**Adicionar jogo**), com o link digiidle.net e 4 contas sugeridas.
- **Botão direito nas abas das contas**: com uma conta aberta, clique com o botão direito em qualquer conta no topo da tela (ou no nome dela, se o jogo tem uma conta só) para **Início**, **Recarregar**, **Otimizar**, **Inspecionar** e **Dormir** só naquela conta, como na lista da barra lateral.
- One Piece e DigiIdle também aparecem na **Visão geral**, em **Configurações → Jogos** (para desligar) e, no One Piece, em **Navegador e perfis**.

### Mudanças
- No menu do Painel, os jogos se chamam **Pokemon**, **LoL**, **One Piece** e **Digimon**.
- Na barra lateral, clicar num jogo com a barra fechada só mostra as contas dele lado a lado: a barra não abre mais sozinha. A lista das contas do jogo só aparece quando você clica no jogo com a barra já aberta (**Expandir**).
- A página **Votar** (votos no idlehub.io) saiu do Painel, junto com o aviso de votos prontos na Visão geral. O aviso de voto liberado das subpáginas de votação continua.
- O **Histórico** do Painel também mostra os pontos das contas do One Piece e continua aparecendo com o Pokeidle desligado, se outro jogo de pontos (LoLdle ou One Piece) estiver ligado.

## 30/11/2026

### Mudanças
- O botão **Reiniciar servidor** saiu do topo do Painel, para ninguém parar os pontos das contas com um clique por engano. Ele continua em **Configurações → Geral** do Painel (**Reiniciar**).

## 29/11/2026

### Novidades
- **Contas na barra lateral**: o botão **Expandir** (as setas no fim da barra lateral, abaixo de Configurações) abre a barra, com o nome de cada item, como a barra do Painel; o mesmo botão (**Recolher**) fecha. Clicar num espaço vazio da barra também abre e fecha. Clique num jogo para ver, embaixo dele, a lista das contas com o status e a memória (RAM) de cada uma (igual ao Pokeidle → Twitch/Kick no Painel); dá para deixar a lista de vários jogos aberta ao mesmo tempo, e clicar no jogo de novo fecha só a dele. Clique numa conta para abrir só ela, em tamanho cheio. A barra aberta deixa as contas um pouco mais estreitas, e o app sempre abre com ela fechada.

- **Trocar de conta pelo topo**: com uma conta aberta, o topo da tela mostra todas as contas daquele jogo, lado a lado, com a bolinha de status. Clique em outra para abrir ela no lugar, sem passar pela barra lateral.

- **Ícone nas subpáginas**: ao criar ou editar uma subpágina (na janela do jogo, botão **Subpáginas** da conta), escolha um ícone para ela (votação, wiki, loja, ranking, eventos…). Ele aparece na aba, ao lado do nome. Subpáginas que já existiam ficam com o globo.
- **Aviso de voto liberado**: se uma subpágina mostra quanto falta para votar de novo (ex.: "O próximo voto libera em 12 h 26 min"), o IdleHub guarda essa hora. Quando ela chega, a aba da subpágina fica amarela, com uma bolinha piscando, até você votar, e sai um aviso no Windows e na Atividade. Parando o mouse na aba, aparece quando é o próximo voto. Basta abrir a subpágina uma vez depois de votar: o IdleHub lembra mesmo fechando a aba ou o app.
- **Calculadora do Pokeidle** (Painel → Pokeidle → **Calculadora**): cole a ficha de dois pokémons (botão **Copiar p/ ChatGPT** da ficha, no jogo) e veja qual vale mais a pena manter no time. A conta compara o ataque dos dois no mesmo nível, com potência, qualidade e IV, como no guia do pokeidleguide.io, e diz em que nível o melhor passa o que você já tem upado. Em cada pokémon, escolha se os golpes dele são **Físicos (ATK)** ou **Especiais (SP.ATK)**; no **Automático**, vale o maior dos dois. O que você colou e a escolha ficam guardados. O ⓘ ao lado do título explica como a ficha é lida e como a conta é feita.

### Mudanças
- No Painel, as barras de rolagem ficaram finas e discretas, sem as setas, com a cara do resto do app.
- O **Cofre de logins** e o botão **Preencher login** saíram do app. Os logins que estavam guardados no cofre são apagados deste PC ao abrir esta versão; o login de cada conta continua salvo na sessão dela, como sempre. Se o jogo pedir login de novo, digite à mão.
- As abas da conta (**Jogo** e as subpáginas) ficaram com cara de botão: cada uma com o ícone dela, mais espaço, cantos arredondados e o **×** de fechar mais fácil de ver ao passar o mouse.
- Clicar num jogo na barra lateral agora mostra as contas dele lado a lado (o mosaico do jogo) e, ao mesmo tempo, abre a lista das contas dele na barra. Clicar de novo fecha a lista e continua no mosaico.
- **Acordar todas**, **Dormir todas**, **Recarregar todas**, **Otimizar todas** e **Editar jogo** saíram do topo da tela de cada jogo: agora ficam no **botão direito** do jogo na barra lateral. Na tela **Todas as contas**, os botões do topo continuam.
- Da mesma forma, **Início**, **Recarregar**, **Otimizar**, **Inspecionar** e **Dormir** saíram do topo da conta aberta: agora ficam no **botão direito** da conta, na lista de contas da barra lateral. O **Voltar** também saiu (use a barra lateral, ou **Esc**).
- Na conta aberta, os botões das extensões ficaram mais discretos: sem borda laranja, cabem no cabeçalho da conta e só acendem ao passar o mouse. Nome de extensão muito longo corta com "…" (o nome inteiro aparece ao parar o mouse em cima).
- Os botões do topo da tela **Todas as contas** (**Acordar todas**, **Dormir todas**, **Recarregar todas**, **Otimizar todas**) e do **Painel** ficaram mais discretos: sem a borda laranja, acendem ao passar o mouse.
- O topo de cada conta no mosaico ficou mais limpo: saíram o status em texto (**Conectada**…) e a **CPU**, e sobra lugar para os botões da conta. A bolinha continua mostrando o status (pare o mouse em cima para ler), e a CPU aparece ao parar o mouse na memória.
- Nas janelas (Configurações, Adicionar jogo, Extensões…), as explicações embaixo dos campos viraram um ícone de informação ao lado do nome: pare o mouse em cima para ler. As janelas ficaram mais curtas e os campos lado a lado, alinhados.
- Na janela **Configurações**, uma linha fina separa cada seção (Watchdog, Desempenho, Comportamento…) e o título de cada uma ficou maior e laranja, para ficar mais fácil achar cada ajuste.
- A lista de **Atalhos de teclado** saiu das Configurações. Os atalhos continuam funcionando.
- O topo das telas ficou mais limpo: saíram os selos **rodando**, **dormindo**, **com problema** e **pesadas** (isso já aparece em cada conta e na barra lateral). Ficam só **RAM**, **App** e **CPU**, como texto simples, sem as bolhas. No Painel, o título agora é **IdleLive**, com uma bolinha verde ao lado quando ele está rodando (pare o mouse em cima para ler o status), e o topo mostra **Contas** e **App** no mesmo formato. Os botões **Recarregar página**, **Abrir no navegador** e **Hub** (link para o pokeidleguide.io) saíram do topo do Painel.

### Correções
- **Para quem mexe no código:** o IdleHub aberto junto com o Windows (rodando da pasta do código) abria fora do modo `npm run dev`, e o atalho de dev só mostrava essa janela, sem recarregar nada. Agora ele abre no modo dev, e abrir o atalho de dev com o app já aberto liga o modo na hora.

## 28/11/2026

### Novidades
- **Popup e painel lateral das extensões**: extensões que funcionam pela janelinha do ícone (popup) ou pelo painel lateral do Chrome (como a **Hunt for LoL Idle**) agora funcionam no IdleHub. Expanda a conta e clique no botão com o nome da extensão, no topo da conta: a tela dela abre numa janela própria, ligada àquela conta, e a extensão enxerga a conta como a aba aberta (mesmo depois de você clicar na janela). Extensões que abrem uma janela própria ao clicar no ícone (como o cockpit da **Rotom Sniper**) também ganham o botão, que abre essa janela no tamanho que a extensão pede. O popup tem o tamanho que a extensão pede; o painel abre estreito e alto, como no Chrome. Páginas que a extensão abre (ex.: um planner) abrem em outra janela, e links para sites abrem no seu navegador. As janelas fecham sozinhas quando a conta dorme.
- **Para quem mexe no código:** `npm run dev` abre o IdleHub num modo em que mudanças na tela aparecem na hora, sem fechar o app e sem recarregar as contas. Mudanças no resto do app só valem fechando e abrindo o IdleHub.
- Extensões com popup ou painel lateral deixam de aparecer como "Não compatível" ou "Funciona em parte". Extensão que usa notificações aparece como **Funciona em parte**: as notificações dela não aparecem, mas o resto pode funcionar.

### Mudanças
- **Grupos e perfis** saíram do IdleHub: o botão das camadas na barra lateral e o menu **Perfis** do ícone perto do relógio não existem mais. Para acordar ou dormir contas, use os botões de cada conta ou **Acordar/Dormir todas as contas**. Os grupos e perfis salvos são apagados do `config.json` sozinhos.
- O aviso de **risco de banimento** e a caixa **Entendi o risco de banimento…** saíram da janela **Extensões e scripts** e da revisão antes de instalar ou atualizar: agora é só escolher as contas e clicar em **Instalar** (ou **Atualizar**).
- Na escolha das contas de uma extensão ou script, cada jogo fica numa caixa com borda, o nome do jogo ficou maior (da altura da sigla) e as contas começam alinhadas com a sigla, em colunas iguais entre os jogos.
- Na janela **Extensões e scripts**, a lista de contas de cada extensão e script começa fechada, com um resumo ("ligada em 4 de 15 contas") e o botão **Mostrar contas** / **Esconder contas**. As contas agora têm caixas de marcar em vez de interruptores. O botão **Fechar** dessa janela ganhou borda, do mesmo tamanho do **Instalar**. Nas janelas do app, os botões do rodapé ficam um pouco mais para baixo, separados do conteúdo por uma linha fina.

### Correções
- O ícone do sino (**Atividade**) na barra lateral estava um pouco para a esquerda; agora todos os ícones ficam no centro.

## 27/11/2026

### Novidades
- **Cofre de logins**: o novo botão **Cofre de logins** (chave, na barra lateral) guarda o **usuário, a senha e notas** de cada conta, **criptografados neste PC** (arquivo `vault.json` na pasta de dados, protegido pelo Windows). Nada vai para o `config.json`, para os registros nem para fora do PC. Se o Windows não oferecer criptografia, o IdleHub não salva e explica. A tela só recebe o usuário e se há senha salva: a senha aparece só quando você clica em **Mostrar** (por 8 segundos) e **Copiar** manda direto para a área de transferência, que é limpa depois de 30 segundos (se você não copiou outra coisa nesse meio tempo) e ao fechar o IdleHub. O login de uma conta some do cofre quando você remove a conta ou o jogo.
- **Senha mestra (opcional)** no cofre: com ela, os logins ganham uma segunda camada de criptografia (AES-256-GCM, chave derivada da senha com scrypt) e o cofre fica **trancado**: ver, copiar, editar e preencher só depois de digitar a senha. Ele tranca sozinho depois de 10 minutos parado (ajustável, 0 = só quando o PC bloqueia ou dorme) e **sempre que o PC bloqueia ou entra em suspensão**. A senha mestra não é guardada e não tem recuperação: quem esquecer pode **apagar o cofre** e guardar os logins de novo.
- **Preencher login com um clique**: na conta expandida, o botão **Preencher login** põe o usuário e a senha do cofre nos campos da página. Só funciona quando você clica, só em página `https` do mesmo site do jogo (ou do endereço de login que você salvou para a conta, em **Endereço da tela de login**) e **nunca no Google**: o login do Google continua à mão. O IdleHub só preenche e **nunca envia o formulário nem aperta Enter**; você confere e clica em Entrar. O preenchimento roda num mundo isolado da página, avisa o site da mudança (funciona com React e afins) e não deixa nada para trás. Em login de dois passos, preenche o usuário e você clica de novo quando a senha aparecer. A Atividade registra só que o login foi preenchido, nunca o que foi preenchido.
- **Códigos 2FA (opcional, desligado por padrão)**: no login de uma conta dá para guardar o segredo do 2FA (o texto do QR code ou o link `otpauth://`) e ver o **código de 6 dígitos com a contagem regressiva** e **Copiar**, só com o cofre destrancado. Segue o padrão TOTP (RFC 6238, com SHA-1, SHA-256 e SHA-512, de 6 a 8 dígitos e tempo do link). Para guardar, é preciso confirmar um aviso: guardar a chave do 2FA junto com a senha **enfraquece o 2FA**, então só use em contas de jogo, nunca no e-mail, no Google ou em contas com dinheiro.
- **Escolher na tela**: ao editar um jogo, o alvo no fim da linha de cada alerta deixa você clicar no número ou texto dentro do jogo, em vez de digitar um seletor CSS. O IdleHub mostra a conta em tamanho cheio (o clique não chega no jogo, então não compra nem aperta nada sem querer), monta o seletor sozinho (prefere `id`, atributos de teste e classes legíveis; evita nomes gerados que mudam) e preenche o alerta com o valor que leu para você conferir. Se o seletor depender da posição na página, avisa que pode parar de funcionar. **Esc** ou **Cancelar** desistem. Precisa de uma conta acordada e do jogo já salvo.
- **Subpáginas da conta**: abra outros sites do jogo (votação, wiki, loja) no **mesmo login** da conta, como abas acima do jogo. Em **Editar jogo**, clique em **Subpáginas** na conta e adicione um nome e um link `https` (até 6 por conta; **Copiar para as outras contas** repete a lista). Cada aba só carrega quando você clica nela, o **×** fecha a página e devolve a memória, e o jogo continua rodando por baixo, sem parar. **F5** recarrega a aba que está na frente. Dormir, otimizar ou refazer a conta fecha as subpáginas, e a memória delas entra na conta no card e no Desempenho.
- **Catálogo de jogos**: a lista de jogos prontos agora é baixada da internet (na abertura e a cada 6 horas), então jogos novos aparecem no **+ → Adicionar jogo** e nas boas-vindas sem precisar de uma versão nova do IdleHub. Cada jogo traz o link, a cor, a sigla, os textos de logout, de conta aberta em outro lugar e de reconectando, e também o **limite de contas** e o **aviso de punição**. Uma cópia fica salva no PC (`catalog.json`, na pasta de dados), então tudo funciona sem internet; sem cópia, vale a lista que já vem no app. O catálogo só tem dados, e o app confere cada jogo (link https, cor, tamanhos) antes de usar.
- Quando o jogo tem limite de contas, o IdleHub mostra o aviso na tela do jogo e na janela de editar, e pede confirmação antes de você passar do limite (`Adicionar mesmo assim`). Não bloqueia: a decisão é sua.
- Quando o catálogo muda o padrão de um jogo (link, cor, sigla, textos), os seus jogos já criados recebem a novidade, **menos o que você mudou**: um campo editado por você nunca é trocado. Suas contas e alertas não são tocados.
- **Grupos e perfis**: o novo botão **Grupos e perfis** (camadas, na barra lateral) organiza as contas além de "por jogo". Um **grupo** junta contas de qualquer jogo, com nome e cor (por exemplo, "Principais"); **Trocar para este grupo** acorda as contas dele e põe todas as outras para dormir. Um **perfil** guarda a arrumação de agora (quais contas estão acordadas, o tamanho do jogo no mosaico e se tudo está sem som) e volta a ela com um clique em **Aplicar**, ou pelo menu **Perfis** do ícone do IdleHub perto do relógio. As contas acordam uma por vez, com 3 segundos entre elas, para o PC não carregar tudo junto. Conta apagada sai sozinha dos grupos e dos perfis. Nada mais é pausado: só dormem as contas que sobram, como no botão de dormir.
- **Status de conexão da conta**: rodando bem, cada conta mostra se o jogo continua recebendo dados do servidor: **Conectada**, **Sem dados há N min** (amarelo) ou **Conexão caiu** (amarelo). O IdleHub só anota *quando* chega dado (mensagens do WebSocket e pedidos do próprio site do jogo), nunca o conteúdo, e isso não mexe no jogo. Jogo que não fica conectado o tempo todo não é acusado à toa: o aviso de "caiu" só vale se um WebSocket estava aberto e fechou, e o "sem dados" só aparece depois de o jogo ter mostrado atividade.
- **Recarregar quando a conexão cai**: se o WebSocket do jogo fechou e nenhum abriu de novo, o IdleHub espera 30 segundos (o jogo costuma reconectar sozinho), mostra "Conexão caiu" e, se continuar assim por 2 minutos, recarrega a conta. Passa pelas mesmas regras de segurança das outras recargas: sem internet não recarrega (e quando ela volta, o jogo ganha tempo para reconectar), no máximo uma recarga por vez e, se a conta cair 5 vezes em 10 minutos, o IdleHub desiste e avisa.
- **Avisar se ficar sem dados**: em **Configurações → Watchdog**, **Avisar se ficar sem dados por (minutos)** (0 = desligado) manda um aviso quando o jogo passa esse tempo sem receber nada do servidor (no Windows e no Discord/Telegram, se ligados). Sem o aviso, a conta ainda aparece como "Sem dados" depois de 5 minutos.
- **Extensões do Chrome por conta**: o novo botão **Extensões** (peça de quebra-cabeça, na barra lateral) instala extensões da Chrome Web Store (cole o link ou o ID) ou de uma pasta do PC, e deixa você ligar cada uma só nas contas que escolher (a conta recarrega ao ligar ou desligar). Vale para extensões no formato novo do Chrome (Manifest V3) que só agem no site dos seus jogos; as que querem outros sites (como o login do Google) ou veem os cookies e os pedidos de rede da conta são recusadas. Ela nasce **desligada** em todas as contas. O IdleHub não mostra ícone nem popup de extensão: quem só funciona por popup, notificações ou janelas extras não funciona (a tela avisa "Não compatível" ou "Funciona em parte"). Da Web Store, o IdleHub confere o tamanho, a impressão digital (SHA-256) e a assinatura do arquivo antes de aceitar.
- **Aviso de risco antes de instalar**: antes de qualquer extensão entrar, uma tela mostra o que ela pode fazer (permissões), os sites que alcança (do manifesto e endereços de fora achados no código), os sinais de automação no código (cliques por código, `eval`…), um **aviso claro de possível banimento** (limites de contas, sem VPN/VPS/proxy, sem explorar falhas) e pede que você marque que entendeu.
- **Versão travada**: a extensão fica na versão que você instalou, sem atualizar sozinha, e os arquivos são conferidos toda vez que a conta abre (se alguém mexeu neles, ela não carrega). **Procurar atualização** baixa a versão nova, mostra o que mudou (permissões, sites e arquivos novos) e só troca com o seu "sim"; a versão anterior fica guardada e dá para **voltar para ela**. Versão que ganha permissões proibidas não entra.
- **Scripts de usuário (estilo Tampermonkey)**: na janela **Extensões**, a nova aba **Scripts de usuário** instala arquivos `.user.js` colando o link de uma página do **Greasy Fork** ou do **OpenUserJS** (ou de um arquivo `.user.js` do GitHub) ou colando o código. O script roda só nos sites dos seus jogos (`@match`/`@include`, menos o `@exclude`), só nas contas que você ligar (a conta recarrega ao ligar ou desligar), e **nunca no login do Google**. Funcionam `GM_getValue`, `GM_setValue`, `GM_deleteValue`, `GM_listValues`, `GM_addStyle`, `GM_notification`, `GM_xmlhttpRequest` e `GM_info` (e as versões `GM.*`). Scripts com `@grant none` rodam junto com o jogo; os que usam `GM_*` rodam num mundo à parte, que não enxerga as variáveis do jogo, e o jogo não enxerga o script. Os dados guardados (`GM_setValue`) são separados por script e por conta. O `GM_xmlhttpRequest` só fala com os endereços do `@connect` do script (também depois de redirecionamentos), sem os cookies da conta; `@connect *` é recusado. Também são recusados scripts que baixam código de outros sites (`@require`, `@resource`), que pedem `GM_cookie` ou que querem rodar fora dos sites dos seus jogos. O mesmo aviso de risco das extensões vale aqui: antes de instalar, a tela mostra os sites, os endereços de rede e os sinais de automação, repete o **aviso de possível banimento** e pede que você marque que entendeu; o script nasce **desligado** em todas as contas. A versão fica **travada** (o arquivo é conferido toda vez que a conta abre), **Procurar atualização** (ou **Atualizar colando o código**) mostra o que mudou e só troca com o seu "sim", e dá para **voltar para a versão anterior**. Erros do script aparecem na Atividade. Não funcionam (ainda): `@require`, `unsafeWindow` junto com `GM_*`, menu do script, scripts dentro de quadros (`iframe`).
- **Otimizar conta**: fecha a conta e abre de novo num processo novo, no mesmo login e na mesma página em que ela estava (se estava numa tela de outro site ou de login, volta ao link do jogo). Devolve mais memória do que recarregar, porque o processo antigo some de vez. Fica em **Otimizar (liberar memória)** no topo da conta (e no ícone da vassoura de cada conta) e em **Otimizar todas** no topo do jogo, que otimiza uma conta por vez, com 5 segundos entre elas. Aparece na Atividade e não conta como queda.
- **Otimizar sozinho**: em **Configurações → Watchdog**, **Otimizar cada conta a cada (horas)** (0 = desligado) reabre cada conta de tempos em tempos. O IdleHub só otimiza contas funcionando bem, no máximo uma a cada 20 segundos (para não reabrir todas juntas) e nunca uma conta aberta há menos de 10 minutos.
- **Desempenho**: o novo botão **Desempenho** (velocímetro, na barra lateral) mostra quanto de CPU e de memória o app inteiro, cada jogo e cada conta usam, com um gráfico da última hora de cada um (clique numa linha para ver). A CPU é a parte do PC inteiro que a conta usa, como no Gerenciador de Tarefas. O histórico fica só na memória e se apaga ao fechar o IdleHub.
- A CPU de cada conta agora aparece também no topo do card, ao lado da memória, e o resumo do cabeçalho mostra a CPU do app.
- **Conta pesada**: a conta que passa de 80% do limite de memória das Configurações (ou de 1 GB, se não houver limite) ou que usa quase um núcleo inteiro do PC por 1 minuto fica em **amarelo**, no card e na tela Desempenho, e o cabeçalho conta quantas estão pesadas.
- **Resumo do dia**: em **Configurações → Resumo do dia**, ligue e escolha o horário (padrão 21:00). Nesse horário o IdleHub monta o resumo das últimas 24 horas (quedas e quantas foram resolvidas, alertas pelo nome, tempo rodando, internet fora e contas que precisam de atenção). Ele abre aqui no app (se a janela estiver escondida, vem uma notificação do Windows e o resumo abre ao clicar) e é mandado também para o Discord e o Telegram que estiverem ligados. Se o PC estava desligado ou dormindo no horário, o resumo sai quando ele voltar, até 6 horas depois. Os botões **Ver resumo agora** e **Enviar resumo agora** mostram ou mandam as últimas 24 horas na hora, sem esperar.
- **Enquanto você estava fora**: quando você volta ao PC depois de 2 horas ou mais parado (ou com o PC dormindo), o IdleHub mostra um cartão com o que aconteceu com as contas nesse tempo: quedas e quantas foram resolvidas, alertas que dispararam, quanto tempo as contas rodaram, internet que caiu e contas que precisam da sua atenção agora. O tempo é ajustável em **Configurações → Comportamento** (0 desliga) e o botão **Ver atividade** abre a lista completa. Se a janela estiver escondida perto do relógio, o cartão espera por você.
- O IdleHub agora guarda um registro do que acontece com as contas (quedas, recargas, alertas, logout, internet) em `events.jsonl`, na pasta de dados, por 7 dias, só neste PC e sem links nem texto das páginas.
- **Reconectando preso**: se o jogo ficar com a tela de "Reconectando…" por mais de 3 minutos seguidos, o IdleHub recarrega a conta sozinho. Enquanto isso, ela aparece como **Reconectando…**, sem recarregar antes da hora. Passa pelas mesmas regras de segurança das outras recargas (sem internet não recarrega, e se a conta cair 5 vezes em 10 minutos o IdleHub desiste e avisa).
- Os textos que indicam isso já vêm preenchidos nos jogos prontos e podem ser editados na tela do jogo, em **Textos de reconectando**.
- **Atalhos de teclado**, valem com a janela do IdleHub em foco, até com o cursor dentro de um jogo ou do Painel: **Ctrl + 1 a 9** vai para a conta 1 a 9 da tela, **Ctrl + Tab** e **Ctrl + Shift + Tab** vão para a próxima e a anterior, **F5** recarrega a conta aberta e **Ctrl + M** deixa todas as contas sem som (ou libera o som). A lista fica em **Configurações → Atalhos de teclado**.
- **Avisos no celular (Discord)**: cole o link de um webhook do Discord em **Configurações → Avisos no celular** e o IdleHub manda para o canal os mesmos avisos do Windows (conta que caiu, alerta disparado, sem internet…). Tem o botão **Enviar teste** para conferir. Não usa servidor nosso: o IdleHub fala direto com o Discord. O interruptor vale mesmo com as notificações do Windows desligadas.
- **Avisos no celular (Telegram)**: crie um bot no **@BotFather** (`/newbot`), cole o token em **Configurações → Avisos no celular → Telegram**, abra o seu bot e mande `/start`. O IdleHub descobre a conversa sozinho (botão **Procurar conversa**) e manda os mesmos avisos do Windows, com o título em negrito. Tem o botão **Enviar teste**. Sem servidor nosso, e o interruptor vale mesmo com as notificações do Windows desligadas.
- O link do webhook e o token do bot do Telegram ficam criptografados neste PC (arquivo `secrets.json`, protegido pelo Windows) e nunca aparecem de novo na tela, no `config.json` nem nos registros.

### Mudanças
- O limite de memória (**Otimizar se a conta passar de (MB)**, 1500 por padrão) agora **otimiza** a conta em vez de só recarregar a página: recarregar no mesmo processo quase não devolvia memória. Passou a valer só para conta funcionando bem, e não manda mais notificação (só aparece na Atividade).

### Correções
- "Abrir junto com o Windows" funciona com o IdleHub aberto pelo `npm start`: antes, ao ligar o PC, abria uma janela vazia do Electron no lugar do IdleHub. A entrada errada é corrigida sozinha na próxima vez que o IdleHub abrir.

## 26/11/2026

### Novidades
- Os jogos não abrem mais janelas e anúncios sozinhos: só abre o que você clicou. Downloads só com clique, e programas (`.exe` e parecidos) nunca são baixados. O login com Google continua funcionando.
- Quando o PC volta da suspensão, o IdleHub recarrega as contas sozinho (uma de cada vez) para elas não ficarem paradas.
- Quando o jogo avisa que a conta foi aberta em outro lugar (outra aba, celular ou outro PC), o IdleHub não recarrega mais por cima e derruba a outra sessão: ele pausa o watchdog daquela conta por 10 minutos e avisa. A conta aparece como **Aberta em outro lugar**.
- Os textos que indicam isso já vêm preenchidos nos jogos prontos e podem ser editados na tela do jogo, em **Textos de conta aberta em outro lugar**. Recarregar a conta à mão, ou dormir e acordar, tira a pausa.
- **Sem internet**: quando a internet do PC cai, as contas ficam com o status "Sem internet" em vez de recarregar sem parar, e você recebe um aviso só (não um por conta). Quando a internet volta, elas recarregam sozinhas.
- **Jogo fora do ar**: se o site do jogo cair (erros 520 a 527 do Cloudflare ou página que não abre), a conta fica como "Jogo fora do ar" e tenta de novo sozinha, esperando cada vez mais (30 s, 1 min, 2 min… até 15 min). Você é avisado uma vez, dizendo que o problema não é do IdleHub.
- **Verificação do Cloudflare**: a tela "Verificando se você é humano" não é mais recarregada em loop. A conta fica como "Verificação" para dar tempo de ela passar sozinha; se demorar mais de 2 minutos, o IdleHub avisa para você abrir a conta e clicar na caixa.
- **Conta que cai várias vezes**: se uma conta cair 5 vezes em 10 minutos, o IdleHub para de recarregar e avisa ("Precisa de atenção"). Recarregar à mão, voltar à página inicial ou dormir e acordar a conta recomeça a contagem.

### Mudanças
- O IdleHub ganhou a mesma cara do Painel: mesmos botões, janelas, ícones, fonte Montserrat e o laranja como cor de destaque.
- Botões, ícones e fonte vêm junto com o app: a janela funciona mesmo sem internet.
- Confirmações (remover conta, excluir jogo) agora são janelas do próprio IdleHub, com o que vai acontecer explicado.
- Respostas rápidas aparecem no topo da janela (ex.: "Configurações salvas.").
- O IdleLive agora vive dentro do IdleHub: as novidades dele chegam pelas atualizações do IdleHub.

### Correções
- IdleLive aberto pelo `iniciar.bat` de dentro da pasta do IdleHub não instala mais a versão do IdleLive avulso por cima do código do IdleHub.

## 25/11/2026

### Novidades
- Primeira versão do IdleHub: várias contas de cada jogo idle numa janela só, cada uma com o próprio login.
- PokeIdle (4 contas), LoLdle (5) e One Piece Idle (2) já vêm prontos, com o link. Qualquer outro jogo de navegador entra pelo botão **+**.
- Watchdog: recarrega sozinho a conta que trava, fica em branco, cai ou passa do limite de memória, e avisa quando a conta sai do login.
- Contas dormindo: param sem gastar memória e o login continua salvo.
- Alertas: avisam quando uma palavra aparece no jogo ou quando um número passa de um valor, por notificação do Windows e na lista de **Atividade**.
- **Painel**: o IdleLive (pontos da Twitch e da Kick, votos e histórico) roda dentro do IdleHub. As contas dos jogos continuam rodando enquanto você usa o Painel.
- **Configurações → Importar dados do IdleLive** traz as contas, canais e histórico do IdleLive avulso.
- Instalador para Windows, atualização automática, ícone perto do relógio e opção de abrir junto com o Windows.

### Correções
- Login com Google dentro das contas: não pede mais chave de segurança e não é mais recusado como "navegador não seguro".
- Contas escondidas rodam a 30 FPS em vez de 5, para jogos que contam o progresso por quadro não ficarem mais lentos.
