# Especificação de Projeto: Launcher Web Unificado (YouTube & Twitch)

Documento de referência com a definição do produto, escopo mínimo (MVP), regras do motor de fusão de canais, arquitetura modular e diretrizes técnicas para hospedagem estática no **GitHub Pages**.

---

## 1. Visão Geral do Projeto

Um hub web autenticado que reúne inscrições, canais seguidos e transmissões ao vivo da **Twitch** e do **YouTube** em uma única interface limpa, rápida e personalizável, com suporte a **fusão inteligente de canais** para criadores que fazem multistream.

* **Hospedagem alvo:** GitHub Pages (`https://<usuario>.github.io/<repositorio>/`)
* **Natureza da aplicação:** 100% Client-Side (HTML, CSS e JavaScript modular puro, sem backend próprio).

---

## 2. Escopo Mínimo (MVP)

O foco da primeira versão é entregar autenticação funcional, persistência de preferências por conta, navegação fluida entre plataformas e reprodução integrada.

### 2.1 Autenticação e Conta
* **Login via OAuth 2.0 (Client-Side):**
  * **Twitch:** Implicit Grant Flow (`response_type=token`), capturando o `access_token` via hash da URL e limpando-o imediatamente com `history.replaceState`.
  * **Google / YouTube:** Google Identity Services (GIS) com escopo `youtube.readonly`.
    * O token dura cerca de 1 hora e não existe refresh token no client-side; a renovação exige um clique do usuário (botão "Reconectar YouTube").
    * `youtube.readonly` é um escopo sensível: sem verificação do app pelo Google, o acesso fica restrito aos usuários de teste cadastrados e aparece o aviso de "app não verificado".
* **Modelo de Identidade:** O usuário pode entrar com Twitch **ou** Google como conta principal e vincular a segunda plataforma nas configurações (sem obrigar ambos os logins no primeiro acesso).

### 2.2 Persistência de Dados por Conta
* Armazenamento local indexado pelo identificador único da conta logada (`localStorage`, ex.: `launcher_profile_<platform>_<user_id>`).
* **Dados salvos por perfil:**
  * Lista de canais seguidos/favoritados e canais adicionados manualmente.
  * Mapa de fusões manuais e exceções ("nunca fundir").
  * Cache de metadados de fusão (válido por 7 dias).
  * Preferências de layout e última aba ativa.
* **Portabilidade:** Botões para **Exportar** e **Importar** perfil completo em arquivo `.json`.

### 2.3 Tela Inicial (`index.html`) — Três Modos de Visualização
* **Modo Ambos (Unificado):** Exibe os canais seguidos de ambas as plataformas em uma única grade, unificando canais fundidos em um único card e priorizando transmissões ao vivo no topo.
* **Modo Twitch:** Filtra apenas canais com presença na Twitch (incluindo fundidos, direcionando a abertura para o player da Twitch).
* **Modo YouTube:** Filtra apenas canais com presença no YouTube (direcionando a abertura para o player do YouTube).

### 2.4 Sistemas Básicos de Reprodução (`player.html`)
* Incorporação oficial via **Twitch Embed** e **YouTube IFrame API**.
* Exibição do chat oficial da plataforma ativa com opção de recolher/expandir.
* Controles básicos para alternar a fonte de transmissão (Twitch $\leftrightarrow$ YouTube) em canais fundidos.

---

## 3. Motor de Fusão de Canais (`fusion.js`)

Recurso central do launcher para evitar cards duplicados quando um mesmo criador transmite ou mantém presença nas duas plataformas.

### 3.1 Hierarquia de Decisão (Prioridade Estrita)

```text
[1. Regra Manual Existente?] ──(Sim)──> Aplica vínculo manual (ignora regras automáticas)
       │ (Não)
       ▼
[2. Extrai links e @ da aba "Sobre" (Bio) de ambos os canais]
       │
       ├── Apenas um ou ambos apontam um para o outro sem conflito ──> Funde o par
       │
       ├── Há conflito (apontam para canais diferentes) ──> Compara inscritos/seguidores
       │                                                     e vincula ao de maior alcance
       │
       └── Nenhum possui link/@ da outra plataforma ──> [3. Fallback: Nome / Handle]
```

