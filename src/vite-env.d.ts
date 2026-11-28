/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Supabase project URL for the online leaderboard (optional). */
  readonly VITE_SUPABASE_URL?: string;
  /** Supabase anon public key for the online leaderboard (optional). */
  readonly VITE_SUPABASE_ANON_KEY?: string;
}

declare module 'virtual:clay-models' {
  export interface ClayGlbOverride {
    /** Rotation in degrees around Y to orient the figurine's front face toward +Z (e.g. 180 if exported backwards). */
    yawDeg?: number;
    /** Multiplier on top of automatic UNIT_WORLD_HEIGHTS normalization. */
    scale?: number;
    /** Vertical adjustment in world units relative to the top of the birch wood coin. */
    yOffset?: number;
    /** Optional [x, y, z] offset for the attached 3D papercraft weapon socket. */
    weaponOffset?: [number, number, number];
    /** Minimum roughness floor so matte polymer clay never renders overly glossy. */
    minRoughness?: number;
    /** Maximum metalness cap for non-metallic clay materials. */
    maxMetalness?: number;
  }

  export const AVAILABLE_CLAY_GLB_KEYS: readonly string[];
  export const CLAY_GLB_OVERRIDES: Record<string, ClayGlbOverride>;
}
