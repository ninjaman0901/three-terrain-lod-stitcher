# three-terrain-lod-stitcher

Seam-preserving grid terrain LOD index builder and hysteretic tile controller for **Three.js**. Eliminates **T-junction cracks** between coarse and fine neighboring tiles **without skirts, fog hiding, or vertex duplication**.

> Zero runtime dependencies. Pure core works anywhere (`import { buildStitchedPatchIndex } from "three-terrain-lod-stitcher/stitch"`); optional Three.js integration works with any `three >= 0.150`.

## Why?

Naive terrain LOD coarsens edge vertices along with interior vertices, leaving **T-junction cracks** wherever a coarse tile meets a full-detail neighbor. Traditional workarounds add vertical "skirts" that waste fill rate and still show lighting seams.

`three-terrain-lod-stitcher` takes a cleaner topological approach:

```text
Full-detail tile (tier 0)          Coarsened tile (tier 1 / 2)
●───●───●───●───●                  ●───●───●───●───●  ← outer ring 100% preserved
│ / │ / │ / │ / │                  │\  │  /│\  │  /│
●───●───●───●───●                  ● \ ● / ● \ ● / ●  ← fan to interior center
│ / │ / │ / │ / │      ===>        │  \│/  │  \│/  │
●───●───●───●───●                  ●───●───●───●───●  ← interior merged quads
│ / │ / │ / │ / │                  │ / │ \ │ / │ \ │
●───●───●───●───●                  ●───●───●───●───●  ← outer ring 100% preserved
```

- **Zero T-junction cracks**: every original vertex along the perimeter stays intact, so adjacent tiles match in position, interpolated normal, and vertex color.
- **No attribute duplication**: LOD variants reuse the original `BufferAttribute` objects and share immutable CPU index tables across identical grid tiles, while keeping independent GPU `BufferAttribute` lifetimes.
- **Safe synchronized disposal**: disposing any tier's geometry cleanly disposes sibling GPU index buffers exactly once (guarded against re-entrant disposal).
- **Hysteretic AABB distance selection**: evaluates `min(dist(player, bounds), dist(camera, bounds))` so tiles close to either the player or camera stay sharp, even when looking backward.
- **Handles arbitrary dimensions**: works with square, rectangular, odd, and prime-sized patches (including 1-cell fallback strips).

## Quick Start

### 1. Three.js grid terrain controller

```js
import * as THREE from "three";
import { createTerrainGridLOD } from "three-terrain-lod-stitcher";

const lod = createTerrainGridLOD(terrainTileMeshes, 32, {
  BufferGeometryCtor: THREE.BufferGeometry,
  BufferAttributeCtor: THREE.BufferAttribute,
  mediumStride: 2,
  coarseStride: 4,
  flipped: true, // matches PlaneGeometry(...).rotateX(-Math.PI / 2)
});

// Call once per frame (or on movement):
lod.updateAll(player.position, camera.position);
```

### 2. Pure index builder (no Three.js required)

```js
import { buildStitchedPatchIndex, chooseIndexArrayType } from "three-terrain-lod-stitcher/stitch";

const divisions = 32;
const cols = divisions + 1;
const indices = buildStitchedPatchIndex(cols, { x: 0, z: 0, nx: divisions, nz: divisions }, 4, true);
const IndexArray = chooseIndexArrayType(cols * cols);
const typedIndices = IndexArray.from(indices);
```

## API Overview

| Export | Purpose |
| :--- | :--- |
| `buildStitchedPatchIndex(cols, tile, stride, flipped)` | Generate watertight, perimeter-preserving triangle indices for a rectangular grid patch |
| `chooseIndexArrayType(vertexCount)` | Return `Uint16Array` for `<= 65,535` vertices, `Uint32Array` otherwise |
| `createGroundPatch(mesh, cols, tile, options)` | Attach lazy tier 1 / tier 2 stitched variants to a single tile mesh |
| `updateGroundPatch(patch, focusA, options)` | Update a patch's active tier using hysteretic AABB distance |
| `createTerrainGridLOD(meshes, divisions, options)` | Manage uniform grid tiles with shared precomputed CPU index templates |

## Verification

Every test exhaustively checks:
- Exact area preservation (no overlapping or missing quads)
- Strict positive triangle winding (no flipped or degenerate faces)
- Manifoldness (every interior edge shared by exactly 2 triangles; every perimeter edge shared by exactly 1 unit edge)
- `Uint16Array` / `Uint32Array` selection boundary at 65,535 vertices
- Synchronized sibling GPU disposal without infinite recursion
- Hysteresis band transitions and dual-focus (`player` + `camera`) promotion

```bash
npm test
npm run test:coverage
```

## 中文简介

`three-terrain-lod-stitcher` 是一个**零运行时依赖的 Three.js 网格地形无缝 LOD 索引拼接器**：

- **无 T 型接缝裂缝**：保留地块外圈的全部原始顶点，只合并内部网格，让高低精度相邻地块在位置、法线与顶点色上完全对齐，不需要裙边（skirt）。
- **零属性拷贝与安全释放**：多级 LOD 共享顶点属性与只读 CPU 索引表，同时保留独立的 GPU `BufferAttribute` 生命周期；任一版本 `dispose()` 时自动同步释放兄弟缓冲区。
- **迟滞距离切换**：按地块完整包围盒（AABB）计算 `min(玩家距离, 相机距离)`，避免临界值抖动。

## License

MIT — see [LICENSE](LICENSE).
