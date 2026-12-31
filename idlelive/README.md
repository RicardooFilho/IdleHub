# IdleLive

Painel local para quem joga jogos idle com várias contas e ganha bônus assistindo lives de streamers parceiros. Ele cuida disso na **Twitch** e na **Kick** por você.

- **Twitch:** mostra quais parceiros estão ao vivo e até 4 contas suas juntam **pontos do canal** neles sozinhas. Com esses pontos você resgata o bônus de XP do jogo.
- **Kick:** mostra quais parceiros estão ao vivo e até 4 contas suas juntam **pontos do canal** neles em segundo plano, como na Twitch.

Tudo roda no seu próprio PC. Nada é enviado para servidores de terceiros além da própria Twitch e da Kick.

## O que ele faz

**Twitch**
- A cada minuto vê quais parceiros estão ao vivo e quantas pessoas estão assistindo. Isso funciona sem vincular conta.
- Vincula até 4 contas com o login oficial da Twitch, por código. Ele nunca pede a sua senha, e renova o login sozinho.
- **Pontos do canal:** cada conta junta pontos nos canais oficiais ao vivo. Ela "assiste" até 2 lives por vez (o máximo que a Twitch conta por conta), escolhidas pelos saldos dela, e pega o bônus sozinha. Primeiro ela assiste uns 7 minutos de cada live nova, para manter a sequência (watch streak, que dá de 300 a 450 pontos extras). No resto do tempo, fica nas lives onde já tem mais pontos.
- Age como uma pessoa: descansa das 5h às 8h (Brasília, uns 12% a menos de pontos; dá para desligar em **Configurações → Geral**), pega baús e Momentos depois de alguns segundos, e cada conta age num momento diferente.
- Pega os **Momentos** dos canais oficiais e o baú assim que a Twitch avisa.
- Entra nas **raids** de um canal oficial para outro canal oficial, se a conta estava assistindo quem fez a raid.
- **Segue todos os canais da lista**, um por vez a cada 3 a 10 minutos (só uma vez por canal: se você deixar de seguir, a conta não segue de novo).
- **Loja do canal:** o botão de loja ao lado de cada canal mostra as recompensas do streamer (descrição e preço) e resgata pela conta que você escolher, sempre com confirmação.
- O botão **▶** ao lado de cada canal abre a live no navegador, na conta certa, para resgatar por lá.
- Mostra o saldo em todos os canais da lista, ao vivo ou offline, quanto subiu desde que o painel abriu e quantos bônus foram pegos.

**Kick**
- Mostra o status ao vivo e o número de espectadores dos parceiros (pela API oficial, se você criar o app da Kick, ou canal por canal sem ele).
- **Pontos do canal:** até 4 contas, cada uma "assiste" até 2 lives por vez em segundo plano, sempre as lives onde ela tem mais pontos. Na Kick os pontos vêm do tempo assistido e de um bônus ao seguir o canal.
- Mesmas travas da Twitch: descanso das 5h às 8h (Brasília), tempos aleatórios e poucas leituras de saldo.
- **Segue todos os canais da lista** aos poucos, como na Twitch.
- **Loja do canal:** como na Twitch, o botão de loja mostra as recompensas do Pokeidle e resgata pela conta que você escolher, sempre com confirmação.
- O botão **▶** abre a live no navegador, no perfil da conta, para resgatar por lá.

**Painel**
- Menu lateral com **Visão geral** (pontos de hoje, contas que precisam de você, cada jogo ao vivo e a semana), os jogos (**Pokeidle** e **LoLdle**, cada um com as abas **Twitch** e **Kick**), **Histórico** (pontos por dia e de onde vieram) e **Configurações**.
- **Configurações → Jogos** liga e desliga o Pokeidle e o LoLdle. Jogo desligado some do menu, da Visão geral e do Histórico, e as contas dele param até você ligar de novo. Nada é apagado.
- No topo, o ícone de inseto 🐞 lista os erros da Twitch e da Kick, e o de presente 🎁 lista os baús, Momentos, raids, follows e resgates, dos últimos 30 dias.
- Avisos no topo quando algo para de funcionar (conta para vincular de novo, Twitch recusando pedidos, conexão caída). No celular, ele vira uma gaveta no botão ☰.

