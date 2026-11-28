// Standalone look-dev prototype: papercraft board + clay figurines + "photographed miniature" post.
// Not wired into the game. Open /prototype/diorama.html with `npm run dev`.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { HorizontalTiltShiftShader } from 'three/examples/jsm/shaders/HorizontalTiltShiftShader.js';
import { VerticalTiltShiftShader } from 'three/examples/jsm/shaders/VerticalTiltShiftShader.js';

// ---------- Season palettes (swappable sets) ----------
interface Palette {
  sky: string;
  sun: string;
  grass: [string, string, string]; // top layer per height 1..3
  soil: [string, string];
  path: string;
  waterBed: string;
  water: string;
  leaves: string[];
  roof: string;
  desk: string;
}

const PALETTES: Record<string, Palette> = {
  spring: {
    sky: '#cbe8ef', sun: '#fff3dc', grass: ['#9ad35f', '#86c450', '#72b243'], soil: ['#b5875a', '#9a6d45'],
    path: '#ecd9a6', waterBed: '#3f8fa6', water: '#7fd6e3', leaves: ['#a6dc6a', '#f7b9cc', '#8fcd58'], roof: '#c9483a', desk: '#c9a27a',
  },
  summer: {
    sky: '#a9d9ef', sun: '#fff0cf', grass: ['#73c143', '#5fae36', '#4d982c'], soil: ['#a97b4c', '#8d613a'],
    path: '#e8cf92', waterBed: '#2c7e98', water: '#5cc8de', leaves: ['#4f9f35', '#69bd45', '#3f8a2b'], roof: '#c2402f', desk: '#c39a6e',
  },
  autumn: {
    sky: '#f1d7b0', sun: '#ffd6a0', grass: ['#cdb65d', '#b89d48', '#a2863a'], soil: ['#9f6d42', '#835733'],
    path: '#e3c48c', waterBed: '#2f6f7e', water: '#58b3c2', leaves: ['#e8762c', '#dca52c', '#c4452e'], roof: '#a8372b', desk: '#b98d62',
  },
  winter: {
    sky: '#d3e0ea', sun: '#e9f0ff', grass: ['#f5f7fa', '#e6ebf0', '#d5dde5'], soil: ['#a8907a', '#8c7562'],
    path: '#dcd3c4', waterBed: '#6d9fb4', water: '#b4e1ef', leaves: ['#ffffff', '#5d8d68', '#eef3f6'], roof: '#f4f6f8', desk: '#b9946d',
  },
};

// a/b/c = grass at height 1/2/3, p = path, w = water, B = water with a cardboard bridge
const MAP = [
  'aabbcaawab',
  'abbccbawbb',
  'aapaabawba',
  'aapaaaawaa',
  'pppppppBpp',
  'aaaapaawaa',
  'abaapaawac',
  'bbaapaawbc',
];
const COLS = MAP[0].length;
const ROWS = MAP.length;
const LAYER = 0.14;
const tileX = (c: number) => c - (COLS - 1) / 2;
const tileZ = (r: number) => r - (ROWS - 1) / 2;
const tileLayers = (ch: string) => (ch === 'b' ? 2 : ch === 'c' ? 3 : 1);
const tileTop = (c: number, r: number) => tileLayers(MAP[r][c]) * LAYER;

