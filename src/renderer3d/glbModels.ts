import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  AVAILABLE_CLAY_GLB_KEYS,
  CLAY_GLB_OVERRIDES,
  type ClayGlbOverride,
} from 'virtual:clay-models';

export type { ClayGlbOverride };

const AVAILABLE_SET = new Set<string>(AVAILABLE_CLAY_GLB_KEYS);
const RUNTIME_YAW_OVERRIDES = new Map<string, number>();

interface MaterialSnapshot {
  mat: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  baseEmissive: THREE.Color;
  baseEmissiveIntensity: number;
}

export interface ClayGlbMountHandle {
  /** Root pivot positioned inside flipGroup; carries normalized model + yaw offset. */
  group: THREE.Group;
  /** Optional AnimationMixer if the .glb contains embedded animation clips. */
  mixer: THREE.AnimationMixer | null;
  /** True when the .glb shipped with its own animations. */
  hasAnimations: boolean;
  /** Per-unit override resolved from public/models/overrides.json. */
  override: ClayGlbOverride;
  /** Applies battle hit-flash / frost / enraged / selected emissive + turn-done dimming. */
  applyVisualState: (emissive: THREE.Color, emissiveIntensity: number, tintHex: string) => void;
  /** Advances optional AnimationMixer at stepped stop-motion cadence (~15 FPS). */
  update: (dt: number) => void;
  /** Live orientation helper for tuning Pixal3D / TRELLIS.2 forward axis in DevTools. */
  setYawDeg: (deg: number) => void;
  /** Disposes cloned materials & stops AnimationMixer without corrupting cached template geometries. */
  dispose: () => void;
}

const gltfCache = new Map<string, Promise<GLTF | null>>();
const activeHandles = new Map<string, Set<ClayGlbMountHandle>>();
let sharedLoader: GLTFLoader | null = null;

function getLoader(): GLTFLoader {
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
    sharedLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return sharedLoader;
}

/**
 * Returns true if a real 3D .glb clay figurine exists in public/models/<visualKind>.glb.
 * Backed by the build/dev virtual manifest so missing units never trigger 404 requests.
 */
export function hasClayGlbModel(visualKind: string): boolean {
  return AVAILABLE_SET.has(visualKind);
}

export function getAvailableClayGlbKeys(): string[] {
  return Array.from(AVAILABLE_SET);
}

export function resolveClayGlbOverride(visualKind: string): ClayGlbOverride {
  const base = CLAY_GLB_OVERRIDES[visualKind] ?? {};
  const globalDefaults = CLAY_GLB_OVERRIDES._default ?? {};
  const runtimeYaw = RUNTIME_YAW_OVERRIDES.get(visualKind);
  return {
    ...globalDefaults,
    ...base,
    ...(typeof runtimeYaw === 'number' ? { yawDeg: runtimeYaw } : {}),
  };
}

function loadGltfTemplate(visualKind: string): Promise<GLTF | null> {
  let pending = gltfCache.get(visualKind);
  if (!pending) {
    const url = `/models/${visualKind}.glb`;
    pending = new Promise<GLTF | null>((resolve) => {
      getLoader().load(
        url,
        (gltf) => {
          console.info(`[CropRevolt 3D] Loaded clay GLB: ${url}`);
          resolve(gltf);
        },
        undefined,
        (err) => {
          console.warn(`[CropRevolt 3D] Failed to load clay model ${url}:`, err);
          resolve(null);
        }
      );
    });
    gltfCache.set(visualKind, pending);
  }
  return pending;
}

/**
 * Loads (or clones from cache) a real 3D .glb sculpted clay figurine, normalizes its height,
 * centers X/Z on the birch coin, grounds min.y flush onto the pedestal top, calibrates matte
 * polymer-clay PBR roughness/env lighting, and wires optional embedded animations.
 */
