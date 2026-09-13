export const QUALITY_PROFILES = Object.freeze({
  low: Object.freeze({ tier: 'low', maxCachedTiles: 24, simplifyBaseTolerancePx: 2.5, devicePixelRatioCap: 1, useTessellationWorker: false, labelDensity: .4 }),
  medium: Object.freeze({ tier: 'medium', maxCachedTiles: 96, simplifyBaseTolerancePx: 1.2, devicePixelRatioCap: 2, useTessellationWorker: true, labelDensity: .8 }),
  high: Object.freeze({ tier: 'high', maxCachedTiles: 256, simplifyBaseTolerancePx: .5, devicePixelRatioCap: 3, useTessellationWorker: true, labelDensity: 1 }),
});

export function initialQualityProfile(caps, backend) {
  const lowEnd = backend === 'canvas2d' || (caps.deviceMemoryGB !== null && caps.deviceMemoryGB <= 4);
  if (lowEnd) return { ...QUALITY_PROFILES.low };
  if (backend === 'webgpu' && caps.hardwareConcurrency >= 8) return { ...QUALITY_PROFILES.high };
  return { ...QUALITY_PROFILES.medium };
}

export function changeQualityTier(profile, direction) {
  const tiers = ['low', 'medium', 'high'];
  const current = tiers.indexOf(profile.tier);
  const next = Math.max(0, Math.min(tiers.length - 1, current + direction));
  return next === current ? profile : { ...QUALITY_PROFILES[tiers[next]] };
}