# BugCofre (codinome AfterHours) — modelo de segurança e limites

Cofre pessoal para fotos e vídeos escolhidos pelo próprio usuário. Tudo é processado e
guardado **no aparelho**: não existe servidor, conta, upload, anúncio nem métrica.
Cada foto e vídeo é cifrado com AES‑256‑GCM antes de ser gravado.

Expo SDK 55 · React Native 0.83 · TypeScript · iOS 15.1+ · Android 7+ (minSdk do SDK 55).

> **Estado dos testes:** o app **não foi executado em aparelho real nem em emulador**.
> O que foi verificado está em [Verificações realizadas](#verificações-realizadas).
> Os testes manuais por critério de aceite estão em [Teste manual em aparelho](#teste-manual-em-aparelho).

---

## Sumário

1. [Execução rápida](#execução-rápida)
2. [Por que não funciona no Expo Go](#por-que-não-funciona-no-expo-go)
3. [Comandos](#comandos)
4. [Estrutura](#estrutura)
5. [Modelo de segurança](#modelo-de-segurança)
6. [O que fica em claro e limites conhecidos](#o-que-fica-em-claro-e-limites-conhecidos)
7. [Recuperação, backups e exclusão](#recuperação-backups-e-exclusão)
8. [Verificações realizadas](#verificações-realizadas)
9. [Teste manual em aparelho](#teste-manual-em-aparelho)

---

## Execução rápida

Requisitos: Node 20+ e, para builds locais, Android Studio (Android) ou Xcode em um Mac (iOS).

```powershell
npm ci
```

```powershell
npm run android
```

`npm run android` = `expo run:android`: gera a pasta `android/` (prebuild), compila um
**development build** e instala no aparelho/emulador conectado. No Mac, `npm run ios` faz o
mesmo para iOS. Depois do primeiro build, para só recarregar o JavaScript:

```powershell
npm start
```

> **Caminho com espaços:** builds nativos Android (CMake/NDK) costumam falhar em caminhos
> com espaços. Se o Gradle reclamar, copie a pasta do projeto para um caminho sem espaços
> (ex.: `C:\dev\BugCofre`) antes de compilar.

## Por que não funciona no Expo Go

O app depende de código nativo que o Expo Go não contém ou não configura:

| Recurso | Motivo |
| --- | --- |
| Exclusão de backup no iOS | módulo nativo local `modules/afterhours-file-protection` (Swift) |
| Backup/transferência bloqueados no Android | config plugin `plugins/withAndroidPrivacy.js` (manifesto) |
| Biometria guardando a chave (`requireAuthentication`) | exige `NSFaceIDUsageDescription` do plugin do `expo-secure-store` |
| Permissões mínimas (sem câmera/microfone) | definidas no `app.json` em tempo de build |

Use sempre um development build (`npm run android` / `npm run ios`) ou um build EAS.
Se mesmo assim abrir no Expo Go, a galeria mostra um aviso de que a exclusão de backup
do iOS não está ativa.

## Comandos

| Objetivo | Comando |
| --- | --- |
| Instalar dependências exatas | `npm ci` |
| Conferir versões compatíveis com o SDK | `npx expo install --check` |
| Typecheck | `npm run typecheck` (`tsc --noEmit`) |
| Todos os testes em Node (formato cifrado + PIN/recuperação) | `npm test` |
| Só o formato cifrado / só PIN e recuperação | `npm run test:format` / `npm run test:security` |
| Tudo acima de uma vez | `npm run check` |
| Bundle JS Android / iOS | `npm run export:android` / `npm run export:ios` |
| Gerar `android/` e `ios/` | `npm run prebuild` (iOS só em macOS/Linux) |
| Build + instalar dev build | `npm run android` / `npm run ios` |
| Servidor de desenvolvimento | `npm start` |
| Inspecionar o cofre tirado do aparelho | `npm run inspect:vault -- <pasta>` |

Builds na nuvem com EAS (não exigem Android Studio nem Mac):

```powershell
npx eas-cli@latest build:configure
```

```powershell
npx eas-cli@latest build --profile development --platform android
```

```powershell
npx eas-cli@latest build --profile production --platform ios
```

Builds de release locais: `npx expo run:android --variant release` e
`npx expo run:ios --configuration Release`.

`android/` e `ios/` são gerados (Continuous Native Generation) e estão no `.gitignore`.
Não edite essas pastas: mudanças nativas ficam em `app.json`, `plugins/` e `modules/`.

## Estrutura

```text
AfterHours/
  App.tsx                         captura de tela bloqueada + SafeArea + navegador
  app.json                        permissões, plugins, backup desligado
  plugins/withAndroidPrivacy.js   allowBackup=false + dataExtractionRules (Android 12+)
  modules/afterhours-file-protection/
    ios/…Module.swift             NSURLIsExcludedFromBackupKey + Data Protection
  scripts/
    vault-format.test.ts          testa src/services/cryptoFile.ts em Node
    inspect-vault.ts              procura mídia em claro numa cópia do cofre
    mediaSignatures.ts, mocks/    assinaturas de mídia; mocks Node de expo-crypto/file-system
  src/
    navigation/RootNavigator.tsx  máquina de estados + trava por AppState + tela de privacidade
    screens/                      SetupScreen, LoginScreen, GalleryScreen, ViewerScreen
    components/                   PinInput, SecureButton, MediaTile, Notice, PrivacyShield
    services/
      security.ts                 PIN, scrypt, chave-mestra, chave de recuperação, tentativas
      aead.ts                     única ponte para o AES-GCM nativo (tipos que o nativo exige)
      nsfw.ts                     detector local (TFLite + pré-processamento)
      sensitivity.ts              níveis Leve/Moderado/Rígido, limites, preferência
      galleryScan.ts              varrer a galeria e mover as fotos confirmadas
      session.ts                  chave na memória, trancar, diálogos do sistema
      cryptoFile.ts               formato AHV (AES-256-GCM em blocos)
      vault.ts                    importar, listar, abrir, excluir
      biometric.ts                biometria como atalho para a chave
      mediaPicker.ts              seletor do sistema + validação MIME/extensão
      originals.ts                remover o original da galeria com verificação
      storage.ts                  pastas, exclusão de backup, limpeza de temporários
      bytes.ts                    utilitários binários
    theme/                        colors.ts, typography.ts
```

A navegação é uma máquina de estados simples (não Expo Router, embora o `AGENTS.md` do
template sugira Expo Router): assim não existe pilha que mantenha a galeria montada atrás
da tela de PIN.

## Modelo de segurança

### Chaves

```
PIN (4 dígitos) ──scrypt(salt 16 B, N calibrado, r=8, p=1)──► KEK (256 bits)
                                                               │ AES-256-GCM
Chave-mestra MK (256 bits, CSPRNG nativo) ◄────────────────────┤ guardada embrulhada no SecureStore
                                                               │ AES-256-GCM (2ª cópia embrulhada)
Chave de recuperação (16 car., 80 bits) ──scrypt(outro salt)──► RKEK
      │ AES-256-GCM
      ▼
Chave por arquivo FK (256 bits, uma por item) ──► blocos de 768 KiB, AES-256-GCM
```

- **MK** é aleatória (`AESEncryptionKey.generate`), nunca derivada do PIN. Trocar de PIN no
  futuro só exige re-embrulhar a MK.
- **PIN → KEK** com **scrypt** (`@noble/hashes`, biblioteca auditada). Na criação o app mede o
  aparelho e escolhe N entre 2^13 e 2^17 para ~750 ms por tentativa. Os parâmetros e o salt
  ficam no SecureStore.
- **Verificação do PIN:** não há hash do PIN. O PIN está certo se a tag GCM da MK embrulhada
  confere. PIN errado nunca produz uma chave utilizável.
- **Criptografia:** AES‑256‑GCM **nativo** do `expo-crypto` (CryptoKit no iOS, `javax.crypto`
  no Android), nonce aleatório de 96 bits gerado pela plataforma em cada operação, tag de
  128 bits. Nenhuma primitiva foi implementada à mão.
- **SecureStore:** Keychain (iOS) / Android Keystore com `WHEN_UNLOCKED_THIS_DEVICE_ONLY`: não
  vai para backup e não migra para outro aparelho.
- **Ponte com o nativo (`aead.ts`):** o `SealedData.fromCombined` do Android só aceita
  `Uint8Array`. A primeira versão passava a string base64 guardada no SecureStore: o erro de
  tipo caía no `catch` e virava "PIN errado", com qualquer PIN. Agora toda chamada AES passa
  por `aead.ts`, que envia só bytes compactos e corta o resultado no tamanho exato. Ao criar o
  cofre ou trocar o PIN, a MK embrulhada é desembrulhada de volta antes de ser gravada: se o
  formato não fechar no aparelho, a criação falha na hora, não no próximo login.

### Chave de recuperação

- Gerada ao criar o cofre: 16 caracteres aleatórios do alfabeto Crockford base32 (sem I, L,
  O, U), 80 bits, mostrada **uma única vez** no formato `XXXX-XXXX-XXXX-XXXX`. Mais longa que
  8–12 caracteres de propósito: ela pula o PIN, então precisa resistir a ataque fora do
  aparelho; com 80 bits isso é inviável, ao contrário do PIN de 4 dígitos.
- A chave **não é gravada**. O SecureStore guarda só uma segunda cópia da MK embrulhada com
  scrypt(chave). Não vai para área de transferência; prints estão bloqueados, então a tela
  pede para anotar à mão.
- Login → "Esqueci meu PIN / Usar Chave de Recuperação" → chave + PIN novo. A mesma MK é
  embrulhada com o PIN novo (nenhum arquivo muda) e a chave usada é **trocada por uma nova**,
  mostrada em seguida. Usa o mesmo contador de tentativas do PIN.
- Na galeria: "Chave de recuperação › Gerar nova" (a anterior deixa de valer). Cofres criados
  pela versão sem recuperação aparecem com o aviso "Você ainda não tem uma chave de
  recuperação" e o botão "Gerar agora". Se a chave nova não for confirmada como anotada
  (app fechado antes), a galeria avisa.
- Quem tiver a chave **e** o aparelho consegue trocar o PIN: guarde-a longe do celular.

### Formato AHV v1 (um arquivo por item)

```
"AHV1" | versão | reservado | fileId(16)          ← 24 bytes em claro
FK embrulhada pela MK (AAD = cabeçalho|"fk")
blocos: u32 len | nonce | ct | tag   (AAD = cabeçalho|"chunk"|índice|último?)
meta JSON cifrada   (AAD = cabeçalho|"meta")
miniatura cifrada   (AAD = cabeçalho|"thumb")
trailer: offset da meta | "AHVE"
```

O índice e a marca de último bloco no AAD fazem reordenação, duplicação ou truncamento de
blocos falhar na autenticação. A meta cifrada guarda tipo, MIME, dimensões, duração, data de
importação, contagem de blocos, tamanho, impressão digital do conteúdo (SHA‑256 da lista de
SHA‑256 dos blocos) e o ID do asset na galeria. **Nomes originais não são guardados**; os
arquivos se chamam `<id aleatório de 128 bits>.ahv`.

### Importação atômica

1. Seletor do sistema (sem permissão de galeria); valida MIME **e** extensão
   (JPEG, PNG, HEIC/HEIF, WebP, GIF, MP4/M4V, MOV, 3GP, WebM; até 4 GB).
2. Confere o espaço livre (tamanho + 64 MB).
3. Gera a miniatura (fotos) e cifra em blocos para `tmp/<id>.part`.
4. Reabre o arquivo, autentica **todos** os blocos e confere tamanho e impressão digital.
5. Só então faz `move` para `items/<id>.ahv` (rename no mesmo volume).
6. Em qualquer falha ou se o cofre trancar no meio, o `.part` é apagado. Na inicialização,
   `tmp/`, a pasta de reprodução e os caches do seletor/manipulador são limpos.

### Sessão e ciclo de vida

- `AppState` `inactive` ou `background` → tela de privacidade imediata, chave‑mestra liberada
  (`SharedObject.release()`), caches de miniaturas e de `expo-image` limpos, vídeos
  decifrados apagados, volta para o PIN. Ao voltar, sempre pede autenticação.
- Exceção controlada: enquanto um diálogo do sistema aberto **pelo usuário** está ativo
  (seletor, prompt biométrico, permissão/diálogo de exclusão), a tela fica coberta mas a
  sessão não cai. Se o app ficar fora de foco por mais de 3 min nesse estado, tranca ao voltar.
- Se o app sair de foco enquanto o scrypt ou a biometria rodam, o resultado é descartado.
- Operações longas (importar, decifrar vídeo, verificar) abortam se o cofre trancar.
- Player: `staysActiveInBackground=false`, sem notificação "tocando agora", sem AirPlay,
  sem Picture in Picture e **sem tela cheia nativa** (no Android ela abre outra Activity, fora
  do `FLAG_SECURE`).

### Limite de tentativas

Contador no SecureStore, incrementado **antes** de verificar (matar o app não zera).
1–3 erros: sem espera; 4º: 30 s; 5º: 60 s; 6º: 2 min; 7º: 5 min; depois 15 min por tentativa.
Nunca bloqueia para sempre. Se o relógio voltar no tempo, a espera é reancorada a partir de
agora. Acerto do PIN, da chave de recuperação ou biometria zera o contador. PIN e chave de
recuperação compartilham o contador.

### Biometria

Conveniência, não substituta do PIN. Ao ativar, o sistema pede confirmação (no iOS via
`LocalAuthentication`; no Android o próprio Keystore pede ao gravar, então pode aparecer um
prompt). Uma cópia da MK fica num item separado do SecureStore com `requireAuthentication`
(iOS: `biometryCurrentSet`; Android: chave do Keystore com autenticação obrigatória). Ao
destrancar, a MK lida é conferida contra um valor de verificação cifrado.

| Situação | Comportamento |
| --- | --- |
| Sem hardware / sem cadastro / fraca | opção não aparece; motivo explicado |
| Prompt cancelado | cofre continua trancado |
| Bloqueada pelo sistema | mensagem para usar o PIN |
| Digitais/rosto alterados (chave invalidada) | biometria desativada; usar o PIN e reativar |

### Captura de tela e prévias

- Android: `FLAG_SECURE` (capturas/gravações pretas, prévia de recentes em branco).
- iOS: `preventScreenCaptureAsync` (oculta conteúdo em capturas e gravações) e
  `enableAppSwitcherProtectionAsync` (desfoque no seletor de apps), mais a tela de
  privacidade própria do app em `inactive`.

### Detector automático (fotos sensuais/íntimas)

Galeria do cofre › "Detector automático › Analisar galeria".

- **Motor:** [GantMan nsfw_model](https://github.com/GantMan/nsfw_model) 1.2.0, MobileNet v2
  (`assets/models/nsfw_mobilenet_v2_140_224.tflite`, 17 MB, licença MIT em
  `assets/models/NSFW_MODEL_LICENSE.txt`), rodando em TensorFlow Lite com
  `react-native-fast-tflite`, **só no aparelho**. Saída: probabilidades de `drawings`,
  `hentai`, `neutral`, `porn`, `sexy`.
- **Pré-processamento:** a foto é reduzida para 224×224 pelo `expo-image-manipulator`
  (JPEG temporário no cache, apagado na hora), decodificada em JS com `jpeg-js` e
  normalizada para [0,1]. Na carga, o app confere que o modelo espera float32
  `[1,224,224,3]` e devolve 5 classes; se não, o detector não liga.
- **Questionário (uma pergunta):** salvo no SecureStore (`ah_v1_nsfw_level`).

  | Nível | Pontuação usada | Bloqueia se |
  | --- | --- | --- |
  | Leve (apenas nudez explícita) | porn + hentai | > 85% |
  | Moderado (sensuais, lingerie, biquíni) | porn + hentai + sexy | > 60% |
  | Rígido (qualquer pele muito exposta) | porn + hentai + sexy | > 35% |

- **O que analisar:** "Fotos", "Vídeos" ou "Fotos e vídeos". A permissão pedida é só a do
  tipo escolhido.
- **Vídeos:** o vídeo não é reproduzido. O `expo-video` extrai quadros com o
  `MediaMetadataRetriever` do sistema, na memória (nenhum quadro vai para o disco): 4 quadros
  em vídeos com menos de 30 s, 8 até 5 min e 12 nos mais longos, espalhados pela duração.
  Cada quadro passa pelo mesmo modelo; o vídeo recebe a pontuação do pior quadro e a análise
  para no primeiro quadro acima do limite. Uma cena curta entre dois quadros amostrados pode
  passar despercebida.
- **Varredura:** pede permissão de leitura (no Android 14+ e no iOS dá para liberar só alguns
  itens), percorre do mais novo para o mais antigo, mostra progresso e pode ser pausada.
  Itens só na nuvem e formatos não suportados são pulados.
- **Segundo plano (tela bloqueada):** a análise roda em `src/services/scanRunner.ts`, fora
  das telas. Bloquear a tela ou sair do app tranca o cofre normalmente (a tela do PIN volta),
  mas a análise continua. No Android, o módulo local `modules/afterhours-scan-service` sobe um
  serviço em primeiro plano (`dataSync`; `mediaProcessing` no Android 15+) com uma tarefa JS
  headless, que mantém o processo e os timers ativos e segura um wake lock parcial. A
  notificação é neutra ("Analisando a galeria (X de Y)"), sem miniaturas, e fica oculta na
  tela de bloqueio. A permissão de notificação é pedida uma vez; sem ela a análise roda
  igual. Ao terminar ou pausar, o serviço se desliga. No iOS não há execução em segundo
  plano: a análise só avança com o app aberto.
- **Chave da análise:** como a chave-mestra sai da memória ao trancar, o ponto de retomada
  (`afterhours-vault/scan-state.bin`: posição + suspeitas) é cifrado com uma chave própria
  (AES-256-GCM, AAD próprio). Ela fica em `afterhours-vault/scan-key.bin`, embrulhada pela
  chave-mestra, então só é obtida com o cofre aberto. Durante a análise ela fica na memória
  mesmo trancado; ela só abre a lista de suspeitas da galeria, não abre nada do cofre. Sem
  análise rodando, trancar a tira da memória. Ver o resultado e mover itens exige destrancar.
- **Retomada:** o ponto é gravado a cada 10 itens e a cada suspeita. Se o sistema encerrar o
  app, ao abrir o detector a análise continua dali (perde-se no máximo o trabalho dos
  últimos 10 itens). Pausar pelo botão grava a posição exata ("Continuar análise" /
  "Recomeçar do zero"). Mudar o rigor descarta a análise anterior. Se a galeria mudar entre
  uma sessão e outra, alguns itens podem ser analisados de novo (sem duplicar na lista).
- **Ação:** as suspeitas aparecem numa grade com a pontuação, já marcadas. Você desmarca
  o que não quer e confirma. Para cada foto: cópia temporária → cifra no cofre →
  releitura completa → comparação da impressão digital com o original → **um** diálogo do
  sistema para apagar os originais. Se algo não conferir, o original fica na galeria.
  Nenhum app consegue esconder uma foto na galeria do sistema sem apagá-la, por isso
  "bloquear" = guardar no cofre + apagar o original com a sua confirmação.
- **Nada sai do aparelho:** nem fotos, nem vídeos, nem pontuações, nem a lista.

### Permissões

| Plataforma | Pedidas | Quando |
| --- | --- | --- |
| Ambas | nenhuma para importar | seletor do sistema |
| iOS | Face ID (`NSFaceIDUsageDescription`) | ao usar biometria |
| iOS | Fotos (`NSPhotoLibraryUsageDescription`) | ao usar o detector ou remover um original |
| Android | `READ_MEDIA_IMAGES/VIDEO` (ou `READ/WRITE_EXTERNAL_STORAGE` ≤ 12) | ao usar o detector ou remover um original |
| Android | `USE_BIOMETRIC` | biometria |
| Android | `POST_NOTIFICATIONS` (13+) | uma vez, ao iniciar a primeira análise (opcional) |
| Android | `FOREGROUND_SERVICE(_DATA_SYNC/_MEDIA_PROCESSING)`, `WAKE_LOCK` | concedidas na instalação; análise em segundo plano |

Bloqueadas explicitamente: câmera, microfone, localização de mídia, áudio,
`SYSTEM_ALERT_WINDOW`. A permissão `INTERNET` continua no manifesto porque o development
build precisa dela para falar com o Metro; nenhum código do app faz requisições de rede.
Atenção para a Google Play: declarar `READ_MEDIA_*` exige justificar o uso no Play Console.

## O que fica em claro e limites conhecidos

Seja qual for a criptografia, estes limites existem. Leia antes de confiar no app.

1. **PIN de 4 dígitos = 10.000 combinações.** Quem extrair o conteúdo do SecureStore
   (aparelho com root/jailbreak, falha no Keystore) consegue testar todos os PINs fora do
   aparelho em pouco tempo, apesar do scrypt. A proteção real contra isso é o
   Keychain/Keystore; contra tentativas no próprio app, o limite progressivo.
2. **Vídeo é decifrado para um arquivo temporário** em `Caches/afterhours-playback/` enquanto
   toca, porque o player precisa ler do disco. É apagado ao sair do visualizador, ao trancar
   e na inicialização seguinte. Se o app for morto à força durante a reprodução, o arquivo
   fica até a próxima abertura. (No iOS essa pasta também está fora do backup e com Data
   Protection.) Fotos até 48 MB são decifradas só na memória; acima disso também usam arquivo
   temporário.
3. **Cópias em claro de terceiros por instantes:** o `expo-image-picker` copia o item escolhido
   para o cache do app, e o `expo-image-manipulator` grava a miniatura em cache. Ambos são
   apagados logo após cifrar e novamente na inicialização, mas existem em claro durante a
   importação.
4. **PIN na memória JS:** o PIN passa por uma string do JavaScript, que é imutável e não pode
   ser sobrescrita; ela é descartada mas pode permanecer na memória até o GC. Os buffers de
   chave são zerados (melhor esforço) e os objetos nativos de chave são liberados ao trancar,
   mas não há garantia de que o sistema não tenha feito cópias.
5. **Metadados visíveis no disco:** quantidade de itens, tamanho aproximado de cada um e datas
   do sistema de arquivos. Tipo, dimensões, duração e miniatura ficam cifrados.
6. **Vídeos não têm miniatura** (seria preciso extrair um quadro em claro); aparecem com ícone
   e duração.
7. **Formatos:** HEIC depende do decodificador do sistema (Android 9+ costuma ler). Se a
   miniatura não puder ser gerada, o item é guardado sem ela.
8. **Comparação com o original no iOS** pode falhar se o seletor entregou uma versão convertida
   (por exemplo HEIC→JPEG ou foto editada). Nesse caso o app mantém o original e explica.
9. **Android 10 ou anterior:** o sistema não tem diálogo nativo de exclusão de mídia de outros
   apps; a confirmação é só a do AfterHours.
10. **Tela cheia de vídeo desligada** de propósito (ver Sessão e ciclo de vida).
11. **Troca de PIN só pela chave de recuperação** e sem exportação nesta versão.
12. **Chave de recuperação na memória JS:** como o PIN, passa por strings imutáveis do
    JavaScript enquanto é mostrada ou digitada.
13. **Detector erra.** O modelo tem ~93% de acerto no conjunto de validação do autor, o que
    significa falsos positivos (praia, academia, bebês) e falsos negativos. Por isso nada
    é movido sem revisão. Fotos muito escuras, desenhos e capturas de tela confundem mais.
14. **Permissão ampla de fotos para o detector.** A especificação original pedia só o
    seletor do sistema; o detector precisa ler a galeria para achar fotos sozinho. A
    permissão só é pedida ao tocar em "Analisar galeria". Na Google Play, `READ_MEDIA_IMAGES`
    exige justificativa no Play Console.
15. **Velocidade:** cerca de 100–400 ms por foto num celular intermediário (estimativa, não
    medida); galerias grandes levam minutos. A varredura recomeça do zero a cada vez.
16. **Durante a varredura**, uma miniatura de 224 px de cada foto existe por instantes no
    cache do app (apagada logo após a análise e de novo na inicialização). Ao mover, uma
    cópia temporária do original fica no cache até ser cifrada.

## Recuperação, backups e exclusão

- **Recuperação só pela chave de recuperação** (ver acima). Esqueceu o PIN **e** perdeu a
  chave = conteúdo perdido. Não existe e‑mail, servidor nem suporte. A biometria pode
  continuar abrindo o cofre enquanto não for invalidada, mas não é um mecanismo de recuperação.
- **Backups desligados:** Android com `allowBackup=false` + `fullBackupContent` +
  `dataExtractionRules` excluindo todos os domínios (nuvem e transferência entre aparelhos).
  iOS com `NSURLIsExcludedFromBackupKey` nas pastas do cofre e SecureStore
  `THIS_DEVICE_ONLY`. Consequência: trocar de aparelho ou restaurar backup **não leva o cofre**.
- **Reinstalação no iOS:** o Keychain sobrevive à desinstalação, os arquivos não. O arquivo
  `.vault-id` liga os dois; se não baterem, as entradas antigas do Keychain são apagadas e o
  app pede um novo PIN.
- **Excluir do cofre:** apaga o `.ahv` após confirmação. Em armazenamento flash, apagar não
  garante sobrescrita física, mas o conteúdo continua cifrado.
- **Remover o original da galeria** (opcional, no visualizador): só aparece se o seletor
  informou o ID do asset. Fluxo: confirmação do app explicando o diálogo do sistema e que o
  original pode ficar na lixeira ("Apagados recentemente") ou em backups (iCloud, Google
  Fotos) → verificação completa da cópia cifrada → permissão de galeria → leitura do original
  e comparação de tamanho e impressão digital → diálogo nativo de exclusão. Qualquer falha ou
  cancelamento mantém o original. **Nada é removido automaticamente após importar.**

## Verificações realizadas

Executadas em Windows 11, Node 26.13, em 22/11/2026. **Nenhuma em aparelho ou emulador.**

| Verificação | Resultado |
| --- | --- |
| `npm ci` | ok |
| `npx expo install --check` | "Dependencies are up to date" |
| `npx tsc --noEmit` | ok, 0 erros |
| `npm test` | 43 verificações ok: 13 do formato + 13 de PIN/recuperação + 8 do detector + 9 da análise em segundo plano, retomada e vídeos (ver abaixo) |
| `npx expo export --platform android` | ok, bundle Hermes de 2,4 MB |
| `npx expo export --platform ios` | ok, bundle Hermes de 2,4 MB |
| `npx expo prebuild --platform android --no-install` | ok; manifesto conferido: `allowBackup="false"`, `dataExtractionRules` e `fullBackupContent` apontando para os XML gerados, CAMERA/RECORD_AUDIO/SYSTEM_ALERT_WINDOW removidas |
| `npx expo prebuild --platform ios` | **não executável no Windows**; Info.plist conferido via `npx expo config --type introspect`: Face ID e Fotos presentes, sem câmera/microfone, `UIFileSharingEnabled=false` |
| `npx expo-doctor` | 19/20; o item restante diz que `.expo/` não está no Git ignore, mas está no `.gitignore`: não há Git instalado nesta máquina para o doctor conferir |
| Compilação nativa Android (`gradlew assembleRelease`) | ok, APK de teste (ver "APK de teste" abaixo) |
| Compilação iOS (Xcode), módulo Swift | **não executada** (exige macOS) |

`npm run test:format` roda o código real de `src/services/cryptoFile.ts` em Node, com
`expo-crypto` e `expo-file-system` substituídos por equivalentes sobre WebCrypto/fs:
arquivo cifrado começa com `AHV1` e não contém assinatura de mídia, trechos do conteúdo,
MIME nem ID da galeria; decifra idêntico (foto, vídeo múltiplo exato do bloco, arquivo de
64 bytes); impressão digital do original confere; MK errada rejeitada; byte adulterado,
blocos reordenados e arquivo truncado detectados; importação aborta ao trancar.
Isso valida o formato e a lógica, **não** o comportamento do módulo nativo no aparelho.

`npm run test:security` roda o código real de `src/services/security.ts` com SecureStore em
memória. O mock do `expo-crypto` recusa string em `fromCombined`, como o Android, para que o
bug do "PIN correto recusado" não volte sem ser notado. Confere: o mesmo PIN abre; PIN
errado é recusado e o certo continua funcionando; PIN mal formatado nem conta tentativa;
espera progressiva; PIN e chave não ficam em claro no SecureStore; chave aceita minúsculas,
espaços e hífens; chave errada recusada; chave certa redefine o PIN; PIN antigo e chave usada
deixam de valer; gerar chave nova invalida a anterior.

`scripts/detector.test.ts` confere a lógica do detector em Node: ordem das 5 classes,
limites de cada nível (Leve não bloqueia biquíni; Moderado bloqueia; Rígido bloqueia pele
exposta mas não foto comum), limite estrito, pontuação limitada a [0,1] e o
pré-processamento JPEG → RGB 224×224 → float32 [0,1]. **O modelo TFLite em si não roda em
Node**: a qualidade real da detecção só pode ser avaliada no aparelho.

### APK de teste (Android, Windows)

O caminho deste projeto tem espaços, o que quebra o build nativo. O APK de teste foi gerado numa
cópia fora do caminho com espaços, com o JDK 17 (Temurin) — o JDK 25 que vem com o Android Studio
é novo demais para o React Native 0.83:

```powershell
npx expo prebuild --platform android --clean
```

```powershell
$env:JAVA_HOME="<pasta-do-jdk17>"; cd android; .\gradlew.bat assembleRelease "-PreactNativeArchitectures=arm64-v8a,armeabi-v7a"
```

Saída: `android/app/build/outputs/apk/release/app-release.apk`, assinado com a chave de
debug (serve para teste, não para a Play Store). Nesta máquina também foi preciso apontar a
pasta temporária do Java para uma pasta sem espaços (`-Djdk.net.unixdomain.tmpdir`) e subir o plugin
`foojay-resolver-convention` de 0.5.0 para 1.0.0 dentro de `node_modules`; refazer após `npm ci`.

## Teste manual em aparelho

Faça num aparelho real (biometria não funciona de verdade em simulador) com um build debug.

| # | Critério | Como testar |
| --- | --- | --- |
| 1 | Instalação limpa | Instalar, criar PIN, anotar a chave de recuperação, fechar o app pelo multitarefa, abrir e entrar com o mesmo PIN. |
| 1b | Recuperação | Na tela de PIN: "Esqueci meu PIN", digitar a chave (teste em minúsculas), definir PIN novo; anotar a chave nova; trancar; PIN antigo recusado, PIN novo entra; chave antiga recusada. |
| 2 | PIN errado / atraso | Errar 4 vezes: 4ª tentativa gera espera de 30 s com contagem; matar e reabrir o app mantém a espera. |
| 3 | Criptografia e abertura | Importar 1 foto e 1 vídeo; abrir os dois após trancar e destrancar. |
| 4 | Sem mídia em claro | Android debug: `adb exec-out run-as com.afterhours.vault tar c files/afterhours-vault > vault.tar`, extrair e rodar `npm run inspect:vault -- <pasta>`. iOS: Xcode › Devices › Download Container e inspecionar `Documents/afterhours-vault`. |
| 5 | Trava ao sair | Minimizar, bloquear a tela, abrir a central de notificações, trocar de app: sempre volta ao PIN; a prévia no multitarefa não mostra conteúdo. |
| 6 | Biometria | Ativar no switch (prompt do sistema), trancar, entrar pela biometria; cancelar o prompt mantém trancado; cadastrar nova digital/rosto e confirmar que a biometria é desativada com aviso. |
| 7 | Seleção cancelada / falha | Abrir o "+" e cancelar; importar e minimizar no meio: nenhum item parcial aparece e `tmp/` fica vazio (via passo 4). |
| 8 | Remover original | Importar uma foto da câmera, abrir, "Remover original": verificar diálogo do app, permissão e diálogo nativo; cancelar no diálogo nativo preserva a foto na galeria. |
| 9 | Capturas | Tentar screenshot e gravação de tela dentro do app (Android: bloqueado/preto; iOS: conteúdo oculto). |
| 10 | Build | Ver [Verificações realizadas](#verificações-realizadas). |
| 10b | Detector | Galeria › "Analisar galeria": responder o questionário, conceder acesso às fotos, ver progresso e "Parar"; conferir que fotos comuns não aparecem e as sensuais sim (testar os 3 níveis); desmarcar uma, mover as outras, confirmar no diálogo do sistema; conferir que estão no cofre e saíram da galeria. Negar a permissão e trancar no meio da varredura também. |
| 11 | Documentação | Registrar aqui quais destes passos foram executados em aparelho, modelo e versão do sistema. |

Também vale testar: pouco espaço livre (importar vídeo grande com o disco quase cheio),
arquivo não suportado (ex.: vídeo AVI via "Arquivos"), item só no iCloud sem conexão, e
item corrompido (alterar bytes de um `.ahv` num build debug: deve aparecer como ilegível
com opção de remover).