// ---------- Procedural textures ----------
function canvasTex(size: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const paperTex = canvasTex(512, 512, (g) => {
  g.fillStyle = '#f4f1ea';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    const x = rand() * 512, y = rand() * 512, a = rand() * Math.PI, l = 2 + rand() * 7;
    g.strokeStyle = rand() < 0.5 ? `rgba(90,70,40,${0.04 + rand() * 0.05})` : `rgba(255,255,255,${0.15 + rand() * 0.2})`;
    g.lineWidth = 0.6 + rand();
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + rand() * 2, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
});

const corrugatedTex = canvasTex(256, 64, (g) => {
  g.fillStyle = '#c99c62';
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#b48650';
  g.fillRect(0, 0, 256, 7);
  g.fillRect(0, 57, 256, 7);
  // flute cells between the liners
  for (let x = 0; x < 256; x += 16) {
    const grd = g.createLinearGradient(x, 0, x + 16, 0);
    grd.addColorStop(0, '#7a5530');
    grd.addColorStop(0.5, '#d9b07a');
    grd.addColorStop(1, '#7a5530');
    g.fillStyle = grd;
    g.fillRect(x, 9, 16, 46);
  }
  g.strokeStyle = '#e8c690';
  g.lineWidth = 3;
  g.beginPath();
  for (let x = 0; x <= 256; x++) g.lineTo(x, 32 + Math.sin((x / 16) * Math.PI * 2) * 21);
  g.stroke();
});
corrugatedTex.repeat.set(10, 1);

const woodTex = canvasTex(256, 256, (g) => {
  g.fillStyle = '#b98a55';
  g.fillRect(0, 0, 256, 256);
  for (let r = 4; r < 190; r += 4 + rand() * 6) {
    g.strokeStyle = `rgba(110,70,35,${0.15 + rand() * 0.25})`;
    g.lineWidth = 1 + rand() * 1.5;
    g.beginPath();
    for (let a = 0; a <= Math.PI * 2 + 0.1; a += 0.1) {
      const rr = r + Math.sin(a * 3 + r) * 1.5;
      g.lineTo(128 + Math.cos(a) * rr, 128 + Math.sin(a) * rr);
    }
    g.stroke();
  }
});

const clayBump = canvasTex(256, 256, (g) => {
  g.fillStyle = '#808080';
  g.fillRect(0, 0, 256, 256);
  // thumb smudges + fingerprint arcs
  for (let i = 0; i < 260; i++) {
    const x = rand() * 256, y = rand() * 256, r = 3 + rand() * 14;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    const v = rand() < 0.5 ? 100 : 160;
    grd.addColorStop(0, `rgba(${v},${v},${v},0.35)`);
    grd.addColorStop(1, 'rgba(128,128,128,0)');
    g.fillStyle = grd;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 25; i++) {
    const x = rand() * 256, y = rand() * 256;
    g.strokeStyle = 'rgba(100,100,100,0.25)';
    g.lineWidth = 0.7;
    for (let k = 2; k < 10; k += 1.6) {
      g.beginPath();
      g.arc(x, y, k, rand(), rand() + 2);
      g.stroke();
    }
  }
}, false);

// ---------- Materials ----------
const matCache = new Map<string, THREE.Material>();
function paper(color: string): THREE.Material {
  const key = 'p' + color;
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshPhysicalMaterial({
      color, map: paperTex, bumpMap: paperTex, bumpScale: 1.2, roughness: 0.93,
      sheen: 0.35, sheenRoughness: 0.9, sheenColor: new THREE.Color('#ffffff'),
    }));
  }
  return matCache.get(key)!;
}
const kraft = () => paper('#d6aa70');
const corrugated = new THREE.MeshPhysicalMaterial({ map: corrugatedTex, bumpMap: corrugatedTex, bumpScale: 2, roughness: 0.95 });
const wood = new THREE.MeshPhysicalMaterial({ map: woodTex, roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.4 });

const clayCache = new Map<string, THREE.Material>();
function clay(color: string, gloss = 0): THREE.Material {
  const key = color + gloss;
  if (!clayCache.has(key)) {
    const c = new THREE.Color(color);
    clayCache.set(key, new THREE.MeshPhysicalMaterial({
      color: c, roughness: 0.5 - gloss * 0.35, bumpMap: clayBump, bumpScale: 0.9,
      sheen: 0.7, sheenRoughness: 0.45, sheenColor: c.clone().lerp(new THREE.Color('#fff'), 0.55),
      clearcoat: 0.1 + gloss * 0.8, clearcoatRoughness: 0.5 - gloss * 0.4,
    }));
  }
  return clayCache.get(key)!;
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}

