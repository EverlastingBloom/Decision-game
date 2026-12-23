/** Master into music, effects and interface, with a limiter last so nothing clips (D-150). */
import { LAYERS, type Layer } from './mix';

export const BUSES = ['master', 'music', 'sfx', 'ui'] as const;
export type Bus = (typeof BUSES)[number];
/** In percent, as the settings hold them. */
export type Volumes = Record<Bus, number>;
export const DEFAULT_VOLUMES: Readonly<Volumes> = { master: 80, music: 65, sfx: 80, ui: 45 };

/** Loudness as the ear takes it: half way is not half the pressure. */
export const gainOf = (percent: number): number => (percent / 100) ** 2;

/** Nothing on this bus can be heard, so nothing on it need be made. */
export const isSilent = (v: Volumes, bus: Bus): boolean => v.master === 0 || v[bus] === 0;

export interface Desk {
  master: GainNode;
  music: GainNode;
  sfx: GainNode;
  ui: GainNode;
  layers: Record<Layer, GainNode>;
}

export function buildDesk(ctx: BaseAudioContext, v: Volumes): Desk {
  const gain = (value: number, to: AudioNode): GainNode => {
    const g = ctx.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  };
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -9;
  limiter.knee.value = 4;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.15;
  // The compressor adds gain of its own to make up for what it takes; this holds it under full.
  const ceiling = gain(0.85, ctx.destination);
  limiter.connect(ceiling);
  const master = gain(gainOf(v.master), limiter);
  const music = gain(gainOf(v.music), master);
  return {
    master,
    music,
    sfx: gain(gainOf(v.sfx), master),
    ui: gain(gainOf(v.ui), master),
    layers: Object.fromEntries(LAYERS.map((l) => [l, gain(0, music)])) as Record<Layer, GainNode>,
  };
}
