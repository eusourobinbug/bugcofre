import { registerRootComponent } from 'expo';

import App from './App';
import { registerScanTask } from './src/services/scanRunner';

// Tarefa do serviço Android que mantém a análise da galeria rodando com a tela bloqueada.
registerScanTask();

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