export async function loadClayGlbInstance(
  visualKind: string,
  targetHeight: number,
  baseTopY: number,
  isBoss: boolean
): Promise<ClayGlbMountHandle | null> {
  if (!hasClayGlbModel(visualKind)) return null;
  const gltf = await loadGltfTemplate(visualKind);
  if (!gltf) return null;

  const override = resolveClayGlbOverride(visualKind);
  const cloned = SkeletonUtils.clone(gltf.scene);

  // Outer pivot controls base yaw offset (for Pixal3D -Z vs TRELLIS.2 +Z alignment)
  const group = new THREE.Group();
  const innerOffset = new THREE.Group();
  innerOffset.add(cloned);
  group.add(innerOffset);

  // Measure bounding box before scaling so every figurine hits consistent tabletop scale
  cloned.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(cloned);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const rawHeight = Math.max(0.001, size.y);
  const heightBoost = isBoss ? 1.08 : 1.06;
  const desiredHeight = targetHeight * heightBoost * (override.scale ?? 1);
  const uniformScale = desiredHeight / rawHeight;

  cloned.scale.multiplyScalar(uniformScale);
  cloned.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(cloned);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  // Center X/Z cleanly onto the birch wood coin and seat feet flush onto baseTopY
  innerOffset.position.set(
    -scaledCenter.x,
    baseTopY - scaledBox.min.y - 0.004 + (override.yOffset ?? 0),
    -scaledCenter.z
  );

  // Apply per-unit or default orientation offset
  const initialYawDeg = override.yawDeg ?? 0;
  group.rotation.y = THREE.MathUtils.degToRad(initialYawDeg);

  // Clone materials per rig instance so hit-flash / frost / done-dimming never bleed across units
  const minRough = override.minRoughness ?? 0.62;
  const maxMetal = override.maxMetalness ?? 0.22;
  const snapshots: MaterialSnapshot[] = [];
  const clonedMats: THREE.Material[] = [];

  cloned.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const processMat = (m: THREE.Material): THREE.Material => {
      const matClone = m.clone();
      clonedMats.push(matClone);

      if ((matClone as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        const std = matClone as THREE.MeshStandardMaterial;
        std.roughness = Math.max(std.roughness ?? 0.8, minRough);
        std.metalness = Math.min(std.metalness ?? 0, maxMetal);
        std.envMapIntensity = 0.68;
        if (std.map) {
          std.map.colorSpace = THREE.SRGBColorSpace;
        }
        snapshots.push({
          mat: std,
          baseColor: std.color.clone(),
          baseEmissive: std.emissive.clone(),
          baseEmissiveIntensity: std.emissiveIntensity ?? 1,
        });
      }
      return matClone;
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(processMat);
    } else if (mesh.material) {
      mesh.material = processMat(mesh.material);
    }
  });

  // Optional embedded skeletal AnimationMixer support (auto-plays Idle or first clip!)
  let mixer: THREE.AnimationMixer | null = null;
  const hasAnimations = Array.isArray(gltf.animations) && gltf.animations.length > 0;
  if (hasAnimations) {
    mixer = new THREE.AnimationMixer(cloned);
    const idleClip =
      gltf.animations.find((c) => /idle|breathe|stand/i.test(c.name)) ?? gltf.animations[0];
    if (idleClip) {
      mixer.clipAction(idleClip).play();
    }
  }

  // Stepped ~15 FPS accumulator so even skeletal animations feel like tactile stop-motion claymation!
  let animAcc = 0;
  const tintTmp = new THREE.Color();

  const handle: ClayGlbMountHandle = {
    group,
    mixer,
    hasAnimations,
    override,
    applyVisualState(emissive, emissiveIntensity, tintHex) {
      tintTmp.set(tintHex);
      for (const snap of snapshots) {
        snap.mat.color.copy(snap.baseColor).multiply(tintTmp);
        if (emissiveIntensity > 0.001) {
          snap.mat.emissive.copy(emissive);
          snap.mat.emissiveIntensity = emissiveIntensity;
        } else {
          snap.mat.emissive.copy(snap.baseEmissive);
          snap.mat.emissiveIntensity = snap.baseEmissiveIntensity;
        }
      }
    },
    update(dt) {
      if (!mixer) return;
      animAcc += dt;
      const step = 1 / 15;
      if (animAcc >= step) {
        mixer.update(animAcc);
        animAcc = 0;
      }
    },
    setYawDeg(deg: number) {
      group.rotation.y = THREE.MathUtils.degToRad(deg);
    },
    dispose() {
      mixer?.stopAllAction();
      for (const m of clonedMats) {
        m.dispose();
      }
      activeHandles.get(visualKind)?.delete(handle);
    },
  };

  let bucket = activeHandles.get(visualKind);
  if (!bucket) {
    bucket = new Set();
    activeHandles.set(visualKind, bucket);
  }
  bucket.add(handle);
  installClayDebugGlobal();

  return handle;
}

/**
 * Generates a subtle warm softbox studio environment map (RoomEnvironment via PMREMGenerator)
 * so sculpted 3D polymer-clay .glb figurines get soft photographic bounce light in shadow crevices
 * without washing out our cardboard dioramas.
 */
export function attachStudioSoftboxEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  intensity = 0.32
): () => void {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  const envTarget = pmrem.fromScene(envScene, 0.04);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = intensity;
  envScene.dispose();
  pmrem.dispose();

  return () => {
    if (scene.environment === envTarget.texture) {
      scene.environment = null;
    }
    envTarget.dispose();
  };
}

/**
 * DevTools helper (`window.__clayDebug`) for testing GLB orientation live in browser
 * and printing a ready-to-paste `public/models/overrides.json` snippet.
 */
let debugInstalled = false;
function installClayDebugGlobal(): void {
  if (debugInstalled || typeof window === 'undefined') return;
  debugInstalled = true;
  (window as unknown as Record<string, unknown>).__clayDebug = {
    list: () => getAvailableClayGlbKeys(),
    setYaw: (kind: string, deg: number) => {
      RUNTIME_YAW_OVERRIDES.set(kind, deg);
      activeHandles.get(kind)?.forEach((h) => h.setYawDeg(deg));
      console.log(`[ClayDebug] Set ${kind}.yawDeg = ${deg}`);
    },
    flipAll: (deg = 180) => {
      for (const kind of AVAILABLE_SET) {
        RUNTIME_YAW_OVERRIDES.set(kind, deg);
        activeHandles.get(kind)?.forEach((h) => h.setYawDeg(deg));
      }
      console.log(`[ClayDebug] Flipped all loaded GLB models to yawDeg = ${deg}`);
    },
    exportOverridesJson: () => {
      const out: Record<string, ClayGlbOverride> = { ...CLAY_GLB_OVERRIDES };
      for (const [k, deg] of RUNTIME_YAW_OVERRIDES.entries()) {
        out[k] = { ...(out[k] ?? {}), yawDeg: deg };
      }
      const txt = JSON.stringify(out, null, 2);
      console.log(txt);
      return txt;
    },
  };
}

installClayDebugGlobal();