**Geral**
- Tem a opção **Iniciar com o Windows**, que abre o painel minimizado quando o PC liga.
- O botão **Reiniciar servidor** fecha e abre o servidor de novo, para carregar atualizações sem fechar a janela preta.
- O botão **Hub** leva direto para o hub do jogo.
- Avisa quando sai versão nova e se atualiza com um clique (veja [Atualizar](#atualizar)).

## Do que você precisa

- Windows 10 ou 11.
- [Node.js](https://nodejs.org) versão 22 ou mais nova (na 20 o painel abre, mas as contas da Kick não juntam pontos e a Twitch fica sem Momentos, raids e o motivo dos pontos no histórico). Baixe a versão **LTS** e vá clicando em "Avançar".
- Internet: além da Twitch e da Kick, o visual do painel (componentes Web Awesome e fonte Montserrat) carrega da internet.
- Google Chrome, Brave ou Microsoft Edge, só para o botão **▶** abrir as lives no perfil de cada conta. O Edge já vem no Windows. O Firefox não é compatível.

## Instalação

1. Baixe o **IdleLive.zip** da [release mais nova](https://github.com/RicardooFilho/idlelive/releases/latest) e extraia numa pasta (por exemplo, em Documentos).
2. Dê dois cliques em **`iniciar.bat`**.
   Vai abrir uma janela preta (o servidor) e o painel no navegador, em http://localhost:3000.
   Deixe a janela preta aberta. Pode minimizar.
   Se o Node.js não estiver instalado, o `iniciar.bat` avisa e abre o site para baixar.

Não precisa rodar `npm install`: o projeto não tem dependências.

## Atualizar

O painel procura versão nova sozinho (a cada 6 horas) e mostra um aviso no topo quando sai uma. Clique em **Atualizar agora**: ele baixa a versão nova do GitHub, troca os arquivos do programa e reinicia sozinho. Suas contas, canais e histórico continuam. Também dá para procurar na hora em **Configurações → Procurar atualização**.

A lista de parceiros se atualiza junto: ao abrir a versão nova, entram os canais que viraram parceiros e saem os que deixaram de ser. Canais que você adicionou ou tirou à mão continuam do seu jeito.

**Baixou com `git clone` ou pelo "Download ZIP" do botão verde?** Faça a troca uma vez só: baixe o **IdleLive.zip** da release, extraia numa pasta nova e copie da pasta antiga para a nova os arquivos da tabela em [Seus dados e segurança](#seus-dados-e-segurança) e o `config.json`. Depois disso, as atualizações são pelo botão. Numa pasta com git o painel só avisa da versão nova, sem instalar, para não bagunçar o repositório.

## Primeiros passos

### Twitch
1. Em **Pokeidle → Twitch**, em **Pontos do canal**, clique em **+ Vincular conta**.
2. Vai aparecer um link e um código. Abra o link **numa janela anônima**, para não confirmar na conta errada.
3. Entre na conta da Twitch que vai juntar os pontos e confirme o código.
4. Repita para cada conta, até 4.

Pronto. As contas juntam pontos sozinhas quando os parceiros estiverem ao vivo.

Para o botão **▶** abrir a live já logada na conta certa: crie um perfil no navegador (Chrome, Brave ou Edge) para cada conta, entre na Twitch com ela e escolha esse perfil em **Configurações → Navegador e perfis**.

### Kick
A Kick não tem login por código: cada conta entra pelo **token** dela, que fica no navegador.
1. Em **Pokeidle → Kick**, em **Pontos do canal**, clique em **+ Adicionar conta**.
2. Mostre a barra de favoritos (**Ctrl+Shift+B**) e arraste o botão **⚡ Enviar para o IdleLive** para ela. Só na primeira vez (em cada navegador ou perfil).
3. Abra **kick.com** no perfil da conta, já logado, e clique no favorito **Enviar para o IdleLive**. O painel abre e pergunta em qual jogo a conta vai entrar (**Pokeidle**, **LoLdle**, **One Piece**, **CraftIdle**, **NarutoIdle** ou **DigiIdle**, com mais de um ligado). Repita para cada conta: até 4 no Pokeidle, até 5 no LoLdle, até 2 no One Piece, até 4 no CraftIdle, no NarutoIdle e no DigiIdle.

Se o favorito não funcionar, dá para fazer à mão: no kick.com aperte **F12** → aba **Application** → **Cookies → https://kick.com**, copie o valor de `session_token` e cole na janela **Adicionar conta**.

O token fica só no seu PC, no `kick.json`. Não mostre ele para ninguém: quem tem o token entra na conta. Se o card mostrar **Token recusado**, pegue um token novo do mesmo jeito e use **Trocar token**.

### LoLdle
O bônus do LoLdle vem de estar no **chat** das lives dos parceiros da Twitch.
1. Em **LoLdle → Twitch**, clique em **+ Vincular conta** e confirme o código, como no Pokeidle. Pode ser a mesma conta do Pokeidle. Até 5 contas.
2. As contas entram em silêncio no chat dos canais ao vivo e saem quando a live acaba. Não mandam mensagem.
3. No jogo, ligue a conta da Twitch (Bônus da Twitch) para ele te encontrar no chat.

Na **Kick**, o LoLdle funciona igual ao Pokeidle na Kick:
1. Em **LoLdle → Kick**, adicione os canais parceiros do LoLdle na Kick (campo **Adicionar canal**).
2. Clique em **+ Adicionar conta** e cole o token da conta, do mesmo jeito do Pokeidle. Até 5 contas. Use contas **diferentes** das do Pokeidle na Kick: a Kick só conta 2 lives por conta, então a mesma conta não entra nos dois jogos.
3. As contas assistem em segundo plano e juntam os pontos do canal. O botão da loja mostra as recompensas do LoLdle para resgatar por aqui.
4. **Resgate automático (opcional, desligado por padrão):** no card da conta, clique em **Ajustar** ao lado de **Resgate automático**, escolha a recompensa do LoLdle (ex.: o bônus de XP), o **canal** (ou qualquer live que a conta estiver assistindo) e **quando**: uma vez em cada live, ou de tempos em tempos (a cada 15 min até 24 h, ex.: o boost de XP a cada 1 h). A conta resgata sozinha só essa recompensa, com uma pequena espera antes; o canal escolhido precisa estar ao vivo. Se a recompensa pede um texto (como o nick no jogo), preencha o campo **Texto**. Resgatar sozinho pode ir contra as regras do canal ou da Kick: use por sua conta.

### One Piece
Funciona igual ao Pokeidle, com contas e canais próprios:
1. Em **One Piece → Twitch** e **One Piece → Kick**, adicione os canais parceiros do One Piece (campo **Adicionar canal**).
2. Na Twitch, clique em **+ Vincular conta** e confirme o código (até 2 contas). Na Kick, clique em **+ Adicionar conta** e cole o token (até 2 contas).
3. Use contas **diferentes** das do Pokeidle (e, na Kick, também das do LoLdle): cada plataforma só conta 2 lives por conta, então a mesma conta não entra em dois jogos.

### CraftIdle e NarutoIdle
Funcionam igual ao One Piece, cada um com contas e canais próprios. Os dois já vêm com os canais parceiros da Twitch e da Kick.
1. Em **Craft → Twitch** (o CraftIdle) ou **Naruto → Twitch** (o NarutoIdle), clique em **+ Vincular conta** e confirme o código (até 4 contas em cada jogo).
2. Em **Craft → Kick** ou **Naruto → Kick**, clique em **+ Adicionar conta** e cole o token (até 4 contas em cada jogo).
3. As contas assistem em segundo plano até 2 lives dos parceiros e juntam os pontos do canal. A loja mostra as recompensas do jogo, e o **Resgate em lote** pede vários bônus de uma vez (CraftIdle: XP, Mineração e Drop de 1 h; NarutoIdle: XP, Selamento e Desperto de 5 h).
4. Use contas **diferentes** das dos outros jogos em cada plataforma: cada uma só conta 2 lives, então a mesma conta não entra em dois jogos.

### DigiIdle
Funciona igual ao LoLdle: na Twitch, o bônus vem de estar no **chat** das lives dos parceiros; na Kick, dos **pontos do canal**.
1. Em **Digimon → Twitch** (o DigiIdle), clique em **+ Vincular conta** e confirme o código. Pode ser a mesma conta de outro jogo. Até 4 contas.
2. As contas entram em silêncio no chat dos parceiros ao vivo e saem quando a live acaba. Não mandam mensagem.
3. Em **Digimon → Kick**, clique em **+ Adicionar conta** e cole o token (até 4 contas). Elas assistem em segundo plano e juntam os pontos do canal; o botão da loja mostra as recompensas para resgatar. Use contas da Kick diferentes das dos outros jogos.

Opcional: em **Configurações → App da Kick**, cole o Client ID e o Client Secret de um app da Kick (**kick.com → Configurações → Desenvolvedor**, Redirect URL `http://localhost`). Com ele, o painel vê quem está ao vivo num pedido só, em vez de canal por canal.

### Lista de parceiros
O painel já vem com os parceiros atuais e as atualizações trazem os novos (e tiram os que saíram). Se quiser mexer antes, use o campo **Adicionar canal** em cima de cada lista. Para remover, clique no **✕** do canal.

## Seus dados e segurança

Esses arquivos são criados na pasta do projeto e **nunca devem ser enviados para ninguém**:

| Arquivo | O que guarda |
|---|---|
| `kick.json` | Tokens das contas da Kick (do Pokeidle, do LoLdle, do One Piece, do CraftIdle, do NarutoIdle e do DigiIdle), app da Kick, navegador escolhido e o resgate automático do LoLdle |
| `stats.json` | Histórico de pontos por dia, dos últimos 30 dias |
| `points.json` | Login das contas de pontos do canal (tokens) |
| `lolidle.json` | Login das contas do LoLdle, que ficam no chat (tokens) |
| `onepiece.json` | Login das contas de pontos do One Piece na Twitch (tokens) |
| `craftidle.json` | Login das contas de pontos do CraftIdle na Twitch (tokens) |
| `narutoidle.json` | Login das contas de pontos do NarutoIdle na Twitch (tokens) |
| `digiidle.json` | Login das contas do DigiIdle, que ficam no chat (tokens) |
| `eventos.jsonl` | Erros e baús/Momentos/raids dos últimos 30 dias (as listas do topo) |

Se você usava uma versão antiga, o `accounts.json` (contas do chat) e o `votes.json` (da antiga página Votar) não são mais usados e podem ser apagados.

Eles já estão no `.gitignore`. O painel só aceita conexões do próprio PC (`127.0.0.1`), então ninguém na sua rede consegue abrir ele.

## Perguntas frequentes

**Pesa no PC?**
Quase nada. As contas de pontos não baixam o vídeo das lives, só fazem pequenos pedidos de tempos em tempos.

**E se a internet cair?**
O painel percebe em até uns 3 minutos e reconecta sozinho quando a internet voltar.

**Uma conta de pontos aparece "Vincule de novo". O que faço?**
O login dela expirou ou foi cancelado na Twitch. Clique em **Vincular de novo** no card e confirme o código.

**Aparece "porta 3000 em uso".**
O painel já está aberto em outra janela preta. Use essa, ou feche ela antes de abrir de novo.

**O PowerShell bloqueia o `npm start`.**
Use o `iniciar.bat`, que não depende disso.

## O que ele não faz (de propósito)

- Não resgata nada sozinho. O resgate é sempre com você: pela loja do painel (Twitch e Kick), com confirmação, ou pelo botão **▶**, na live.

## Para desenvolvedores

Node.js puro (ES modules), sem dependências no servidor. O painel usa o [Web Awesome](https://webawesome.com) 3.14.0 (licença MIT) e a fonte Montserrat, carregados de CDN com versão fixa, sem build.

```
server.js              servidor HTTP do painel + orquestração
public/index.html      o painel (HTML/CSS/JS num arquivo só, com Web Awesome)
public/favicon.ico     ícone do IdleLive
src/twitch.js          login por código, tokens e status das lives (GQL, sem login)
src/points.js          pontos do canal: minutos assistidos, baús, Momentos e conexão em tempo real (PubSub)
src/kick.js            API da Kick: lives, números do canal, conta, saldo e token de espectador
src/kickpoints.js      pontos do canal na Kick (Pokeidle e LoLdle): conexão de espectador e saldos
src/lolidle.js         LoLdle: contas da Twitch no chat das lives dos parceiros
src/chat.js            conexão de chat da Twitch (IRC), sem mandar mensagem
src/human.js           travas comuns às duas plataformas (descanso, tempos aleatórios)
src/browser.js         navegadores (Chrome, Brave, Edge), perfis e o botão ▶
src/stats.js           histórico de pontos por dia (stats.json)
src/events.js          erros e baús/Momentos/raids dos últimos 30 dias (eventos.jsonl)
src/autostart.js       atalho "Iniciar com o Windows"
src/store.js           leitura e gravação dos arquivos .json, limites de contas e jogos ligados
src/update.js          atualizador: procura a release nova no GitHub e troca os arquivos
test/*.test.js         testes automatizados (node:test, sem dependências)
scripts/check.js       confere a sintaxe de todos os .js
scripts/release-notes.js  texto da release, tirado do CHANGELOG.md
.github/workflows/     CI (sintaxe e testes no Node 20, 22 e 24 a cada push) e release (a cada tag v*)
parceiros.json         listas de parceiros de cada versão (entram no config.json ao abrir)
config.json            seus canais e jogos desligados (games); criado pelo painel, fora do git
```

Para trocar a porta, defina `PORT` antes de iniciar (ex.: `set PORT=3005`).

Para conferir o código: `npm run check` (sintaxe de todos os arquivos) e `npm test` (testes). Os testes não usam internet nem as suas contas: os arquivos de dados ficam numa pasta temporária (`IDLELIVE_DATA_DIR`). O GitHub Actions roda os dois a cada push e pull request.

**Publicar uma versão:** suba o `version` do `package.json` (ex.: `1.1.0`), faça o commit e envie a tag com o mesmo número:

```
git tag v1.1.0
git push origin main v1.1.0
```

O GitHub Actions roda os testes, monta o `IdleLive.zip` (sem `test/`, `scripts/`, `.github/` e os arquivos de agente, marcados com `export-ignore` no `.gitattributes`) e publica a release com as seções do CHANGELOG desde a anterior. Os painéis dos jogadores veem a versão nova em até 6 horas.

Veja o [CHANGELOG.md](CHANGELOG.md) para o histórico de mudanças e o [AGENTS.md](AGENTS.md) para as regras do projeto.
