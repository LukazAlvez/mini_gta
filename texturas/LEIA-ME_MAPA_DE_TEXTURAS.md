# Mapa Oficial de Texturas — Capim Dourado

Coloque seus arquivos de imagem **diretamente dentro desta pasta `texturas/`** (ao lado de `CapimDourado.exe`).
Formatos aceitos: **`.png`**, **`.jpg`**, **`.jpeg`** ou **`.webp`** (não importa maiúsculas/minúsculas).

> **Dica rápida:** Se você gerar ou alterar uma textura com o jogo já aberto, não precisa reiniciar: abra o **Celular (`P`) -> Ajustes -> "🎨 Atualizar Pasta texturas/"** e as texturas recarregam na hora!
> Os guias visuais de enquadramento estão em `texturas/_guias_uv/`.

---

## Regras de Ouro Antes de Gerar

1. **Chão, Rua, Água, Telhados e Muros (`chao_*`, `telhado_*`, `muro_concreto`):**
   - **Vista 100% de cima (ortogonal / *top-down*)**, sem perspectiva inclinada nem horizonte.
   - **Seamless (*tileable*):** as bordas esquerda/direita e topo/base precisam encaixar perfeitamente ao repetir.
   - **Iluminação uniforme (*albedo / diffuse*):** evite sombras duras ou sol forte desenhado na foto — o motor 3D do jogo já calcula sombras do sol, noite, chuva e nuvens.
   - **`chao_asfalto.png` NÃO deve ter faixas pintadas!** O jogo já desenha faixas amarelas, brancas e faixas de pedestre por cima.
2. **Fachadas (`fachada_*`):**
   - **Vista 100% frontal reta (ortogonal)** — não inclinar câmera para cima/lado.
   - **Portas e vitrines térreas (`fachada_casa`, `fachada_comercio`, `fachada_galpao`, `fachada_posto`, `fachada_feira`, `fachada_boutique`):** a base da porta precisa **encostar na borda inferior (`Y = 100%`)**, sem deixar muro/degrau embaixo da porta.
   - **Prédios altos (`fachada_predio`, `fachada_torre`):** módulos repetíveis (*seamless*) `3×3` e `4×4` — o jogo repete automaticamente na horizontal e vertical de acordo com o tamanho de cada prédio.
   - **Luz noturna opcional (`<nome>_luz.png`):** se quiser controlar exatamente quais janelas/letreiros acendem à noite, basta salvar `<nome>_luz.png` (fundo preto `#000000` e só janelas/letreiros coloridos acesos). Se não colocar `_luz.png`, o jogo gera o brilho noturno automaticamente nas áreas de vidro.

---

## Tabela Completa dos 22 Slots (onde cada um entra no jogo)

### 1. Chão, Ruas e Água (8 texturas — resolução sugerida: `512×512` ou `1024×1024`)

| # | Arquivo exato | Apelido aceito | Escala no mundo | Onde o jogo aplica | Guia UV |
|---|---|---|---|---|---|
| 1 | `chao_grama.png` | `grama` | `4m × 4m` | Gramados, cerrado, pastos, lotes e canteiros centrais das avenidas | `guia_chao_seamless.png` |
| 2 | `chao_terra.png` | `terra` | `4m × 4m` | Estradas vicinais de terra, vielas de periferia e chão rural | `guia_chao_seamless.png` |
| 3 | `chao_areia.png` | `areia` | `4m × 4m` | Praias da Orla da Graciosa, bancos de areia e ilhas | `guia_chao_seamless.png` |
| 4 | `chao_pedra.png` | `pedra`, `serra` | `6m × 6m` | Encostas rochosas e morros da Serra Leste | `guia_chao_seamless.png` |
| 5 | `chao_calcada.png` | `calcada` | `2m × 2m` | Calçadas urbanas de bairros, centro e rotatórias | `guia_chao_seamless.png` |
| 6 | `chao_praca.png` | `praca` | `2m × 2m` | Praça dos Girassóis e pisos de largos pavimentados | `guia_chao_seamless.png` |
| 7 | `chao_asfalto.png` | `asfalto` | `4m × 4m` | Todas as ruas, rodovias BR, rotatórias e pistas de ponte | `guia_chao_seamless.png` |
| 8 | `chao_agua.png` | `agua` | `8m × 8m` | Oceano, Baía, Lago/Rio Tocantins (com movimento suave) | `guia_chao_seamless.png` |

### 2. Telhados e Muros/Alicerces (4 texturas — resolução sugerida: `512×512`)

| # | Arquivo exato | Apelido aceito | Escala no mundo | Onde o jogo aplica | Guia UV |
|---|---|---|---|---|---|
| 9 | `telhado_barro.png` | `telha_barro`, `telhado_casa` | `3m × 3m` | Telhados de casas de alvenaria, mansões, feira e boutique | `guia_telhado_seamless.png` |
| 10 | `telhado_zinco.png` | `telha_zinco`, `telhado_metal` | `3m × 3m` | Telhados de galpões, comércios e casas de telha metálica/cinza | `guia_telhado_seamless.png` |
| 11 | `telhado_laje.png` | `laje`, `telhado_predio` | `4m × 4m` | Lajes planas de prédios residenciais, torres, hospital, posto e palácio | `guia_telhado_seamless.png` |
| 12 | `muro_concreto.png` | `concreto`, `muro_arrimo` | `3m × 3m` | Alicerces/muros de arrimo dos prédios nos morros e muretas de pontes | `guia_telhado_seamless.png` |