// ---------- Board ----------
function buildBoard(p: Palette): THREE.Group {
  const g = new THREE.Group();
  seed = 11; // same jitter every season

  // corrugated cardboard plinth: fluted cut edges on the sides, kraft liner on top
  const base = new THREE.BoxGeometry(COLS + 0.7, 0.45, ROWS + 0.7);
  g.add(mesh(base, [corrugated, corrugated, kraft(), kraft(), corrugated, corrugated], 0, -0.225, 0));

  const layerGeo = new Map<number, THREE.BufferGeometry>();
  const slab = (s: number) => {
    if (!layerGeo.has(s)) layerGeo.set(s, new RoundedBoxGeometry(s, LAYER * 0.92, s, 2, 0.02));
    return layerGeo.get(s)!;
  };

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const ch = MAP[r][c];
      const x = tileX(c), z = tileZ(r);
      if (ch === 'w' || ch === 'B') {
        g.add(mesh(new THREE.BoxGeometry(1, 0.04, 1), paper(p.waterBed), x, 0.02, z));
        continue;
      }
      const n = tileLayers(ch);
      for (let i = 0; i < n; i++) {
        const top = i === n - 1;
        const color = top ? (ch === 'p' ? p.path : p.grass[n - 1]) : p.soil[i % 2];
        const layer = mesh(slab(top ? 0.96 : 0.92), paper(color), x + (rand() - 0.5) * 0.025, i * LAYER + LAYER / 2, z + (rand() - 0.5) * 0.025);
        layer.rotation.y = (rand() - 0.5) * 0.05;
        g.add(layer);
      }
      // paper grass tufts on some grass tops
      if (ch !== 'p' && rand() < 0.35) g.add(grassTuft(p, x + (rand() - 0.5) * 0.6, n * LAYER, z + (rand() - 0.5) * 0.6));
    }
  }

  // glossy resin river poured as one slab along column 7
  const resin = new THREE.MeshPhysicalMaterial({
    color: p.water, roughness: 0.03, transmission: 0.35, thickness: 0.4, ior: 1.5,
    clearcoat: 1, clearcoatRoughness: 0.02, attenuationColor: new THREE.Color(p.waterBed), attenuationDistance: 0.6,
  });
  const river = mesh(new RoundedBoxGeometry(0.98, 0.08, ROWS, 2, 0.03), resin, tileX(7), 0.075, 0);
  river.castShadow = false;
  g.add(river);

  // cardboard bridge
  const bridge = mesh(new THREE.BoxGeometry(1.35, 0.06, 0.72), [corrugated, corrugated, kraft(), kraft(), corrugated, corrugated], tileX(7), LAYER + 0.04, tileZ(4));
  g.add(bridge);
  for (const dz of [-0.33, 0.33]) g.add(mesh(new THREE.BoxGeometry(1.35, 0.14, 0.04), kraft(), tileX(7), LAYER + 0.13, tileZ(4) + dz));

  g.add(barn(p, (tileX(0) + tileX(1)) / 2, tileTop(0, 0), tileZ(0)));
  g.add(crate(tileX(8) - 0.2, tileTop(8, 6), tileZ(6) - 0.1));
  g.add(crate(tileX(8) + 0.22, tileTop(8, 6), tileZ(6) + 0.12));
  g.add(crate(tileX(8) - 0.02, tileTop(8, 6) + 0.36, tileZ(6), 0.3));

  const trees: Array<[number, number, 'round' | 'pine']> = [[4, 0, 'round'], [4, 1, 'pine'], [9, 7, 'round'], [9, 6, 'pine'], [0, 7, 'round'], [9, 1, 'round'], [1, 1, 'pine']];
  trees.forEach(([c, r, kind], i) => g.add(tree(p, kind, i, tileX(c), tileTop(c, r), tileZ(r))));

  g.add(cloud(-3.2, 3.4, -4.6, 1.1));
  g.add(cloud(3.4, 3.9, -4.4, 0.8));
  return g;
}

function grassTuft(p: Palette, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  const blade = new THREE.ConeGeometry(0.025, 0.14, 3);
  for (let i = 0; i < 4; i++) {
    const b = mesh(blade, paper(p.grass[(i % 2) + 1]), (rand() - 0.5) * 0.08, 0.07, (rand() - 0.5) * 0.08);
    b.rotation.z = (rand() - 0.5) * 0.6;
    g.add(b);
  }
  g.position.set(x, y, z);
  return g;
}

function tree(p: Palette, kind: 'round' | 'pine', i: number, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.55, 8), kraft(), 0, 0.275, 0));
  const leaf = paper(p.leaves[i % p.leaves.length]);
  if (kind === 'pine') {
    [0.34, 0.27, 0.19].forEach((r, k) => g.add(mesh(new THREE.ConeGeometry(r, 0.32, 7), paper(p.leaves[(i + 1) % p.leaves.length]), 0, 0.45 + k * 0.2, 0)));
  } else {
    // stacked die-cut paper discs read as a layered paper canopy
    [0.32, 0.36, 0.3, 0.2].forEach((r, k) => {
      const d = mesh(new THREE.CylinderGeometry(r, r, 0.07, 18), leaf, (rand() - 0.5) * 0.04, 0.55 + k * 0.1, (rand() - 0.5) * 0.04);
      d.rotation.y = rand();
      g.add(d);
    });
  }
  g.position.set(x, y, z);
  return g;
}

