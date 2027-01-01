/** What each graphics level changes. */
export const QUALITY = {
  low: { pixelRatio: 1, shadowSize: 0, grass: false, view: 50 },
  medium: { pixelRatio: 1.5, shadowSize: 1024, grass: true, view: 70 },
  high: { pixelRatio: 2, shadowSize: 2048, grass: true, view: 88 },
};
export const DEFAULT_QUALITY = 'medium';
