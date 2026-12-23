# BugCofre — pendências antes de publicar (23/12/2026)

Estado: **beta fechado primeiro; NÃO divulgar download.** Staging limpo preparado a partir de
`E:\Claude\Criar app para fotos privadas\AfterHours`, só por lista de permissão. Nada foi
publicado e nenhum repositório foi criado nesta etapa.

## Bloqueios para release/download

- [ ] **Teste em aparelho real** (Android e, se for lançar iOS, iPhone): roteiro manual completo
      de `docs/MODELO-DE-SEGURANCA.md` (instalação limpa, PIN/recuperação, importar foto/vídeo,
      sem mídia em claro via `inspect:vault`, trava ao sair, biometria, seleção cancelada,
      remover original, capturas, detector nos 3 níveis). Registrar aparelho, sistema e resultado.
      Hoje só há testes em Node e compilação registrados; o README original afirma que o app
      **não foi executado em aparelho real nem emulador**.
- [ ] **Alinhar versão:** código em `1.0.0`, mas APKs de teste `1.0.0`–`1.0.8` existem fora do
      repo. Definir a versão do beta e alinhar `package.json`, `app.json` e o binário.
- [ ] **Decidir identidade:** nome público BugCofre × nome interno AfterHours
      (`com.afterhours.vault`, scheme `afterhours`, textos das permissões). Trocar pacote/scheme
      quebra atualização de instalações de teste; decidir antes do beta fechado.
- [ ] **Assinatura de release:** gerar chave de release própria, guardada fora do repositório
      (a pasta gerada `android/` continha apenas `debug.keystore`, excluído do pacote; APKs de
      teste foram assinados com chave de debug). Binário só em GitHub Releases com `SHA256SUMS.txt`.
- [ ] **Build limpo a partir deste pacote:** `npm ci`, `npm test`, `npm run typecheck`,
      prebuild e build de release em caminho sem espaços; conferir manifesto gerado
      (`allowBackup=false`, permissões bloqueadas) e o ajuste do `foojay-resolver-convention`
      citado no documento de segurança.
- [ ] **Revisão de segurança independente** do formato AHV, do scrypt/PIN de 4 dígitos e dos
      temporários em claro, antes de qualquer promessa pública. Nunca prometer "inviolável".
- [ ] **Detector:** validar qualidade real no aparelho e a justificativa de `READ_MEDIA_IMAGES`
      se um dia for à Google Play; revisar falsos positivos com fotos comuns (praia, academia).
- [ ] Capturas de tela **fictícias** (nenhuma foto pessoal) e textos de loja/beta.

## Excluído deste pacote (propositalmente)

- 9 APKs de teste da pasta pai (`AfterHours-1.0.0-teste.apk` … `1.0.8`), `node_modules/`
  (~48 mil itens varridos), `android/` gerado (inclui `build/`, `app/build/` e
  `app/debug.keystore`), `AGENTS.md` do template e qualquer foto/dado de cofre — nenhum foi
  aberto nem copiado. PINs/chaves que aparecem em `scripts/*.test.ts` são fixtures de teste,
  não credenciais reais.
- Varredura de segredos no staging (23/12/2026): nenhum arquivo `.env`/chave/certificado e
  nenhum padrão de token/senha embutida encontrado; sem caminhos pessoais no código.

## Repositório sugerido

- Nome: `bugcofre` · URL futura: https://github.com/eusourobinbug/bugcofre
- Descrição: "BugCofre — cofre de fotos privadas com criptografia no aparelho (beta fechado,
  sem download ainda). Robin Bug cria, Bugzinho explica."
- Tópicos sugeridos: `privacidade`, `criptografia`, `react-native`, `expo`, `android`, `ios`
