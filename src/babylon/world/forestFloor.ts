import { Matrix, Mesh, PBRMaterial, Texture, Vector2, VertexData } from '@babylonjs/core'
import type { Scene, TransformNode } from '@babylonjs/core'
import type { PBRCustomMaterial } from '@babylonjs/materials'
import type { MapBlock } from '@/data/worldDataManager'
import { TerrainEnum1 } from '@/babylon/materials'
import type { TerrainPreviewSlopes } from '@/adminUtils/terrainPreviewSlopes'
import type { TerrainInstanceAttribute } from '@/adminUtils/terrainPreviewBatch'
import type { GrassSource } from './grassPlacement'
import { FoliageManager } from './foliageManager'
import { createForestSlopeMesh, forestSlopeBatch } from './forestSlope'
import { SLOPE_DIRECTIONS } from './terrainSlopeProfiles'
import { getTreeGroundSurface, treeGroundContourShader, treeGroundType } from './trees/treeGroundSurface'
import { configureTerrainNoiseTexture, TERRAIN_SURFACE_SAMPLERS } from './terrainSurfaceShader'
import atlasUrl from '@/adminUtils/assets/forest-floor.webp'

type ForestRegion = {
    originX: number
    originZ: number
    grassSources: readonly GrassSource[]
    visible(x: number, z: number): boolean
    canDecorate(x: number, z: number): boolean
    recordBed?(x: number, z: number, radius: number): void
    submit(mesh: Mesh, matrices: Matrix[], uv: Vector2[], attributes?: TerrainInstanceAttribute[]): void
}

const cells = Array.from({length: 16}, (_, cell) => new Vector2(cell % 4, 3 - (cell >> 2)))
// The next four columns flag tree litter without splitting the instance batch.
const treeCells = cells.map(uv => new Vector2(uv.x + 4, uv.y))
const FERN = 14

function configureLitterSnow(material: PBRCustomMaterial) {
    configureTerrainNoiseTexture(material, TERRAIN_SURFACE_SAMPLERS)
    getTreeGroundSurface(material.getScene()).configure(material)
    const parts = material.CustomParts
    const varying = 'varying float vLitterBurial;'
    material.Vertex_Definitions(`${parts.Vertex_Definitions}\n${varying}`)
    material.Vertex_MainBegin(`${parts.Vertex_MainBegin}
        float treeLitter = step(4.0, foliageAtlasOffset.x);
        foliageAtlasOffset.x -= 4.0 * treeLitter;
        // Fallen branches stand proud of the leaf bed.
        float cell = (3.0 - foliageAtlasOffset.y) * 4.0 + foliageAtlasOffset.x;
        vLitterBurial = treeLitter * (cell >= 10.0 && cell < 12.0 ? .46 : .70);
    `)
    const definitions = parts.Fragment_Definitions!
    material.Fragment_Definitions(`${definitions}${treeGroundContourShader(definitions, false)}${varying}`)
    material.Fragment_Custom_Alpha(`
        if (vLitterBurial > 0.0 && alpha > 0.0 && treeGroundTexel.x > 0.0) {
            vec2 fieldUV = treeGroundFieldPixel(vPositionW.xz);
            if (treeGroundInField(fieldUV)) {
                vec2 ground = treeGroundSnowSample(fieldUV);
                if (ground.y > 0.0) {
                    vec2 contour = localSnowContour(ground.x, vPositionW.xz);
                    // Reveal patches of the actual snow beneath the litter, leaving some tips exposed.
                    if (contour.x > -contour.y) {
                        float drift = terrainNoise(vPositionW.xz * 6.7);
                        float buried = smoothstep(.08, .74, vLitterBurial + drift - .5);
                        alpha *= 1.0 - buried * ground.y * smoothstep(-contour.y, contour.y, contour.x);
                    }
                }
            }
        }
    `)
}

