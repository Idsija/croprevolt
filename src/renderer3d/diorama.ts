import * as THREE from 'three';
import type { BattleState, BoardTheme, CoverKind, CoverObject, GridPos, TerrainType } from '../engine/types';
import { posKey } from '../engine/grid';
import type { CraftTextureLibrary } from './textures';
import { gridToWorld3D, TILE_SIZE_3D } from './types';
import { compactMultiMaterialMesh } from './geometryUtils';

export interface CoverPropVisual {
  key: string;
  pos: GridPos;
  kind: Exclude<CoverKind, 'none'>;
  group: THREE.Group;
  hp: number;
  maxHp: number;
  height: number;
  isObjectiveCage: boolean;
  isObjectiveCrate: boolean;
  /** Animated child parts (orbiting bees, spinning sprinkler arm, cage wiggle) */
  bees?: THREE.Group;
  spinner?: THREE.Object3D;
  crateMesh?: THREE.Mesh;
  dispose: () => void;
}

export interface AnimatedDioramaPart {
  update: (time: number, dt: number) => void;
}

export const ELEVATION_STEP_3D = 0.62;

const TERRAIN_Y_OFFSET: Record<TerrainType, number> = {
  grass: 0,
  soil: -0.012,
  mud: -0.042,
  compost: 0.028,
  barn_floor: 0.014,
  gate: 0.022,
  sunbeam: 0.01,
  water: -0.28,
  bridge: 0.14,
  lava: -0.24,
  ramp: 0.26,
  burrow: 0.015,
  bounce_pad: 0.02,
  ice: -0.02,
};

export function getTerrainSurfaceY(terrain: TerrainType): number {
  return TERRAIN_Y_OFFSET[terrain] ?? 0;
}

export function getTileSurfaceY(tile: { terrain: TerrainType; elevation?: number }): number {
  return (tile.elevation ?? 0) * ELEVATION_STEP_3D + getTerrainSurfaceY(tile.terrain);
}

function addInkEdges(mesh: THREE.Mesh, color = 0x452a16, opacity = 0.65, thresholdAngle = 22): THREE.LineSegments {
  const edges = new THREE.EdgesGeometry(mesh.geometry, thresholdAngle);
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
  const lines = new THREE.LineSegments(edges, mat);
  mesh.add(lines);
  return lines;
}

function disposeObjectTree(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => m.dispose());
      } else {
        mesh.material.dispose();
      }
    }
  });
}

export class PaperDioramaWorld {
  public readonly root = new THREE.Group();
  public readonly tilePickMeshes: THREE.Mesh[] = [];
  public readonly coverPickMeshes: THREE.Mesh[] = [];

  private boardGroup = new THREE.Group();
  private coverGroup = new THREE.Group();
  private sceneryGroup = new THREE.Group();
  private coverMap = new Map<string, CoverPropVisual>();
  private animatedParts: AnimatedDioramaPart[] = [];
  private textures: CraftTextureLibrary;

  private builtBoardSignature = '';
  private popUpStartMs = 0;
  private readonly popUpDurationMs = 680;

  constructor(textures: CraftTextureLibrary) {
    this.textures = textures;
    this.root.add(this.boardGroup);
    this.root.add(this.sceneryGroup);
    this.root.add(this.coverGroup);
    this.buildDeskSurface();
  }

  /** Returns 0..1 progress of the Paper Mario pop-up storybook entrance unfold. */
  public getPopUpProgress(): number {
    if (this.popUpStartMs <= 0) return 1;
    return Math.min(1, Math.max(0, (performance.now() - this.popUpStartMs) / this.popUpDurationMs));
  }

  private buildDeskSurface(): void {
    const deskGeo = new THREE.PlaneGeometry(88, 88);
    deskGeo.rotateX(-Math.PI / 2);
    const deskMat = new THREE.MeshStandardMaterial({
      map: this.textures.woodDeskMap,
      color: new THREE.Color('#ffffff'),
      roughness: 0.82,
      metalness: 0.02,
    });
    const desk = new THREE.Mesh(deskGeo, deskMat);
    desk.position.y = -0.86;
    desk.receiveShadow = true;
    desk.name = 'wood_desk';
    this.root.add(desk);
  }

  public syncBattle(battle: BattleState): void {
    const theme: BoardTheme = battle.theme ?? 'spring';
    const terrainSig = battle.tiles
      .map((row) => row.map((t) => `${t.terrain[0]}${t.elevation ?? 0}`).join(''))
      .join('/');
    const sig = `${battle.mapId}|${theme}|${battle.width}x${battle.height}|${terrainSig}`;

    if (sig !== this.builtBoardSignature) {
      this.rebuildBoardAndScenery(battle, theme);
      this.builtBoardSignature = sig;
    }

    this.syncCovers(battle);
  }

  private rebuildBoardAndScenery(battle: BattleState, theme: BoardTheme): void {
    this.clearGroup(this.boardGroup);
    this.clearGroup(this.sceneryGroup);
    this.tilePickMeshes.length = 0;
    this.animatedParts.length = 0;
    this.popUpStartMs = performance.now();

    const boardW = battle.width * TILE_SIZE_3D;
    const boardH = battle.height * TILE_SIZE_3D;
    const pad = 0.04;
    const slabH = 0.52;

    // 1. Signature 7-Ply Stacked Multi-Layer Corrugated Cardboard & Paper Base Slab!
    const stackedSlabMat = new THREE.MeshStandardMaterial({
      map: this.textures.getStackedSlabTexture(theme),
      bumpMap: this.textures.corrugatedBump,
      bumpScale: 0.045,
      roughness: 0.88,
      metalness: 0.01,
    });
    const topSlabMat = new THREE.MeshStandardMaterial({
      color: theme === 'winter' ? '#b8ccd8' : '#c69e6e',
      roughness: 0.9,
      metalness: 0.0,
    });
    const bottomSlabMat = new THREE.MeshStandardMaterial({
      color: '#9c7143',
      roughness: 0.94,
    });

    // Lower stacked 7-ply cardboard plinth supporting carved river troughs cleanly!
    const slabGeo = new THREE.BoxGeometry(boardW + pad, slabH, boardH + pad);
    const slab = compactMultiMaterialMesh(slabGeo, [
      stackedSlabMat,
      stackedSlabMat,
      topSlabMat,
      bottomSlabMat,
      stackedSlabMat,
      stackedSlabMat,
    ]);
    slab.position.set(0, -slabH / 2 - 0.34, 0);
    slab.castShadow = true;
    slab.receiveShadow = true;
    addInkEdges(slab, 0x5c3c1e, 0.26);
    this.boardGroup.add(slab);

    // Subtle thin bottom kraft corrugated mat pad grounding the stacked diorama onto the birch desk
    const footPadGeo = new THREE.BoxGeometry(boardW + pad + 0.16, 0.04, boardH + pad + 0.16);
    const footPadMat = new THREE.MeshStandardMaterial({
      map: this.textures.corrugatedMap,
      color: '#b88956',
      roughness: 0.92,
    });
    const footPad = new THREE.Mesh(footPadGeo, footPadMat);
    footPad.position.set(0, -0.84, 0);
    footPad.receiveShadow = true;
    this.boardGroup.add(footPad);

    // 2. Individual 3D Terrain Tiles with Tall Folded-Carton Cliffs, 7-Ply Carved River Banks & Arched Corrugated Bridges!
    const tileFootprint = TILE_SIZE_3D - 0.016;
    const baseTileH = 0.34;
    const sideTileMat = new THREE.MeshStandardMaterial({
      map: this.textures.getStackedSlabTexture(theme),
      bumpMap: this.textures.corrugatedBump,
      bumpScale: 0.036,
      roughness: 0.88,
    });
    const cliffSideMat = new THREE.MeshStandardMaterial({
      map: this.textures.getCliffSideTexture(theme),
      bumpMap: this.textures.paperBump,
      bumpScale: 0.022,
      roughness: 0.88,
    });
    const cliffCapColor =
      theme === 'winter'
        ? '#e8f1f6'
        : theme === 'autumn'
          ? '#d9a43c'
          : theme === 'greenhouse'
            ? '#649e5d'
            : '#4d825e';
    const cliffCapMat = new THREE.MeshStandardMaterial({
      color: cliffCapColor,
      roughness: 0.88,
      bumpMap: this.textures.paperBump,
      bumpScale: 0.01,
    });

    const waterSurfaces: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }> = [];
    const lavaMats: Array<{ mat: THREE.MeshStandardMaterial; phase: number }> = [];
    const burrowRings: Array<{ ring: THREE.Mesh; phase: number }> = [];

    for (let y = 0; y < battle.height; y++) {
      for (let x = 0; x < battle.width; x++) {
        const tile = battle.tiles[y][x];
        const elev = tile.elevation ?? 0;
        const checker = (x + y) % 2 === 0;
        const wp = gridToWorld3D(x, y, battle.width, battle.height, 0);
        const surfaceY = getTileSurfaceY(tile);

        if (tile.terrain === 'ramp') {
          this.buildRampTile(battle, x, y, elev, wp, checker, theme, cliffSideMat);
          continue;
        }

        if (tile.terrain === 'water') {
          this.buildWaterTile(x, y, elev, wp, surfaceY, checker, theme, waterSurfaces);
          continue;
        }

        if (tile.terrain === 'lava') {
          this.buildLavaTile(x, y, elev, wp, surfaceY, checker, theme, lavaMats);
          continue;
        }

        if (tile.terrain === 'bridge') {
          this.buildBridgeTile(battle, x, y, elev, wp, surfaceY, checker, theme, waterSurfaces, lavaMats);
          continue;
        }

        // Standard (7-ply stacked side walls exposed at water canyons!) or Elevated Folded-Carton Cliff Block
        const tex = this.textures.getTerrainTexture(theme, tile.terrain, checker);
        const isIce = tile.terrain === 'ice';
        const topMat = new THREE.MeshStandardMaterial({
          map: tex,
          roughness: isIce ? 0.12 : tile.terrain === 'mud' ? 0.34 : 0.88,
          metalness: isIce ? 0.2 : tile.terrain === 'mud' ? 0.06 : 0.01,
          emissive: isIce ? new THREE.Color('#38a8db') : new THREE.Color('#000000'),
          emissiveIntensity: isIce ? 0.12 : 0,
          bumpMap: this.textures.paperBump,
          bumpScale: isIce ? 0.002 : tile.terrain === 'mud' ? 0.005 : 0.014,
        });

        const bottomY = -0.34;
        const boxH = Math.max(baseTileH, surfaceY - bottomY);
        const geo = new THREE.BoxGeometry(tileFootprint, boxH, tileFootprint);
        const wallMat = elev > 0 ? cliffSideMat : sideTileMat;

        const mesh = compactMultiMaterialMesh(geo, [
          wallMat,
          wallMat,
          topMat,
          sideTileMat,
          wallMat,
          wallMat,
        ]);
        mesh.position.set(wp.x, surfaceY - boxH / 2, wp.z);
        mesh.receiveShadow = true;
        mesh.castShadow = elev > 0;
        mesh.userData.gridPos = { x, y };
        if (elev > 0) {
          addInkEdges(mesh, 0x5c3c1e, 0.34);
          // Crisp slightly overhanging scissor-cut cardstock lip on top of folded-carton cliffs!
          const cap = new THREE.Mesh(
            new THREE.BoxGeometry(tileFootprint + 0.04, 0.036, tileFootprint + 0.04),
            [cliffCapMat, cliffCapMat, topMat, cliffCapMat, cliffCapMat, cliffCapMat]
          );
          cap.position.set(wp.x, surfaceY - 0.016, wp.z);
          cap.receiveShadow = true;
          cap.castShadow = true;
          cap.userData.gridPos = { x, y };
          this.boardGroup.add(cap);
          this.tilePickMeshes.push(cap);
        } else if (isIce) {
          addInkEdges(mesh, 0x9cecff, 0.36);
        }
        this.boardGroup.add(mesh);
        this.tilePickMeshes.push(mesh);

        // Decorative micro 3D paper props on special terrain tiles
        if (tile.terrain === 'burrow') {
          this.addBurrowPipeProp(wp.x, surfaceY, wp.z, x * 11 + y * 7, burrowRings);
        } else if (tile.terrain === 'bounce_pad') {
          this.addBounceMushroomProp(wp.x, surfaceY, wp.z, x * 13 + y * 5);
        } else if (tile.terrain === 'compost') {
          this.addCompostSprout(wp.x, surfaceY, wp.z, x * 7 + y * 13);
        } else if (tile.terrain === 'sunbeam') {
          this.addSunbeamShaft(wp.x, surfaceY, wp.z);
        } else if (tile.terrain === 'grass' && (x * 13 + y * 29) % 3 === 0) {
          this.addTinyGrassTuft(wp.x, surfaceY, wp.z, theme, x * 17 + y * 31);
        }
      }
    }