function crate(x: number, y: number, z: number, s = 0.36): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new RoundedBoxGeometry(s, s, s, 2, 0.012), [corrugated, corrugated, kraft(), kraft(), kraft(), kraft()], 0, s / 2, 0));
  g.add(mesh(new THREE.BoxGeometry(s * 1.01, 0.004, s * 0.28), paper('#efe2c2'), 0, s + 0.002, 0)); // packing tape
  g.position.set(x, y, z);
  g.rotation.y = rand() - 0.5;
  return g;
}

function barn(p: Palette, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  const red = paper('#c0453a');
  g.add(mesh(new RoundedBoxGeometry(1.3, 0.72, 0.8, 2, 0.015), red, 0, 0.36, 0));
  const tri = new THREE.Shape([new THREE.Vector2(-0.75, 0), new THREE.Vector2(0.75, 0), new THREE.Vector2(0, 0.5)]);
  const roof = mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.9, bevelEnabled: false }), paper(p.roof), 0, 0.72, -0.45);
  g.add(roof);
  g.add(mesh(new THREE.BoxGeometry(0.42, 0.5, 0.02), paper('#7a2c25'), 0, 0.25, 0.41)); // door
  const trim = paper('#f6f0e2');
  for (const s of [-1, 1]) {
    const t = mesh(new THREE.BoxGeometry(0.62, 0.035, 0.01), trim, 0, 0.25, 0.425);
    t.rotation.z = s * 0.87;
    g.add(t);
  }
  g.add(mesh(new THREE.BoxGeometry(0.46, 0.035, 0.012), trim, 0, 0.5, 0.425));
  g.position.set(x, y, z);
  return g;
}

function cloud(x: number, y: number, z: number, s: number): THREE.Group {
  // die-cut paper silhouette: top edge is the max of a few circles
  const bumps = [[-0.6, 0.0, 0.32], [-0.15, 0.12, 0.42], [0.35, 0.05, 0.36], [0.72, -0.05, 0.25]];
  const pts: THREE.Vector2[] = [];
  for (let px = -0.9; px <= 0.95; px += 0.025) {
    let py = 0;
    for (const [cx, cy, r] of bumps) if (Math.abs(px - cx) < r) py = Math.max(py, cy + Math.sqrt(r * r - (px - cx) ** 2));
    pts.push(new THREE.Vector2(px, py));
  }
  const shape = new THREE.Shape([new THREE.Vector2(0.95, 0), new THREE.Vector2(-0.9, 0), ...pts]);
  const g = new THREE.Group();
  g.add(mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 1 }), paper('#fbfbf8')));
  const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, y, 4), new THREE.MeshStandardMaterial({ color: '#777', metalness: 0.8, roughness: 0.3 }));
  wire.position.set(0, -y / (2 * s), 0.03);
  wire.scale.setScalar(1 / s);
  g.add(wire);
  g.scale.setScalar(s);
  g.position.set(x, y, z);
  g.rotation.y = 0.5;
  return g;
}

// ---------- Clay figurines ----------
function woodBase(): THREE.Mesh {
  const prof = [[0, 0], [0.33, 0], [0.36, 0.02], [0.37, 0.06], [0.355, 0.09], [0.33, 0.1], [0, 0.1]].map(([a, b]) => new THREE.Vector2(a, b));
  return mesh(new THREE.LatheGeometry(prof, 40), wood);
}

function face(g: THREE.Group, y: number, z: number, spread: number, angry = false): void {
  const white = clay('#fbf8f0', 0.5), black = clay('#1d1a17', 1);
  for (const s of [-1, 1]) {
    const eye = mesh(new THREE.SphereGeometry(0.062, 20, 16), white, s * spread, y, z);
    eye.scale.z = 0.6;
    g.add(eye);
    g.add(mesh(new THREE.SphereGeometry(0.034, 16, 12), black, s * spread, y - 0.005, z + 0.035));
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.01, 8, 6), new THREE.MeshBasicMaterial({ color: '#fff' }));
    glint.position.set(s * spread + 0.012, y + 0.012, z + 0.063);
    g.add(glint);
    const cheek = mesh(new THREE.SphereGeometry(0.035, 12, 10), clay('#f28b8b'), s * (spread + 0.06), y - 0.075, z - 0.02);
    cheek.scale.z = 0.4;
    g.add(cheek);
    if (angry) {
      const brow = mesh(new THREE.CapsuleGeometry(0.012, 0.06, 4, 8), black, s * spread, y + 0.08, z + 0.02);
      brow.rotation.z = Math.PI / 2 + s * 0.4;
      g.add(brow);
    }
  }
  const mouth = mesh(new THREE.TorusGeometry(0.04, 0.011, 8, 16, Math.PI), clay('#5a1f1a'), 0, y - 0.08, z + 0.005);
  mouth.rotation.z = Math.PI;
  g.add(mouth);
}

