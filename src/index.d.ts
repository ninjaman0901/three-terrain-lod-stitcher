export interface GridRect {
  x: number;
  z: number;
  nx: number;
  nz: number;
}

export interface PointXZ {
  x: number;
  z: number;
}

export interface LODThresholds {
  toMedium: number;
  toFine: number;
  toCoarse: number;
  fromCoarse: number;
}

export type LODTier = 0 | 1 | 2;

export const DEFAULT_LOD_THRESHOLDS: Readonly<LODThresholds>;

export function chooseIndexArrayType(vertexCount: number): Uint16ArrayConstructor | Uint32ArrayConstructor;

export function buildStitchedPatchIndex(
  cols: number,
  tile: GridRect,
  stride?: number,
  flipped?: boolean
): number[];

export interface GroundPatchOptions {
  mediumStride?: number;
  coarseStride?: number;
  flipped?: boolean;
  sharedIndices?: readonly [Uint16Array | Uint32Array, Uint16Array | Uint32Array] | null;
  BufferGeometryCtor: new () => any;
  BufferAttributeCtor: new (array: ArrayLike<number>, itemSize: number) => any;
}

export interface GroundPatch {
  mesh: any;
  fine: any;
  bounds: { min: { x: number; z: number }; max: { x: number; z: number } };
  baseX: number;
  baseZ: number;
  tier: LODTier;
  geometry(tier: 1 | 2): any;
  dispose(): void;
}

export interface UpdatePatchOptions {
  focusB?: PointXZ | null;
  enabled?: boolean;
  fixedTier?: LODTier;
  thresholds?: LODThresholds;
}

export interface TerrainGridLODController {
  readonly size: number;
  readonly sharedIndices: readonly [Uint16Array | Uint32Array, Uint16Array | Uint32Array];
  setFixedTier(tier: LODTier): void;
  update(mesh: any, focusA: PointXZ, focusB?: PointXZ | null): LODTier | undefined;
  updateAll(focusA: PointXZ, focusB?: PointXZ | null): void;
  dispose(): void;
}

export function createGroundPatch(mesh: any, cols: number, tile: GridRect, options: GroundPatchOptions): GroundPatch;

export function updateGroundPatch(patch: GroundPatch, focusA: PointXZ, options?: UpdatePatchOptions): LODTier;

export function createTerrainGridLOD(
  meshes: readonly any[],
  divisions: number,
  options: Omit<GroundPatchOptions, "sharedIndices"> & { thresholds?: LODThresholds }
): TerrainGridLODController;
