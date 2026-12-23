# Changelog

## 0.1.0 — 2026-12-23

- Initial open-source release extracted and generalized from a production Three.js open-world terrain engine.
- Added pure, dependency-free `buildStitchedPatchIndex` and `chooseIndexArrayType` (`three-terrain-lod-stitcher/stitch`).
- Added Three.js helpers `createGroundPatch`, `updateGroundPatch`, and `createTerrainGridLOD` with hysteretic AABB distance switching and synchronized sibling disposal.
- Added TypeScript definitions (`src/index.d.ts`), manifold verification test suite, and GitHub Actions CI.