// Each frond is one bent strip. The silhouette and individual pinnae come from the atlas.
function fernMesh(scene: Scene, parent: TransformNode, atlas: Texture) {
    const mesh = new Mesh('forestFerns', scene, parent)
    const material = FoliageManager.createMaterial(scene, 'forestFernMaterial', atlas)
    material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST
    material.alphaCutOff = .32
    material.directIntensity = .82
    mesh.material = material
    mesh.isPickable = false
    mesh.setEnabled(false)
    const positions: number[] = [], indices: number[] = [], normals: number[] = [], uvs: number[] = []
    for (const [angle, length, arch] of [[0, .64, .29], [1.32, .51, .19], [2.83, .56, .26], [4.1, .42, .14], [5.21, .5, .34]]) {
        const dx = Math.cos(angle), dz = Math.sin(angle)
        for (const t of [0, .32, .67, 1]) {
            const d = length * t
            const y = arch * (3.8 * t - 3.55 * t * t)
            const start = positions.length / 3
            for (const side of [-1, 1]) {
                const w = length * .23 * side
                positions.push(dx * d - dz * w, y, dz * d + dx * w)
                normals.push(0, 1, 0)
                uvs.push((side + 1) / 2, t)
            }
            if (t) indices.push(start - 2, start, start - 1, start - 1, start, start + 1)
        }
    }
    const data = new VertexData()
    data.positions = positions
    data.normals = normals
    data.indices = indices
    data.uvs = uvs
    data.applyToMesh(mesh)
    return mesh
}

export function createForestFloor(scene: Scene, parent: TransformNode, high: boolean, stumpsOnly = false) {
    const atlas = new Texture(atlasUrl, scene)
    atlas.hasAlpha = true
    atlas.wrapU = atlas.wrapV = Texture.CLAMP_ADDRESSMODE
    atlas.uScale = atlas.vScale = .25
    const material = FoliageManager.createMaterial(scene, 'forestLitterMaterial', atlas)
    const litter = FoliageManager.createGroundMesh(scene, parent, 'forestLitter', material)
    const slopeLitter = createForestSlopeMesh(scene, parent, atlas)
    if (!stumpsOnly) {
        configureLitterSnow(material)
        configureLitterSnow(slopeLitter.material as PBRCustomMaterial)
    }
    const fern = high ? fernMesh(scene, parent, atlas) : undefined
    parent.onDisposeObservable.addOnce(() => {
        material.dispose()
        slopeLitter.material?.dispose()
        fern?.material?.dispose()
        atlas.dispose()
    })
    return {
        meshes: fern ? [litter, slopeLitter, fern] : [litter, slopeLitter],
        scatter(map: MapBlock[][], options: ForestRegion, slopes?: TerrainPreviewSlopes) {
            if (stumpsOnly && !options.grassSources.some(s => s.kind === 'stump')) return
            const ground: Matrix[] = [], groundUV: Vector2[] = []
            const plants: Matrix[] = [], plantUV: Vector2[] = []
            const strips = scatterForestFloor(map, options, high, (matrix, cell, tree) => {
                if (cell >= FERN) {
                    plants.push(matrix)
                    plantUV.push(cells[cell])
                } else {
                    ground.push(matrix)
                    groundUV.push(tree ? treeCells[cell] : cells[cell])
                }
            }, slopes, stumpsOnly)
            options.submit(litter, ground, groundUV)
            if (strips) options.submit(slopeLitter, strips.matrices, strips.uv, strips.attributes)
            if (fern) options.submit(fern, plants, plantUV)
        },
    }
}

