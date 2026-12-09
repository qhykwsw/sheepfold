export type Tone = 'ok' | 'warn' | 'bad' | 'unknown';

const RANK: Record<Tone, number> = { ok: 0, unknown: 1, warn: 2, bad: 3 };

export const worst = (tones: Tone[]): Tone =>
  tones.reduce<Tone>((a, b) => (RANK[b] > RANK[a] ? b : a), 'ok');

export type CellState = 'ok' | 'failed' | 'mixed' | 'running' | null;
