// Inspeciona uma cópia do diretório do cofre tirada de um aparelho e confirma que
// nenhum arquivo é mídia em claro. Uso: npm run inspect:vault -- <pasta>
// Como obter a pasta (build debug no Android):
//   adb exec-out run-as com.afterhours.vault tar c files/afterhours-vault > vault.tar
import * as fs from 'node:fs';
import * as path from 'node:path';

import { looksLikePlainMedia } from './mediaSignatures';

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

const root = process.argv[2];
if (!root || !fs.existsSync(root)) {
  console.error('Uso: npm run inspect:vault -- <pasta afterhours-vault copiada do aparelho>');
  process.exit(2);
}

let problems = 0;
for (const file of walk(root)) {
  const head = Buffer.alloc(64);
  const fd = fs.openSync(file, 'r');
  const n = fs.readSync(fd, head, 0, 64, 0);
  fs.closeSync(fd);
  const rel = path.relative(root, file);
  const media = looksLikePlainMedia(head.subarray(0, n));
  const isAhv = head.subarray(0, 4).toString('ascii') === 'AHV1';
  if (media) {
    problems++;
    console.log(`EM CLARO  ${rel}  (${media})`);
  } else if (rel.endsWith('.ahv') && !isAhv) {
    problems++;
    console.log(`INVÁLIDO  ${rel}  (não começa com AHV1)`);
  } else {
    console.log(`ok        ${rel}${isAhv ? '  (AHV1)' : ''}`);
  }
}
console.log(problems ? `\n${problems} problema(s).` : '\nNenhum arquivo de mídia em claro encontrado.');
process.exit(problems ? 1 : 0);
