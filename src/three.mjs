import { buildStitchedPatchIndex, chooseIndexArrayType } from "./stitch.mjs";

export const DEFAULT_LOD_THRESHOLDS = Object.freeze({
  toMedium: 43,
  toFine: 34,
  toCoarse: 86,
  fromCoarse: 74,
});

function distanceSqToBox2D(x, z, box) {
  const dx = Math.max(box.min.x - x, 0, x - box.max.x);
  const dz = Math.max(box.min.z - z, 0, z - box.max.z);
  return dx * dx + dz * dz;
}

/**
 * Wrap a single grid tile mesh so it can switch between full-detail (tier 0)
 * and coarsened stitched index buffers (tier 1 / tier 2) without duplicating
 * vertex attributes.
 *
 * When any geometry variant is disposed, sibling index GPU buffers are also
 * disposed cleanly once (guarded against re-entrant disposal).
 */
export function createGroundPatch(
  mesh,
  cols,
  tile,
  {
    mediumStride = 2,
    coarseStride = 4,
    flipped = true,
    sharedIndices = null,
    BufferGeometryCtor,
    BufferAttributeCtor,
  } = {}
) {
  if (!BufferGeometryCtor || !BufferAttributeCtor) {
    throw new TypeError("Pass Three.js BufferGeometryCtor and BufferAttributeCtor (or use createTerrainGridLOD).");
  }

  const fine = mesh.geometry;
  if (!fine.boundingBox && typeof fine.computeBoundingBox === "function") fine.computeBoundingBox();
  if (!fine.boundingSphere && typeof fine.computeBoundingSphere === "function") fine.computeBoundingSphere();

  const variants = new Map();
  let disposing = false;

  const disposeSiblings = (current) => {
    if (disposing) return;
    disposing = true;
    for (const geom of [fine, ...variants.values()]) {
      if (geom !== current && typeof geom.dispose === "function") geom.dispose();
    }
    disposing = false;
  };

  if (typeof fine.addEventListener === "function") {
    fine.addEventListener("dispose", () => disposeSiblings(fine));
  }

  const getGeometry = (tier) => {
    let geom = variants.get(tier);
    if (!geom) {
      geom = new BufferGeometryCtor();
      for (const [name, attribute] of Object.entries(fine.attributes)) {
        geom.setAttribute(name, attribute);
      }
      const vertexCount = cols * (tile.z + tile.nz + 1);
      const IndexArray = chooseIndexArrayType(vertexCount);
      const stride = tier === 1 ? mediumStride : coarseStride;
      const indexData =
        sharedIndices?.[tier - 1] ?? IndexArray.from(buildStitchedPatchIndex(cols, tile, stride, flipped));
      // Share immutable CPU topology, never the BufferAttribute / GPU lifetime.
      geom.setIndex(new BufferAttributeCtor(indexData, 1));
      geom.boundingBox = fine.boundingBox;
      geom.boundingSphere = fine.boundingSphere;
      const created = geom;
      if (typeof created.addEventListener === "function") {
        created.addEventListener("dispose", () => disposeSiblings(created));
      }
      variants.set(tier, geom);
    }
    return geom;
  };

  return {
    mesh,
    fine,
    bounds: fine.boundingBox,
    baseX: mesh.position.x,
    baseZ: mesh.position.z,
    tier: 0,
    geometry: getGeometry,
    dispose() {
      disposeSiblings(null);
    },
  };
}

/**
 * Update a patch's active LOD tier using hysteretic distance to the tile's
 * full AABB (not its center). Keeps tiles near either the player OR camera
 * in full detail even when looking backward or moving fast.
 */
export function updateGroundPatch(
  patch,
  focusA,
  {
    focusB = null,
    enabled = true,
    fixedTier = undefined,
    thresholds = DEFAULT_LOD_THRESHOLDS,
  } = {}
) {
  let tier = 0;
  if (fixedTier !== undefined) {
    tier = fixedTier;
  } else if (enabled) {
    const { bounds, baseX, baseZ } = patch;
    const distA = distanceSqToBox2D(focusA.x - baseX, focusA.z - baseZ, bounds);
    const distB = focusB ? distanceSqToBox2D(focusB.x - baseX, focusB.z - baseZ, bounds) : distA;
    const distSq = Math.min(distA, distB);

    const mediumCut = patch.tier > 0 ? thresholds.toFine : thresholds.toMedium;
    const coarseCut = patch.tier === 2 ? thresholds.fromCoarse : thresholds.toCoarse;

    if (distSq > mediumCut * mediumCut) {
      tier = distSq > coarseCut * coarseCut ? 2 : 1;
    } else {
      tier = 0;
    }
  }

  if (patch.tier !== tier) {
    patch.tier = tier;
    patch.mesh.geometry = tier === 0 ? patch.fine : patch.geometry(tier);
  }
  return patch.tier;
}

/**
 * Manage a collection of uniform square grid terrain meshes with shared
 * precomputed CPU index templates (built once before rendering starts).
 */
export function createTerrainGridLOD(
  meshes,
  divisions,
  {
    BufferGeometryCtor,
    BufferAttributeCtor,
    mediumStride = 2,
    coarseStride = 4,
    flipped = true,
    thresholds = DEFAULT_LOD_THRESHOLDS,
  } = {}
) {
  const patches = new Map();
  const cols = divisions + 1;
  const tile = { x: 0, z: 0, nx: divisions, nz: divisions };
  const expectedVertices = cols * cols;
  const IndexArray = chooseIndexArrayType(expectedVertices);

  const sharedIndices = [
    IndexArray.from(buildStitchedPatchIndex(cols, tile, mediumStride, flipped)),
    IndexArray.from(buildStitchedPatchIndex(cols, tile, coarseStride, flipped)),
  ];

  for (const mesh of meshes) {
    const pos = mesh.geometry?.getAttribute?.("position");
    // Leave custom/re-triangulated meshes (e.g., shorelines) untouched.
    if (!pos || pos.count !== expectedVertices) continue;
    patches.set(
      mesh,
      createGroundPatch(mesh, cols, tile, {
        mediumStride,
        coarseStride,
        flipped,
        sharedIndices,
        BufferGeometryCtor,
        BufferAttributeCtor,
      })
    );
  }

  return {
    get size() {
      return patches.size;
    },
    get sharedIndices() {
      return sharedIndices;
    },
    setFixedTier(tier) {
      for (const patch of patches.values()) {
        updateGroundPatch(patch, { x: 0, z: 0 }, { fixedTier: tier, thresholds });
      }
    },
    update(mesh, focusA, focusB = null) {
      const patch = patches.get(mesh);
      return patch ? updateGroundPatch(patch, focusA, { focusB, thresholds }) : undefined;
    },
    updateAll(focusA, focusB = null) {
      for (const patch of patches.values()) {
        updateGroundPatch(patch, focusA, { focusB, thresholds });
      }
    },
    dispose() {
      for (const patch of patches.values()) patch.dispose();
      patches.clear();
    },
  };
}
