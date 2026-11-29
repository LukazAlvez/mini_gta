# Capim Dourado

Jogo de ação **2.5D (HD-2D)** com câmera de cima, inspirado em GTA e ambientado em **Palmas, Tocantins**, com modo cooperativo em rede local (LAN) para **até 4 jogadores**.

## Destaques

- **🎱 Sinuca nos bares + 📻 Jukebox por YouTube (`PC do Bar`)**: em bares com mesa de sinuca ou balcão, entre na modal de sinuca (modos `vs_ai`, `1v1`, `2v2` e `ffa` com regras de Bola 8, apostas, bots e física autoritativa) ou gerencie a música do bar via YouTube (fila, pausa, skip, volume das caixas).
- **🚀 App Mode dedicado, câmera 3ª pessoa/cockpit 1ª pessoa e áudio/visual em constante evolução**: janela dedicada com atalho (`F11` / `Alt+Enter`) e botão de tela cheia; câmera alterna pela `V`; céu dinâmico, pulo dinâmico, relevo 3D, física de rampa, sons de motor por categoria/marchas/volume, som de batida e áudio rural.
- **🚗 Veículo GT86** adicionado à frota 2.5D com renderização procedimental.
- **Cidade-ilha procedural com bairros, semáforos e objetos interativos**: a cada inicialização, o servidor gera uma **nova ilha aleatória** (100% cercada por oceano e praias de areia, determinística pela seed) com malha viária densa e bairros distintos — **Centro** limpo com torres e lixeiras públicas, **Orla/Praia** com calçadão, píer e quiosques, **Centro Comercial/Feira**, **Vila Residencial**, **Periferia superdensa** e **Setor Industrial**. Ao entrar em um bairro, um **banner estilo GTA** apresenta o local; cruzamentos das avenidas contam com **semáforos 3D sincronizados**, e **hidrantes**, **sacos de lixo**, **caixas** e **entulho** podem ser quebrados em colisões (com jato d'água nos hidrantes) — além de **colisão física em árvores, postes e caçambas**.
- **Pedestres e trânsito civil vivo**: moradores caminham pelas calçadas (e entram em pânico/fogem com tiros, explosões ou agressões) enquanto motoristas civis circulam pelas avenidas e píer respeitando **semáforos**, curvas e pedestres, reagindo também a **buzinas (`H`)** e **sirenes**.
- **Clima dinâmico, áudio ambiente e combate realista**: transições suaves entre **Ensolarado**, **Nublado**, **Chuva** e **Temporal**, ondas do mar próximas à praia/oceano e grilos à noite, cápsulas de bala ejetadas, faíscas metálicas, marcas de queimadura pós-explosão, marcas/fumaça de pneu em derrapagem, espumas na água e luzes de freio e ré nos veículos.
- **Polícia Militar & Nível de Procurado (1 a 5★)**: crimes contra civis, roubos de viatura e confrontos aumentam seu nível de procurado via `policePlugin`, chamando patrulhas PM armadas com viaturas em perseguição (giroflex e sirenes acesas). Para despistar, saia da linha de visão dos policiais até as estrelas piscarem e zerarem — ou repinte o veículo na **Oficina do Seu Raimundo**!
- **Lojas e Serviços Reais na Ilha (`E`)**:
  - **Moda Cerrado**: customize roupas/acessórios e salve **visuais favoritos** no perfil.
  - **Oficina do Seu Raimundo**: conserte a lataria (`R$ 60`), repinte e despiste a polícia (`R$ 90`), instale kit **Turbo** (`R$ 150`, `+24%` potência/velocidade) ou alterne acessórios (`R$ 40`).
  - **Banca Tática / Posto**: compre **Colete Balístico** (`R$ 120`), recarregue munições (`R$ 50`) e desbloqueie novas armas.
  - **Feira Central & Quiosque da Orla**: compre Pastel com Caldo de Cana (`R$ 35`, `+60 HP`) ou Água de Coco (`R$ 25`, `+40 HP`).
- **Celular estilo GTA 5 (`P`), Seletor de Seed & Qualidade de Vida LAN**: smartphone interativo no canto da tela com **Mapa**, **GPS**, **Bicos & Missões rápidas** (inicie ou cancele missões pelo celular), **Contatos** (Zé Guincho entrega os 9 veículos incluindo a lancha na orla por R$ 50, SAMU 192 restaura vida por R$ 80, Oficina), **Clima**, **Galera LAN** e **Ajustes** (mudo de áudio + **gerador de nova Seed de ilha** sem reiniciar o servidor) — além de **perfil persistente** (`localStorage`), **Chat Rápido (`C` + `1–6`)** e **Pings Cooperativos (`Z` / botão do meio no mapa)** visíveis para toda a sala LAN.
- **Mapa completo da ilha + GPS (`M`)**: mapa interativo em tela cheia exibindo a ilha, bairros, lojas, jogadores, veículos, NPCs, policiais, pings da LAN e missões; clique esquerdo marca GPS, `Shift+Clique` / botão do meio envia ping cooperativo e clique direito limpa.
- **Visual HD-2D e personagens customizáveis**: jogadores, policiais PM fardados e pedestres civis compartilham o sistema modular de sprites **pixel-art 64×64** em camadas, customizável na **tela inicial** (com **Seletor de Seed** e favoritos salvos) e na loja **Moda Cerrado** (`E`), combinado com veículos em **sprite stacking 2.5D** e pós-processamento HD-2D.
- **Arsenal Variado & Drive-by Completo**: motorista e passageiros podem atirar com armas de fogo de dentro dos veículos:
  - **Revólver .38 "Trezoitão"** (`revolver38`) — 6 tiros, preciso e confiável
  - **Garrucha de Dois Canos** (`garrucha`) — 2 tiros pesados em sequência rápida
  - **Espingarda Cartucheira Cal. 12** (`cartucheira`) — 8 chumbos espalhados, forte contra veículos
  - **Pistola 9mm** (`pistola9mm`, `R$ 180`) — 15 tiros semiautomáticos, recarga rápida
  - **Submetralhadora MP-Cerrado** (`submetralhadora`, `R$ 320`) — rajada automática de 30 tiros para perseguições
  - **Facão do Cerrado** (`facao`, `R$ 80`) — corte corpo a corpo sem gastar munição
  - **Coquetel Molotov** (`molotov`, `R$ 140`) — arremessável com zona de fogo contínuo no chão
- **Frota variada 2.5D (+ Motoca e Lancha) com velocímetro e rádio (`G`)**: dirigir conta com física arcade fluida, luzes de freio e ré, marcas/fumaça de derrapagem, giroflex e sirene policial, rádio veicular com 3 estações procedurais + suporte à pasta opcional `music/` (`.mp3`/`.ogg`/`.wav`/`.m4a` ao lado de `CapimDourado.exe`), e **velocímetro retrô** (ponteiro analógico iluminado à noite, `km/h` digital, marchas `R`/`N`/`1`–`5`, luzes espia e barra da lataria):
  - **Uninho Mille** (`uninho`) — compacto quadradinho (às vezes aparece com escada no teto)
  - **Golzinho Bola** (`golzinho`) — ágil e equilibrado
  - **Fuskinha 1300** (`fuskinha`) — traseira solta e lataria resistente
  - **Motoca 160** (`motoca`) — rápida e leva até 1 garupa
  - **Viatura PM** (`viatura`) — sedã policial com giroflex vermelho/azul e sirene (`H`)
  - **Kombi Clássica** (`kombi`) — perua saia-e-blusa alternativa com até 6 lugares
  - **Caminhonete F-1000** (`caminhonete`) — picape com 2 passageiros visíveis na caçamba
  - **Caminhão Baú** (`caminhao`) — caminhão pesado de carga industrial
  - **Lancha da Orla** (`lancha`) — embarcação veloz navegável no oceano ao redor da ilha (embarque na praia/píer)
- **Missões cooperativas e Bicos pelo Celular (`P` → 💼 Bicos)**:
  - *O Fusca do Seu Raimundo* (`fusca_do_raimundo`, Oficina)
  - *Pastel na Orla* (`pastel_na_orla`, Feira Central)
  - *Assalto ao Porto* (`assalto_porto`, Armazém do Porto — fuga com 3★ da Polícia)
  - *Bico: Motoboy Express* (`bico_motoboy`) · *Bico: Racha na Ilha* (`bico_racha`) · *Bico: Limpeza na Periferia* (`bico_faccao`)

---

## Como rodar

> **Requisito:** Node.js LTS (v20+). No Windows PowerShell, se a política de execução bloquear `npm.ps1`, use `npm.cmd`.

### 1. Instalar dependências
```bash
npm install
```

### 2. Modo desenvolvimento (hot reload)
```bash
npm run dev
```
- Cliente Vite: `http://localhost:5173` (acessível na LAN pelo IP da sua máquina na porta `5173`).
- Servidor WebSocket autoritativo: porta `3000`.

### 3. Executável Windows (sem precisar do Node.js)
Você pode abrir o arquivo **`CapimDourado.exe`** diretamente na pasta do projeto (ou copiá-lo para qualquer PC Windows):
- Ele inicia o servidor LAN, mostra os endereços `http://<SEU-IP-LAN>:3000` para os amigos entrarem e abre o navegador automaticamente.
- Opções por linha de comando: `--port=3000`, `--seed=123456` (opcional — sem `--seed`, gera uma nova ilha aleatória), `--friendly-fire`, `--no-open`.
- Para gerar novamente o executável após editar o código:
```bash
npm run build:exe
```

### 4. Hospedar na LAN via Node (produção local)
Compila o cliente e inicia o servidor Node entregando o jogo inteiro em uma única porta:
```bash
npm run host
```
O terminal exibirá os endereços `http://<SEU-IP-LAN>:3000` para os outros 3 amigos abrirem no navegador.
> Se os outros PCs da rede não conseguirem conectar, libere a porta `3000` (ou `5173` no modo dev) no Firewall do Windows.

Variáveis opcionais do servidor:
- `PORT=3000` — porta HTTP/WS
- `SEED=123456` — fixa uma seed específica da ilha (padrão: aleatória a cada execução)
- `FRIENDLY_FIRE=1` — ativa fogo amigo entre jogadores

### 5. Multiplayer Online via Steam (Spacewar — AppID 480)
Para jogar pela internet sem abrir portas no roteador nem usar VPN:
1. Cada jogador abre o cliente da **Steam** logado em uma conta diferente e executa o **`CapimDourado.exe`** (ou `npm run dev` / `npm run host`) em seu próprio PC.
2. No menu inicial (ou no celular **`P` → 👥 Galera & Steam**):
   - **Host:** clique em **Criar Sala Steam** e compartilhe o código gerado (`CD-XXXX`) ou use **Convidar**.
   - **Amigos:** cole o código `CD-XXXX` (ou busque em **Salas Públicas**) e clique em **Conectar**, depois em **Entrar na Sala Online**.
3. O tráfego WebSocket é tunelado automaticamente por P2P / Steam Datagram Relay usando o AppID de teste **480 (Spacewar)**. Se a Steam estiver fechada, o jogo continua funcionando normalmente em modo LAN/Offline.

---

## Controles

| Tecla / Mouse | Ação |
|---|---|
| `W A S D` ou setas | Andar a pé / dirigir veículo |
| `Shift` | Correr mais rápido a pé |
| Botão direito do mouse (segurar) | Mirar (a pé ou drive-by no veículo) |
| Clique esquerdo | Atirar / atacar (inclusive drive-by) |
| `F` | Entrar, roubar ou sair do veículo (ou embarcar na lancha na praia/píer) |
| `H` | Buzinar / alternar sirene da Viatura PM |
| `G` | Trocar estação de rádio dentro do veículo |
| `N` | Próxima faixa no rádio do veículo |
| `V` | Alternar câmera (Clássica ↔ 3ª Pessoa ↔ Cockpit 1ª pessoa no veículo) |
| `B` | Ativar/desativar **Modo Construtor Sandbox** |
| `E` | Acessar loja próxima (**Moda Cerrado**, **Oficina**, **Banca de Armas**, **Feira/Quiosque**) |
| `C` | Abrir/fechar **Chat Rápido** (`1–6` envia frase instantânea na LAN) |
| `Z` ou Botão do meio do mouse | Enviar **Ping Cooperativo** no mundo ou no mapa completo |
| `Espaço` | Freio de mão (derrapagem) |
| `R` | Recarregar |
| `0`, `Q` ou roda do mouse | Guardar arma (desarmado) |
| `1`–`7` ou roda do mouse | Sacar / trocar de arma |
| `P` (ou botão **Celular** no HUD) | Abrir / fechar o celular (Bicos, GPS, Zé Guincho, Clima, Seed da ilha) |
| `M` | Abrir / fechar o mapa completo (`Shift+Clique` / Meio envia Ping LAN) |
| `Esc` | Fechar mapa, celular ou chat |
| `Tab` | Placar / jogadores conectados |
| `T` | Abrir chat (Enter envia, Esc cancela) |

### Sinuca e Jukebox (bares)

- **Sinuca**: entre na barra (`E`), abra a modal na mesa/pool ou no balcão e use o **mouse** para mirar/colocar a bola branca, ajuste a **força da tacada** no medidor e **dispare com `Espaço`**. Modalidades: `vs_ai`, `1v1`, `2v2` e `ffa` (regras de **Bola 8**), com apostas, bots e física autoritativa no servidor.
- **Jukebox (`PC do Bar`)**: gerencie fila, pausa, skip e **volume das caixas de som** diretamente pelo YouTube dentro da modal aberta no balcão.

---

## Como expandir o jogo

A arquitetura foi feita em monorepo (`packages/shared`, `packages/server`, `packages/client`) para adicionar conteúdo e dinâmicas sem reescrever o núcleo:

1. **Novas armas e veículos (orientado a dados)**:
   - Crie um JSON em `packages/shared/content/weapons/` ou `packages/shared/content/vehicles/` e registre em `packages/shared/src/content/registry.ts`.
2. **Novas missões**:
   - Crie um arquivo em `packages/shared/src/missions/library/` usando `defineMission` e os blocos `step.goTo`, `step.getVehicle`, `step.deliverVehicle`, `step.eliminate` ou `step.custom`, e inclua em `basePlugin.missions` em `packages/shared/src/game.ts`.
3. **Novas dinâmicas (ex.: Polícia, Lojas, Facções)**:
   - Crie um `GamePlugin` em `packages/shared/src/game.ts` com novos componentes/tags, sistemas no `Simulation` e ouvintes no `EventBus` (`world.events`).
4. **Spritesheets de personagens e veículos (PNG + JSON)**:
   - Os sprites de jogador e capangas ficam em `packages/client/public/sprites/` (`player.png` + `player.json`, `capanga.png` + `capanga.json`).
   - Os veículos usam sprite stacking procedural em `packages/client/src/render/vehicles/` e também aceitam folhas externas opcionais via `spriteStackUrl` (PNG + JSON) no JSON do veículo ou modelos `.glb` via `modelUrl`.
   - Para trocar a arte (ex.: exportada do Aseprite), substitua o PNG com fundo transparente e ajuste linhas (`directions`) e quadros (`animations`) no JSON correspondente, ou aponte `spriteSheet` em `packages/shared/content/characters/*.json`.
5. **Modelos 3D de veículos (modulares e `.glb`)**:
   - Os modelos procedurais ficam separados em `packages/client/src/render/vehicles/` (`uno.ts`, `gol.ts`, `fusca.ts`, `moto.ts`) registrados em `index.ts`.
   - Para usar modelos `.glb` / `.gltf` (exportados do Blender, SketchUp ou Blockbench):
     1. Coloque os arquivos `.glb` em `packages/client/public/models/` e defina `"modelUrl": "/models/meu_carro.glb"` (com ajustes opcionais `modelYawOffset` e `modelScale`) no JSON do veículo em `packages/shared/content/vehicles/`.
     2. Ou crie uma pasta `models/` ao lado de `CapimDourado.exe` com os `.glb` e um `manifest.json` (ex.: `{"uninho": {"url": "/models/uninho.glb", "yaw": 1.57}}`) para trocar sem recompilar.
