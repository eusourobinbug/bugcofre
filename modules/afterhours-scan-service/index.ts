import { requireOptionalNativeModule } from 'expo';

type ScanServiceModule = {
  /** Inicia o serviço em primeiro plano (precisa ser chamado com o app visível). */
  start(text: string): boolean;
  update(text: string, done: number, total: number): void;
  stop(): void;
};

// Módulo local só para Android (veja android/). Mantém o processo vivo e os timers do
// JavaScript rodando enquanto a análise da galeria acontece com a tela bloqueada.
// No iOS e em Expo Go o módulo não existe e a análise só avança com o app aberto.
export default requireOptionalNativeModule<ScanServiceModule>('AfterHoursScanService');