### 3. Fachadas de Casas, Prédios e Lojas (10 texturas — resolução sugerida: `512×512` ou `1024×1024`)

| # | Arquivo exato | Apelido aceito | Repetição | Estrutura UV esperada na imagem | Guia UV |
|---|---|---|---|---|---|
| 13 | `fachada_casa.png` | `casa` | Horizontal a cada ~`8.5m`, 1× vertical | Porta central encostada no chão (`X: 39%–61%, Y: 46%–100%`), duas janelas (`Y: 33%–57%`). Recebe leve variação de cor entre casas vizinhas. | `guia_fachada_casa.png` |
| 14 | `fachada_predio.png` | `predio` | Seamless `10m × 10m` (X e Y) | Grade `3×3` de janelas/sacadas com ar-condicionado e reboco/pastilha. | `guia_fachada_predio.png` |
| 15 | `fachada_torre.png` | `torre` | Seamless `10m × 10m` (X e Y) | Grade `4×4` de pele de vidro espelhado corporativo com perfis metálicos. | `guia_fachada_torre.png` |
| 16 | `fachada_comercio.png` | `comercio`, `loja` | 1× por parede | Placa superior (`Y: 10%–28%`), toldo (`Y: 34%–49%`), vitrine e porta de aço na base (`Y: 56%–100%`). | `guia_fachada_comercio.png` |
| 17 | `fachada_galpao.png` | `galpao` | 1× por parede | Chapa metálica corrugada vertical, janelinhas altas (`Y: 10%–24%`), portão de enrolar grande até a base (`Y: 36%–100%`). | `guia_fachada_galpao.png` |
| 18 | `fachada_posto.png` | `posto` | 1× por parede | Faixa verde e amarela no topo (`Y: 0%–29%`), vitrine iluminada e porta de vidro até o chão (`Y: 42%–100%`). | `guia_fachada_posto.png` |
| 19 | `fachada_hospital.png` | `hospital` | 1× por parede | Parede branca/clínica, cruz vermelha central no topo (`Y: 9%–45%`), 3 janelas médicas embaixo (`Y: 52%–77%`). | `guia_fachada_hospital.png` |
| 20 | `fachada_feira.png` | `feira` | 1× por parede | Cobertura/lona listrada no topo (`Y: 0%–31%`), bancas e balcões de mercado popular na base (`Y: 38%–100%`). | `guia_fachada_feira.png` |
| 21 | `fachada_boutique.png` | `boutique` | 1× por parede | Placa roxa/dourada (`Y: 7%–27%`), toldo (`Y: 33%–48%`), duas vitrines com manequins e porta central (`Y: 55%–100%`). | `guia_fachada_boutique.png` |
| 22 | `fachada_palacio.png` | `palacio` | 1× por parede | Cornija dourada no topo (`Y: 0%–9%`), colunata monumental com janelas altas entre pilares e base de mármore. | `guia_fachada_palacio.png` |

---

## Prompts Prontos Para Gerar as Texturas (Copie e Cole na IA)

> Substitua ou ajuste o estilo se quiser realista (*PBR diffuse game texture, stylized semi-realistic GTA style*) ou *stylized painterly*. Mantenha `seamless tileable`, `flat even lighting`, `no shadows`, `orthographic`.

### Chão, Ruas e Água
- **1. `chao_grama.png`:**
  `Top-down orthographic 90-degree flat seamless tileable texture of Brazilian cerrado lush green grass mixed with small dry golden grass patches, subtle soil, game PBR albedo map, completely flat even diffuse lighting, no cast shadows, 512x512`
- **2. `chao_terra.png`:**
  `Top-down orthographic flat seamless tileable texture of Brazilian red laterite dirt road earth with small pebbles and subtle dry mud grain, game PBR diffuse albedo map, no shadows, no perspective, 512x512`
- **3. `chao_areia.png`:**
  `Top-down orthographic flat seamless tileable texture of warm golden river beach sand with tiny wind ripples and fine grains, game PBR albedo diffuse map, flat even lighting, no shadows, 512x512`
- **4. `chao_pedra.png`:**
  `Top-down orthographic flat seamless tileable texture of reddish-brown rugged mountain bedrock and dry moss patches, Brazilian cerrado plateau stone, game PBR albedo diffuse map, no harsh shadows, 512x512`
- **5. `chao_calcada.png`:**
  `Top-down orthographic flat seamless tileable texture of Brazilian urban concrete sidewalk square slabs with subtle expansion joints and light weathering, game PBR albedo map, even flat lighting, no shadows, 512x512`
