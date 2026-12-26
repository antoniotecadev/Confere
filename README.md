# 🛒 Confere - Nunca Mais Pague a Mais! 💰

<div align="center">

**A tua arma secreta contra erros de cobrança em supermercados angolanos**

*Porque cada Kwanza conta, e a matemática não falha!*

[![React Native](https://img.shields.io/badge/React%20Native-0.88-61DAFB?logo=react)](https://reactnative.dev/)
[![Expo](https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo)](https://expo.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript)](https://www.typescriptlang.org/)
[![PWA](https://img.shields.io/badge/PWA-confere.expo.app-5A0FC8?logo=pwa)](https://confere.expo.app)
<!-- [![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE) -->

---

📲 **[Abre o Confere no browser (PWA)](https://confere.expo.app)** | 🌐 **[Landing Page Oficial](https://confere-landing-page.vercel.app/)** | 🧪 **[Testar no Expo Go](#-testar-no-expo-go)** | 📱 **[Play Store](#)** (em breve)

</div>

---

## 🎯 O Problema que Resolvemos

Já te aconteceu chegar ao caixa do supermercado e desconfiar que o valor não bateu? 🤔

Aquele momento em que olhas para o talão e pensas: *"Espera aí... eu calculei 15.000 Kz, mas cobraram 17.500 Kz!"*

**Parece familiar?** É exactamente para isso que o **Confere** existe!

### 💔 A Realidade Angolana

- ❌ **Erros de digitação** nos códigos de barras
- ❌ **Promoções não aplicadas** correctamente
- ❌ **Produtos duplicados** acidentalmente
- ❌ **Preços desactualizados** nas prateleiras vs caixa
- ❌ **Falta de transparência** nos valores cobrados

### ✅ A Nossa Solução

**Confere** coloca o poder de volta nas tuas mãos! Conferência automática, inteligente e sem stress.

---

## 📲 Experimentar agora

### 🌐 Versão web (PWA): **[confere.expo.app](https://confere.expo.app)**

Funciona no browser do telemóvel, sem loja de aplicações. Depois de instalada no ecrã principal, abre como uma app e funciona sem internet.

| Telemóvel | Como instalar |
|---|---|
| **Android (Chrome)** | Abre [confere.expo.app](https://confere.expo.app) → menu **⋮** → **Instalar app** (ou **Adicionar ao ecrã principal**) |
| **iPhone / iPad (Safari)** | Abre [confere.expo.app](https://confere.expo.app) no **Safari** → botão **Partilhar** → **Adicionar ao ecrã principal** |

- O primeiro ecrã explica a instalação passo a passo para o telemóvel de cada pessoa.
- No iPhone, as compras carregadas no Safari ficam no Safari: instala primeiro e usa sempre a app do ecrã principal (se já carregaste, pede a transferência em **Ajuda e contacto**).
- A câmara de etiquetas descarrega ~10 MB da primeira vez e depois lê sem internet. O microfone do Confere precisa de internet; sem internet usa o microfone do teclado.

### 🧪 Testar no Expo Go

Para testar a app nativa sem instalar nenhum build:

<p align="center">
  <img src="docs/expo-go-qr.svg" width="220" alt="QR code para abrir o Confere no Expo Go" />
</p>

1. Instala ou actualiza o **Expo Go** ([Android](https://play.google.com/store/apps/details?id=host.exp.exponent) · [iPhone](https://apps.apple.com/app/expo-go/id982107779)). Tem de ser a versão do **SDK 58**.
2. Lê o QR code:
   - **Android:** com o leitor dentro do Expo Go;
   - **iPhone:** com a câmara.
3. Se o QR não abrir, abre no telemóvel este endereço:
   `exp://u.expo.dev/affbe6e4-fe21-440a-89bd-0dac3e1e0fb5?runtime-version=exposdk%3A58.0.0&channel-name=expo-go`

> **No Expo Go não há:** microfone (voz), câmara de etiquetas (ML Kit) e, sobretudo no Android, notificações push: estes módulos nativos não vêm com o Expo Go, por isso os botões não aparecem. O resto da app é igual e usa o mesmo servidor da produção.

QR sempre actualizado: [qr.expo.dev](https://qr.expo.dev/eas-update?projectId=affbe6e4-fe21-440a-89bd-0dac3e1e0fb5&runtimeVersion=exposdk:58.0.0&channel=expo-go) (gerado pela Expo para o canal `expo-go`).

---

## 🌟 Funcionalidades Principais

### 🛍️ **Gestão Inteligente de Carrinhos**

- **Criação Rápida**: Seleciona o supermercado favorito ou escreve qualquer nome
- **Orçamento Diário**: Define quanto queres gastar e recebe alertas em tempo real
- **Fotos de Produtos**: Tira foto dos produtos para referência futura
- **Edição Flexível**: Ajusta preços e quantidades a qualquer momento
- **Multi-Carrinhos**: Gere vários carrinhos simultâneamente (Shoprite, Kero, Candando, etc.)

### ⚖️ **Comparação Precisa com 3 Estados**

O coração do Confere! Compara o valor calculado vs o valor cobrado:

1. **✅ Verde (Confere!)**: Valores batem perfeitamente
   - Som positivo + feedback visual verde
   - Tranquilidade garantida! 😌

2. **⚠️ Laranja (Não confere!)**: Cobraram a MAIS que o esperado
   - Som de alerta + feedback visual laranja
   - **É AQUI que tens poder de reclamar!** 💪
   - Mostra exactamente quanto foi cobrado a mais

3. **ℹ️ Azul (Cobraram a menos!)**: Cobraram MENOS que o esperado
   - Som positivo + feedback visual azul
   - Sortudo! Economizaste sem querer 🎉

### 📸 **Sistema de Fotos do Talão**

- Tira várias fotos do talão de compras
- Visualiza em tela cheia quando precisares
- Guarda como prova em caso de disputa
- Organização automática por comparação

### 📊 **Histórico Completo e Inteligente**

- **Busca Rápida**: Procura por nome de supermercado
- **Filtros Inteligentes**: 
  - Todos (visão completa)
  - Corretos (conferiu + cobrado a menos)
  - Erros (cobrado a mais)
- **Timeline Organizada**: Vê todas as tuas compras cronologicamente
- **Detalhes Expandidos**: Toca em qualquer comparação para ver todos os detalhes
- **Indicadores Visuais**: Badges coloridos para status rápido

### 📈 **Estatísticas que Impressionam**

Visualiza o impacto real do Confere na tua vida:

#### 💰 **Painel de Economias**
- **Total Economizado**: Quanto já evitaste pagar a mais
- **Total Gasto**: Visão geral dos teus gastos
- **Erros Encontrados**: Número de cobranças incorrectas detectadas
- **Taxa de Acerto**: Percentual de supermercados que cobram certo

#### 📉 **Gráfico de Gastos por Período**
- Visualização em linha do tempo
- Períodos: Diário, Semanal, Mensal, Anual
- Identifica padrões de consumo
- Interface interactiva e responsiva

#### 🏆 **Top 10 Produtos Mais Comprados**
- Ranking com posição numérica
- Quantidade total comprada
- Total gasto por produto
- Identifica os teus essenciais

#### 🏪 **Top Supermercados**
- Ranking por número de comparações
- Taxa de acerto de cada supermercado
- Total gasto em cada estabelecimento
- Identifica os mais confiáveis

### 🎯 **Sugestões Inteligentes**

Sistema de recomendações baseado nos teus hábitos:

- **Produtos Frequentes**: Sugere produtos que compras regularmente
- **Badge ⭐ Frequente**: Destaca os teus favoritos
- **Histórico de Preços**: Compara preços entre compras
- **Alertas de Preço**: 
  - 🎉 **Promoção detectada!** (preço muito abaixo da média)
  - ⚠️ **Preço suspeito!** (preço muito acima do normal)

### 🎵 **Feedback Sonoro e Háptico**

Experiência sensorial completa:

- **Som Positivo**: Quando confere ou foi cobrado a menos
- **Som de Alerta**: Quando foi cobrado a mais (atenção!)
- **Vibração**: Feedback tátil em todas as acções importantes
- **Sincronização Perfeita**: Som + vibração + visual

---

## 🏗️ Arquitetura Técnica

### 📁 **Estrutura do Projecto**

```
Confere/
├── app/
│   ├── screens/           # Telas principais
│   │   ├── HomeScreen.tsx              # Dashboard inicial
│   │   ├── CartScreen.tsx              # Gestão de carrinho
│   │   ├── AddProductScreen.tsx        # Adicionar produtos
│   │   ├── ComparisonScreen.tsx        # Conferência com 3 estados
│   │   ├── HistoryScreen.tsx           # Histórico de comparações
│   │   └── StatisticsScreen.tsx        # Dashboard de estatísticas
│   ├── services/          # Lógica de negócio
│   │   ├── FavoritesService.ts         # Produtos frequentes
│   │   ├── PriceAlertService.ts        # Alertas de preço
│   │   └── PriceComparisonService.ts   # Comparação de preços
│   └── _layout.tsx        # Navegação e providers
├── assets/
│   ├── images/            # Logos de supermercados
│   └── sounds/            # positive.mp3, negative.mp3
├── components/            # Componentes reutilizáveis
│   └── ui/
├── constants/             # Temas e constantes
├── hooks/                 # Custom hooks
└── utils/                 # Utilitários e storage
    ├── carts-storage.ts              # AsyncStorage de carrinhos
    ├── comparisons-storage.ts        # AsyncStorage de comparações
    ├── sound-feedback.ts             # Sistema de áudio
    └── supermarkets.ts               # Base de supermercados
```

### 🔧 **Stack Tecnológico**

#### **Core**
- **React Native 0.88** (React 19.3, React Compiler): Framework principal
- **Expo SDK 58**: Plataforma de desenvolvimento
- **TypeScript 6.0**: Type safety e IntelliSense
- **Expo Router**: Navegação file-based moderna

#### **Storage & Persistência**
- **AsyncStorage**: Armazenamento local persistente
- **expo-file-system**: Gestão de fotos
- **Padrão de Storage**: Classes service para cada entidade

#### **Recursos Nativos**
- **expo-image-picker**: Câmera e galeria
- **expo-audio**: Sistema de som (createAudioPlayer)
- **react-native Vibration API**: Feedback háptico
- **expo-camera**: Captura de fotos (futuro: scanner de código de barras)
- **Leitura de etiquetas (OCR)**: ML Kit (`rn-mlkit-ocr`) na app nativa; no browser/PWA, PaddleOCR (PP-OCRv6 tiny, `ppu-paddle-ocr` + `onnxruntime-web`) num Web Worker. Os ficheiros do browser são gerados em `public/ocr/` por `npm run build:ocr` (já incluído em `npm run web` e `npm run build:web`), descarregados pelo telemóvel só da primeira vez (~10 MB) e depois usados sem internet. O nome e o preço são escolhidos em `utils/label-parser.ts`.

#### **UI & Experiência**
- **react-native-chart-kit**: Gráficos e visualizações
- **@expo/vector-icons (Ionicons)**: Iconografia consistente
- **Custom Components**: Sistema de design próprio

#### **Patterns & Architecture**
- **Context API**: Audio feedback global
- **Custom Hooks**: useFocusEffect para sincronização
- **Service Layer**: Separação de lógica de negócio
- **AsyncStorage Abstraction**: Classes wrapper type-safe

---

## ⚙️ Configurar o projecto

### 📋 Pré-requisitos

- **Node.js 22** e **npm**
- Conta **Expo** (`npx eas-cli login`) para publicar a web, updates e builds
- Acesso ao projecto **Firebase** `confere-angola` (Realtime Database) e à conta **Cloudflare** do Worker, se fores mexer no servidor

### 📥 Instalação

```bash
git clone https://github.com/antoniotecadev/Confere.git
cd Confere
npm install
```

### ▶️ Correr em desenvolvimento

| O quê | Comando |
|---|---|
| Web (gera também os ficheiros do OCR do browser) | `npm run web` |
| Telemóvel com **Expo Go** (sem voz nem OCR) | `npx expo start --go` e ler o QR do terminal |
| Telemóvel com **development build** (tudo) | `npx expo start` (o projecto tem `expo-dev-client`) |
| Build local Android / iOS | `npm run android` / `npm run ios` |

### ✅ Verificações antes de publicar

```bash
npx tsc --noEmit -p .   # tipos
npm run lint            # ESLint
npm run build:web       # export web + compatibilidade com Safari antigo + service worker
```

### 🚀 Publicar

| O quê | Comando |
|---|---|
| Web: pré-visualização (link `confere--xxxx.expo.app`) | `npm run deploy:web` |
| Web: produção ([confere.expo.app](https://confere.expo.app)) | `npm run deploy:web:prod` |
| Update para o **Expo Go** (canal `expo-go`) | `EXPO_GO_UPDATE=1 npx eas-cli update --channel expo-go --environment preview --platform all --message "..."` (Git Bash) |
| Build nativo de teste (APK) | `npx eas-cli build --profile preview --platform android` |
| Build para as lojas | `npx eas-cli build --profile production --platform all` |

- O update do Expo Go usa a versão de runtime `exposdk:58.0.0` (ver `app.config.js`); os builds nativos usam `appVersion` e nunca o recebem.
- Com pouca memória livre, o export pode falhar: exporta antes com `--max-workers 1` e publica com `--skip-bundler --input-dir <pasta>`.

### 🔥 Firebase (Realtime Database)

- A configuração do cliente está em `config/firebaseConfig.ts`.
- As regras estão em `firebase/database.rules.json`: depois de as mudar, publica-as na consola do Firebase (**Realtime Database → Regras**).
- **Admins:** cria o utilizador em **Authentication** (email e palavra-passe, só na consola) e marca `admins/<uid>: true` na base de dados. O painel fica em [`/admin/login`](https://confere.expo.app/admin/login).

### ☁️ Worker (notificações web e comprovativos)

O Cloudflare Worker `confere-push` está em `workers/push/` (Web Push, comprovativos e avisos ao admin, com D1). Instruções de configuração e deploy em [`workers/push/README.md`](workers/push/README.md).

---

## 🎮 Como Usar

### 🆕 **Primeira Compra**

1. **Cria um Carrinho**
   - Toca em "➕ Novo Carrinho"
   - Escolhe ou escreve o nome do supermercado
   - (Opcional) Define um orçamento diário
   - Confirma

2. **Adiciona Produtos**
   - Toca em "➕ Adicionar Produto"
   - Escreve o nome (vê sugestões inteligentes!)
   - Insere preço e quantidade
   - (Opcional) Tira foto do produto
   - Salva

3. **Confere no Caixa**
   - Quando chegares ao caixa, toca em "✓ Conferir"
   - Vê o valor calculado (o que DEVERIA ser)
   - Insere o valor que te cobraram
   - (Opcional) Tira fotos do talão
   - Toca "Comparar"

4. **Interpreta o Resultado**
   - **Verde**: Tudo certo! 😊
   - **Laranja**: Cobraram a mais! Reclama! 💪
   - **Azul**: Cobraram a menos! Sortudo! 🎉

### 🔄 **Uso Contínuo**

- **Dashboard**: Vê todos os carrinhos activos
- **Histórico**: Consulta comparações passadas
- **Estatísticas**: Acompanha economias e padrões
- **Edição**: Ajusta produtos conforme necessário

---

## 🎨 Design System

### 🎨 **Paleta de Cores**

```typescript
Primary Blue:    #2196F3  // Acções principais, header
Success Green:   #4CAF50  // Confere, sucesso
Warning Orange:  #FF9800  // Cobrado a mais, alertas
Info Blue:       #2196F3  // Cobrado a menos, informações
Error Red:       #F44336  // Erros críticos
Purple:          #9C27B0  // Estatísticas, destaques

Backgrounds:
  Light:         #F5F5F5
  White:         #FFFFFF
  Card:          #FFFFFF com shadow

Text:
  Primary:       #333333
  Secondary:     #666666
  Tertiary:      #999999
```

### 📐 **Convenções de Layout**

- **Border Radius**: 12px (cards), 8px (inputs)
- **Padding**: Múltiplos de 4 (8, 12, 16, 20, 24)
- **Shadows**: elevation: 3, shadowOpacity: 0.1
- **Typography**: System fonts com pesos 400, 600, 700

---

## 🧪 Funcionalidades Avançadas

### 🎯 **Sistema de Orçamento Inteligente**

- **Alerta aos 80%**: Aviso quando atingir 80% do orçamento
- **Bloqueio Opcional**: Alerta ao ultrapassar orçamento
- **Barra de Progresso**: Visual em tempo real
- **Cores Dinâmicas**: Verde → Laranja → Vermelho

### 🔍 **Análise de Preços**

```typescript
// PriceComparisonService identifica automaticamente:
- Média de preços por produto
- Desvio padrão para detectar anomalias
- Promoções reais (>15% abaixo da média)
- Preços suspeitos (>20% acima da média)
```

### 📊 **Agregação de Dados**

```typescript
// Estatísticas calculadas em tempo real:
- Total economizado (soma de difference > 0)
- Taxa de acerto por supermercado
- Produtos mais comprados (ranking)
- Gráficos por período (dia/semana/mês/ano)
```

---

<!-- 
## 🛠️ Desenvolvimento

### 🏃 **Scripts Disponíveis**

```bash
# Desenvolvimento
npm start           # Inicia Expo DevTools
npm run android     # Build Android
npm run ios         # Build iOS
npm run web         # Versão web (experimental)

# Linting
npm run lint        # ESLint check
npm run format      # Prettier format

# Reset
npm run reset-project  # Limpa e reinicia projecto
```

### 🔨 **Adicionar Novo Supermercado**

Edita `utils/supermarkets.ts`:

```typescript
export const supermarkets = [
  // ... existentes
  {
    id: 'novo-super',
    name: 'Novo Super',
    logo: require('@/assets/images/supermarkets/novo-super.png'),
  },
];
```

### 🎵 **Customizar Sons**

Edita `utils/sound-feedback.ts`:

```typescript
const players = {
  positive: createAudioPlayer(require('@/assets/sounds/teu-som-positivo.mp3')),
  negative: createAudioPlayer(require('@/assets/sounds/teu-som-negativo.mp3')),
};
```
-->

---

## 🐛 Resolução de Problemas

### ❓ **Sons não tocam?**

1. Verifica se os ficheiros MP3 existem em `assets/sounds/`
2. Testa em dispositivo físico (emuladores têm limitações de áudio)
3. Confirma permissões de áudio no dispositivo

### ❓ **Fotos não aparecem?**

1. Concede permissões de câmera e galeria
2. Verifica espaço de armazenamento disponível
3. Testa em dispositivo físico (emuladores têm limitações)

### ❓ **Gráficos não renderizam?**

1. Confirma que `react-native-chart-kit` está instalado
2. Verifica se há dados suficientes (mínimo 2 pontos)
3. Limpa cache: `npx expo start -c`

### ❓ **AsyncStorage não persiste?**

1. Em desenvolvimento, dados podem limpar ao recarregar
2. Em produção, dados persistem permanentemente
3. Testa com build standalone para comportamento real

---

## 🗺️ Roadmap Futuro

### 🔜 **Próximas Funcionalidades**

- [ ] 📷 **Scanner de Código de Barras** (prioridade máxima!)
  - Scannear produtos directamente
  - Base de dados de preços por código EAN
  - Auto-completar nome e preço sugerido

- [ ] 💵 **Integração AdMob**
  - Monetização via anúncios
  - Banners não-intrusivos
  - Recompensas por vídeos

- [ ] 💎 **Google Play In-App Purchases**
  - Versão Premium sem anúncios
  - Funcionalidades exclusivas
  - Integração RevenueCat

- [ ] ☁️ **Cloud Sync (Firebase)**
  - Backup automático na nuvem
  - Sincronização entre dispositivos
  - Cloud Functions para automação

- [ ] 🤝 **Partilha de Carrinhos**
  - Partilha com família/amigos
  - Colaboração em tempo real
  - Listas de compras partilhadas

- [ ] 📍 **Geolocalização**
  - Detecta supermercado automaticamente
  - Sugestões baseadas em localização
  - Mapa de supermercados próximos

- [ ] 🧾 **OCR para Talões**
  - Extrai dados automaticamente do talão
  - Validação inteligente
  - Reduz erro humano

- [ ] 📢 **Sistema de Notificações**
  - Lembrete para conferir compras
  - Alertas de promoções
  - Resumo semanal de economias

---

<!-- 
## 🤝 Contribuir

Contribuições são bem-vindas! 🎉

### 📝 **Como Contribuir**

1. **Fork** o projecto
2. Cria uma **branch** para a tua feature (`git checkout -b feature/MinhaFeature`)
3. **Commit** as mudanças (`git commit -m 'Adiciona MinhaFeature'`)
4. **Push** para a branch (`git push origin feature/MinhaFeature`)
5. Abre um **Pull Request**

### 🎯 **Áreas que Precisam de Ajuda**

- 🎨 Design e UX improvements
- 🐛 Reportar e corrigir bugs
- 📝 Documentação e tradução
- 🧪 Testes automatizados
- 🚀 Optimização de performance
-->

## 📄 Licença / Termos de Uso

**Copyright © 2026 por António Teca. Todos os direitos reservados.**

Este projecto **Confere - CC42** é estritamente proprietário e de propriedade exclusiva do autor.

### 🚫 Restrições Absolutas:
- ❌ **Uso Comercial e Não-Comercial Proibido**: Ninguém está autorizado a utilizar este software.
- ❌ **Partilha e Redistribuição Proibidas**: É expressamente proibido copiar ou distribuir este código fora deste repositório.
- ❌ **Sem Derivações**: Não é permitida a criação de obras derivadas, modificações ou adaptações.

*Este repositório destina-se única e exclusivamente à exibição de portfólio pessoal.*

---

## 👨‍💻 Autor

**Antonio Teca**
- GitHub: [@antoniotecadev](https://github.com/antoniotecadev)

---

## 🙏 Agradecimentos

- **Comunidade Expo**: Pela plataforma incrível
- **React Native Team**: Pelo framework poderoso
<!-- - **Contribuidores**: Todos que ajudaram a melhorar o Confere -->
- **Utilizadores Angolanos**: Por confiarem na app e darem feedback valioso

---

## 💡 Inspiração

Este projecto nasceu da frustração de ver erros constantes em cobranças de supermercados em Angola. A ideia é simples: **empoderar o consumidor angolano com tecnologia**.

Cada Kwanza economizado é uma vitória. Cada erro detectado é justiça feita. **Confere** não é apenas uma app - é um movimento pela transparência e justiça financeira! 💪

---

<div align="center">

### ⭐ Se gostaste, deixa uma estrela! ⭐

**Juntos, fazemos as compras mais justas em Angola!** 🇦🇴

[⬆ Voltar ao topo](#-confere---nunca-mais-pague-a-mais-)

</div>
