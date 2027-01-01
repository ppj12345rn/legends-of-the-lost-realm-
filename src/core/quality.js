/** What each graphics level changes. */
export const QUALITY = {
  low: { pixelRatio: 1, shadowSize: 0, grass: false },
  medium: { pixelRatio: 1.5, shadowSize: 1024, grass: true },
  high: { pixelRatio: 2, shadowSize: 2048, grass: true },
};
export const DEFAULT_QUALITY = 'medium';
