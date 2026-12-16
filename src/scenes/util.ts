export { angleDiff, damp, rand } from '../core/math';
import { mulberry32 } from '../core/noise';
export const mulberryPick = (seed: number) => mulberry32(seed);
