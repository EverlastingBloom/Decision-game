/**
 * The ten behavioural axes (section 16), in a fixed order. A leaf module with no imports of its
 * own: the dossier modules import each other, so module-level constants they share live here.
 */
import type { AxisId } from '../state/types';

export const AXIS_IDS: readonly AxisId[] = [
  'dirty',
  'promise',
  'risk',
  'spending',
  'force',
  'delegation',
  'speed',
  'allyLoyalty',
  'centralization',
  'predictability',
];

/** Axes a feint can lean on (predictability is computed from the sequence model, not signals). */
export const FEINT_AXES: readonly AxisId[] = AXIS_IDS.filter((a) => a !== 'predictability');