    if (waterSurfaces.length > 0 || lavaMats.length > 0 || burrowRings.length > 0) {
      this.animatedParts.push({
        update: (time) => {
          for (const w of waterSurfaces) {
            w.mesh.position.y = w.baseY + Math.sin(time * 2.4 + w.phase) * 0.014;
          }
          for (const l of lavaMats) {
            l.mat.emissiveIntensity = 0.72 + Math.sin(time * 3.1 + l.phase) * 0.28;
          }
          for (const br of burrowRings) {
            br.ring.rotation.y = time * 1.4 + br.phase;
            const sc = 1 + Math.sin(time * 3.8 + br.phase) * 0.06;
            br.ring.scale.set(sc, 1, sc);
          }
        },
      });
    }

    // 3. Garden Gate Archway for Reach-Gate Maps
    if (battle.gateTiles.length > 0) {
      this.buildGateArchway(battle);
    }

    // 4. Multi-Plane Paper Mario Diorama Scenery + Act-Specific 3D Weather!
    this.buildPerimeterFences(boardW, boardH, theme);
    this.buildStageBackdrop(boardW, boardH, theme);
    this.buildActWeather(boardW, boardH, theme);
  }

  private buildRampTile(
    battle: BattleState,
    x: number,
    y: number,
    elev: number,
    wp: { x: number; y: number; z: number },
    checker: boolean,
    theme: BoardTheme,
    cliffSideMat: THREE.MeshStandardMaterial
  ): void {
    const s = TILE_SIZE_3D - 0.02;
    const lowY = elev * ELEVATION_STEP_3D;
    const rise = ELEVATION_STEP_3D;
    const baseBottom = -0.34;

    // Determine which cardinal direction climbs uphill (+1 elevation neighbor)
    const dirs = [
      { dx: 0, dy: -1, rotY: 0 }, // Climbs North (-Z)
      { dx: 1, dy: 0, rotY: -Math.PI / 2 }, // Climbs East (+X)
      { dx: 0, dy: 1, rotY: Math.PI }, // Climbs South (+Z)
      { dx: -1, dy: 0, rotY: Math.PI / 2 }, // Climbs West (-X)
    ];
    let rotY = 0;
    for (const d of dirs) {
      const nx = x + d.dx;
      const ny = y + d.dy;
      if (nx >= 0 && ny >= 0 && nx < battle.width && ny < battle.height) {
        if ((battle.tiles[ny][nx].elevation ?? 0) > elev) {
          rotY = d.rotY;
          break;
        }
      }
    }

    const rampGroup = new THREE.Group();
    rampGroup.position.set(wp.x, 0, wp.z);
    rampGroup.rotation.y = rotY;

    // Solid folded-carton base pedestal beneath ramp
    const baseH = Math.max(0.24, lowY - baseBottom);
    const baseMesh = new THREE.Mesh(
      new THREE.BoxGeometry(s, baseH, s),
      cliffSideMat
    );
    baseMesh.position.y = lowY - baseH / 2;
    baseMesh.receiveShadow = true;
    baseMesh.castShadow = true;
    baseMesh.userData.gridPos = { x, y };
    rampGroup.add(baseMesh);

    // 3D Extruded Sloped Wedge (low at +Z, high at -Z in local space!)
    const shape = new THREE.Shape();
    shape.moveTo(-s / 2, 0);
    shape.lineTo(s / 2, 0);
    shape.lineTo(s / 2, rise);
    shape.closePath();

    const wedgeGeo = new THREE.ExtrudeGeometry(shape, { depth: s, bevelEnabled: false });
    wedgeGeo.translate(0, 0, -s / 2);
    wedgeGeo.rotateY(Math.PI / 2);

    const wedgeMesh = new THREE.Mesh(wedgeGeo, cliffSideMat);
    wedgeMesh.position.y = lowY;
    wedgeMesh.castShadow = true;
    wedgeMesh.receiveShadow = true;
    wedgeMesh.userData.gridPos = { x, y };
    addInkEdges(wedgeMesh, 0x563618, 0.36);
    rampGroup.add(wedgeMesh);

    // Sloped ribbed corrugated-cardboard ramp tread with crisp cream chevron!
    const slopeLen = Math.hypot(s, rise);
    const slopeAngle = Math.atan2(rise, s);
    const topGeo = new THREE.PlaneGeometry(s * 0.96, slopeLen);
    topGeo.rotateX(-Math.PI / 2 + slopeAngle);
    const rampTex = this.textures.getTerrainTexture(theme, 'ramp', checker);
    const topMat = new THREE.MeshStandardMaterial({
      map: rampTex,
      roughness: 0.86,
      bumpMap: this.textures.corrugatedBump,
      bumpScale: 0.022,
    });
    const slopePlate = new THREE.Mesh(topGeo, topMat);
    slopePlate.position.set(0, lowY + rise * 0.5 + 0.01, 0);
    slopePlate.receiveShadow = true;
    slopePlate.userData.gridPos = { x, y };
    rampGroup.add(slopePlate);

    this.boardGroup.add(rampGroup);
    this.tilePickMeshes.push(wedgeMesh, slopePlate);
  }

  private buildWaterTile(
    x: number,
    y: number,
    elev: number,
    wp: { x: number; y: number; z: number },
    surfaceY: number,
    checker: boolean,
    theme: BoardTheme,
    waterSurfaces: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }>
  ): void {
    const s = TILE_SIZE_3D + 0.01;
    // Deep recessed aqua cardboard riverbed sitting inside the 7-ply canyon cutout!
    const bedMat = new THREE.MeshStandardMaterial({
      color: theme === 'winter' ? '#246f8a' : '#128996',
      roughness: 0.45,
      metalness: 0.08,
    });
    const bed = new THREE.Mesh(new THREE.BoxGeometry(s, 0.08, s), bedMat);
    bed.position.set(wp.x, surfaceY - 0.05, wp.z);
    bed.receiveShadow = true;
    bed.userData.gridPos = { x, y };
    this.boardGroup.add(bed);
    this.tilePickMeshes.push(bed);

    // High-gloss bright turquoise cellophane water sheet catching soft studio sky specular glints!
    const waterTex = this.textures.getTerrainTexture(theme, 'water', checker);
    const waterMat = new THREE.MeshStandardMaterial({
      map: waterTex,
      color: theme === 'winter' ? '#8ce4f8' : '#3ee6ec',
      roughness: 0.06,
      metalness: 0.14,
      envMapIntensity: 1.45,
      transparent: true,
      opacity: 0.94,
    });
    const surfGeo = new THREE.PlaneGeometry(s, s);
    surfGeo.rotateX(-Math.PI / 2);
    const surf = new THREE.Mesh(surfGeo, waterMat);
    surf.position.set(wp.x, surfaceY + 0.014, wp.z);
    surf.receiveShadow = true;
    surf.userData.gridPos = { x, y };
    this.boardGroup.add(surf);
    waterSurfaces.push({ mesh: surf, baseY: surfaceY + 0.014, phase: x * 0.8 + y * 1.1 });

    // Cute cut-paper lily pad on select water tiles!
    if ((x * 5 + y * 11) % 3 === 0 && elev === 0) {
      const pad = new THREE.Group();
      const padMat = new THREE.MeshStandardMaterial({ color: '#4d9c48', roughness: 0.86 });
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.025, 10, 1, false, 0.35, Math.PI * 1.85), padMat);
      pad.add(disc);
      if ((x + y) % 2 === 0) {
        const flower = new THREE.Mesh(
          new THREE.ConeGeometry(0.08, 0.09, 6),
          new THREE.MeshStandardMaterial({ color: '#ff9ab5', roughness: 0.78 })
        );
        flower.position.set(0.03, 0.05, 0);
        flower.rotation.x = Math.PI;
        pad.add(flower);
      }
      pad.position.set(wp.x + ((x % 2) * 0.2 - 0.1), surfaceY + 0.03, wp.z + ((y % 2) * 0.18 - 0.09));
      pad.rotation.y = (x + y) * 1.1;
      this.sceneryGroup.add(pad);
    }
  }

  private buildLavaTile(
    x: number,
    y: number,
    _elev: number,
    wp: { x: number; y: number; z: number },
    surfaceY: number,
    checker: boolean,
    theme: BoardTheme,
    lavaMats: Array<{ mat: THREE.MeshStandardMaterial; phase: number }>
  ): void {
    const s = TILE_SIZE_3D + 0.005;
    const lavaTex = this.textures.getTerrainTexture(theme, 'lava', checker);
    const lavaMat = new THREE.MeshStandardMaterial({
      map: lavaTex,
      emissive: new THREE.Color('#ff4a08'),
      emissiveIntensity: 0.85,
      roughness: 0.42,
    });
    const block = new THREE.Mesh(new THREE.BoxGeometry(s, 0.08, s), lavaMat);
    block.position.set(wp.x, surfaceY - 0.04, wp.z);
    block.userData.gridPos = { x, y };
    this.boardGroup.add(block);
    this.tilePickMeshes.push(block);
    lavaMats.push({ mat: lavaMat, phase: x * 1.3 + y * 0.9 });

    // Glowing floating lava ember motes!
    const emberGroup = new THREE.Group();
    emberGroup.position.set(wp.x, surfaceY + 0.08, wp.z);
    const emberGeo = new THREE.OctahedronGeometry(0.045, 0);
    const emberMat = new THREE.MeshBasicMaterial({ color: '#ffdf6b' });
    const motes: Array<{ mesh: THREE.Mesh; phase: number; ox: number; oz: number }> = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(emberGeo, emberMat);
      emberGroup.add(m);
      motes.push({
        mesh: m,
        phase: i * 2.1 + x * 0.7 + y,
        ox: (i - 1) * 0.24,
        oz: ((i % 2) - 0.5) * 0.28,
      });
    }
    this.sceneryGroup.add(emberGroup);
    this.animatedParts.push({
      update: (time) => {
        for (const e of motes) {
          const cyc = (time * 0.7 + e.phase) % 1.4;
          e.mesh.position.set(
            e.ox + Math.sin(time * 2.5 + e.phase) * 0.09,
            cyc * 0.65,
            e.oz + Math.cos(time * 2.2 + e.phase) * 0.09
          );
          e.mesh.scale.setScalar(Math.max(0.1, 1 - cyc / 1.4));
        }
      },
    });
  }

  private buildBridgeTile(
    battle: BattleState,
    x: number,
    y: number,
    elev: number,
    wp: { x: number; y: number; z: number },
    surfaceY: number,
    checker: boolean,
    theme: BoardTheme,
    waterSurfaces: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }>,
    lavaMats: Array<{ mat: THREE.MeshStandardMaterial; phase: number }>
  ): void {
    // 1. Check adjacent tiles so we place matching carved glossy river OR lava underneath AND orient arch properly!
    const leftT = x > 0 ? battle.tiles[y][x - 1].terrain : null;
    const rightT = x + 1 < battle.width ? battle.tiles[y][x + 1].terrain : null;
    const upT = y > 0 ? battle.tiles[y - 1][x].terrain : null;
    const downT = y + 1 < battle.height ? battle.tiles[y + 1][x].terrain : null;

    const overLava = leftT === 'lava' || rightT === 'lava' || upT === 'lava' || downT === 'lava';
    const riverRunsHoriz =
      leftT === 'water' || rightT === 'water' || leftT === 'lava' || rightT === 'lava';

    // Carved turquoise cellophane river (or lava) directly beneath the arched cardboard bridge!
    const liquidY = elev * ELEVATION_STEP_3D + (overLava ? -0.24 : -0.28);
    if (overLava) {
      this.buildLavaTile(x, y, elev, wp, liquidY, checker, theme, lavaMats);
    } else {
      this.buildWaterTile(x, y, elev, wp, liquidY, checker, theme, waterSurfaces);
    }

    // 2. Signature Curved Arched Corrugated-Cardboard Strip Bridge (exact Proposal 05 / 1+4 craft look!)
    const bridgeGroup = new THREE.Group();
    const baseY = elev * ELEVATION_STEP_3D;
    bridgeGroup.position.set(wp.x, baseY, wp.z);
    // Arch spans along local X by default; rotate 90° when player walks along Z (river runs horiz)
    if (riverRunsHoriz) {
      bridgeGroup.rotation.y = Math.PI / 2;
    }

    const span = TILE_SIZE_3D + 0.16;
    const halfSpan = span / 2;
    const width = TILE_SIZE_3D * 0.86;
    const archRise = Math.max(0.14, surfaceY - baseY + 0.04);
    const thickness = 0.085;

    const archShape = new THREE.Shape();
    const segs = 12;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const ax = -halfSpan + t * span;
      const ay = Math.sin(t * Math.PI) * archRise;
      if (i === 0) archShape.moveTo(ax, ay);
      else archShape.lineTo(ax, ay);
    }
    for (let i = segs; i >= 0; i--) {
      const t = i / segs;
      const ax = -halfSpan + t * span;
      const ay = Math.sin(t * Math.PI) * archRise - thickness;
      archShape.lineTo(ax, ay);
    }
    archShape.closePath();

    const archGeo = new THREE.ExtrudeGeometry(archShape, {
      depth: width,
      bevelEnabled: false,
      curveSegments: 12,
    });
    archGeo.translate(0, 0, -width / 2);

    const bridgeTex = this.textures.getTerrainTexture(theme, 'bridge', checker);
    const archTopMat = new THREE.MeshStandardMaterial({
      map: bridgeTex,
      color: overLava ? '#b8947c' : '#e0bb8a',
      roughness: 0.86,
      bumpMap: this.textures.corrugatedBump,
      bumpScale: 0.032,
    });
    const archSideMat = new THREE.MeshStandardMaterial({
      map: this.textures.corrugatedMap,
      color: overLava ? '#9c7862' : '#d2a672',
      roughness: 0.9,
      bumpMap: this.textures.corrugatedBump,
      bumpScale: 0.04,
    });

    const archMesh = new THREE.Mesh(archGeo, [archSideMat, archTopMat]);
    archMesh.castShadow = true;
    archMesh.receiveShadow = true;
    archMesh.userData.gridPos = { x, y };
    addInkEdges(archMesh, 0x6b4520, 0.34, 28);
    bridgeGroup.add(archMesh);

    // Subtle tactile corrugated transverse ribs crowning the top of the arched cardboard strip!
    const ribMat = new THREE.MeshStandardMaterial({
      color: overLava ? '#946e56' : '#c79660',
      roughness: 0.9,
    });
    for (let i = 1; i < 9; i++) {
      const t = i / 9;
      const rx = -halfSpan + t * span;
      const ry = Math.sin(t * Math.PI) * archRise + 0.01;
      const slope = Math.cos(t * Math.PI) * Math.PI * (archRise / span);
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.022, width * 0.98), ribMat);
      rib.position.set(rx, ry, 0);
      rib.rotation.z = Math.atan(slope);
      rib.castShadow = true;
      rib.receiveShadow = true;
      bridgeGroup.add(rib);
    }

    this.boardGroup.add(bridgeGroup);
    this.tilePickMeshes.push(archMesh);
  }

  private addBurrowPipeProp(
    x: number,
    y: number,
    z: number,
    seed: number,
    burrowRings: Array<{ ring: THREE.Mesh; phase: number }>
  ): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);

    // Sculpted earth mound lip around the tunnel mouth
    const moundMat = new THREE.MeshStandardMaterial({
      color: '#7f5530',
      roughness: 0.92,
      bumpMap: this.textures.paperBump,
      bumpScale: 0.02,
    });
    const mound = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.1, 7, 16), moundMat);
    mound.rotation.x = Math.PI / 2;
    mound.position.y = 0.05;
    mound.castShadow = true;
    mound.receiveShadow = true;
    g.add(mound);

    // Dark recessed tunnel mouth disc
    const hole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.36, 0.04, 16),
      new THREE.MeshBasicMaterial({ color: '#1b1108' })
    );
    hole.position.y = 0.015;
    g.add(hole);

    // Glowing animated turquoise warp collar ring!
    const collarGeo = new THREE.RingGeometry(0.35, 0.44, 20);
    collarGeo.rotateX(-Math.PI / 2);
    const collarMat = new THREE.MeshBasicMaterial({
      color: '#3cf0de',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const collar = new THREE.Mesh(collarGeo, collarMat);
    collar.position.y = 0.09;
    g.add(collar);
    burrowRings.push({ ring: collar, phase: seed * 0.4 });

    // Cute miniature wooden signpost at corner so warp pipe reads cleanly from far away
    const post = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.36, 0.06),
      new THREE.MeshStandardMaterial({ map: this.textures.treeBarkMap, color: '#9e6634', roughness: 0.88 })
    );
    post.position.set(0.42, 0.18, -0.38);
    post.castShadow = true;
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.12, 0.04),
      new THREE.MeshStandardMaterial({ color: '#39d8c9', emissive: '#148f85', emissiveIntensity: 0.35, roughness: 0.65 })
    );
    sign.position.set(0.42, 0.32, -0.38);
    sign.rotation.y = 0.25;
    addInkEdges(sign, 0x263f3d, 0.7);
    g.add(post, sign);

    this.sceneryGroup.add(g);
  }

  private addBounceMushroomProp(x: number, y: number, z: number, seed: number): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);

    // Cream mushroom stem with warm wood/paper texture
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.24, 0.24, 12),
      new THREE.MeshStandardMaterial({
        map: this.textures.woodTokenMap,
        color: '#fbf0d9',
        roughness: 0.85,
      })
    );
    stem.position.y = 0.12;
    stem.castShadow = true;
    g.add(stem);

    // Vibrant storybook polka-dot toadstool cap with painted texture + cream under-gills!
    const capGroup = new THREE.Group();
    capGroup.position.y = 0.24;
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.46, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      new THREE.MeshStandardMaterial({
        map: this.textures.mushroomCapMap,
        emissive: '#540c18',
        emissiveIntensity: 0.14,
        roughness: 0.52,
        bumpMap: this.textures.paperBump,
        bumpScale: 0.015,
      })
    );
    cap.scale.set(1.06, 0.6, 1.06);
    cap.castShadow = true;
    cap.receiveShadow = true;
    capGroup.add(cap);

    // Cream ruffled gills disc under cap rim
    const gills = new THREE.Mesh(
      new THREE.CylinderGeometry(0.44, 0.44, 0.03, 16),
      new THREE.MeshStandardMaterial({ color: '#f5e4c2', roughness: 0.9 })
    );
    gills.position.y = 0.02;
    capGroup.add(gills);

    g.add(capGroup);

    // Subtle shimmering magenta spring halo ring
    const ringGeo = new THREE.RingGeometry(0.42, 0.5, 22);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: '#ff70b8',
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.position.y = 0.03;
    g.add(ring);

    this.sceneryGroup.add(g);

    const phase = seed * 0.35;
    this.animatedParts.push({
      update: (time) => {
        const sq = Math.sin(time * 3.8 + phase) * 0.08;
        capGroup.scale.set(1 + sq * 0.6, 1 - sq, 1 + sq * 0.6);
        capGroup.position.y = 0.24 + Math.max(0, Math.sin(time * 3.8 + phase)) * 0.04;
        ring.rotation.y = time * 1.1 + phase;
      },
    });
  }

  private buildActWeather(boardW: number, boardH: number, theme: BoardTheme): void {
    const weatherGroup = new THREE.Group();
    const spanX = boardW + 3.2;
    const spanZ = boardH + 2.6;

    if (theme === 'spring') {
      // 14 Drifting cream dandelion puffs + 3 fluttering 2-wing pastel paper butterflies!
      const puffGeo = new THREE.OctahedronGeometry(0.06, 0);
      const puffMat = new THREE.MeshBasicMaterial({
        color: '#fffdf2',
        transparent: true,
        opacity: 0.82,
      });
      const puffs: Array<{ mesh: THREE.Mesh; bx: number; by: number; bz: number; speed: number; phase: number }> = [];
      for (let i = 0; i < 14; i++) {
        const m = new THREE.Mesh(puffGeo, puffMat);
        const bx = ((i * 37) % 100) / 100 * spanX - spanX / 2;
        const bz = ((i * 53) % 100) / 100 * spanZ - spanZ / 2;
        const by = 1.2 + (i % 5) * 0.55;
        m.position.set(bx, by, bz);
        weatherGroup.add(m);
        puffs.push({ mesh: m, bx, by, bz, speed: 0.35 + (i % 4) * 0.12, phase: i * 1.17 });
      }

      const bColors = ['#ffe066', '#ffa6c4', '#85e3ff'];
      const wingGeo = new THREE.CircleGeometry(0.11, 5);
      const butterflies: Array<{ group: THREE.Group; wingL: THREE.Mesh; wingR: THREE.Mesh; rx: number; rz: number; y: number; phase: number }> = [];
      for (let i = 0; i < 3; i++) {
        const bg = new THREE.Group();
        const wMat = new THREE.MeshBasicMaterial({ color: bColors[i], side: THREE.DoubleSide });
        const wingL = new THREE.Mesh(wingGeo, wMat);
        wingL.position.x = -0.07;
        const wingR = new THREE.Mesh(wingGeo, wMat);
        wingR.position.x = 0.07;
        bg.add(wingL, wingR);
        weatherGroup.add(bg);
        butterflies.push({
          group: bg,
          wingL,
          wingR,
          rx: 2.2 + i * 1.1,
          rz: 2.0 + i * 0.9,
          y: 1.65 + i * 0.45,
          phase: i * 2.1,
        });
      }

      this.sceneryGroup.add(weatherGroup);
      this.animatedParts.push({
        update: (time) => {
          for (const p of puffs) {
            const driftX = ((p.bx + time * p.speed + spanX / 2) % spanX) - spanX / 2;
            p.mesh.position.set(
              driftX,
              p.by + Math.sin(time * 1.4 + p.phase) * 0.28,
              p.bz + Math.cos(time * 0.9 + p.phase) * 0.35
            );
            p.mesh.rotation.y = time * 1.5 + p.phase;
          }
          for (const b of butterflies) {
            const ang = time * 0.55 + b.phase;
            const nx = Math.cos(ang) * b.rx;
            const nz = Math.sin(ang * 0.85) * b.rz;
            b.group.position.set(nx, b.y + Math.sin(time * 3.4 + b.phase) * 0.26, nz);
            b.group.rotation.y = -ang;
            const flap = Math.sin(time * 16 + b.phase) * 0.85;
            b.wingL.rotation.y = flap;
            b.wingR.rotation.y = -flap;
          }
        },
      });
    } else if (theme === 'greenhouse') {
      // Shimmering golden pollen + warm gentle greenhouse steam puffs!
      const pollenGeo = new THREE.OctahedronGeometry(0.05, 0);
      const pollenMat = new THREE.MeshBasicMaterial({ color: '#ffea80', transparent: true, opacity: 0.85 });
      const steamGeo = new THREE.SphereGeometry(0.18, 7, 6);
      const steamMat = new THREE.MeshBasicMaterial({ color: '#fff8e6', transparent: true, opacity: 0.16, depthWrite: false });
      const specks: Array<{ mesh: THREE.Mesh; bx: number; bz: number; phase: number }> = [];
      const steams: Array<{ mesh: THREE.Mesh; bx: number; bz: number; phase: number }> = [];

      for (let i = 0; i < 16; i++) {
        const m = new THREE.Mesh(pollenGeo, pollenMat);
        const bx = ((i * 41) % 100) / 100 * spanX - spanX / 2;
        const bz = ((i * 61) % 100) / 100 * spanZ - spanZ / 2;
        weatherGroup.add(m);
        specks.push({ mesh: m, bx, bz, phase: i * 0.95 });
      }
      for (let i = 0; i < 8; i++) {
        const s = new THREE.Mesh(steamGeo, steamMat);
        const bx = ((i * 29) % 100) / 100 * (boardW * 0.85) - boardW * 0.425;
        const bz = ((i * 47) % 100) / 100 * (boardH * 0.75) - boardH * 0.375;
        weatherGroup.add(s);
        steams.push({ mesh: s, bx, bz, phase: i * 1.4 });
      }
      this.sceneryGroup.add(weatherGroup);
      this.animatedParts.push({
        update: (time) => {
          for (const sp of specks) {
            const cyc = (time * 0.38 + sp.phase) % 2.6;
            sp.mesh.position.set(
              sp.bx + Math.sin(time * 1.3 + sp.phase) * 0.32,
              0.7 + cyc * 1.15,
              sp.bz + Math.cos(time * 1.1 + sp.phase) * 0.32
            );
            sp.mesh.rotation.y = time * 2.2;
          }
          for (const st of steams) {
            const cyc = (time * 0.32 + st.phase) % 2.4;
            st.mesh.position.set(
              st.bx + Math.sin(time * 0.9 + st.phase) * 0.25,
              0.35 + cyc * 1.25,
              st.bz
            );
            st.mesh.scale.setScalar(0.65 + cyc * 0.55);
          }
        },
      });
    } else if (theme === 'winter') {
      // WINTER: 30 gently tumbling translucent cut-paper snowflakes + warm drifting hearth embers!
      const flakeGeo = new THREE.OctahedronGeometry(0.068, 0);
      const flakeMat = new THREE.MeshBasicMaterial({
        color: '#f2fbff',
        transparent: true,
        opacity: 0.88,
      });
      const flakes: Array<{ mesh: THREE.Mesh; bx: number; bz: number; speed: number; phase: number }> = [];
      for (let i = 0; i < 30; i++) {
        const m = new THREE.Mesh(flakeGeo, flakeMat);
        const bx = ((i * 37) % 100) / 100 * spanX - spanX / 2;
        const bz = ((i * 53) % 100) / 100 * spanZ - spanZ / 2;
        weatherGroup.add(m);
        flakes.push({ mesh: m, bx, bz, speed: 0.42 + (i % 5) * 0.09, phase: i * 1.19 });
      }
      const emberGeo = new THREE.SphereGeometry(0.048, 6, 6);
      const embers: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; bx: number; by: number; bz: number; phase: number }> = [];
      for (let i = 0; i < 8; i++) {
        const em = new THREE.MeshBasicMaterial({ color: '#ffcf6b', transparent: true, opacity: 0.85 });
        const m = new THREE.Mesh(emberGeo, em);
        const bx = ((i * 47) % 100) / 100 * spanX - spanX / 2;
        const bz = ((i * 71) % 100) / 100 * spanZ - spanZ / 2;
        weatherGroup.add(m);
        embers.push({ mesh: m, mat: em, bx, by: 0.65 + (i % 3) * 0.4, bz, phase: i * 1.9 });
      }
      this.sceneryGroup.add(weatherGroup);
      this.animatedParts.push({
        update: (time) => {
          for (const fl of flakes) {
            const cyc = (time * fl.speed + fl.phase) % 4.0;
            const y = 4.6 - cyc * 1.12;
            fl.mesh.position.set(
              fl.bx + Math.sin(time * 1.3 + fl.phase) * 0.48,
              Math.max(0.05, y),
              fl.bz + Math.cos(time * 0.95 + fl.phase) * 0.34
            );
            fl.mesh.rotation.set(time * 1.6 + fl.phase, time * 1.2, fl.phase);
          }
          for (const em of embers) {
            em.mesh.position.set(
              em.bx + Math.sin(time * 1.0 + em.phase) * 0.38,
              em.by + Math.sin(time * 1.7 + em.phase) * 0.24,
              em.bz + Math.cos(time * 0.85 + em.phase) * 0.38
            );
            em.mat.opacity = 0.3 + (0.5 + 0.5 * Math.sin(time * 4.2 + em.phase)) * 0.65;
          }
        },
      });
    } else {
      // AUTUMN: Tumbling cut-paper crimson/amber maple leaves + warm glowing twilight fireflies!
      const leafGeo = new THREE.PlaneGeometry(0.18, 0.14);
      const leafCols = ['#d94726', '#eb8826', '#f2bd33', '#b83228'];
      const leaves: Array<{ mesh: THREE.Mesh; bx: number; bz: number; speed: number; phase: number }> = [];
      for (let i = 0; i < 18; i++) {
        const lm = new THREE.MeshBasicMaterial({
          color: leafCols[i % leafCols.length],
          side: THREE.DoubleSide,
        });
        const m = new THREE.Mesh(leafGeo, lm);
        const bx = ((i * 31) % 100) / 100 * spanX - spanX / 2;
        const bz = ((i * 59) % 100) / 100 * spanZ - spanZ / 2;
        weatherGroup.add(m);
        leaves.push({ mesh: m, bx, bz, speed: 0.48 + (i % 4) * 0.1, phase: i * 1.33 });
      }

      const fireflyGeo = new THREE.SphereGeometry(0.055, 6, 6);
      const fireflies: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; bx: number; by: number; bz: number; phase: number }> = [];
      for (let i = 0; i < 10; i++) {
        const fm = new THREE.MeshBasicMaterial({ color: '#ffea6b', transparent: true, opacity: 0.9 });
        const m = new THREE.Mesh(fireflyGeo, fm);
        const bx = ((i * 43) % 100) / 100 * spanX - spanX / 2;
        const bz = ((i * 67) % 100) / 100 * spanZ - spanZ / 2;
        const by = 0.8 + (i % 4) * 0.48;
        weatherGroup.add(m);
        fireflies.push({ mesh: m, mat: fm, bx, by, bz, phase: i * 1.7 });
      }

      this.sceneryGroup.add(weatherGroup);
      this.animatedParts.push({
        update: (time) => {
          for (const lf of leaves) {
            const cyc = (time * lf.speed + lf.phase) % 3.6;
            const y = 4.2 - cyc * 1.15;
            lf.mesh.position.set(
              lf.bx + Math.sin(time * 1.6 + lf.phase) * 0.55,
              Math.max(0.06, y),
              lf.bz + Math.cos(time * 1.2 + lf.phase) * 0.35
            );
            lf.mesh.rotation.set(time * 2.1 + lf.phase, time * 1.6, Math.sin(time * 2.8 + lf.phase) * 0.8);
          }
          for (const ff of fireflies) {
            ff.mesh.position.set(
              ff.bx + Math.sin(time * 1.1 + ff.phase) * 0.45,
              ff.by + Math.cos(time * 1.5 + ff.phase) * 0.28,
              ff.bz + Math.sin(time * 0.9 + ff.phase) * 0.4
            );
            ff.mat.opacity = 0.25 + (0.5 + 0.5 * Math.sin(time * 3.8 + ff.phase)) * 0.72;
          }
        },
      });
    }
  }

  private addCompostSprout(x: number, y: number, z: number, seed: number): void {
    const g = new THREE.Group();
    g.position.set(x + ((seed % 3) - 1) * 0.28, y, z + (((seed >> 2) % 3) - 1) * 0.26);
    const stemMat = new THREE.MeshStandardMaterial({ color: '#4d8a2d', roughness: 0.85 });
    const leafMat = new THREE.MeshStandardMaterial({ color: '#83cf52', roughness: 0.8, side: THREE.DoubleSide });
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.14, 6), stemMat);
    stem.position.y = 0.07;
    g.add(stem);

    const leafGeo = new THREE.CircleGeometry(0.07, 6);
    leafGeo.scale(1.4, 0.7, 1);
    for (const dir of [-1, 1]) {
      const leaf = new THREE.Mesh(leafGeo, leafMat);
      leaf.position.set(dir * 0.06, 0.14, 0);
      leaf.rotation.set(-0.4, 0, dir * -0.45);
      g.add(leaf);
    }
    this.sceneryGroup.add(g);
  }

  private addTinyGrassTuft(x: number, y: number, z: number, theme: BoardTheme, seed: number): void {
    // Keep micro-props near tile corners so standees & tactical rings stay crystal clear
    const cornerX = (seed % 2 === 0 ? 1 : -1) * (0.31 + ((seed >> 2) % 3) * 0.05);
    const cornerZ = (((seed >> 1) % 2 === 0) ? 1 : -1) * (0.31 + ((seed >> 3) % 3) * 0.05);
    const color =
      theme === 'winter'
        ? '#588a7a'
        : theme === 'autumn'
          ? '#c98e2b'
          : theme === 'greenhouse'
            ? '#58a836'
            : '#58a62d';
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85, side: THREE.DoubleSide });
    const tuft = new THREE.Group();
    tuft.position.set(x + cornerX, y, z + cornerZ);
    const bladeGeo = new THREE.ConeGeometry(0.028, 0.16, 4);
    for (let i = -1; i <= 1; i++) {
      const b = new THREE.Mesh(bladeGeo, mat);
      b.position.set(i * 0.036, 0.07, (i === 0 ? 0.02 : -0.015));
      b.rotation.z = -i * 0.3;
      tuft.add(b);
    }

    // Seasonal micro-detail: bright spring/greenhouse wildflower, mossy pebble, winter snow puff, or autumn leaf!
    if (theme === 'winter') {
      const snowPuff = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.06, 0),
        new THREE.MeshStandardMaterial({ color: '#f2f9ff', roughness: 0.72 })
      );
      snowPuff.scale.set(1.25, 0.55, 1.15);
      snowPuff.position.set(-0.04, 0.025, 0.03);
      tuft.add(snowPuff);
    } else if (seed % 5 === 0) {
      // Cute smooth miniature garden pebble beside grass blades
      const pebble = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.055, 0),
        new THREE.MeshStandardMaterial({ map: this.textures.stoneMap, roughness: 0.9, flatShading: true })
      );
      pebble.scale.set(1.2, 0.65, 1.0);
      pebble.position.set(-0.07, 0.028, 0.04);
      tuft.add(pebble);
    } else if (theme !== 'autumn' && seed % 2 === 0) {
      const flowerColors = theme === 'greenhouse' ? ['#fff6c4', '#ffd86b'] : ['#fffdf2', '#ffacc4', '#ffe169'];
      const flw = new THREE.Mesh(
        new THREE.CylinderGeometry(0.048, 0.048, 0.014, 7),
        new THREE.MeshStandardMaterial({ color: flowerColors[seed % flowerColors.length], roughness: 0.72 })
      );
      flw.position.set(0.055, 0.13, 0.02);
      flw.rotation.x = 0.35;
      const center = new THREE.Mesh(
        new THREE.SphereGeometry(0.018, 6, 5),
        new THREE.MeshBasicMaterial({ color: '#f5b82e' })
      );
      center.position.set(0.055, 0.142, 0.024);
      tuft.add(flw, center);
    } else if (theme === 'autumn' && seed % 2 === 0) {
      const leaf = new THREE.Mesh(
        new THREE.CircleGeometry(0.058, 5),
        new THREE.MeshStandardMaterial({
          color: seed % 4 === 0 ? '#d94826' : '#eb9226',
          roughness: 0.8,
          side: THREE.DoubleSide,
        })
      );
      leaf.rotation.x = -Math.PI / 2 + 0.12;
      leaf.position.set(0.06, 0.015, 0.04);
      tuft.add(leaf);
    }
    this.sceneryGroup.add(tuft);
  }

  private addSunbeamShaft(x: number, y: number, z: number): void {
    const shaftGeo = new THREE.CylinderGeometry(0.32, 0.56, 3.6, 16, 1, true);
    const shaftMat = new THREE.MeshBasicMaterial({
      color: '#ffe985',
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const shaft = new THREE.Mesh(shaftGeo, shaftMat);
    shaft.position.set(x + 0.35, y + 1.75, z - 0.25);
    shaft.rotation.z = 0.2;
    shaft.rotation.x = 0.12;
    this.sceneryGroup.add(shaft);

    // Floating golden dust motes
    const motes = new THREE.Group();
    motes.position.set(x, y + 0.2, z);
    const moteGeo = new THREE.OctahedronGeometry(0.04, 0);
    const moteMat = new THREE.MeshBasicMaterial({ color: '#fff4a8', transparent: true, opacity: 0.85 });
    const moteMeshes: Array<{ mesh: THREE.Mesh; phase: number; r: number }> = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(moteGeo, moteMat);
      motes.add(m);
      moteMeshes.push({ mesh: m, phase: i * 1.57, r: 0.18 + (i % 2) * 0.14 });
    }
    this.sceneryGroup.add(motes);

    this.animatedParts.push({
      update: (time) => {
        shaftMat.opacity = 0.13 + Math.sin(time * 2.1 + x) * 0.04;
        for (const item of moteMeshes) {
          const t = (time * 0.55 + item.phase) % 2.4;
          item.mesh.position.set(
            Math.cos(time * 1.3 + item.phase) * item.r,
            t * 0.72,
            Math.sin(time * 1.1 + item.phase) * item.r
          );
          item.mesh.rotation.y = time * 2.4;
        }
      },
    });
  }

  private buildGateArchway(battle: BattleState): void {
    const xs = battle.gateTiles.map((g) => g.x);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const gy = battle.gateTiles[0].y;
    const pLeft = gridToWorld3D(minX, gy, battle.width, battle.height, 0);
    const pRight = gridToWorld3D(maxX, gy, battle.width, battle.height, 0);
    const cx = (pLeft.x + pRight.x) / 2;
    const span = Math.max(TILE_SIZE_3D, pRight.x - pLeft.x + TILE_SIZE_3D * 0.7);
    const zEdge = pLeft.z - TILE_SIZE_3D * 0.52;

    const arch = new THREE.Group();
    arch.position.set(cx, 0, zEdge);

    const postMat = new THREE.MeshStandardMaterial({
      map: this.textures.treeBarkMap,
      color: '#b0713a',
      roughness: 0.86,
    });
    const postGeo = new THREE.BoxGeometry(0.18, 1.55, 0.18);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(side * (span / 2), 0.77, 0);
      post.castShadow = true;
      addInkEdges(post);
      arch.add(post);
    }

    // Top crossbeam sign
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.45, 0.22, 0.18), postMat);
    beam.position.set(0, 1.54, 0);
    beam.castShadow = true;
    addInkEdges(beam);
    arch.add(beam);

    // Colorful Paper Mario triangular pennant bunting!
    const flagsGroup = new THREE.Group();
    const flagColors = ['#e85845', '#f5cb47', '#67b848', '#4fa7cc'];
    const count = 7;
    const flagGeo = new THREE.ConeGeometry(0.13, 0.24, 3);
    flagGeo.rotateX(Math.PI);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count - 0.5;
      const flag = new THREE.Mesh(
        flagGeo,
        new THREE.MeshStandardMaterial({ color: flagColors[i % flagColors.length], roughness: 0.8 })
      );
      flag.position.set(t * (span - 0.2), 1.32 - Math.cos(t * Math.PI) * 0.08, 0.06);
      flagsGroup.add(flag);
    }
    arch.add(flagsGroup);
    this.sceneryGroup.add(arch);

    this.animatedParts.push({
      update: (time) => {
        flagsGroup.children.forEach((child, idx) => {
          child.rotation.x = Math.sin(time * 3.2 + idx * 0.7) * 0.16;
        });
      },
    });
  }

  private buildPerimeterFences(boardW: number, boardH: number, theme: BoardTheme): void {
    // Keep the signature 7-ply stacked cardboard board edges 100% unobstructed!
    // Add crisp folded raw-kraft cardboard corner buttress wing-tabs + cheerful cut-paper flowers!
    const cartonMat = new THREE.MeshStandardMaterial({
      map: this.textures.getCliffSideTexture(theme),
      roughness: 0.88,
      bumpMap: this.textures.paperBump,
      bumpScale: 0.018,
    });
    const capColor =
      theme === 'winter'
        ? '#e8f1f6'
        : theme === 'autumn'
          ? '#e2ad42'
          : theme === 'greenhouse'
            ? '#79b269'
            : '#4d825e';
    const capMat = new THREE.MeshStandardMaterial({
      color: capColor,
      roughness: 0.88,
      bumpMap: this.textures.paperBump,
      bumpScale: 0.012,
    });

    const halfW = boardW / 2 + 0.16;
    const halfH = boardH / 2 + 0.16;
    // Two asymmetric folded-carton side buttress ledges flanking left & right edges (like Proposal 05!)
    const wingSpecs = [
      { x: -halfW - 0.34, z: -boardH * 0.22, w: 0.68, h: 0.88, d: 2.2 },
      { x: halfW + 0.34, z: boardH * 0.16, w: 0.68, h: 0.72, d: 1.85 },
    ];
    for (const ws of wingSpecs) {
      const box = compactMultiMaterialMesh(new THREE.BoxGeometry(ws.w, ws.h, ws.d), [
        cartonMat,
        cartonMat,
        capMat,
        cartonMat,
        cartonMat,
        cartonMat,
      ]);
      box.position.set(ws.x, -0.84 + ws.h / 2, ws.z);
      box.castShadow = true;
      box.receiveShadow = true;
      addInkEdges(box, 0x5c3c1e, 0.34);
      this.sceneryGroup.add(box);
    }

    // Small clusters of upright cut-paper tulips & daisies tucked along the rear corners!
    if (theme !== 'winter') {
      this.addPaperFlowerCluster(-halfW - 0.34, -0.84 + 0.88, -boardH * 0.22, theme, 4);
      this.addPaperFlowerCluster(halfW + 0.34, -0.84 + 0.72, boardH * 0.16, theme, 3);
    }
    void halfH;
  }

  private addPaperFlowerCluster(
    cx: number,
    baseY: number,
    cz: number,
    theme: BoardTheme,
    count = 5
  ): void {
    const stemMat = new THREE.MeshStandardMaterial({ color: '#3f7c4a', roughness: 0.88 });
    const palette =
      theme === 'autumn'
        ? ['#e05c2e', '#f2b830', '#c73a2c', '#f7e5a8']
        : ['#e85b48', '#f5cb42', '#fff9e6', '#8c5ec7', '#4ea0d9'];
    const cluster = new THREE.Group();
    cluster.position.set(cx, baseY, cz);

    for (let i = 0; i < count; i++) {
      const ang = (i / Math.max(1, count)) * Math.PI * 2 + 0.4;
      const rad = 0.16 + (i % 2) * 0.14;
      const fx = Math.cos(ang) * rad;
      const fz = Math.sin(ang) * rad;
      const h = 0.26 + (i % 3) * 0.08;

      const fGroup = new THREE.Group();
      fGroup.position.set(fx, 0, fz);
      fGroup.rotation.y = (i - count / 2) * 0.25;

      const stem = new THREE.Mesh(new THREE.BoxGeometry(0.032, h, 0.018), stemMat);
      stem.position.y = h / 2;
      stem.castShadow = true;
      fGroup.add(stem);

      const leafL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, 0.016), stemMat);
      leafL.position.set(-0.06, h * 0.42, 0);
      leafL.rotation.z = 0.45;
      const leafR = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, 0.016), stemMat);
      leafR.position.set(0.06, h * 0.36, 0);
      leafR.rotation.z = -0.45;
      fGroup.add(leafL, leafR);

      const col = palette[i % palette.length];
      const petalMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.84 });
      if (i % 2 === 0) {
        // Scissor-cut daisy medallion
        const blossom = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.024, 8), petalMat);
        blossom.rotation.x = Math.PI / 2;
        blossom.position.y = h + 0.04;
        blossom.castShadow = true;
        const center = new THREE.Mesh(
          new THREE.CylinderGeometry(0.045, 0.045, 0.032, 8),
          new THREE.MeshStandardMaterial({ color: '#f5c736', roughness: 0.78 })
        );
        center.rotation.x = Math.PI / 2;
        center.position.set(0, h + 0.04, 0.008);
        fGroup.add(blossom, center);
      } else {
        // Folded cup tulip cutout
        const tulip = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.16, 5), petalMat);
        tulip.rotation.x = Math.PI;
        tulip.position.y = h + 0.05;
        tulip.scale.set(1, 1, 0.35);
        tulip.castShadow = true;
        fGroup.add(tulip);
      }
      cluster.add(fGroup);
    }

    this.sceneryGroup.add(cluster);
  }

  private buildStageBackdrop(boardW: number, boardH: number, theme: BoardTheme): void {
    const northZ = -boardH / 2 - 1.25;

    // 1. Signature Pastel Matte Craft-Studio Backdrop Wall behind the pale birch desk!
    const wallColor =
      theme === 'winter'
        ? '#b4d0e0'
        : theme === 'autumn'
          ? '#c4cab6'
          : theme === 'greenhouse'
            ? '#aed9cf'
            : '#95cbc6';
    const wallMat = new THREE.MeshStandardMaterial({
      color: wallColor,
      roughness: 0.94,
      metalness: 0.0,
      bumpMap: this.textures.paperBump,
      bumpScale: 0.008,
    });
    const wallZ = northZ - 3.6;
    const backdropWall = new THREE.Mesh(new THREE.PlaneGeometry(66, 20), wallMat);
    backdropWall.position.set(0, 7.6, wallZ);
    backdropWall.receiveShadow = true;
    this.sceneryGroup.add(backdropWall);

    // Subtle crisp birch-desk horizon seam strip where table meets studio wall
    const seamStrip = new THREE.Mesh(
      new THREE.BoxGeometry(66, 0.06, 0.08),
      new THREE.MeshStandardMaterial({ color: '#c4ab86', roughness: 0.9 })
    );
    seamStrip.position.set(0, -0.84, wallZ + 0.02);
    this.sceneryGroup.add(seamStrip);

    // 2. Double-Layered Scissor-Cut Matte Cream Paper Clouds floating in front of studio wall (casting real shadows!)
    const cloudConfigs = [
      { x: -boardW * 0.56, y: 3.15, z: wallZ + 0.36, s: 1.55 },
      { x: -boardW * 0.32, y: 2.35, z: wallZ + 0.54, s: 1.02 },
      { x: boardW * 0.52, y: 3.05, z: wallZ + 0.38, s: 1.48 },
      { x: boardW * 0.28, y: 2.42, z: wallZ + 0.56, s: 0.96 },
    ];
    for (let i = 0; i < cloudConfigs.length; i++) {
      const c = cloudConfigs[i];
      const cloud = this.createPaperCloud(c.s);
      cloud.position.set(c.x, c.y, c.z);
      this.sceneryGroup.add(cloud);

      const baseY = c.y;
      const baseX = c.x;
      this.animatedParts.push({
        update: (time) => {
          cloud.position.y = baseY + Math.sin(time * 0.85 + i * 1.8) * 0.08;
          cloud.position.x = baseX + Math.sin(time * 0.35 + i * 1.3) * 0.18;
        },
      });
    }

    // 3. Layered Mid-Century Cut-Paper Trees on Birch Dowels flanking the diorama!
    const treePositions = [
      { x: -boardW / 2 - 1.55, z: -boardH * 0.34, s: 1.1 },
      { x: boardW / 2 + 1.55, z: -boardH * 0.28, s: 1.04 },
      { x: -boardW / 2 - 1.65, z: boardH * 0.16, s: 0.92 },
      { x: boardW / 2 + 1.65, z: boardH * 0.24, s: 0.98 },
    ];
    for (let i = 0; i < treePositions.length; i++) {
      const tp = treePositions[i];
      this.addPaperTree(tp.x, -0.86, tp.z, tp.s, theme, i);
    }

    // 4. Heroic Centerpiece: Corrugated Barn perched on a Tall Folded-Kraft Cardboard Cliff Plateau!
    if (theme === 'greenhouse') {
      this.addGreenhouseArches(boardW, northZ + 0.45);
      this.addMiniPumpkins(-boardW / 2 - 1.05, -0.86, -boardH * 0.06);
    } else if (theme === 'autumn') {
      this.addMiniatureBarn(boardW * 0.26, -0.86, northZ - 0.55, true, theme);
      this.addMiniPumpkins(-boardW / 2 - 1.05, -0.86, -boardH * 0.08);
    } else if (theme === 'winter') {
      this.addMiniatureBarn(-boardW * 0.16, -0.86, northZ - 0.55, false, theme);
      // Warm glowing hearth lanterns perched on wooden posts flanking the winter snow-field!
      const postMat = new THREE.MeshStandardMaterial({ map: this.textures.treeBarkMap, color: '#d8b688', roughness: 0.82 });
      const glowMat = new THREE.MeshStandardMaterial({
        color: '#ffdf85',
        emissive: '#ff9624',
        emissiveIntensity: 1.1,
        roughness: 0.2,
      });
      const hearthLights: Array<{ light: THREE.PointLight; phase: number }> = [];
      for (const sx of [-1, 1]) {
        const lGroup = new THREE.Group();
        lGroup.position.set(sx * (boardW / 2 + 0.92), -0.86, -boardH * 0.12);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.95, 0.14), postMat);
        post.position.y = 0.98;
        post.castShadow = true;
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.1, 0.1), postMat);
        arm.position.set(-sx * 0.18, 1.84, 0);
        const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), glowMat);
        lantern.position.set(-sx * 0.32, 1.58, 0);
        const hearthLight = new THREE.PointLight(0xffa438, 3.6, 8.8, 1.45);
        hearthLight.position.set(-sx * 0.32, 1.6, 0.12);
        lGroup.add(post, arm, lantern, hearthLight);
        hearthLights.push({ light: hearthLight, phase: sx > 0 ? 1.7 : 0.3 });
        this.sceneryGroup.add(lGroup);
      }
      this.animatedParts.push({
        update: (time) => {
          for (const hl of hearthLights) {
            hl.light.intensity =
              3.2 + Math.sin(time * 5.2 + hl.phase) * 0.42 + Math.sin(time * 11.7 + hl.phase) * 0.18;
          }
        },
      });
    } else {
      this.addMiniatureBarn(-boardW * 0.12, -0.86, northZ - 0.55, false, theme);
    }
  }

  private addPaperTree(x: number, y: number, z: number, scale: number, theme: BoardTheme, idx: number): void {
    const tree = new THREE.Group();
    tree.position.set(x, y, z);
    tree.scale.setScalar(scale);

    // Corrugated kraft cardboard coin base anchoring the paper tree to the desk!
    const moundMat = new THREE.MeshStandardMaterial({
      map: this.textures.woodTokenMap,
      color: theme === 'winter' ? '#e6eff4' : '#d8b482',
      roughness: 0.84,
    });
    const mound = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.1, 18), moundMat);
    mound.position.y = 0.05;
    mound.receiveShadow = true;
    mound.castShadow = true;
    tree.add(mound);

    // Turned pale Scandinavian birch dowel trunk
    const trunkMat = new THREE.MeshStandardMaterial({
      map: this.textures.treeBarkMap,
      roughness: 0.78,
    });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.125, 1.38, 12), trunkMat);
    trunk.position.y = 0.74;
    trunk.castShadow = true;
    tree.add(trunk);

    const foliageVariant =
      theme === 'winter'
        ? 'winter_pine'
        : theme === 'autumn'
          ? idx % 2 === 0
            ? 'autumn_crimson'
            : 'autumn_gold'
          : theme === 'greenhouse'
            ? 'summer_citrus'
            : idx % 2 === 1
              ? 'spring_blossom'
              : 'spring_green';

    const foliageMat = new THREE.MeshStandardMaterial({
      map: this.textures.getTreeFoliageTexture(foliageVariant),
      roughness: 0.86,
      bumpMap: this.textures.paperBump,
      bumpScale: 0.012,
    });

    if (theme !== 'winter' && (idx % 2 === 1 || theme === 'autumn')) {
      const canopyShape = new THREE.Shape();
      canopyShape.moveTo(-0.34, 0.05);
      canopyShape.bezierCurveTo(-0.88, 0.12, -0.92, 0.72, -0.46, 0.94);
      canopyShape.bezierCurveTo(-0.42, 1.38, 0.42, 1.38, 0.46, 0.94);
      canopyShape.bezierCurveTo(0.92, 0.72, 0.88, 0.12, 0.34, 0.05);
      canopyShape.quadraticCurveTo(0, -0.05, -0.34, 0.05);

      const bladeGeo = new THREE.ExtrudeGeometry(canopyShape, {
        depth: 0.075,
        bevelEnabled: false,
      });
      bladeGeo.translate(0, 0, -0.0375);
      const posAttr = bladeGeo.attributes.position;
      const uvAttr = bladeGeo.attributes.uv;
      for (let i = 0; i < posAttr.count; i++) {
        uvAttr.setXY(i, (posAttr.getX(i) + 0.95) / 1.9, 1 - Math.max(0, Math.min(1, posAttr.getY(i) / 1.4)));
      }
      uvAttr.needsUpdate = true;

      for (let f = 0; f < 3; f++) {
        const blade = new THREE.Mesh(bladeGeo, foliageMat);
        blade.position.y = 1.02;
        blade.rotation.y = (f * Math.PI) / 3 + idx * 0.35;
        blade.castShadow = true;
        blade.receiveShadow = true;
        tree.add(blade);
      }
    } else {
      const tiers = [
        { y: 1.32, r: 0.82, h: 0.62 },
        { y: 1.78, r: 0.63, h: 0.56 },
        { y: 2.2, r: 0.42, h: 0.46 },
      ];
      tiers.forEach((tier, ti) => {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(tier.r, tier.h, 8), foliageMat);
        cone.position.y = tier.y;
        cone.rotation.y = ti * 0.4;
        cone.castShadow = true;
        cone.receiveShadow = true;
        tree.add(cone);
      });
    }

    this.sceneryGroup.add(tree);

    this.animatedParts.push({
      update: (time) => {
        tree.rotation.z = Math.sin(time * 1.2 + idx * 1.4) * 0.022;
      },
    });
  }

  private addMiniatureBarn(
    x: number,
    y: number,
    z: number,
    isAutumn = false,
    theme: BoardTheme = 'spring'
  ): void {
    const barn = new THREE.Group();
    barn.position.set(x, y, z);
    barn.rotation.y = isAutumn ? -0.16 : 0.14;

    // Tall Folded-Kraft Cardboard Cliff Plateau elevating the Barn proudly behind the battlefield!
    const plateauH = 1.18;
    const plateauW = 4.2;
    const plateauD = 2.6;
    const cartonMat = new THREE.MeshStandardMaterial({
      map: this.textures.getCliffSideTexture(theme),
      roughness: 0.88,
      bumpMap: this.textures.paperBump,
      bumpScale: 0.02,
    });
    const topLawnColor =
      theme === 'winter' ? '#e8f1f6' : isAutumn ? '#dfa83e' : '#85ab72';
    const topLawnMat = new THREE.MeshStandardMaterial({
      color: topLawnColor,
      roughness: 0.88,
      bumpMap: this.textures.paperBump,
      bumpScale: 0.014,
    });
    const plateau = compactMultiMaterialMesh(new THREE.BoxGeometry(plateauW, plateauH, plateauD), [
      cartonMat,
      cartonMat,
      topLawnMat,
      cartonMat,
      cartonMat,
      cartonMat,
    ]);
    plateau.position.y = plateauH / 2;
    plateau.castShadow = true;
    plateau.receiveShadow = true;
    addInkEdges(plateau, 0x5c3c1e, 0.34);
    barn.add(plateau);

    // Overhanging cut-paper grass lip on plateau top
    const plateauCap = new THREE.Mesh(
      new THREE.BoxGeometry(plateauW + 0.1, 0.05, plateauD + 0.1),
      topLawnMat
    );
    plateauCap.position.y = plateauH + 0.01;
    plateauCap.castShadow = true;
    plateauCap.receiveShadow = true;
    barn.add(plateauCap);

    // Heroic Corrugated Coral-Red Barn with Folded Mustard-Ochre Gable Roof!
    const house = new THREE.Group();
    house.position.set(0, plateauH + 0.03, -0.12);

    const wallMat = new THREE.MeshStandardMaterial({
      map: this.textures.barnWallMap,
      color: isAutumn ? '#e29876' : '#f26a4b',
      roughness: 0.86,
      bumpMap: this.textures.corrugatedBump,
      bumpScale: 0.032,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: '#f4b378',
      roughness: 0.86,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      map: this.textures.barnRoofMap,
      color: '#e5b84b',
      roughness: 0.88,
      bumpMap: this.textures.corrugatedBump,
      bumpScale: 0.025,
    });

    // Extruded classic gable-house silhouette (exact architectural corrugated barn from Proposal 05!)
    const barnW = 2.15;
    const barnWallH = 1.25;
    const barnPeakH = 2.08;
    const barnD = 1.65;
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-barnW / 2, 0);
    gableShape.lineTo(barnW / 2, 0);
    gableShape.lineTo(barnW / 2, barnWallH);
    gableShape.lineTo(0, barnPeakH);
    gableShape.lineTo(-barnW / 2, barnWallH);
    gableShape.closePath();

    const bodyGeo = new THREE.ExtrudeGeometry(gableShape, { depth: barnD, bevelEnabled: false });
    bodyGeo.translate(0, 0, -barnD / 2);
    const body = new THREE.Mesh(bodyGeo, wallMat);
    body.castShadow = true;
    body.receiveShadow = true;
    addInkEdges(body, 0x703420, 0.3);
    house.add(body);

    // Folded 2-panel mustard-ochre gable roof sheets overhanging both sides!
    const slopeLen = Math.hypot(barnW / 2 + 0.16, barnPeakH - barnWallH + 0.08);
    const slopeAng = Math.atan2(barnPeakH - barnWallH, barnW / 2);
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.075, barnD + 0.22), roofMat);
      panel.position.set(
        side * (barnW * 0.27),
        (barnPeakH + barnWallH) * 0.5 + 0.03,
        0
      );
      panel.rotation.z = -side * slopeAng;
      panel.castShadow = true;
      panel.receiveShadow = true;
      addInkEdges(panel, 0x7c541f, 0.28);
      house.add(panel);
    }

    // Framed coral-kraft X-braced Barn Door + crisp dark square loft window!
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.78, 0.06), trimMat);
    door.position.set(0, 0.4, barnD / 2 + 0.02);
    addInkEdges(door, 0x7a4224, 0.35);
    house.add(door);

    const braceMat = new THREE.MeshStandardMaterial({ color: '#d8583c', roughness: 0.86 });
    for (const rot of [0.78, -0.78]) {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.075, 0.03), braceMat);
      brace.position.set(0, 0.4, barnD / 2 + 0.05);
      brace.rotation.z = rot;
      house.add(brace);
    }

    const loftFrame = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.06), trimMat);
    loftFrame.position.set(0, 1.38, barnD / 2 + 0.02);
    const loftInner = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.3, 0.075),
      new THREE.MeshStandardMaterial({ color: '#2b1a0e', roughness: 0.94 })
    );
    loftInner.position.set(0, 1.38, barnD / 2 + 0.03);
    house.add(loftFrame, loftInner);

    barn.add(house);
    this.sceneryGroup.add(barn);

    // Upright colorful cut-paper tulips & daisies blooming beside the Barn on the plateau!
    if (theme !== 'winter') {
      this.addPaperFlowerCluster(x - 1.42, y + plateauH + 0.03, z + 0.55, theme, 5);
      this.addPaperFlowerCluster(x + 1.45, y + plateauH + 0.03, z + 0.45, theme, 6);
    }
  }

  private addGreenhouseArches(boardW: number, zPos: number): void {
    const brassMat = new THREE.MeshStandardMaterial({ color: '#d4ad58', metalness: 0.38, roughness: 0.42 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#d8faf0',
      transparent: true,
      opacity: 0.28,
      roughness: 0.16,
      side: THREE.DoubleSide,
    });
    const archGroup = new THREE.Group();
    archGroup.position.set(0, -0.1, zPos);
    const radius = Math.min(4.2, boardW * 0.44);
    const ribGeo = new THREE.TorusGeometry(radius, 0.08, 8, 24, Math.PI);
    for (const dz of [0, -0.9]) {
      const rib = new THREE.Mesh(ribGeo, brassMat);
      rib.position.z = dz;
      rib.castShadow = true;
      archGroup.add(rib);
    }
    const pane = new THREE.Mesh(
      new THREE.CylinderGeometry(radius - 0.04, radius - 0.04, 0.9, 18, 1, true, 0, Math.PI),
      glassMat
    );
    pane.rotation.z = Math.PI / 2;
    pane.rotation.y = Math.PI / 2;
    pane.position.z = -0.45;
    archGroup.add(pane);
    this.sceneryGroup.add(archGroup);
  }

  private addMiniPumpkins(x: number, y: number, z: number): void {
    const mat = new THREE.MeshStandardMaterial({
      map: this.textures.pumpkinSkinMap,
      roughness: 0.65,
      bumpMap: this.textures.paperBump,
      bumpScale: 0.015,
    });
    const stemMat = new THREE.MeshStandardMaterial({ color: '#4d7a26', roughness: 0.88 });
    for (const [ox, oz, s] of [
      [0, 0, 0.36],
      [0.44, 0.34, 0.26],
      [-0.3, 0.42, 0.22],
    ]) {
      const p = new THREE.Group();
      p.position.set(x + ox, y + s * 0.72, z + oz);
      const body = new THREE.Mesh(new THREE.SphereGeometry(s, 14, 10), mat);
      body.scale.set(1.16, 0.78, 1.16);
      body.castShadow = true;
      body.receiveShadow = true;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.055, 0.18, 6), stemMat);
      stem.position.y = s * 0.82;
      stem.rotation.z = -0.2;
      p.add(body, stem);
      this.sceneryGroup.add(p);
    }
  }

  private createPaperCloud(scale: number): THREE.Group {
    // Flat-bottomed Mid-Century double-layered scissor-cut matte cream construction-paper cloud!
    const g = new THREE.Group();
    const backMat = new THREE.MeshStandardMaterial({
      map: this.textures.cloudMap,
      color: '#fbf5e4',
      roughness: 0.9,
      bumpMap: this.textures.paperBump,
      bumpScale: 0.008,
    });
    const frontMat = new THREE.MeshStandardMaterial({
      map: this.textures.cloudMap,
      color: '#fffdf7',
      roughness: 0.86,
      bumpMap: this.textures.paperBump,
      bumpScale: 0.006,
    });

    const buildCloudShape = (sx: number, sy: number) => {
      const sh = new THREE.Shape();
      sh.moveTo(-0.92 * sx, -0.18 * sy);
      sh.lineTo(0.92 * sx, -0.18 * sy);
      sh.quadraticCurveTo(1.06 * sx, -0.18 * sy, 1.02 * sx, 0.06 * sy);
      sh.bezierCurveTo(0.98 * sx, 0.36 * sy, 0.68 * sx, 0.44 * sy, 0.52 * sx, 0.34 * sy);
      sh.bezierCurveTo(0.46 * sx, 0.72 * sy, -0.08 * sx, 0.78 * sy, -0.22 * sx, 0.46 * sy);
      sh.bezierCurveTo(-0.44 * sx, 0.62 * sy, -0.82 * sx, 0.44 * sy, -0.84 * sx, 0.18 * sy);
      sh.quadraticCurveTo(-1.04 * sx, 0.1 * sy, -0.92 * sx, -0.18 * sy);
      return sh;
    };

    const backGeo = new THREE.ExtrudeGeometry(buildCloudShape(1.0, 1.0), {
      depth: 0.045,
      bevelEnabled: false,
      curveSegments: 14,
    });
    const backLayer = new THREE.Mesh(backGeo, backMat);
    backLayer.castShadow = true;
    backLayer.receiveShadow = true;
    addInkEdges(backLayer, 0xcabca0, 0.22);

    // Raised inner foam-mounted cardstock puff layer for genuine shadowbox cloud depth!
    const frontGeo = new THREE.ExtrudeGeometry(buildCloudShape(0.74, 0.72), {
      depth: 0.038,
      bevelEnabled: false,
      curveSegments: 12,
    });
    const frontLayer = new THREE.Mesh(frontGeo, frontMat);
    frontLayer.position.set(0.06, -0.02, 0.068);
    frontLayer.castShadow = true;
    frontLayer.receiveShadow = true;

    g.add(backLayer, frontLayer);
    g.scale.setScalar(scale);
    return g;
  }

  private syncCovers(battle: BattleState): void {
    const activeKeys = new Set<string>();

    for (let y = 0; y < battle.height; y++) {
      for (let x = 0; x < battle.width; x++) {
        const tile = battle.tiles[y][x];
        if (!tile.cover) continue;
        const key = posKey({ x, y });
        activeKeys.add(key);

        const existing = this.coverMap.get(key);
        if (existing && existing.kind === tile.cover.kind) {
          // Update damaged crate visual if HP dropped
          if (existing.hp !== tile.cover.hp) {
            existing.hp = tile.cover.hp;
            if (existing.crateMesh && existing.hp < existing.maxHp) {
              const mat = existing.crateMesh.material as THREE.MeshStandardMaterial;
              mat.map = this.textures.crateDamagedMap;
              mat.needsUpdate = true;
            }
          }
          continue;
        }

        if (existing) {
          this.removeCoverVisual(key);
        }

        const wp = gridToWorld3D(x, y, battle.width, battle.height, getTileSurfaceY(tile));
        const visual = this.createCoverProp({ x, y }, tile.cover, wp);
        this.coverMap.set(key, visual);
        this.coverGroup.add(visual.group);
      }
    }

    for (const key of Array.from(this.coverMap.keys())) {
      if (!activeKeys.has(key)) {
        this.removeCoverVisual(key);
      }
    }

    // Rebuild cover pick meshes array
    this.coverPickMeshes.length = 0;
    for (const cv of this.coverMap.values()) {
      cv.group.traverse((child) => {
        if ((child as THREE.Mesh).isMesh && child.userData.gridPos) {
          this.coverPickMeshes.push(child as THREE.Mesh);
        }
      });
    }
  }

  private removeCoverVisual(key: string): void {
    const cv = this.coverMap.get(key);
    if (!cv) return;
    this.coverGroup.remove(cv.group);
    cv.dispose();
    this.coverMap.delete(key);
  }

  private createCoverProp(
    pos: GridPos,
    cover: CoverObject,
    worldPos: { x: number; y: number; z: number }
  ): CoverPropVisual {
    const group = new THREE.Group();
    group.position.set(worldPos.x, worldPos.y, worldPos.z);

    let height = cover.level === 'full' ? 1.2 : 0.68;
    let bees: THREE.Group | undefined;
    let spinner: THREE.Object3D | undefined;
    let crateMesh: THREE.Mesh | undefined;

    const markPickable = (mesh: THREE.Mesh) => {
      mesh.userData.gridPos = { x: pos.x, y: pos.y };
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    };

    if (cover.kind === 'crate') {
      height = cover.isObjectiveCrate ? 0.78 : 0.66;
      const mat = new THREE.MeshStandardMaterial({
        map: cover.hp < cover.maxHp ? this.textures.crateDamagedMap : this.textures.crateMap,
        color: cover.isObjectiveCrate ? '#ffefc4' : '#ffffff',
        emissive: cover.isObjectiveCrate ? '#7a4300' : '#000000',
        emissiveIntensity: cover.isObjectiveCrate ? 0.16 : 0,
        roughness: 0.82,
        bumpMap: this.textures.paperBump,
        bumpScale: 0.018,
      });
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.86, height, 0.86), mat);
      box.position.y = height / 2;
      markPickable(box);
      addInkEdges(box, cover.isObjectiveCrate ? 0x8f3a12 : 0x7c5732, 0.34);
      crateMesh = box;
      group.add(box);

      if (cover.isObjectiveCrate) {
        // Festive crimson & gold farmer supply straps + spinning target diamond beacon!
        const strapMat = new THREE.MeshStandardMaterial({
          color: '#e0422f',
          roughness: 0.52,
          emissive: '#6e140a',
          emissiveIntensity: 0.22,
        });
        const strapX = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.14, 0.9), strapMat);
        strapX.position.y = height * 0.56;
        group.add(strapX);
        const beacon = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.18, 0),
          new THREE.MeshStandardMaterial({
            color: '#ffe04a',
            emissive: '#c97b00',
            emissiveIntensity: 0.45,
            roughness: 0.25,
          })
        );
        beacon.position.y = height + 0.34;
        addInkEdges(beacon, 0x7c4810, 0.45);
        group.add(beacon);
        spinner = beacon;
      }
    } else if (cover.kind === 'cage') {
      height = 0.78;
      const sideMat = new THREE.MeshStandardMaterial({ map: this.textures.cageSideMap, roughness: 0.88 });
      const frontMat = new THREE.MeshStandardMaterial({ map: this.textures.cageFrontMap, roughness: 0.88 });
      const box = compactMultiMaterialMesh(new THREE.BoxGeometry(0.88, height, 0.88), [
        sideMat,
        sideMat,
        sideMat,
        sideMat,
        frontMat,
        sideMat,
      ]);
      box.position.y = height / 2;
      markPickable(box);
      addInkEdges(box, 0x6b4726, 0.36);
      group.add(box);
    } else if (cover.kind === 'haystack') {
      // Tall Full Cover: golden scissor-cut paper hay tiers with rustic twine belt!
      height = 1.24;
      const hayMat = new THREE.MeshStandardMaterial({
        map: this.textures.haystackMap,
        roughness: 0.9,
        bumpMap: this.textures.paperBump,
        bumpScale: 0.025,
      });
      const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 0.48, 12), hayMat);
      tier1.position.y = 0.24;
      markPickable(tier1);

      const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.44, 0.44, 12), hayMat);
      tier2.position.y = 0.66;
      markPickable(tier2);

      const tier3 = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.42, 11), hayMat);
      tier3.position.y = 1.06;
      markPickable(tier3);

      const rope = new THREE.Mesh(
        new THREE.TorusGeometry(0.43, 0.032, 6, 16),
        new THREE.MeshStandardMaterial({ color: '#8f5d32', roughness: 0.92 })
      );
      rope.rotation.x = Math.PI / 2;
      rope.position.y = 0.46;

      group.add(tier1, tier2, tier3, rope);
    } else if (cover.kind === 'stone') {
      // Tall Indestructible Full Cover Origami Faceted Boulder Cairn!
      height = 1.18;
      const stoneMat = new THREE.MeshStandardMaterial({
        map: this.textures.stoneMap,
        roughness: 0.9,
        bumpMap: this.textures.paperBump,
        bumpScale: 0.02,
        flatShading: true,
      });
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.54, 0), stoneMat);
      rock.scale.set(0.96, 1.14, 0.92);
      rock.position.y = 0.56;
      rock.rotation.set(0.25, (pos.x * 1.1 + pos.y * 0.7) % 3, 0.15);
      markPickable(rock);
      addInkEdges(rock, 0x5d6462, 0.28, 22);
      group.add(rock);

      const sideRock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 0), stoneMat);
      sideRock.scale.set(1.1, 0.78, 0.95);
      sideRock.position.set(-0.34, 0.2, 0.24);
      sideRock.rotation.set(0.3, pos.y * 0.9, -0.2);
      markPickable(sideRock);
      addInkEdges(sideRock, 0x5d6462, 0.24, 24);
      group.add(sideRock);

      // Velvety multi-tuft emerald moss blanket perched on top
      const mossMat = new THREE.MeshStandardMaterial({
        color: '#6fb838',
        roughness: 0.88,
        bumpMap: this.textures.paperBump,
        bumpScale: 0.02,
      });
      const moss1 = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 0.09, 8), mossMat);
      moss1.position.set(0.06, 1.1, 0.02);
      moss1.rotation.z = -0.18;
      const moss2 = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.07, 7), mossMat);
      moss2.position.set(-0.2, 0.94, 0.2);
      moss2.rotation.set(0.3, 0, 0.25);
      group.add(moss1, moss2);

      // Cute tiny spotted toadstool sprouting beside the mossy boulder base!
      const miniStem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.042, 0.12, 6),
        new THREE.MeshStandardMaterial({ color: '#f7ebd2', roughness: 0.88 })
      );
      miniStem.position.set(0.36, 0.06, 0.28);
      const miniCap = new THREE.Mesh(
        new THREE.SphereGeometry(0.1, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.56),
        new THREE.MeshStandardMaterial({ map: this.textures.mushroomCapMap, roughness: 0.6 })
      );
      miniCap.position.set(0.36, 0.11, 0.28);
      miniCap.scale.set(1, 0.72, 1);
      group.add(miniStem, miniCap);
    } else if (cover.kind === 'beehive') {
      height = 0.88;
      // Bark-textured Tree Stump!
      const stump = new THREE.Mesh(
        new THREE.CylinderGeometry(0.34, 0.42, 0.26, 10),
        new THREE.MeshStandardMaterial({
          map: this.textures.treeBarkMap,
          roughness: 0.9,
          bumpMap: this.textures.paperBump,
          bumpScale: 0.02,
        })
      );
      stump.position.y = 0.13;
      markPickable(stump);
      addInkEdges(stump, 0x452a16, 0.55);
      group.add(stump);

      // Woven golden honey-dripping skep hive
      const hiveMat = new THREE.MeshStandardMaterial({
        map: this.textures.beehiveMap,
        roughness: 0.84,
        bumpMap: this.textures.paperBump,
        bumpScale: 0.02,
      });
      const hive = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 10), hiveMat);
      hive.scale.set(1, 1.15, 1);
      hive.position.y = 0.56;
      markPickable(hive);
      group.add(hive);

      // Dark hive hole
      const hole = new THREE.Mesh(
        new THREE.CircleGeometry(0.085, 12),
        new THREE.MeshBasicMaterial({ color: '#2b1608' })
      );
      hole.position.set(0, 0.5, 0.355);
      group.add(hole);

      // 3 Orbiting Paper Mario Bees!
      bees = new THREE.Group();
      bees.position.y = 0.72;
      const beeBodyMat = new THREE.MeshStandardMaterial({ color: '#f7ca36', roughness: 0.7 });
      const stripeMat = new THREE.MeshStandardMaterial({ color: '#2b1b0e', roughness: 0.8 });
      const wingMat = new THREE.MeshBasicMaterial({ color: '#fffdf5', transparent: true, opacity: 0.85, side: THREE.DoubleSide });
      for (let i = 0; i < 3; i++) {
        const bee = new THREE.Group();
        const angle = (i / 3) * Math.PI * 2;
        bee.position.set(Math.cos(angle) * 0.46, (i % 2) * 0.16, Math.sin(angle) * 0.46);
        const body = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 6), beeBodyMat);
        body.scale.set(1.2, 0.85, 0.85);
        const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.03, 8), stripeMat);
        stripe.rotation.z = Math.PI / 2;
        const wingL = new THREE.Mesh(new THREE.CircleGeometry(0.055, 6), wingMat);
        wingL.position.set(0, 0.065, 0.03);
        wingL.rotation.x = 0.5;
        const wingR = new THREE.Mesh(new THREE.CircleGeometry(0.055, 6), wingMat);
        wingR.position.set(0, 0.065, -0.03);
        wingR.rotation.x = -0.5;
        bee.add(body, stripe, wingL, wingR);
        bees.add(bee);
      }
      group.add(bees);
    } else if (cover.kind === 'sprinkler') {
      height = 0.78;
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.3, 0.36, 12),
        new THREE.MeshStandardMaterial({ color: '#6b9468', roughness: 0.75, metalness: 0.18 })
      );
      base.position.y = 0.18;
      markPickable(base);
      addInkEdges(base, 0x324730, 0.55);
      group.add(base);

      const brassMat = new THREE.MeshStandardMaterial({ color: '#d8ab4c', roughness: 0.42, metalness: 0.55 });
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 0.32, 10), brassMat);
      stem.position.y = 0.48;
      markPickable(stem);
      group.add(stem);

      const armGroup = new THREE.Group();
      armGroup.position.y = 0.64;
      const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.58, 8), brassMat);
      crossbar.rotation.z = Math.PI / 2;
      armGroup.add(crossbar);

      // Glistening water mist beads at nozzle tips
      const dropMat = new THREE.MeshBasicMaterial({ color: '#9ee8ff', transparent: true, opacity: 0.75 });
      for (const side of [-1, 1]) {
        const drop = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 6), dropMat);
        drop.position.set(side * 0.35, 0.05, 0);
        armGroup.add(drop);
      }
      spinner = armGroup;
      group.add(armGroup);
    } else if (cover.kind === 'pumpkin') {
      // Giant Carved Storybook Rolling Pumpkin Boulder with painted ribbed skin & curly vine!
      height = 0.84;
      const orangeMat = new THREE.MeshStandardMaterial({
        map: this.textures.pumpkinSkinMap,
        roughness: 0.58,
        bumpMap: this.textures.paperBump,
        bumpScale: 0.02,
      });
      const ribMat = new THREE.MeshStandardMaterial({
        map: this.textures.pumpkinSkinMap,
        color: '#f2c8a2',
        roughness: 0.64,
      });
      // Ribbed pumpkin segments
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), i % 2 === 0 ? orangeMat : ribMat);
        lobe.scale.set(0.88, 0.94, 0.72);
        lobe.position.set(Math.cos(ang) * 0.14, 0.36, Math.sin(ang) * 0.14);
        lobe.rotation.y = -ang;
        markPickable(lobe);
        group.add(lobe);
      }
      // Curly green pumpkin stem & vine tendril on top
      const vineMat = new THREE.MeshStandardMaterial({ color: '#4c8a29', roughness: 0.82 });
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 0.24, 7), vineMat);
      stem.position.set(0.02, 0.72, 0);
      stem.rotation.z = -0.22;
      markPickable(stem);
      const curl = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.025, 6, 12, Math.PI * 1.5), vineMat);
      curl.position.set(0.16, 0.68, 0.04);
      curl.rotation.x = Math.PI / 2.6;
      group.add(stem, curl);

      // Playful painted jack-o-lantern eyes on front so it reads instantly as a Rolling Pumpkin!
      const eyeMat = new THREE.MeshBasicMaterial({ color: '#ffe66d' });
      for (const sx of [-0.14, 0.14]) {
        const eye = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.1, 3), eyeMat);
        eye.position.set(sx, 0.42, 0.42);
        group.add(eye);
      }
    } else {
      // Thorns bramble half-cover
      height = 0.68;
      const vineMat = new THREE.MeshStandardMaterial({ color: '#3b6628', roughness: 0.9 });
      const spikeMat = new THREE.MeshStandardMaterial({ color: '#7a2c3b', roughness: 0.82 });
      const archGeo = new THREE.TorusGeometry(0.32, 0.075, 7, 12, Math.PI);
      for (let i = 0; i < 3; i++) {
        const arch = new THREE.Mesh(archGeo, vineMat);
        arch.position.set((i - 1) * 0.1, 0.05, (i % 2 === 0 ? -0.1 : 0.12));
        arch.rotation.y = i * 0.95;
        markPickable(arch);
        group.add(arch);
      }
      const thornGeo = new THREE.ConeGeometry(0.055, 0.2, 4);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const spike = new THREE.Mesh(thornGeo, spikeMat);
        spike.position.set(Math.cos(a) * 0.26, 0.34 + (i % 2) * 0.12, Math.sin(a) * 0.26);
        spike.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
        group.add(spike);
      }
    }

    return {
      key: posKey(pos),
      pos,
      kind: cover.kind,
      group,
      hp: cover.hp,
      maxHp: cover.maxHp,
      height,
      isObjectiveCage: Boolean(cover.isObjectiveCage),
      isObjectiveCrate: Boolean(cover.isObjectiveCrate),
      bees,
      spinner,
      crateMesh,
      dispose: () => disposeObjectTree(group),
    };
  }

  public getCoverVisual(pos: GridPos): CoverPropVisual | undefined {
    return this.coverMap.get(posKey(pos));
  }

  public getAllCoverVisuals(): CoverPropVisual[] {
    return Array.from(this.coverMap.values());
  }

  public update(time: number, dt: number): void {
    // Paper Mario Pop-Up Storybook Entrance Unfold (~680ms wall-clock, non-blocking)
    const t = this.getPopUpProgress();
    if (t < 1) {
      const ease = 1 - Math.pow(1 - t, 3);
      const spring = ease + Math.sin(t * Math.PI) * 0.08 * (1 - t);
      this.boardGroup.position.y = (1 - ease) * -0.28;
      this.sceneryGroup.scale.set(1, Math.max(0.06, spring), 1);
      this.coverGroup.scale.set(1, Math.max(0.06, spring), 1);
    } else if (this.boardGroup.position.y !== 0 || this.sceneryGroup.scale.y !== 1) {
      this.boardGroup.position.y = 0;
      this.sceneryGroup.scale.set(1, 1, 1);
      this.coverGroup.scale.set(1, 1, 1);
    }

    for (const part of this.animatedParts) {
      part.update(time, dt);
    }
    for (const cv of this.coverMap.values()) {
      if (cv.bees) {
        cv.bees.rotation.y = time * 2.1;
        cv.bees.position.y = 0.72 + Math.sin(time * 4.5) * 0.05;
      }
      if (cv.spinner) {
        cv.spinner.rotation.y = time * 2.6;
        if (cv.isObjectiveCrate) {
          cv.spinner.position.y = cv.height + 0.34 + Math.sin(time * 4.2 + cv.pos.x) * 0.07;
        }
      }
      if (cv.isObjectiveCage) {
        // Gentle anxious rescue wiggle!
        const pulse = Math.max(0, Math.sin(time * 3.1) - 0.55) * 2.2;
        cv.group.rotation.z = Math.sin(time * 18) * 0.045 * pulse;
      }
    }
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      disposeObjectTree(child);
    }
  }

  public dispose(): void {
    for (const key of Array.from(this.coverMap.keys())) {
      this.removeCoverVisual(key);
    }
    this.clearGroup(this.boardGroup);
    this.clearGroup(this.sceneryGroup);
    this.clearGroup(this.root);
    this.tilePickMeshes.length = 0;
    this.coverPickMeshes.length = 0;
  }
}
