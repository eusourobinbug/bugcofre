# Avisos de terceiros — BugCofre

O código próprio do BugCofre é MIT (ver [LICENSE](LICENSE)); nome, personagem, artes e marca
Robin Bug ficam fora dessa licença. Componentes de terceiros mantêm seus próprios direitos:

## Incluídos neste repositório

- **Modelo de detecção** `assets/models/nsfw_mobilenet_v2_140_224.tflite` — GantMan/nsfw_model,
  release 1.2.0 (MobileNetV2), licença MIT dos desenvolvedores do nsfw_model. Origem, hash
  SHA-256 e texto completo em `assets/models/NSFW_MODEL_LICENSE.txt`. O hash do arquivo neste
  pacote confere com o registrado na licença.
- **Fontes** em `assets/fonts/` — Chakra Petch, Inter e JetBrains Mono, sob SIL Open Font
  License 1.1; textos em `assets/fonts/OFL-ChakraPetch.txt`, `OFL-Inter.txt` e
  `OFL-JetBrainsMono.txt`.
- **Arte do Robin Bug** (`assets/robin-bug.webp`, ícones) — marca/artes do Robin Bug, não
  liberadas para uso como marca de terceiros.

## Dependências (baixadas via `npm ci`, não incluídas aqui)

Expo SDK 55 e módulos `expo-*`, React, React Native, `@noble/hashes`, `jpeg-js`,
`react-native-fast-tflite`, `react-native-nitro-modules`, `react-native-safe-area-context`,
`@expo/vector-icons` e ferramentas de desenvolvimento (TypeScript, esbuild) — cada um sob sua
própria licença (majoritariamente MIT), conforme o `package-lock.json`. Ao distribuir um
binário, inclua os avisos exigidos por essas licenças.

## Não incluído

Nenhuma foto, vídeo ou dado pessoal de usuário faz parte deste pacote. APKs de teste antigos,
`node_modules`, pastas geradas `android/`/`ios/` e chaves de assinatura ficam fora do
repositório (ver `.gitignore` e [docs/PENDENCIAS.md](docs/PENDENCIAS.md)).
