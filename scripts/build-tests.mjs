// Empacota os testes para Node trocando os módulos nativos por mocks em scripts/mocks.
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mock = (name) => path.join(root, 'scripts', 'mocks', `${name}.ts`);

const packages = {
  'expo-crypto': mock('expo-crypto'),
  'expo-file-system': mock('expo-file-system'),
  'expo-secure-store': mock('expo-secure-store'),
  'react-native': mock('react-native'),
  'expo-asset': mock('native-stubs'),
  'expo-image-manipulator': mock('native-stubs'),
  'react-native-fast-tflite': mock('native-stubs'),
  'expo-image-picker': mock('native-stubs'),
  'expo-media-library': mock('expo-media-library'),
  'expo-video': mock('native-stubs'),
  'expo-sharing': mock('export-mocks'),
};

// Imports relativos trocados por mocks, por arquivo que importa (só no teste da varredura).
const relative = {
  'galleryScan.ts': { './nsfw': 'nsfw', './storage': 'scan-storage', './vault': 'scan-vault' },
  'scanState.ts': { './storage': 'scan-storage' },
  'scanRunner.ts': { '../../modules/afterhours-scan-service': 'scan-service' },
  'galleryDelete.ts': { '../../modules/afterhours-scan-service/mediaTools': 'media-tools' },
  'exportItems.ts': { './cryptoFile': 'export-mocks', './storage': 'export-mocks', './vault': 'export-mocks' },
};

const mocks = {
  name: 'afterhours-mocks',
  setup(b) {
    b.onResolve({ filter: /.*/ }, (args) => {
      if (packages[args.path]) return { path: packages[args.path] };
      const byImporter = relative[path.basename(args.importer)];
      if (byImporter?.[args.path]) return { path: mock(byImporter[args.path]) };
      // security.ts importa './storage' (sistema de arquivos); no teste, um mock em memória.
      if (args.path === './storage' && args.importer.endsWith(path.join('services', 'security.ts'))) {
        return { path: mock('storage') };
      }
      return undefined;
    });
  },
};

for (const name of ['vault-format', 'security', 'detector', 'scan-resume', 'export']) {
  await build({
    entryPoints: [path.join(root, 'scripts', `${name}.test.ts`)],
    outfile: path.join(root, '.test-build', `${name}.test.mjs`),
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'warning',
    plugins: [mocks],
    loader: { '.tflite': 'empty' }, // o modelo não roda em Node
  });
}
