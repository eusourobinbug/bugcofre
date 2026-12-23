// Assinaturas ("magic bytes") de formatos de foto e vídeo comuns.
// Retorna o nome do formato detectado no início do buffer, ou null.
export function looksLikePlainMedia(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'JPEG';
  if (b.length >= 8 && b[0] === 0x89 && ascii(1, 4) === 'PNG') return 'PNG';
  if (b.length >= 6 && ascii(0, 4) === 'GIF8') return 'GIF';
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'WEBP';
  if (b.length >= 12 && ascii(4, 8) === 'ftyp') return `ISO-BMFF (${ascii(8, 12)})`; // MP4, MOV, HEIC, 3GP
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'WebM/Matroska';
  return null;
}
