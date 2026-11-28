import { describe, expect, it } from 'vitest';
import {
  getAvailableClayGlbKeys,
  hasClayGlbModel,
  resolveClayGlbOverride,
} from '../glbModels';

describe('3D GLB Clay Model Auto-Discovery & Override Registry', () => {
  it('resolves virtual:clay-models cleanly without throwing when public/models/ has no GLBs yet', () => {
    const keys = getAvailableClayGlbKeys();
    expect(Array.isArray(keys)).toBe(true);
    expect(hasClayGlbModel('nonexistent_unit_xyz')).toBe(false);
  });

  it('inherits default clay PBR calibration overrides from public/models/overrides.json', () => {
    const ov = resolveClayGlbOverride('cow');
    expect(ov.yawDeg).toBe(0);
    expect(ov.scale).toBe(1);
    expect(ov.minRoughness).toBeGreaterThanOrEqual(0.5);
    expect(ov.maxMetalness).toBeLessThanOrEqual(0.3);
  });
});