// Loose leaves and short twigs share the forest batch, but never form beds or clear snow.
function scatterSoilLitter(map: MapBlock[][], region: Omit<ForestRegion, 'submit'>, high: boolean,
    place: (matrix: Matrix, cell: number) => void, slopes?: TerrainPreviewSlopes) {
    const soil = (tile: MapBlock) => {
        const type = treeGroundType(tile)
        return !tile.snowed && (type === TerrainEnum1.TERRAIN_DIRT.index || type === TerrainEnum1.TERRAIN_MUDDY_DIRT.index)
    }
    const flat = (tile: MapBlock, x: number, z: number) =>
        soil(tile) && region.canDecorate(x, z) && slopes?.sample(x, z) === undefined
    for (let x = 0; x < map.length; x++) {
        for (let z = 0; z < map[x].length; z++) {
            const tile = map[x][z]
            if (!region.visible(x, z) || !soil(tile)) continue
            const wx = x + region.originX, wz = z + region.originZ
            const chance = FoliageManager.roll(wx, wz, 25400)
            if (chance >= .26 || chance >= (high ? .14 : .085) * FoliageManager.patchDensity(wx, wz)) continue
            if (region.grassSources.some(s => (wx - s.x) ** 2 + (wz - s.z) ** 2 < s.radius ** 2)) continue
            const px = x + (FoliageManager.roll(wx, wz, 25401) - .5) * .85
            const pz = z + (FoliageManager.roll(wx, wz, 25402) - .5) * .85
            const cell = 10 + Math.floor(FoliageManager.roll(wx, wz, 25403) * 4)
            const size = (cell < 12 ? .46 : .62) + .32 * FoliageManager.roll(wx, wz, 25404)
            if (!FoliageManager.canPlaceGroundCover(map, px, pz, tile.totalHeight, size * Math.SQRT1_2, flat)) continue
            const matrix = Matrix.RotationY(FoliageManager.roll(wx, wz, 25405) * 2 * Math.PI)
            matrix.scaleInPlace(size)
            matrix.setRowFromFloats(3, px, tile.totalHeight + .009, pz, 1)
            place(matrix, cell)
        }
    }
}