function limbs(g: THREE.Group, color: string, bodyY: number, r: number): void {
  for (const s of [-1, 1]) {
    const foot = mesh(new THREE.SphereGeometry(0.07, 16, 12), clay(color), s * 0.1, 0.13, 0.03);
    foot.scale.set(1, 0.55, 1.3);
    g.add(foot);
    const arm = mesh(new THREE.CapsuleGeometry(0.028, 0.12, 4, 10), clay(color), s * (r + 0.02), bodyY - 0.02, 0.02);
    arm.rotation.z = s * 0.6;
    g.add(arm);
  }
}

function peaArcher(): THREE.Group {
  const g = new THREE.Group();
  g.add(woodBase());
  const green = '#79c043', dark = '#4f8f2c';
  g.add(mesh(new THREE.SphereGeometry(0.25, 40, 32), clay(green), 0, 0.38, 0));
  face(g, 0.42, 0.205, 0.085);
  limbs(g, dark, 0.34, 0.25);
  const stem = mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.08, 8), clay(dark), 0, 0.66, 0);
  g.add(stem);
  const leaf = mesh(new THREE.SphereGeometry(0.1, 16, 10), clay('#9fd65c'), 0.07, 0.69, 0);
  leaf.scale.set(1, 0.22, 0.5);
  leaf.rotation.z = -0.4;
  g.add(leaf);
  // clay bow + string held at the side
  const bow = mesh(new THREE.TorusGeometry(0.2, 0.016, 8, 28, Math.PI * 0.85), clay('#8a5a2e'), 0.33, 0.36, 0.08);
  bow.rotation.set(0, Math.PI / 2, Math.PI / 2 + Math.PI * 0.075);
  g.add(bow);
  g.add(mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.38, 4), clay('#eee6d0'), 0.33, 0.36, 0.08));
  return g;
}

function lemon(): THREE.Group {
  const g = new THREE.Group();
  g.add(woodBase());
  const yellow = '#f4cf34';
  const body = mesh(new THREE.SphereGeometry(0.24, 40, 32), clay(yellow, 0.15), 0, 0.4, 0);
  body.scale.set(1, 1.18, 0.95);
  g.add(body);
  const nub = mesh(new THREE.SphereGeometry(0.05, 16, 12), clay(yellow, 0.15), 0, 0.68, 0);
  nub.scale.y = 1.3;
  g.add(nub);
  const leaf = mesh(new THREE.SphereGeometry(0.09, 16, 10), clay('#5fae3a'), -0.06, 0.71, 0);
  leaf.scale.set(1, 0.22, 0.5);
  leaf.rotation.z = 0.5;
  g.add(leaf);
  face(g, 0.45, 0.2, 0.08, true);
  limbs(g, '#d9a92a', 0.36, 0.24);
  return g;
}

// ---------- Scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.5;

const camera = new THREE.PerspectiveCamera(28, innerWidth / innerHeight, 0.5, 100);
camera.position.set(8.5, 9.5, 11);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.3, 0);
controls.enableDamping = true;
controls.maxPolarAngle = 1.35;
controls.minDistance = 2;
Object.assign(window, { proto: { camera, controls } }); // DevTools handle for framing shots
controls.maxDistance = 30;

const hemi = new THREE.HemisphereLight('#ffffff', '#d9b98c', 0.7);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff', 2.4);
sun.position.set(-6, 12, 7);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
sun.shadow.radius = 6; // softbox-wide penumbra
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.015;
scene.add(sun);
const fill = new THREE.DirectionalLight('#cfe3ff', 0.45);
fill.position.set(8, 5, -6);
scene.add(fill);

// tabletop the board sits on
const deskTex = woodTex.clone();
deskTex.repeat.set(10, 10);
const desk = mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshPhysicalMaterial({ map: deskTex, roughness: 0.7 }), 0, -0.45, 0);
desk.rotation.x = -Math.PI / 2;
scene.add(desk);

const figures = new THREE.Group();
const pea = peaArcher();
pea.position.set(tileX(2), tileTop(2, 3), tileZ(3));
pea.rotation.y = 0.5;
const lem = lemon();
lem.position.set(tileX(5), tileTop(5, 2), tileZ(2));
lem.rotation.y = 0.2;
figures.add(pea, lem);
scene.add(figures);

