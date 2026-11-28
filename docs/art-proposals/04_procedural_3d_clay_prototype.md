# Crop Revolt — Procedural Three.js 3D Clay Prototype (Archived Test)

This test explored hand-coding 6 prototype figurines (`Snap-Pea`, `Stitch`, `Zestia`, `Cluck Norris`, `Barrow`, `Pitchfork`) purely out of Three.js primitives (`LatheGeometry`, spheres, capsules) compared side-by-side against our pre-rendered clay PNG standees.

**Takeaway:** While real 3D models eliminate card-flattening during 45°+ camera orbits, procedural code primitives cannot match the organic clay faces, micro-creases, and subsurface scattering of the `1 + 5` studio renders. This led directly to adopting the **real sculpted `.glb` pipeline** (`src/renderer3d/glbModels.ts` + `pixal3d.cpp` / TRELLIS.2 + `gltf-transform`).

---

## Studio Front 3/4 & 140° Rear Orbit
![Procedural 3D Prototype — Front 3/4](./images/clay_proto_01_studio_front.png)

![Procedural 3D Prototype — 140° Rear/Side Orbit](./images/clay_proto_02_studio_orbit.png)

## Cardboard Diorama Test
![Procedural 3D Prototype on Cardboard Diorama](./images/clay_proto_03_diorama_clay.png)

## Side-by-Side vs. 2D Clay PNG Standees (Front & 45° Orbit)
![Side-by-Side Front Isometric](./images/clay_proto_04_compare_front.png)

![Side-by-Side 45° Orbit](./images/clay_proto_05_compare_orbit.png)