// Seed the entire patch at the tree, then let each region own just the pieces centred in it.
export function scatterForestFloor(map: MapBlock[][], region: Omit<ForestRegion, 'submit'>, high: boolean,
    place: (matrix: Matrix, cell: number, tree?: boolean) => void, slopes?: TerrainPreviewSlopes, stumpsOnly = false) {
    const {originX, originZ, grassSources, visible, canDecorate} = region
    if (!stumpsOnly) scatterSoilLitter(map, region, high, place, slopes)
    if (!grassSources.length) return
    let strips: ReturnType<typeof forestSlopeBatch> | undefined
    const fires = grassSources.filter(source => source.kind === 'fire')
    const trees = grassSources.filter(s => s.kind === 'needles' || s.kind === 'leaves' || s.kind === 'bark')
    const supported = (tile: MapBlock, x: number, z: number) =>
        !!treeGroundType(tile) && canDecorate(x, z)
    const flat = (tile: MapBlock, x: number, z: number) => supported(tile, x, z) && slopes?.sample(x, z) === undefined
    const depth = map[0]?.length ?? 0
    for (const source of grassSources) {
        if (source.kind === 'fire' || (stumpsOnly && source.kind !== 'stump')) continue
        const {kind} = source
        const cx = source.x - originX, cz = source.z - originZ
        const base = map[Math.round(cx)]?.[Math.round(cz)]
        if (!base || !supported(base, Math.round(cx), Math.round(cz))) continue
        const seedX = Math.round(source.x * 32), seedZ = Math.round(source.z * 32)
        const roll = (salt: number) => FoliageManager.roll(seedX, seedZ, 25100 + salt)
        const drift = roll(0) * Math.PI * 2
        const tree = kind !== 'shrub' && kind !== 'stump'
        const spread = tree ? source.spread * (.76 + .24 * roll(1)) : source.spread
        // Only cross height changes joined by actual ramps. Build once per tree, on demand.
        let connected: Set<number> | undefined
        const reaches = (x: number, z: number) => {
            if (!connected) {
                connected = new Set([Math.round(cx) * depth + Math.round(cz)])
                const limit = Math.ceil(spread * 1.8 + 1)
                for (const key of connected) {
                    const tx = Math.floor(key / depth), tz = key % depth
                    for (const [dx, dz] of SLOPE_DIRECTIONS) {
                        const nx = tx + dx, nz = tz + dz, next = nx * depth + nz
                        if (Math.abs(nx - cx) > limit || Math.abs(nz - cz) > limit || connected.has(next)) continue
                        const tile = map[nx]?.[nz]
                        if (!tile || !supported(tile, nx, nz)) continue
                        if (tile.height === map[tx][tz].height || slopes?.smooths(tx, tz, dx, dz)) connected.add(next)
                    }
                }
            }
            return connected.has(x * depth + z)
        }
        const patch = (salt: number, angle: number, offset: number, size: number, cell: number, root = false) => {
            const x = cx + Math.cos(angle) * offset, z = cz + Math.sin(angle) * offset
            const tx = Math.round(x), tz = Math.round(z)
            const tile = map[tx]?.[tz]
            if (!tile || !visible(tx, tz) || !supported(tile, tx, tz)) return
            if (tile.height !== base.height && (!slopes || !reaches(tx, tz))) return
            if (fires.some(f => (f.x - x - originX) ** 2 + (f.z - z - originZ) ** 2 < f.radius ** 2)) return
            // Keep each trunk's own bed. Between trees, let the nearest trunk supply the outer patches.
            if (tree && !root) {
                for (const other of trees) {
                    if (other === source) continue
                    const dx = other.x - originX, dz = other.z - originZ
                    const reach = Math.min(other.radius, offset + .22)
                    if ((dx - x) ** 2 + (dz - z) ** 2 >= reach ** 2) continue
                    if (map[Math.round(dx)]?.[Math.round(dz)]?.height === tile.height) return
                }
            }
            // Only the dense centre of a litter patch obscures the snow. Ignore scattered twigs and ferns.
            if (cell < 10) region.recordBed?.(originX + x, originZ + z, size * .29)
            // Fallen limbs fork towards the outside of the patch.
            const yaw = cell === 10 || cell === 11 ? -angle + (roll(salt) - .5) * 1.7 : roll(salt) * 2 * Math.PI
            const cos = Math.cos(yaw), sin = Math.sin(yaw)
            const extent = .5 * (Math.abs(cos) + Math.abs(sin)) * size
            if (cell < FERN && !FoliageManager.canPlaceGroundCover(map, x, z, tile.totalHeight, extent, flat)) {
                for (let ix = Math.round(x - extent); ix <= Math.round(x + extent); ix++) {
                    for (let iz = Math.round(z - extent); iz <= Math.round(z + extent); iz++) {
                        const part = map[ix]?.[iz]
                        if (!part || !reaches(ix, iz)) continue
                        strips ??= forestSlopeBatch()
                        strips.add(ix, iz, part.totalHeight, slopes?.surfaceGrid(ix, iz), x, z, tree ? treeCells[cell] : cells[cell],
                            cos / size, -sin / size, extent)
                    }
                }
                return
            }
            const slopeY = slopes?.sample(x, z)
            const top = slopeY ?? tile.totalHeight
            const matrix = Matrix.RotationY(yaw)
            if (cell >= FERN && slopes && slopeY !== undefined) {
                // Follow the local grade without stretching fronds down a cliff.
                const grade = (dx: number, dz: number) => {
                    const rise = (slopes.sample(x + dx, z + dz) ?? top) - (slopes.sample(x - dx, z - dz) ?? top)
                    return Math.max(-.8, Math.min(.8, rise / .4))
                }
                const gx = grade(.2, 0), gz = grade(0, .2)
                matrix.setRowFromFloats(0, cos, cos * gx - sin * gz, -sin, 0)
                matrix.setRowFromFloats(2, sin, sin * gx + cos * gz, cos, 0)
            }
            matrix.scaleInPlace(size)
            matrix.setRowFromFloats(3, x, top + .009 + .003 * roll(salt + 1), z, 1)
            place(matrix, cell, tree)
        }
        const bed = (salt: number) => {
            if (kind === 'needles') return Math.floor(roll(salt) * 4)
            if (kind === 'bark' || kind === 'stump') return 8 + Math.floor(roll(salt) * 2)
            if (source.kind === 'shrub' && source.olive && roll(salt + 1) < .72) return 7
            return 4 + Math.floor(roll(salt) * 3)
        }
        if (kind === 'stump') {
            patch(3, drift, .09, 1.95 + .48 * roll(2), bed(5))
            if (stumpsOnly) continue
            patch(10, drift, .63, .93 + .48 * roll(12), 4 + Math.floor(roll(13) * 3))
            if (roll(14) < .68) patch(15, drift + 2.45, .73, 1.24, roll(17) < .5 ? 10 : 11)
            if (high && roll(18) < .34) patch(19, drift + .56, .86, 1.05, FERN)
            continue
        }
        if (kind === 'shrub') {
            // A small bed under the roots, with occasional leaves blown to one side.
            const amount = roll(2), cell = bed(5)
            patch(3, drift, spread * (.06 + .23 * roll(7)), spread * (1.05 + .71 * amount), cell)
            if (amount > .66) {
                patch(12, drift + .92 * roll(10), spread * (.38 + .29 * roll(11)), spread * (.69 + .38 * roll(14)), bed(15))
            }
            if (high && roll(16) < .42) {
                patch(17, drift - .65 + roll(19), spread * (.56 + .4 * roll(20)), .46 + .34 * spread, cell === 7 ? 13 : 12)
            }
            if (roll(71) < .23) patch(72, drift + 1.6, spread * .83, Math.min(1.45, spread), roll(75) < .5 ? 10 : 11)
            continue
        }
        patch(3, drift, spread * .12, Math.min(2.85, spread * 1.94), bed(5), true)
        const lobes = (kind === 'needles' ? 5 : 2) + Math.floor(roll(2) * 3)
        for (let i = 0; i < (high ? lobes : Math.ceil(lobes / 2)); i++) {
            const salt = 10 + i * 8
            const angle = drift + i * 2.4 + roll(salt) * (kind === 'needles' ? .46 : 1.24)
            // Taper both the area and the chance of a dense bed. Farther out,
            // loose leaves can land on the snow without clearing another patch.
            const distance = (kind === 'needles' ? .36 : .26) + .53 * roll(salt + 1)
            const reach = spread * distance
            const density = Math.min(1, (.94 - distance) / .51)
            if (roll(salt + 7) < density) {
                const size = spread * (.76 + roll(salt + 4) * .48) * (.63 + .37 * density)
                patch(salt + 2, angle, reach, size, bed(salt + 5))
                if (high && roll(salt + 6) < .4 * density) {
                    patch(salt + 6, angle + .27, reach + .44, .63 + .23 * spread, 12)
                }
            } else {
                patch(salt + 2, angle, reach, .61 + .24 * spread, roll(salt + 4) < .3 ? 11 : 12)
            }
        }
        patch(72, drift + .58, spread * .86, (1 + roll(74) * .48) * Math.min(1.46, spread), roll(75) < .5 ? 10 : 11)
        if (high && roll(71) < .5) patch(86, drift + 3.21, spread * .96, 1.04 + roll(88) * .48, 11)
        if (high && (kind === 'needles' || roll(76) < .65)) {
            const fronds = (salt: number, angle: number, reach: number, size: number, cell: number) => {
                patch(salt, angle, reach, size * .67, bed(salt))
                patch(salt, angle, reach, size, cell)
            }
            fronds(77, drift - .38, spread * (.69 + .25 * roll(78)), 1.14 + .42 * roll(79), roll(80) < .76 ? FERN : FERN + 1)
            if (kind === 'needles' && roll(89) < .64) {
                fronds(82, drift + 2.6, spread * .86, 1.31, FERN)
                if (roll(90) < .45) fronds(84, drift + (roll(81) < .5 ? 1.27 : 4.35), spread * .76, 1.18, FERN + 1)
            }
        }
    }
    return strips
}