#### Detalhamento das Regras
1. **Prioridade 1 — Vínculo Manual (Override Absoluto):**
   * Se existir uma regra manual salva pelo usuário, ela sempre prevalece sobre qualquer detecção automática.
   * Suporta também a marcação explícita **"Nunca Fundir"** para evitar falsos positivos entre criadores homônimos.
2. **Prioridade 2 — Links e Menções (`@`) na Aba "Sobre" (Bio):**
   * O parser analisa a descrição/links do perfil buscando URLs (`twitch.tv/...`, `youtube.com/@...`, `youtube.com/channel/...`, `youtube.com/c/...`) e menções contextualizadas (`Twitch: @...`, `YT: @...`).
   * **Limitação das APIs:** nem a YouTube Data API nem a Twitch Helix expõem os links personalizados da aba "Sobre" (botões de redes sociais). O parser trabalha apenas sobre o texto da descrição (`snippet.description` no YouTube, `description` em `/users` na Twitch). Criadores que só usam os botões caem no fallback por nome ou dependem de vínculo manual.
   * **Desempate por Alcance:** Caso ambos os canais possuam links divergentes (ex.: um canal principal e um canal de cortes apontando para a mesma Twitch), o motor consulta `subscriberCount` (YouTube) e `followers.total` (Twitch) e vincula ao canal com **maior número de inscritos/seguidores**. O total de seguidores da Twitch só é consultado para os canais envolvidos em conflito.
3. **Prioridade 3 — Fallback por Nome / Handle:**
   * Executado **somente** quando nenhum dos canais possui link ou `@` da outra plataforma na bio.
   * Normaliza os nomes (remove espaços, `_`, `.`, `-` e sufixos comuns como `tv`, `live`, `oficial`, `br`, em minúsculas) e funde se houver correspondência exata.

### 3.2 Experiência Visual e Controle do Usuário
* **Card Fundido:** Exibe badge duplo (Twitch + YouTube) com ícone de vínculo e tooltip indicando o critério usado (*"Fusão manual"*, *"Fundido via link na bio"* ou *"Fundido por nome"*).
* **Ajuste Rápido:** Modal por canal permitindo forçar vínculo manual (colando URL ou `@handle`) ou desfazer uma fusão automática.

---

## 4. Funcionalidades Extras (Pós-MVP / Fase 2)

Recursos planejados para evolução após a estabilização do MVP:

### 4.1 Customização de Layout
* **Presets de Visualização:** *Padrão (Player + Chat lateral)*, *Modo Teatro (Chat recolhido)*, *Multi-Stream (Grade 2x2 para assistir múltiplas lives simultâneas)* e *Modo Economia/AFK (áudio ou baixa resolução com consumo mínimo de CPU/RAM)*.
* **Ajuste Livre:** Redimensionamento arrastável da largura do chat, inversão de lado do chat (esquerda/direita) e densidade dos cards na home (compacto, padrão ou com preview).
* **Temas:** Variáveis CSS para tema escuro neutro, AMOLED, tema dinâmico por plataforma ativa ou cores personalizadas.

### 4.2 Recursos Avançados de Transmissão e Chat
* **Dual-Chat / Chat Híbrido:** Exibir chats da Twitch e do YouTube lado a lado, em abas rápidas ou mesclados em uma única timeline com tags `[TW]` e `[YT]`.
* **Notificações Web:** Alerta discreto no navegador quando um canal favoritado ou fundido iniciar uma transmissão.
* **Filtros Inteligentes:** Separar lives de vídeos recentes na aba do YouTube e ocultar categorias específicas ou reruns.
* **Sincronização em Nuvem Opcional (Sem Backend):** Backup automático do perfil JSON em um **GitHub Gist privado** (via Personal Access Token do usuário) ou Firebase/Supabase gratuito.

---

## 5. Diretrizes Técnicas para o GitHub Pages

1. **Parâmetros de Domínio nos Embeds:**
   * **Twitch (Vídeo e Chat):** Exige `&parent=<hostname>` (ex.: `parent=seu-usuario.github.io` e `parent=localhost` em desenvolvimento), resolvido dinamicamente via `window.location.hostname`.
   * **YouTube Live Chat:** Exige `&embed_domain=${window.location.hostname}`.