// Blender-sculpted pea (scripts/blender/sculpt_pea.py) replaces the in-code one once loaded
new GLTFLoader().load('./models/pea.glb', (gltf) => {
  const model = gltf.scene;
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = m.receiveShadow = true;
    const mat = m.material as THREE.MeshStandardMaterial;
    mat.bumpMap = clayBump; // thumbprint micro-detail on top of the sculpted lumps
    mat.bumpScale = 0.6;
  });
  const box = new THREE.Box3().setFromObject(model);
  model.scale.setScalar(0.8 / (box.max.y - box.min.y));
  model.position.y = 0.1 - box.min.y * model.scale.y;
  pea.clear();
  pea.add(woodBase(), model);
});

let board: THREE.Group | null = null;
function applySeason(name: string): void {
  const p = PALETTES[name];
  if (board) {
    scene.remove(board);
    board.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    matCache.forEach((m) => m.dispose());
    matCache.clear();
  }
  board = buildBoard(p);
  scene.add(board);
  scene.background = new THREE.Color(p.sky);
  scene.fog = new THREE.Fog(p.sky, 22, 45);
  sun.color.set(p.sun);
  hemi.color.set(p.sky).lerp(new THREE.Color('#fff'), 0.5);
  (desk.material as THREE.MeshPhysicalMaterial).color.set(p.desk);
  document.querySelectorAll<HTMLButtonElement>('[data-season]').forEach((b) => b.classList.toggle('on', b.dataset.season === name));
}

// ---------- Post: AO -> tone map -> tilt-shift miniature blur -> grain/vignette ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, innerWidth, innerHeight);
gtao.updateGtaoMaterial({ radius: 0.35, distanceExponent: 1.5, thickness: 1, scale: 1.2, samples: 16 });
gtao.blendIntensity = 1;
composer.addPass(gtao);
composer.addPass(new OutputPass());
const tiltH = new ShaderPass(HorizontalTiltShiftShader);
const tiltV = new ShaderPass(VerticalTiltShiftShader);
composer.addPass(tiltH);
composer.addPass(tiltV);
const grain = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, time: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float n = fract(sin(dot(vUv + fract(time), vec2(12.9898, 78.233))) * 43758.5453);
      c.rgb += (n - 0.5) * 0.03;
      c.rgb *= mix(0.8, 1.0, smoothstep(0.95, 0.35, length(vUv - 0.5)));
      gl_FragColor = c;
    }`,
});
composer.addPass(grain);

function setTilt(): void {
  const blur = 3.2;
  tiltH.uniforms.h.value = blur / innerWidth;
  tiltV.uniforms.v.value = blur / innerHeight;
  tiltH.uniforms.r.value = tiltV.uniforms.r.value = 0.45; // focus band slightly below centre
}
setTilt();

let postOn = true;
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  setTilt();
});

// ---------- UI ----------
const ui = document.getElementById('ui')!;
Object.keys(PALETTES).forEach((name, i) => {
  const b = document.createElement('button');
  b.textContent = `${i + 1} ${name}`;
  b.dataset.season = name;
  b.onclick = () => applySeason(name);
  ui.appendChild(b);
});
const postBtn = document.createElement('button');
postBtn.textContent = 'P post-fx';
postBtn.classList.add('on');
postBtn.onclick = () => postBtn.classList.toggle('on', (postOn = !postOn));
ui.appendChild(postBtn);
addEventListener('keydown', (e) => {
  const idx = Number(e.key) - 1;
  const names = Object.keys(PALETTES);
  if (names[idx]) applySeason(names[idx]);
  if (e.key === 'p' || e.key === 'P') postBtn.click();
});

applySeason(new URLSearchParams(location.search).get('season') ?? 'spring');

// ---------- Loop: figurines idle on a stepped 12 fps stop-motion clock ----------
const clock = new THREE.Clock();
let stepAcc = 0;
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta();
  const t = clock.elapsedTime;
  stepAcc += dt;
  if (stepAcc > 1 / 12) {
    stepAcc = 0;
    figures.children.forEach((f, i) => {
      const s = 1 + Math.sin(t * 3 + i) * 0.025;
      f.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s));
      f.rotation.z = (Math.random() - 0.5) * 0.012; // tiny hand-placed jitter between frames
    });
  }
  controls.update();
  grain.uniforms.time.value = t;
  if (postOn) composer.render();
  else renderer.render(scene, camera);
});
