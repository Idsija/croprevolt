import * as THREE from 'three';
import { attachStudioSoftboxEnvironment } from './glbModels';
import {
  CraftTextureLibrary,
  createPaperStandeeRig,
  type PaperStandeeRig,
} from './textures';

/**
 * Live Animated 3D Paper Mario Title Diorama!
 * Renders a gently orbiting miniature corrugated-cardboard garden island with
 * a raised cliff, timber ramp, bubbling creek + wooden bridge, barn, swaying trees,
 * floating clouds on craft wires, and Paper Mario standees facing off across the bridge.
 */
export class TitleBackdropRenderer {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: CraftTextureLibrary;
  private root = new THREE.Group();
  private disposeEnv: () => void = () => {};

  private standees: Array<{ rig: PaperStandeeRig; team: 'player' | 'enemy'; phase: number; baseY: number }> = [];
  private trees: Array<{ obj: THREE.Object3D; phase: number }> = [];
  private clouds: Array<{ obj: THREE.Object3D; baseX: number; phase: number }> = [];
  private waterMeshes: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }> = [];

  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private resizeObserver: ResizeObserver;
  private destroyed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.03;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#95cbc6');
    this.scene.fog = new THREE.FogExp2('#95cbc6', 0.0045);
    this.disposeEnv = attachStudioSoftboxEnvironment(this.renderer, this.scene, 0.34);

    this.camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.2, 90);
    this.textures = new CraftTextureLibrary();

    this.scene.add(this.root);
    this.setupLights();
    this.buildDiorama();
    this.resize();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement ?? canvas);

    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight(0xfafefe, 0xe0d0b8, 1.12);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff7e4, 1.58);
    sun.position.set(8, 14, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 46;
    const d = 14;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.022;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0xd4f0ff, 0.45);
    rim.position.set(-9, 6, -7);
    this.scene.add(rim);
  }

  private addInkEdges(mesh: THREE.Mesh, opacity = 0.26): void {
    const edges = new THREE.EdgesGeometry(mesh.geometry, 24);
    const lines = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: 0x6b4726, transparent: true, opacity })
    );
    mesh.add(lines);
  }

  private buildDiorama(): void {
    // 1. Sunlit Pale Scandinavian Birch Craft Tabletop + Pastel Mint-Teal Studio Backdrop Wall!
    const deskGeo = new THREE.PlaneGeometry(66, 66);
    deskGeo.rotateX(-Math.PI / 2);
    const desk = new THREE.Mesh(
      deskGeo,
      new THREE.MeshStandardMaterial({
        map: this.textures.woodDeskMap,
        color: '#ffffff',
        roughness: 0.82,
      })
    );
    desk.position.y = -0.86;
    desk.receiveShadow = true;
    this.root.add(desk);

    const wallZ = -7.6;
    const studioWall = new THREE.Mesh(
      new THREE.PlaneGeometry(66, 20),
      new THREE.MeshStandardMaterial({
        color: '#95cbc6',
        roughness: 0.94,
        bumpMap: this.textures.paperBump,
        bumpScale: 0.008,
      })
    );
    studioWall.position.set(0, 7.6, wallZ);
    studioWall.receiveShadow = true;
    this.root.add(studioWall);

    const seamStrip = new THREE.Mesh(
      new THREE.BoxGeometry(66, 0.06, 0.08),
      new THREE.MeshStandardMaterial({ color: '#c4ab86', roughness: 0.9 })
    );
    seamStrip.position.set(0, -0.84, wallZ + 0.02);
    this.root.add(seamStrip);

    // 2. 7-Ply Multi-Layer Stacked Cardboard & Construction-Paper Island Slab (9x5 showcase stage)
    const stackedSlabMat = new THREE.MeshStandardMaterial({
      map: this.textures.getStackedSlabTexture('spring'),
      bumpMap: this.textures.corrugatedBump,
      bumpScale: 0.045,
      roughness: 0.88,
    });
    const slabTop = new THREE.MeshStandardMaterial({
      color: '#c69e6e',
      roughness: 0.9,
    });
    const slabBot = new THREE.MeshStandardMaterial({ color: '#9c7144', roughness: 0.94 });

    // Lower plinth base flush beneath outer tiles & supporting carved water channel (-0.80..-0.32)
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(10.66, 0.48, 5.94),
      [stackedSlabMat, stackedSlabMat, slabTop, slabBot, stackedSlabMat, stackedSlabMat]
    );
    slab.position.set(0, -0.56, 0);
    slab.castShadow = true;
    slab.receiveShadow = true;
    this.addInkEdges(slab, 0.24);
    this.root.add(slab);

    const footPad = new THREE.Mesh(
      new THREE.BoxGeometry(10.92, 0.06, 6.2),
      new THREE.MeshStandardMaterial({
        map: this.textures.corrugatedMap,
        color: '#c9a170',
        roughness: 0.9,
      })
    );
    footPad.position.set(0, -0.83, 0);
    footPad.receiveShadow = true;
    this.root.add(footPad);

    // 3. Flat-Faceted Mid-Century Cardstock Grid Tiles (carved glossy turquoise river + arched corrugated bridge + tall folded-carton cliff!)
    const tileS = 1.18;
    const cliffMat = new THREE.MeshStandardMaterial({
      map: this.textures.getCliffSideTexture('spring'),
      bumpMap: this.textures.paperBump,
      bumpScale: 0.022,
      roughness: 0.88,
    });
    const hillCapMat = new THREE.MeshStandardMaterial({
      color: '#84ad6c',
      roughness: 0.88,
    });
    const riverBankMat = new THREE.MeshStandardMaterial({
      map: this.textures.getStackedSlabTexture('spring'),
      roughness: 0.9,
    });

    for (let gy = -2; gy <= 2; gy++) {
      for (let gx = -4; gx <= 4; gx++) {
        const wx = gx * tileS;
        const wz = gy * tileS;
        const checker = (gx + gy) % 2 === 0;
        const isRiver = gx === 0;
        const isBridge = gx === 0 && gy === 0;
        const isHill = gx >= 2 && gy <= 0;

        if (isRiver && !isBridge) {
          const waterMat = new THREE.MeshStandardMaterial({
            map: this.textures.getTerrainTexture('spring', 'water', checker),
            roughness: 0.06,
            metalness: 0.14,
            envMapIntensity: 1.45,
            transparent: true,
            opacity: 0.95,
          });
          const wGeo = new THREE.PlaneGeometry(tileS - 0.014, tileS - 0.014);
          wGeo.rotateX(-Math.PI / 2);
          const wMesh = new THREE.Mesh(wGeo, waterMat);
          wMesh.position.set(wx, -0.28, wz);
          wMesh.receiveShadow = true;
          this.root.add(wMesh);
          this.waterMeshes.push({ mesh: wMesh, baseY: -0.28, phase: gx + gy * 1.1 });
          continue;
        }

        if (isBridge) {
          const wGeo = new THREE.PlaneGeometry(tileS - 0.014, tileS - 0.014);
          wGeo.rotateX(-Math.PI / 2);
          const wMesh = new THREE.Mesh(
            wGeo,
            new THREE.MeshStandardMaterial({
              map: this.textures.getTerrainTexture('spring', 'water', true),
              roughness: 0.06,
              metalness: 0.14,
              envMapIntensity: 1.45,
              transparent: true,
              opacity: 0.95,
            })
          );
          wMesh.position.set(wx, -0.28, wz);
          this.root.add(wMesh);

          // Curved Arched Extruded Corrugated-Cardboard Strip Bridge spanning the carved turquoise canal!
          const bGroup = new THREE.Group();
          bGroup.position.set(wx, 0, wz);
          const span = tileS * 1.18;
          const deckW = tileS * 0.84;
          const archH = 0.22;
          const deckThick = 0.085;
          const archShape = new THREE.Shape();
          archShape.moveTo(-span / 2, -0.02);
          archShape.quadraticCurveTo(0, archH + deckThick, span / 2, -0.02);
          archShape.lineTo(span / 2, -0.02 - deckThick);
          archShape.quadraticCurveTo(0, archH, -span / 2, -0.02 - deckThick);
          archShape.closePath();

          const archGeo = new THREE.ExtrudeGeometry(archShape, {
            depth: deckW,
            bevelEnabled: false,
            curveSegments: 16,
          });
          archGeo.translate(0, 0, -deckW / 2);
          const kraftBridgeMat = new THREE.MeshStandardMaterial({
            map: this.textures.getTerrainTexture('spring', 'bridge', true),
            bumpMap: this.textures.corrugatedBump,
            bumpScale: 0.03,
            roughness: 0.86,
          });
          const archMesh = new THREE.Mesh(archGeo, kraftBridgeMat);
          archMesh.castShadow = true;
          archMesh.receiveShadow = true;
          this.addInkEdges(archMesh, 0.34);
          bGroup.add(archMesh);

          const ribMat = new THREE.MeshStandardMaterial({ color: '#c49860', roughness: 0.9 });
          for (let i = -3; i <= 3; i++) {
            const t = i / 3.4;
            const rx = t * (span * 0.44);
            const ry = (1 - t * t) * (archH * 0.72) + 0.035;
            const rib = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.024, deckW * 0.94), ribMat);
            rib.position.set(rx, ry, 0);
            rib.rotation.z = -t * 0.28;
            rib.castShadow = true;
            bGroup.add(rib);
          }
          this.root.add(bGroup);
          continue;
        }

        const terrain = gy === 0 && !isHill ? 'soil' : 'grass';
        const elev = isHill ? 0.62 : 0;
        const bottomY = -0.34;
        const boxH = elev - bottomY;
        const topMat = new THREE.MeshStandardMaterial({
          map: this.textures.getTerrainTexture('spring', terrain, checker),
          roughness: 0.86,
          bumpMap: this.textures.paperBump,
          bumpScale: 0.014,
        });
        const sideWallMat = isHill ? cliffMat : riverBankMat;
        const tile = new THREE.Mesh(
          new THREE.BoxGeometry(tileS - 0.016, boxH, tileS - 0.016),
          [sideWallMat, sideWallMat, topMat, riverBankMat, sideWallMat, sideWallMat]
        );
        tile.position.set(wx, bottomY + boxH / 2, wz);
        tile.receiveShadow = true;
        tile.castShadow = isHill;
        if (isHill) {
          this.addInkEdges(tile, 0.32);
          // Overhanging scissor-cut cardstock rim cap on folded-kraft cliffs!
          const rim = new THREE.Mesh(new THREE.BoxGeometry(tileS + 0.04, 0.04, tileS + 0.04), hillCapMat);
          rim.position.set(wx, elev - 0.015, wz);
          rim.receiveShadow = true;
          rim.castShadow = true;
          this.root.add(rim);
        }
        this.root.add(tile);
      }
    }

    // 4. Tactile Miniature Corrugated Cover Crate, Haystack, Boulder & Coral-Red Gable Barn on Folded-Kraft Plateau!
    const crateMat = new THREE.MeshStandardMaterial({ map: this.textures.crateMap, roughness: 0.84 });
    const crate1 = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.64, 0.78), crateMat);
    crate1.position.set(-1.18, 0.32, 1.18);
    crate1.castShadow = true;
    crate1.receiveShadow = true;
    this.addInkEdges(crate1, 0.28);
    this.root.add(crate1);

    const hayMat = new THREE.MeshStandardMaterial({ map: this.textures.haystackMap, roughness: 0.9 });
    const hay = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.46, 0.94, 12), hayMat);
    hay.position.set(1.18, 0.47, -1.18);
    hay.castShadow = true;
    hay.receiveShadow = true;
    this.root.add(hay);

    // Origami Faceted Stone Cairn on the raised corrugated cliff!
    const boulderGroup = new THREE.Group();
    boulderGroup.position.set(3.55, 0.62, 0.05);
    const stoneMat = new THREE.MeshStandardMaterial({
      map: this.textures.stoneMap,
      roughness: 0.9,
      flatShading: true,
    });
    const mainRock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.46, 0), stoneMat);
    mainRock.scale.set(1.05, 0.95, 0.92);
    mainRock.position.y = 0.38;
    mainRock.castShadow = true;
    mainRock.receiveShadow = true;
    const sideRock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), stoneMat);
    sideRock.position.set(-0.34, 0.18, 0.22);
    sideRock.castShadow = true;
    const mossCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.3, 0.08, 8),
      new THREE.MeshStandardMaterial({ color: '#5fa858', roughness: 0.88 })
    );
    mossCap.position.set(0.05, 0.78, 0.02);
    mossCap.rotation.z = -0.15;
    boulderGroup.add(mainRock, sideRock, mossCap);
    this.root.add(boulderGroup);

    // Heroic Corrugated Coral-Red Gable Barn perched on a Tall Folded-Kraft Cardboard Cliff Plateau!
    const barn = new THREE.Group();
    barn.position.set(-3.4, -0.86, -4.65);
    barn.rotation.y = 0.18;

    const plateauH = 1.18;
    const plateauW = 3.9;
    const plateauD = 2.4;
    const plateauTopMat = new THREE.MeshStandardMaterial({ color: '#85ab72', roughness: 0.88 });
    const plateau = new THREE.Mesh(
      new THREE.BoxGeometry(plateauW, plateauH, plateauD),
      [cliffMat, cliffMat, plateauTopMat, cliffMat, cliffMat, cliffMat]
    );
    plateau.position.y = plateauH / 2;
    plateau.castShadow = true;
    plateau.receiveShadow = true;
    this.addInkEdges(plateau, 0.32);
    barn.add(plateau);

    const plateauCap = new THREE.Mesh(
      new THREE.BoxGeometry(plateauW + 0.1, 0.05, plateauD + 0.1),
      plateauTopMat
    );
    plateauCap.position.y = plateauH + 0.01;
    plateauCap.castShadow = true;
    plateauCap.receiveShadow = true;
    barn.add(plateauCap);

    const house = new THREE.Group();
    house.position.set(0, plateauH + 0.03, -0.05);
    const wallMat = new THREE.MeshStandardMaterial({
      map: this.textures.barnWallMap,
      color: '#f26a4b',
      roughness: 0.86,
      bumpMap: this.textures.corrugatedBump,
      bumpScale: 0.032,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      map: this.textures.barnRoofMap,
      color: '#e5b84b',
      roughness: 0.88,
      bumpMap: this.textures.corrugatedBump,
      bumpScale: 0.025,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#f4b378', roughness: 0.86 });

    const barnW = 2.15;
    const barnWallH = 1.25;
    const barnPeakH = 2.08;
    const barnD = 1.6;
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-barnW / 2, 0);
    gableShape.lineTo(barnW / 2, 0);
    gableShape.lineTo(barnW / 2, barnWallH);
    gableShape.lineTo(0, barnPeakH);
    gableShape.lineTo(-barnW / 2, barnWallH);
    gableShape.closePath();

    const bodyGeo = new THREE.ExtrudeGeometry(gableShape, { depth: barnD, bevelEnabled: false });
    bodyGeo.translate(0, 0, -barnD / 2);
    const barnBody = new THREE.Mesh(bodyGeo, wallMat);
    barnBody.castShadow = true;
    barnBody.receiveShadow = true;
    this.addInkEdges(barnBody, 0.28);
    house.add(barnBody);

    const slopeLen = Math.hypot(barnW / 2 + 0.16, barnPeakH - barnWallH + 0.08);
    const slopeAng = Math.atan2(barnPeakH - barnWallH, barnW / 2);
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.075, barnD + 0.22), roofMat);
      panel.position.set(side * (barnW * 0.27), (barnPeakH + barnWallH) * 0.5 + 0.03, 0);
      panel.rotation.z = -side * slopeAng;
      panel.castShadow = true;
      panel.receiveShadow = true;
      this.addInkEdges(panel, 0.28);
      house.add(panel);
    }

    const door = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.78, 0.06), trimMat);
    door.position.set(0, 0.4, barnD / 2 + 0.02);
    this.addInkEdges(door, 0.32);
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
    house.add(door, loftFrame, loftInner);
    barn.add(house);
    this.root.add(barn);

    // Cut-paper tulips & daisies blooming beside the Barn plateau and river edges!
    const stemMat = new THREE.MeshStandardMaterial({ color: '#4d8a42', roughness: 0.86 });
    const flowerPalette = ['#f26a4b', '#f2c84b', '#fbf5e4', '#ee7290', '#64b8d8'];
    const flowerSpots: Array<[number, number, number]> = [
      [-4.6, plateauH - 0.82, -4.05],
      [-2.1, plateauH - 0.82, -4.1],
      [-5.1, 0.0, 2.35],
      [4.9, 0.0, 2.25],
    ];
    flowerSpots.forEach(([fx, fy, fz], ci) => {
      for (let i = 0; i < 4; i++) {
        const fg = new THREE.Group();
        const ox = Math.cos(i * 1.6 + ci) * 0.28;
        const oz = Math.sin(i * 1.6 + ci) * 0.22;
        const h = 0.24 + (i % 3) * 0.07;
        fg.position.set(fx + ox, fy, fz + oz);
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, h, 5), stemMat);
        stem.position.y = h / 2;
        const petal = new THREE.Mesh(
          new THREE.CylinderGeometry(0.085, 0.085, 0.024, 7),
          new THREE.MeshStandardMaterial({
            color: flowerPalette[(ci + i) % flowerPalette.length],
            roughness: 0.86,
          })
        );
        petal.rotation.x = Math.PI / 2;
        petal.position.y = h + 0.03;
        petal.castShadow = true;
        fg.add(stem, petal);
        this.root.add(fg);
      }
    });

    // 5. Swaying Mid-Century Scissor-Cut Paper Trees on Turned Birch Dowels!
    const treePositions = [
      [-5.9, -1.2, 1.12],
      [-5.3, 2.5, 0.94],
      [5.8, -2.1, 1.15],
      [5.9, 2.0, 0.98],
      [1.8, -4.1, 1.08],
    ];
    const barkMat = new THREE.MeshStandardMaterial({
      map: this.textures.treeBarkMap,
      roughness: 0.78,
    });
    const greenFoliageMat = new THREE.MeshStandardMaterial({
      map: this.textures.getTreeFoliageTexture('spring_green'),
      roughness: 0.86,
      bumpMap: this.textures.paperBump,
      bumpScale: 0.012,
    });
    const blossomFoliageMat = new THREE.MeshStandardMaterial({
      map: this.textures.getTreeFoliageTexture('spring_blossom'),
      roughness: 0.86,
      bumpMap: this.textures.paperBump,
      bumpScale: 0.012,
    });

    const leafShape = new THREE.Shape();
    leafShape.moveTo(-0.34, 0.05);
    leafShape.bezierCurveTo(-0.88, 0.12, -0.92, 0.72, -0.46, 0.94);
    leafShape.bezierCurveTo(-0.42, 1.38, 0.42, 1.38, 0.46, 0.94);
    leafShape.bezierCurveTo(0.92, 0.72, 0.88, 0.12, 0.34, 0.05);
    leafShape.quadraticCurveTo(0, -0.05, -0.34, 0.05);
    const bladeGeo = new THREE.ExtrudeGeometry(leafShape, { depth: 0.075, bevelEnabled: false });
    bladeGeo.translate(0, 0, -0.0375);
    const pAttr = bladeGeo.attributes.position;
    const uAttr = bladeGeo.attributes.uv;
    for (let k = 0; k < pAttr.count; k++) {
      uAttr.setXY(k, (pAttr.getX(k) + 0.95) / 1.9, 1 - Math.max(0, Math.min(1, pAttr.getY(k) / 1.4)));
    }
    uAttr.needsUpdate = true;

    for (let i = 0; i < treePositions.length; i++) {
      const [tx, tz, sc] = treePositions[i];
      const tree = new THREE.Group();
      tree.position.set(tx, -0.86, tz);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.125, 1.35, 12), barkMat);
      trunk.position.y = 0.68;
      trunk.castShadow = true;
      tree.add(trunk);

      const fMat = i % 2 === 1 ? blossomFoliageMat : greenFoliageMat;
      if (i % 2 === 1) {
        for (let f = 0; f < 3; f++) {
          const blade = new THREE.Mesh(bladeGeo, fMat);
          blade.position.y = 1.05;
          blade.rotation.y = (f * Math.PI) / 3 + i * 0.4;
          blade.castShadow = true;
          blade.receiveShadow = true;
          tree.add(blade);
        }
      } else {
        for (const [ty, tr, th] of [
          [1.36, 0.78, 0.62],
          [1.82, 0.62, 0.54],
          [2.22, 0.42, 0.46],
        ]) {
          const cone = new THREE.Mesh(new THREE.ConeGeometry(tr, th, 8), fMat);
          cone.position.y = ty;
          cone.castShadow = true;
          tree.add(cone);
        }
      }
      tree.scale.setScalar(sc);
      this.root.add(tree);
      this.trees.push({ obj: tree, phase: i * 1.3 });
    }

    // 6. Flat-Bottomed Double-Layered Scissor-Cut Cream Paper Clouds floating in front of the Studio Wall!
    const cloudBackMat = new THREE.MeshStandardMaterial({
      map: this.textures.cloudMap,
      color: '#fbf5e4',
      roughness: 0.9,
      bumpMap: this.textures.paperBump,
      bumpScale: 0.008,
    });
    const cloudFrontMat = new THREE.MeshStandardMaterial({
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
    const cloudBackGeo = new THREE.ExtrudeGeometry(buildCloudShape(1.0, 1.0), {
      depth: 0.045,
      bevelEnabled: false,
      curveSegments: 14,
    });
    const cloudFrontGeo = new THREE.ExtrudeGeometry(buildCloudShape(0.74, 0.72), {
      depth: 0.038,
      bevelEnabled: false,
      curveSegments: 12,
    });

    const cloudConfigs = [
      [-5.1, 3.15, wallZ + 0.38, 1.48],
      [-2.3, 2.45, wallZ + 0.54, 0.96],
      [4.9, 3.05, wallZ + 0.4, 1.42],
      [2.4, 2.52, wallZ + 0.56, 0.92],
    ];
    for (let i = 0; i < cloudConfigs.length; i++) {
      const [cx, cy, cz, sc] = cloudConfigs[i];
      const g = new THREE.Group();
      const bMesh = new THREE.Mesh(cloudBackGeo, cloudBackMat);
      bMesh.castShadow = true;
      bMesh.receiveShadow = true;
      const fMesh = new THREE.Mesh(cloudFrontGeo, cloudFrontMat);
      fMesh.position.set(0.06, -0.02, 0.068);
      fMesh.castShadow = true;
      fMesh.receiveShadow = true;
      g.add(bMesh, fMesh);
      g.position.set(cx, cy, cz);
      g.scale.setScalar(sc);
      this.root.add(g);
      this.clouds.push({ obj: g, baseX: cx, phase: i * 1.9 });
    }

    // 7. Goofy 4-Layer Shadowbox Cut-Paper Starter Heroes (with Papercraft Weapons!) vs Corrugated Machine Foes!
    const roster: Array<{
      kind: string;
      team: 'player' | 'enemy';
      x: number;
      y: number;
      z: number;
      boss?: boolean;
      weapon?: 'blaster' | 'bow' | 'duster' | 'hammer' | 'sniper' | 'mortar';
    }> = [
      { kind: 'cow', team: 'player', x: -3.45, y: 0, z: 1.52, weapon: 'hammer' },
      { kind: 'pea', team: 'player', x: -2.85, y: 0, z: 0.25, weapon: 'bow' },
      { kind: 'lemon', team: 'player', x: -3.65, y: 0, z: -0.95, weapon: 'mortar' },
      { kind: 'rooster', team: 'player', x: -4.35, y: 0, z: 0.35, weapon: 'duster' },
      { kind: 'barrow', team: 'enemy', x: 2.36, y: 0.62, z: -0.02 },
      { kind: 'digger', team: 'enemy', x: 1.38, y: 0, z: 1.18 },
      { kind: 'scarecrow', team: 'enemy', x: 3.55, y: 0.62, z: -1.1, boss: true },
    ];

    roster.forEach((item, idx) => {
      const rig = createPaperStandeeRig(item.kind, item.team, Boolean(item.boss), this.textures);
      if (item.weapon && rig.equippedWeapon) {
        rig.equippedWeapon.setWeapon(item.weapon, 1, undefined, false);
      }
      rig.root.position.set(item.x, item.y, item.z);
      this.root.add(rig.root);
      this.standees.push({ rig, team: item.team, phase: idx * 0.95, baseY: item.y });
    });
  }

  private resize(): void {
    const parent = this.canvas.parentElement ?? this.canvas;
    const w = Math.max(260, Math.floor(parent.clientWidth || window.innerWidth));
    const h = Math.max(200, Math.floor(parent.clientHeight || window.innerHeight));
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private loop = (now: number): void => {
    if (this.destroyed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    // Gentle scenic tabletop diorama sway showcasing vertical cliffs, arched bridge & layered paper cast!
    const yaw = Math.sin(this.elapsed * 0.22) * 0.34;
    const dist = this.camera.aspect < 0.85 ? 16.0 : 12.2;
    const camY = 5.45 + Math.sin(this.elapsed * 0.35) * 0.32;
    this.camera.position.set(Math.sin(yaw) * dist, camY, Math.cos(yaw) * dist);
    this.camera.lookAt(0, 0.45, -0.35);

    // 4-Layer Shadowbox Cut-Paper Standees with subtle 3/4 parallax + 12 FPS stop-motion pop-out wiggle!
    const stopT = Math.floor(this.elapsed * 14) / 14;
    for (const s of this.standees) {
      if (s.rig.is3dModel) {
        s.rig.root.rotation.y = 0;
        s.rig.flipGroup.rotation.y = s.team === 'player' ? 0.48 : -0.48;
        const bounce = Math.abs(Math.sin(stopT * 2.8 + s.phase)) * 0.065;
        const sq = 1 + Math.sin(stopT * 5.6 + s.phase) * 0.028;
        s.rig.tiltGroup.position.y = bounce;
        s.rig.tiltGroup.rotation.z = Math.sin(stopT * 1.4 + s.phase) * 0.032;
        s.rig.tiltGroup.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
        s.rig.update3d(dt);
      } else {
        s.rig.root.rotation.y = yaw + (s.team === 'player' ? 0.22 : -0.22);
        const bounce = Math.abs(Math.sin(this.elapsed * 2.8 + s.phase)) * 0.065;
        s.rig.tiltGroup.position.y = bounce;
        s.rig.tiltGroup.rotation.z = Math.sin(this.elapsed * 1.4 + s.phase) * 0.032;
        s.rig.updatePopupMotion(this.elapsed, s.phase, false);
      }
    }

    for (const t of this.trees) {
      t.obj.rotation.z = Math.sin(this.elapsed * 1.5 + t.phase) * 0.035;
    }

    for (const c of this.clouds) {
      c.obj.position.x = c.baseX + Math.sin(this.elapsed * 0.35 + c.phase) * 0.42;
    }

    for (const w of this.waterMeshes) {
      w.mesh.position.y = w.baseY + Math.sin(this.elapsed * 2.4 + w.phase) * 0.015;
    }

    this.renderer.render(this.scene, this.camera);
  };

  public destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    for (const s of this.standees) s.rig.dispose();
    this.root.traverse((child) => {
      const m = child as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) {
        if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
        else m.material.dispose();
      }
    });
    this.disposeEnv();
    this.textures.dispose();
    this.renderer.dispose();
  }
}