- **6. `chao_praca.png`:**
  `Top-down orthographic flat seamless tileable texture of cream and beige Portuguese cobblestone plaza paving tiles in subtle geometric pattern, game PBR albedo diffuse map, flat lighting, no shadows, 512x512`
- **7. `chao_asfalto.png`:**
  `Top-down orthographic flat seamless tileable texture of dark weathered urban road asphalt aggregate stone texture, NO lane markings, NO yellow or white lines, pure dark gray tarmac, game PBR albedo map, no shadows, 512x512`
- **8. `chao_agua.png`:**
  `Top-down orthographic flat seamless tileable texture of clear tropical turquoise-blue river lake water surface with gentle subtle wave caustics, game water texture, even lighting, no coastline, 512x512`

### Telhados e Muros
- **9. `telhado_barro.png`:**
  `Top-down orthographic flat seamless tileable texture of Brazilian terracotta clay roof tiles (telha colonial) aligned straight horizontally and vertically, warm weathered orange-brown ceramic tiles, game PBR albedo map, even lighting, 512x512`
- **10. `telhado_zinco.png`:**
  `Top-down orthographic flat seamless tileable texture of weathered corrugated galvanized zinc metal roofing sheets aligned straight vertically, subtle rust and dust, game PBR albedo map, even lighting, 512x512`
- **11. `telhado_laje.png`:**
  `Top-down orthographic flat seamless tileable texture of concrete building rooftop terrace slab with subtle waterproofing seams and weathered stains, top-down orthographic game PBR albedo map, even lighting, 512x512`
- **12. `muro_concreto.png`:**
  `Front orthographic flat seamless tileable texture of poured concrete retaining wall and stone plinth masonry, subtle formwork lines, game PBR albedo map, no shadows, 512x512`

### Fachadas de Prédios e Casas
- **13. `fachada_casa.png`:**
  `Front orthographic flat 2D building facade texture of a modest Brazilian single-story house wall, light beige stucco plaster with base skirting, one centered wooden front door touching the very bottom edge (Y=100%), two framed glass windows centered at middle height left and right, no roof, no ground, no sky, no perspective, 512x512`
- **14. `fachada_predio.png`:**
  `Front orthographic flat seamless tileable 3x3 grid facade texture of a Brazilian apartment building, clean painted concrete wall with 3 rows and 3 columns of residential windows with small balconies and AC units, perfectly aligned modular grid, no sky, no ground, no perspective, 512x512`
- **15. `fachada_torre.png`:**
  `Front orthographic flat seamless tileable 4x4 grid facade texture of a modern corporate glass office tower, 4 rows and 4 columns of reflective blue-teal curtain wall windows with light gray aluminum mullions and spandrel panels, no sky, no perspective, 512x512`
- **16. `fachada_comercio.png`:**
  `Front orthographic flat 2D facade texture of a Brazilian neighborhood shopfront, blank colored commercial signboard panel near top (Y 10-28%), red-and-cream striped awning across middle (Y 34-49%), glass display window and steel roll-up shop door touching the very bottom edge (Y 56-100%), no sky, no sidewalk, 512x512`
- **17. `fachada_galpao.png`:**
  `Front orthographic flat 2D facade texture of an industrial warehouse and auto workshop, vertical corrugated dark gray metal siding, small high clerestory windows near top (Y 10-24%), large dark steel rolling cargo garage door centered and touching the very bottom edge (Y 36-100%), no sky, no ground, 512x512`
- **18. `fachada_posto.png`:**
  `Front orthographic flat 2D facade texture of a Brazilian gas station convenience store, bold green and yellow fascia band across the top third (Y 0-29%), clean white tiled wall below with illuminated convenience store glass windows and glass entrance doors touching the bottom edge, no sky, 512x512`
- **19. `fachada_hospital.png`:**
  `Front orthographic flat 2D facade texture of a clean modern hospital building, crisp white wall panels, bright red medical cross centered in upper half (Y 9-45%), three clean cyan-tinted hospital windows horizontally arranged in lower half (Y 52-77%), no sky, no perspective, 512x512`
- **20. `fachada_feira.png`:**
  `Front orthographic flat 2D facade texture of a Brazilian open-air covered market hall (feira coberta), striped orange-and-cream canvas awning banner across top third (Y 0-31%), open market stalls and warm wood counter below touching bottom edge, no sky, 512x512`
- **21. `fachada_boutique.png`:**
  `Front orthographic flat 2D facade texture of a stylish urban clothing boutique shopfront, royal purple and gold signboard near top (Y 7-27%), purple-gold awning below it, two illuminated fashion shop windows with subtle mannequin silhouettes on left and right and center glass door touching bottom edge, no sky, 512x512`
- **22. `fachada_palacio.png`:**
  `Front orthographic flat 2D facade texture of a grand Brazilian civic palace landmark, gold trim cornice across top (Y 0-9%), classical cream stone colonnade pillars spaced evenly with tall framed civic windows between columns, marble base plinth at bottom edge, no sky, 512x512`
