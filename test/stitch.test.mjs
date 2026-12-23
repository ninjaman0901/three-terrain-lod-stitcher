import assert from "node:assert/strict";
import test from "node:test";
import {
  buildStitchedPatchIndex,
  chooseIndexArrayType,
  createTerrainGridLOD,
  updateGroundPatch,
} from "../src/index.mjs";

/**
 * Exhaustively verify a stitched patch index is a valid, watertight,
 * positively oriented 2-manifold covering the exact area of `tile`
 * with every original outer perimeter edge intact.
 */
function assertWatertightStitchedPatch(cols, tile, stride, flipped) {
  const ids = buildStitchedPatchIndex(cols, tile, stride, flipped);
  assert.equal(ids.length % 3, 0, "index count must be a multiple of 3");

  const edges = new Map();
  let area = 0;
  const x1 = tile.x + tile.nx;
  const z1 = tile.z + tile.nz;

  for (let i = 0; i < ids.length; i += 3) {
    const [a, b, c] = ids.slice(i, i + 3);
    const ax = a % cols;
    const az = Math.floor(a / cols);
    const bx = (b % cols) - ax;
    const bz = Math.floor(b / cols) - az;
    const cx = (c % cols) - ax;
    const cz = Math.floor(c / cols) - az;

    const cross = (bx * cz - bz * cx) * (flipped ? -1 : 1);
    assert.ok(cross > 0, `degenerate or flipped triangle at index ${i}`);
    area += cross * 0.5;

    for (let [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      if (u > v) [u, v] = [v, u];
      const key = `${u}:${v}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }

  assert.equal(area, tile.nx * tile.nz, "patch must cover exact tile area with no overlap or holes");

  let boundaryEdges = 0;
  for (const [edge, count] of edges) {
    if (count === 2) continue;
    assert.equal(count, 1, `non-manifold edge ${edge} shared by ${count} triangles`);
    const [u, v] = edge.split(":").map(Number);
    const ux = u % cols;
    const uz = Math.floor(u / cols);
    const vx = v % cols;
    const vz = Math.floor(v / cols);
    const onVerticalSeam = ux === vx && (ux === tile.x || ux === x1) && vz - uz === 1;
    const onHorizontalSeam = uz === vz && (uz === tile.z || uz === z1) && vx - ux === 1;
    assert.ok(onVerticalSeam || onHorizontalSeam, `unexpected interior hole or coarse seam edge: ${edge}`);
    boundaryEdges += 1;
  }

  assert.equal(
    boundaryEdges,
    2 * (tile.nx + tile.nz),
    "outer perimeter must preserve every single unit boundary edge"
  );
  return ids.length / 3;
}

class MockBufferAttribute {
  constructor(array, itemSize) {
    this.array = array;
    this.itemSize = itemSize;
    this.count = array.length / itemSize;
  }
}

class MockBufferGeometry {
  constructor(attributes = {}) {
    this.attributes = attributes;
    this.index = null;
    this.boundingBox = null;
    this.boundingSphere = null;
    this.listeners = new Map();
    this.disposedCount = 0;
  }
  getAttribute(name) {
    return this.attributes[name];
  }
  setAttribute(name, attr) {
    this.attributes[name] = attr;
  }
  setIndex(attr) {
    this.index = attr;
  }
  computeBoundingBox() {
    this.boundingBox = { min: { x: -16, z: -16 }, max: { x: 16, z: 16 } };
  }
  computeBoundingSphere() {
    this.boundingSphere = { radius: 22.6 };
  }
  addEventListener(event, fn) {
    const list = this.listeners.get(event) ?? [];
    list.push(fn);
    this.listeners.set(event, list);
  }
  dispose() {
    this.disposedCount += 1;
    for (const fn of this.listeners.get("dispose") ?? []) fn();
  }
}

function makeMockMesh(vertexCount, baseX = 0, baseZ = 0) {
  const geom = new MockBufferGeometry({
    position: new MockBufferAttribute(new Float32Array(vertexCount * 3), 3),
    normal: new MockBufferAttribute(new Float32Array(vertexCount * 3), 3),
  });
  return {
    geometry: geom,
    position: { x: baseX, z: baseZ },
  };
}

test("stitcher produces watertight, correctly wound patches across diverse dimensions", () => {
  const sizes = [
    [32, 32],
    [36, 36],
    [24, 24],
    [19, 24],
    [24, 12],
    [19, 12],
    [17, 21],
    [3, 3],
    [1, 5],
  ];

  for (const [nx, nz] of sizes) {
    for (const stride of [2, 3, 4]) {
      for (const flipped of [false, true]) {
        const triCount = assertWatertightStitchedPatch(96, { x: 24, z: 12, nx, nz }, stride, flipped);
        const fullTriCount = nx * nz * 2;
        if (nx >= 8 && nz >= 8) {
          assert.ok(triCount < fullTriCount, `expected coarsening for ${nx}x${nz} stride=${stride}`);
        }
      }
    }
  }
});

test("selects Uint16Array up to 65535 vertices and Uint32Array above", () => {
  assert.equal(chooseIndexArrayType(65_535), Uint16Array);
  assert.equal(chooseIndexArrayType(65_536), Uint32Array);
});

test("validates malformed grid arguments with RangeError", () => {
  assert.throws(() => buildStitchedPatchIndex(1, { x: 0, z: 0, nx: 1, nz: 1 }), RangeError);
  assert.throws(() => buildStitchedPatchIndex(8, { x: 0, z: 0, nx: 8, nz: 2 }), RangeError);
  assert.throws(() => buildStitchedPatchIndex(8, { x: 0, z: 0, nx: 2, nz: 2 }, 0), RangeError);
});

test("terrain grid controller shares CPU topology, keeps independent GPU lifetimes, and uses hysteresis", () => {
  const divisions = 32;
  const vertexCount = (divisions + 1) ** 2;
  const tileA = makeMockMesh(vertexCount, 0, 0);
  const tileB = makeMockMesh(vertexCount, 32, 0);
  const irregularMesh = makeMockMesh(vertexCount - 33, 64, 0);

  const fineA = tileA.geometry;
  const fineIrregular = irregularMesh.geometry;

  const controller = createTerrainGridLOD([tileA, tileB, irregularMesh], divisions, {
    BufferGeometryCtor: MockBufferGeometry,
    BufferAttributeCtor: MockBufferAttribute,
  });

  // Irregular custom shoreline mesh is intentionally ignored.
  assert.equal(controller.size, 2);
  assert.equal(irregularMesh.geometry, fineIrregular);

  // Far away -> tier 2 (significant triangle reduction)
  assert.equal(controller.update(tileA, { x: 200, z: 0 }), 2);
  assert.equal(controller.update(tileB, { x: 200, z: 0 }), 2);
  assert.ok(tileA.geometry.index.count < divisions * divisions * 6 * 0.25);

  // Shared immutable CPU typed array, distinct BufferAttribute instances
  assert.equal(tileA.geometry.index.array, tileB.geometry.index.array);
  assert.notEqual(tileA.geometry.index, tileB.geometry.index);
  assert.equal(tileA.geometry.attributes.normal, fineA.attributes.normal);

  // Hysteresis band: moving slightly inside toCoarse (86) but outside fromCoarse (74) stays at tier 2
  assert.equal(controller.update(tileA, { x: 16 + 80, z: 0 }), 2);
  // Crossing inside fromCoarse (74) promotes to tier 1
  assert.equal(controller.update(tileA, { x: 16 + 70, z: 0 }), 1);
  // Second focus point (camera/eye) near the tile promotes to tier 0 even if player is far away
  assert.equal(controller.update(tileA, { x: 200, z: 0 }, { x: 16 + 10, z: 0 }), 0);
  assert.equal(tileA.geometry, fineA);

  // Synchronized sibling disposal cleans up all variants exactly once (no recursion loop)
  controller.update(tileA, { x: 200, z: 0 });
  const coarseA = tileA.geometry;
  fineA.dispose();
  assert.equal(fineA.disposedCount, 1);
  assert.equal(coarseA.disposedCount, 1);
});

test("updateGroundPatch respects fixedTier override", () => {
  const divisions = 8;
  const tile = makeMockMesh((divisions + 1) ** 2);
  const controller = createTerrainGridLOD([tile], divisions, {
    BufferGeometryCtor: MockBufferGeometry,
    BufferAttributeCtor: MockBufferAttribute,
  });
  controller.setFixedTier(1);
  assert.notEqual(tile.geometry.index, null);
  controller.setFixedTier(0);
  assert.equal(tile.geometry.index, null);
  controller.dispose();
});
