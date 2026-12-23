/**
 * Estilo Bug (tema do Robin Bug): escuro, vermelho neon (marca) e azul elétrico (interação/seleção).
 * Os nomes antigos (onyx, burgundy, champagne…) continuam existindo e apontam para os tokens Bug,
 * para que todas as telas usem o tema sem mudar cada arquivo.
 */
const bug = {
  bg: '#07090f',
  surface: '#0e131e',
  surface2: '#151b29',
  line: '#222b3e',
  fg: '#eaf0fa',
  muted: '#8d97ad',
  red: '#ff2e45',
  redSoft: 'rgba(255, 46, 69, 0.14)',
  blue: '#3aa8ff',
  blueSoft: 'rgba(58, 168, 255, 0.14)',
  ok: '#2fd27a',
  warn: '#ffb020',
  bad: '#ff5a6a',
  onAccent: '#05070c',
} as const;

export const colors = {
  ...bug,

  // Nomes legados → tokens Bug.
  onyx: bug.bg,
  burgundy: bug.surface,
  burgundyDeep: bug.surface2,
  crimson: bug.red,
  champagne: bug.blue,
  ice: bug.fg,
  slate: bug.muted,
  hairline: bug.line,
  crimsonSoft: bug.redSoft,
  overlay: 'rgba(7, 9, 15, 0.92)',
} as const;
