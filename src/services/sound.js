import { EQList } from 'lavalink-client';

/** A server's saved sound: an equalizer preset, a speed effect, and bass/treble on top. */
export const FLAT = { preset: null, effect: null, bass: 0, treble: 0 };
export const TONE_LIMIT = 5;
const STEP = 0.04;
const BASS_BANDS = [0, 1, 2, 3];
const TREBLE_BANDS = [10, 11, 12, 13, 14];
const EFFECTS = {
  Nightcore: { speed: 1.29, pitch: 1.29, rate: 0.9365 },
  Vaporwave: { speed: 0.85, pitch: 0.8, rate: 1 },
};

export const isFlat = (sound) => !sound.preset && !sound.effect && !sound.bass && !sound.treble;

function equalizer({ preset, bass, treble }) {
  const gains = Array(15).fill(0);
  for (const { band, gain } of EQList[preset] ?? []) gains[band] = gain;
  for (const band of BASS_BANDS) gains[band] += bass * STEP;
  for (const band of TREBLE_BANDS) gains[band] += treble * STEP;
  if (gains.every((gain) => gain === 0)) return [];
  // Lavalink accepts -0.25 to 1.
  return gains.map((gain, band) => ({ band, gain: Math.max(-0.25, Math.min(1, gain)) }));
}

/** Sends everything at once: Lavalink replaces all filters on each update. */
export async function applySound(player, sound) {
  const filters = player.filterManager;
  filters.equalizerBands = equalizer(sound);
  filters.data.timescale = { ...(EFFECTS[sound.effect] ?? { speed: 1, pitch: 1, rate: 1 }) };
  filters.filters.nightcore = sound.effect === 'Nightcore';
  filters.filters.vaporwave = sound.effect === 'Vaporwave';
  filters.filters.custom = false;
  await filters.applyPlayerFilters();
}

export function describeSound({ preset, effect }) {
  return [effect, preset && `Equalizer: ${preset}`].filter(Boolean);
}