2. **Caminhos Relativos e Navegação:**
   * Utilizar sempre caminhos relativos (`./js/auth.js`, `./player.html`) para funcionar corretamente em subdiretórios (`usuario.github.io/repositorio/`).
   * Manter páginas HTML reais (`index.html` e `player.html`) com parâmetros via query string (`?channel=...&platform=...`) para evitar erros `404` ao recarregar a página no GitHub Pages.
3. **Gestão de Cotas da YouTube Data API v3:**
   * Evitar chamadas repetidas a `search.list` (100 unidades/req) para checagem de status ao vivo.
   * Aplicar cache local de status por **3 a 5 minutos**.
   * **Detecção de live sem `search.list`:** `playlistItems.list` na playlist de uploads (`UU` + ID do canal sem o prefixo `UC`, 1 unidade por canal), seguido de `videos.list` em lotes de 50 IDs (1 unidade por lote), verificando `snippet.liveBroadcastContent === "live"`. O mesmo `videoId` alimenta o embed do live chat, que exige o ID do vídeo.
   * Como o custo cresce com o número de canais, a checagem de live no YouTube roda apenas para canais **favoritados**. Na Twitch, `streams/followed` cobre todos os canais seguidos numa chamada paginada.
   * Os feeds RSS públicos (`feeds/videos.xml`) não enviam cabeçalho CORS e não podem ser lidos direto do navegador. Ficam como opção futura via proxy próprio (ex.: Cloudflare Worker gratuito).
4. **Redirect URIs OAuth:**
   * Registrar tanto a URL de produção (`https://<usuario>.github.io/<repositorio>/`) quanto o ambiente local (`http://localhost:5500` / `http://127.0.0.1:5500`) nos painéis da Twitch Developer Console e Google Cloud Console.

---

## 6. Estrutura de Pastas Sugerida

```text
/
├── index.html          # Tela inicial (Abas: Ambos | Twitch | YouTube + Grade)
├── player.html         # Tela de reprodução (Player + Chat + Controles de Fusão/Layout)
├── css/
│   ├── theme.css       # Variáveis CSS de cores, temas e dimensões de layout
│   └── main.css        # Estilos da grade responsiva, cards e player
└── js/
    ├── config.js       # Client IDs (Twitch e Google) e constantes globais
    ├── auth.js         # Fluxos OAuth client-side, tokens e dados do usuário
    ├── api.js          # Chamadas Helix (Twitch) e Data API v3 (YouTube), paginação e lotes
    ├── storage.js      # Persistência por conta no localStorage + Export/Import JSON
    ├── fusion.js       # Motor de fusão (Manual > Bio/Links > Alcance > Nome)
    ├── home.js         # Renderização da home, filtros de abas e cache de status
    └── player.js       # Controle dos embeds, troca de fonte e layout do chat
```
---

## Atualização: estrutura de páginas

* `index.html`: tela de escolha (Twitch, YouTube ou Ambos).
* `twitch.html` e `youtube.html`: tela inicial de cada plataforma, com login próprio, lista de canais e lives (`js/platform.js`). O clique em um canal abre a página do canal.
* `ambos.html`: visão unificada com o motor de fusão (`js/home.js`, `js/fusion.js`).
* `channel.html`: página do canal, com a live atual em destaque e duas abas: **Lives** (transmissões passadas e agendadas) e **Vídeos** (uploads e destaques). Aceita `?tw=login`, `?yt=channelId` ou os dois, com alternância de plataforma.
* `player.html`: reproduz live (com chat) ou vídeo gravado (sem chat, pois o replay do chat não é incorporável).
* O login da Twitch sempre volta para `index.html` (a URL de redirect registrada); `auth.js` guarda a página de origem e devolve o usuário para ela.
* No YouTube, a lista de uploads vem de `playlistItems` e a separação entre live e vídeo usa `liveStreamingDetails`. Na Twitch, `videos?type=archive` alimenta as lives e `upload`/`highlight` os vídeos.
* **Chat da Twitch:** o iframe de chat embutido perde o login a cada recarga (cookies de terceiros particionados), então o launcher usa um chat próprio via IRC da Twitch (`js/twitchchat.js`) com o token do usuário. Exige os escopos `chat:read` e `chat:edit`; sem eles, entra como leitor anônimo e oferece reconectar. Não renderiza emotes de terceiros (7TV/BTTV). O botão "Chat em janela" continua como plano B, e o YouTube segue com o chat embutido.
