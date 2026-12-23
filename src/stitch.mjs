/**
 * Pure, dependency-free seam-preserving grid terrain LOD index builder.
 *
 * Every vertex on the outer perimeter of `tile` is retained in the generated
 * triangle list, so neighboring coarse and fine tiles share exact boundary
 * positions, interpolated normals, and vertex colors without skirts or holes.
 */

/**
 * Choose the smallest typed array that can address `vertexCount` vertices.
 * @param {number} vertexCount
 * @returns {Uint16ArrayConstructor | Uint32ArrayConstructor}
 */
export function chooseIndexArrayType(vertexCount) {
  return vertexCount > 65_535 ? Uint32Array : Uint16Array;
}

/**
 * Validate tile rectangle bounds against the parent grid column count.
 * @param {number} cols
 * @param {{ x: number, z: number, nx: number, nz: number }} tile
 * @param {number} stride
 */
function assertValidInputs(cols, tile, stride) {
  if (!Number.isInteger(cols) || cols < 2) {
    throw new RangeError(`cols must be an integer >= 2, got ${cols}`);
  }
  if (!Number.isInteger(stride) || stride < 1) {
    throw new RangeError(`stride must be an integer >= 1, got ${stride}`);
  }
  if (
    !tile ||
    !Number.isInteger(tile.x) ||
    !Number.isInteger(tile.z) ||
    !Number.isInteger(tile.nx) ||
    !Number.isInteger(tile.nz) ||
    tile.x < 0 ||
    tile.z < 0 ||
    tile.nx < 1 ||
    tile.nz < 1 ||
    tile.x + tile.nx >= cols
  ) {
    throw new RangeError(`Invalid tile rect for grid with ${cols} columns: ${JSON.stringify(tile)}`);
  }
}

/**
 * Build a watertight, seam-preserving triangle index list for a rectangular
 * sub-grid (`tile`) inside a row-major grid of width `cols`.
 *
 * Interior cells are merged into `stride x stride` quads (two triangles each).
 * Perimeter cells fan from an interior grid vertex to every original vertex
 * along the tile's outer edge, eliminating T-junction cracks against adjacent
 * full-resolution tiles. Remaining 1-cell strips fall back to regular quads.
 *
 * @param {number} cols Total vertices per row in the underlying grid buffer.
 * @param {{ x: number, z: number, nx: number, nz: number }} tile Rectangular patch in cell units.
 * @param {number} [stride=2] Coarsening factor for interior quads (1 = full detail).
 * @param {boolean} [flipped=false] Reverse triangle winding (matches rotated PlaneGeometry).
 * @returns {number[]} Flat triangle index list (length divisible by 3).
 */
export function buildStitchedPatchIndex(cols, tile, stride = 2, flipped = false) {
  assertValidInputs(cols, tile, stride);

  const at = (x, z) => z * cols + x;
  const ids = [];
  const pushTri = (a, b, c) => {
    if (flipped) ids.push(a, c, b);
    else ids.push(a, b, c);
  };

  const x0 = tile.x;
  const z0 = tile.z;
  const x1 = x0 + tile.nx;
  const z1 = z0 + tile.nz;

  // Merge a trailing 1-cell remainder into the previous span when possible.
  const stepTo = (v, end) => Math.min(end, v + stride + (end - v === stride + 1 ? 1 : 0));

  for (let z = z0; z < z1; z = stepTo(z, z1)) {
    const f = stepTo(z, z1);
    for (let x = x0; x < x1; x = stepTo(x, x1)) {
      const r = stepTo(x, x1);

      // Strips thinner than 2 cells have no interior vertex to fan around.
      if (r - x < 2 || f - z < 2) {
        for (let j = z; j < f; j += 1) {
          for (let i = x; i < r; i += 1) {
            pushTri(at(i, j), at(i + 1, j), at(i + 1, j + 1));
            pushTri(at(i, j), at(i + 1, j + 1), at(i, j + 1));
          }
        }
        continue;
      }

      // Strictly interior coarse block: emit a single merged quad.
      if (z !== z0 && x !== x0 && f !== z1 && r !== x1) {
        pushTri(at(x, z), at(r, z), at(r, f));
        pushTri(at(x, z), at(r, f), at(x, f));
        continue;
      }

      // Border block: walk the outer ring clockwise keeping every perimeter vertex.
      const ring = [at(x, z)];
      if (z === z0) {
        for (let i = x + 1; i < r; i += 1) ring.push(at(i, z));
      }
      ring.push(at(r, z));
      if (r === x1) {
        for (let j = z + 1; j < f; j += 1) ring.push(at(r, j));
      }
      ring.push(at(r, f));
      if (f === z1) {
        for (let i = r - 1; i > x; i -= 1) ring.push(at(i, f));
      }
      ring.push(at(x, f));
      if (x === x0) {
        for (let j = f - 1; j > z; j -= 1) ring.push(at(x, j));
      }

      const center = at((x + r) >> 1, (z + f) >> 1);
      for (let i = 0; i < ring.length; i += 1) {
        pushTri(center, ring[i], ring[(i + 1) % ring.length]);
      }
    }
  }

  return ids;
}
