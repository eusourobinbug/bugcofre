# Privacidade — BugCofre (AfterHours)

O BugCofre foi desenhado para **não coletar nada**:

- **Sem servidor, sem conta, sem upload, sem anúncio, sem métrica/analytics.** O aplicativo
  não envia suas fotos, vídeos ou dados de uso para ninguém.
- **Tudo fica no aparelho.** Fotos e vídeos guardados são cifrados (AES-256-GCM) na pasta
  privada do app. Metadados visíveis no disco se limitam a quantidade de itens, tamanho
  aproximado e datas do sistema de arquivos; tipo, dimensões, duração e miniatura ficam cifrados.
- **PIN e chaves** ficam no armazenamento seguro do sistema (Keychain no iOS, Keystore no
  Android, via `expo-secure-store`), nunca em texto claro no disco do app. A chave-mestra é
  aleatória e embrulhada pelo PIN (scrypt) e pela chave de recuperação.
- **Detector de fotos sensíveis roda 100% no aparelho** (modelo TFLite local). Nenhuma imagem
  é enviada para análise externa. A permissão ampla de fotos só é pedida se você tocar em
  "Analisar galeria", e nada é movido sem sua revisão e confirmação.
- **Permissões mínimas:** fotos/vídeos (ler, para importar/analisar/remover original com sua
  confirmação) e biometria (opcional, para destrancar). Câmera, microfone, localização de
  mídia e outras permissões são bloqueadas na configuração do app.
- **Backup desligado:** Android com `allowBackup=false` e regras de extração excluindo todos
  os domínios; iOS com exclusão de backup nas pastas do cofre. Consequência: trocar de
  aparelho ou restaurar backup **não leva o cofre** — guarde a chave de recuperação e exporte
  o que for importante antes de trocar de celular.
- **Temporários:** durante importação/exibição podem existir cópias em claro por instantes no
  cache do app (seletor do sistema, miniatura, vídeo em reprodução), apagadas ao concluir,
  ao trancar e na inicialização seguinte. Limites completos em
  [docs/MODELO-DE-SEGURANCA.md](docs/MODELO-DE-SEGURANCA.md).
- **Exclusão:** apagar um item remove o arquivo cifrado após confirmação; em memória flash,
  apagar não garante sobrescrita física, mas o conteúdo permanece cifrado. Remover o original
  da galeria é opcional e passa pelo diálogo do sistema — cópias podem continuar existindo em
  "Apagados recentemente" ou em backups de nuvem (iCloud/Google Fotos) que você mesmo mantém.

> Estado atual: beta fechado em preparação, sem validação em aparelho real registrada.
> Não confie ao BugCofre a única cópia de algo importante nesta fase.
