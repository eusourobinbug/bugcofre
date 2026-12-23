# BugCofre — Fotos Privadas 🔐

🎭 O Robin Bug cria. 🤖 O Bugzinho explica. 💻 Você usa de graça.

## 🎭 O Bug apresenta

Cúmplice, criei o **BugCofre**: um cofre no seu celular para as fotos e vídeos que você
escolher guardar longe da galeria comum. Tudo fica **no aparelho** — não existe servidor,
conta, upload, anúncio nem métrica. Cada foto e vídeo é cifrado com **AES-256-GCM** antes
de ser gravado, com PIN, biometria opcional e chave de recuperação.

Meu plano maligno? Você não pagar nada. 😂

> 🚧 **Beta fechado, em preparação — ainda não há download.** O código-fonte está aqui para
> estudo e revisão, mas o aplicativo **não foi validado em aparelho real** e **não é
> "inviolável"**: nenhum cofre é. Leia os limites abaixo antes de confiar qualquer foto a ele.
> O nome interno do projeto ainda é **AfterHours** (pacote `com.afterhours.vault`); a troca
> de nome/identidade será decidida antes do beta. Quando houver versão para baixar, o link
> entra aqui, no topo desta página.

## 🤖 O Bugzinho explica — como vai funcionar

> Aprendi uma coisa! Vem que eu te mostro. — Bugzinho

1. Você cria um **PIN de 4 dígitos** e anota a **chave de recuperação** num lugar seguro
   (papel, longe do celular). Sem PIN **e** sem chave, o conteúdo se perde — não há
   "esqueci minha senha" por e-mail, porque não há servidor.
2. Toque em **+**, escolha fotos/vídeos pelo seletor do sistema e eles entram cifrados no cofre.
3. Se quiser, use **Analisar galeria**: um detector local (no aparelho, nada é enviado)
   sugere fotos sensuais/íntimas para você revisar uma a uma. Nada é movido sem sua confirmação.
4. Para tirar algo do cofre, abra o item e use exportar/compartilhar. Remover o original da
   galeria é opcional, sempre com confirmação e verificação da cópia cifrada antes.
5. Ao sair do app, ele tranca sozinho e volta para a tela de PIN.

## Limites honestos (leia antes de usar)

Resumo — o documento completo está em [docs/MODELO-DE-SEGURANCA.md](docs/MODELO-DE-SEGURANCA.md):

- **PIN de 4 dígitos são só 10.000 combinações.** A proteção contra quem extrair os dados do
  aparelho depende do Keychain/Keystore do sistema; aparelho com root/jailbreak muda o jogo.
- **Vídeo (e foto muito grande) é decifrado para arquivo temporário** enquanto é exibido e
  apagado depois; se o app for morto no meio, o temporário fica até a próxima abertura.
- **Cópias em claro por instantes** podem existir no cache durante a importação (seletor e
  miniatura), apagadas logo após cifrar.
- **Backup desligado de propósito:** trocar de aparelho ou restaurar backup **não leva o cofre**.
- **O detector erra** (falsos positivos e negativos). Por isso nada é movido sem revisão.
- **Versões desencontradas:** o código está em `1.0.0` (`package.json`/`app.json`), mas já
  existiram APKs de teste numerados até `1.0.8` fora deste repositório. Nenhum deles é
  lançamento; a numeração será alinhada antes do beta.
- **Sem teste em aparelho real registrado:** as verificações feitas até aqui são testes em
  Node (formato cifrado, PIN/recuperação, detector) e compilação. Biometria, galeria,
  exclusão de original e capturas de tela precisam do roteiro manual em celular de verdade.

## Para quem programa

Expo SDK 55 · React Native 0.83 · TypeScript · Android 7+ / iOS 15.1+.

```powershell
npm ci
npm test          # testes em Node: formato cifrado + PIN/recuperação + detector
npm run android   # development build (gera android/ via prebuild; não funciona no Expo Go)
```

`android/` e `ios/` são gerados (Continuous Native Generation) e ficam fora do repositório:
mudanças nativas moram em `app.json`, `plugins/` e `modules/`. Detalhes, comandos e o roteiro
de teste manual estão em [docs/MODELO-DE-SEGURANCA.md](docs/MODELO-DE-SEGURANCA.md) e as
pendências de lançamento em [docs/PENDENCIAS.md](docs/PENDENCIAS.md).

## Privacidade, licença e marca

- [PRIVACY.md](PRIVACY.md) — o que o app guarda, permissões e o que ele nunca faz.
- Código sob [licença MIT](LICENSE). Nome, personagem, artes e marca **Robin Bug** não são
  liberados por essa licença para uso como marca de terceiros.
- Modelo de detecção, fontes e bibliotecas de terceiros: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Problemas e sugestões

Achou um erro ou tem uma ideia? Abra uma conversa na aba **Issues** — **sem enviar fotos
privadas, PIN, chave de recuperação ou qualquer dado pessoal**, por favor.

🌎 Vamos fazer do mundo um BUG melhor!
