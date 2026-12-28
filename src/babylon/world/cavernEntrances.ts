import {cavernTerrainForType, isCavernGap, isCavernWall, type CavernBiome} from '@game/world/cavernTerrain'
import type {CavernPassage} from '@game/world/statics/cavernPassage'
import type {StoneEntranceFacing} from './statics/objects/walls'
import {buildCavernNormals, cavernRandom} from './cavernDecoration'
import type {CavernRockMesh} from './cavernChunks'

type Terrain = ReadonlyArray<ReadonlyArray<{type: number; height: number}>>
type Entrance = {position: {x: number; z: number}; facing: StoneEntranceFacing; status?: {passage?: CavernPassage}}
export type CavernEntrance = {
    x: number; y: number; z: number; dx: number; dz: number; biome: CavernBiome
    approachSign: 1 | -1
    passage?: CavernPassage
    rearWallDistance?: number
}

const tileKey = (x: number, z: number) => `${x};${z}`

export function placeCavernEntrances(map: Terrain, entrances: Iterable<Entrance>) {
    const placements = new Map<string, CavernEntrance>()
    const floors = new Map<string, number>()
    for (const {position, facing, status} of entrances) {
        const dx = facing === '+X' ? 1 : facing === '-X' ? -1 : 0
        const dz = facing === '+Z' ? 1 : facing === '-Z' ? -1 : 0
        if (status?.passage) {
            const x = position.x + 1.5, z = position.z + 1.5
            const tile = map[Math.floor(x + dx * 1.5)]?.[Math.floor(z + dz * 1.5)]
            if (tile) placements.set(tileKey(position.x, position.z), {x, z, y: tile.height, dx, dz,
                approachSign: 1, biome: cavernTerrainForType(tile.type)?.biome ?? 0, passage: status.passage})
            continue
        }
        const x = position.x + (dx ? 0.5 : 1.5)
        const z = position.z + (dx ? 1.5 : 0.5)
        const tileAt = (side: number, depth: number) => {
            const tx = x + side * dz + depth * dx
            const tz = z - side * dx + depth * dz
            return {tx, tz, tile: map[tx]?.[tz]}
        }
        const rowAt = (depth: number) => [-0.5, 0.5].map(side => tileAt(side, depth))
        const openLanes = (depth: number) => rowAt(depth).filter(({tile}) => tile && !isCavernGap(tile.type)).length
        // Nearby cave floor identifies the approach even if the facing points into the wall.
        const approachScore = (sign: number) => 3 * openLanes(1.5 * sign) + openLanes(2.5 * sign)
        const approachSign = approachScore(-1) > approachScore(1) ? -1 : 1
        const passage = [0.5, -0.5].flatMap(rowAt)
        // Prefer the threshold, then the approach. Void tiles have no useful floor level.
        const approach = [0.5, 1.5, -0.5, 2.5].flatMap(depth => rowAt(depth * approachSign))
            .find(({tile}) => tile && !isCavernGap(tile.type))?.tile
        const anchor = map[position.x]?.[position.z]
        const y = approach?.height ?? anchor?.height ?? 0
        let rearWallDistance: number | undefined
        let wall = passage.find(({tile}) => tile && isCavernWall(tile.type))?.tile
        for (const distance of [1.5, 2.5]) {
            const rear = [-1.5, -0.5, 0.5, 1.5].map(side => tileAt(side, -distance * approachSign).tile)
            const rock = rear.filter(tile => tile && isCavernWall(tile.type))
            if (rock.length < 2 || !rear.slice(1, 3).some(tile => tile && isCavernWall(tile.type))) continue
            rearWallDistance = distance
            wall = rock[0]
            break
        }
        const biome = cavernTerrainForType(wall?.type ?? approach?.type ?? anchor?.type ?? 0)?.biome ?? 0
        placements.set(tileKey(position.x, position.z), {x, y, z, dx, dz, biome, approachSign, rearWallDistance})
        if (approach) {
            for (const {tx, tz, tile} of passage) {
                if (tile && isCavernWall(tile.type)) floors.set(tileKey(tx, tz), y)
            }
        }
    }
    return {placements, floors}
}

// Irregular inner and outer profiles of a fractured rock arch. The opening
// covers the two middle lanes and the jambs sit on the two outer lanes.
const opening = [[-1.03, -0.18], [-1.04, 1.38], [-0.86, 1.94], [-0.46, 2.27],
    [0.08, 2.40], [0.56, 2.28], [0.94, 1.94], [1.04, 1.39], [1.04, -0.18]]
const surround = [[-1.98, -0.22], [-1.79, 0.94], [-1.88, 2.07], [-1.10, 2.76],
    [-0.33, 2.84], [0.65, 2.93], [1.68, 2.31], [1.79, 1.51], [1.99, -0.22]]
const wallSurround = [[-2.28, -0.28], [-2.13, 0.66], [-1.67, 1.85], [-1.03, 2.53],
    [-0.28, 2.69], [0.74, 2.64], [1.57, 2.19], [2.01, 1.04], [2.27, -0.28]]

const passageProfile = [[-1.26, -.28], [-1.12, .48], [-.81, .78], [-.49, .85], [-.32, .94], [.11, 1],
    [.34, .91], [.52, .87], [.88, .81], [1.13, .52], [1.21, -.18]]

// Spread the rear seam along the wall rather than continuing the turn of the opening.
const shelfSeam = passageProfile.map(([s]) => ({side: -2 + .06 * Math.sin(s * 5), depth: -1.94 * s - .5}))
type WallJoin = {depth: number; inner: number[]; outer: number[]}
type EntranceRock = CavernEntrance & {join?: WallJoin; shelf?: {height: number; normal: number[]}[]}

const RECESSED_LIP_DEPTH = -0.06
const ENTRANCE_DEPTH_JITTER = 0.14
export const CAVERN_ENTRANCE_RECESSED_FRONT_DEPTH = RECESSED_LIP_DEPTH + ENTRANCE_DEPTH_JITTER

export function joinCavernEntranceToWall(entrance: CavernEntrance, surfaceAt: (x: number, z: number) => number | undefined): EntranceRock {
    const {x, y, z, dx, dz, approachSign, rearWallDistance} = entrance
    if (entrance.passage === 'down') {
        const shelf = shelfSeam.map(({side, depth}, i) => {
            const sx = x + side * dz + depth * dx, sz = z - side * dx + depth * dz
            const height = surfaceAt(sx, sz) ?? y
            // Match the wall's lighting across the seam, including on steep, glossy ice.
            const nx = (surfaceAt(sx - .2, sz) ?? height) - (surfaceAt(sx + .2, sz) ?? height)
            const nz = (surfaceAt(sx, sz - .2) ?? height) - (surfaceAt(sx, sz + .2) ?? height)
            const length = Math.hypot(nx, .4, nz)
            const taper = Math.max(0, passageProfile[i][1])
            return {height: Math.min(height - y - .18, 1.7 * taper - .14), normal: [nx / length, .4 / length, nz / length]}
        })
        return {...entrance, shelf}
    }
    if (rearWallDistance === undefined) return entrance
    let bestCoverage = 0
    let join: WallJoin = {depth: rearWallDistance + 0.68,
        inner: opening.map(([, height]) => Math.max(0.15, height * 0.68)),
        outer: wallSurround.map(([, height]) => Math.max(0.15, height * 0.68))}
    for (const overlap of [1.38, 1.03, 0.68]) {
        const depth = rearWallDistance + overlap
        const heights = (profile: number[][], width: number) => profile.map(([side]) => {
            const sx = x + (side * width * dz - depth * dx) * approachSign
            const sz = z - (side * width * dx + depth * dz) * approachSign
            return surfaceAt(sx, sz)
        })
        const inner = heights(opening, 0.78)
        const outer = heights(wallSurround, 1.09)
        const coverage = [...inner, ...outer].filter(height => height !== undefined).length
        if (coverage <= bestCoverage) continue
        // End both surfaces inside the native rock. A missing edge sample tapers to the floor.
        const buried = (height: number | undefined) => (height ?? y) - y - 0.20
        bestCoverage = coverage
        join = {depth, inner: inner.map(buried), outer: outer.map(buried)}
        if (coverage === inner.length + outer.length) break
    }
    return {...entrance, join}
}

export function buildCavernEntranceRock(entrances: readonly EntranceRock[], originX: number, originZ: number): CavernRockMesh {
    const positions: number[] = [], indices: number[] = [], surface: number[] = [], biomes: number[] = [], edgeNormals: number[] = []
    for (const {x, y, z, dx: facingX, dz: facingZ, approachSign, biome, join, passage, shelf} of entrances) {
        const dx = facingX * approachSign, dz = facingZ * approachSign
        const seed = Math.imul(x * 2, 839) + Math.imul(z * 2, 1543)
        const point = (side: number, height: number, depth: number) =>
            [x - originX + side * dz + depth * dx, y + height, z - originZ - side * dx + depth * dz]
        if (passage) {
            // A low broken shelf closes the far end of the ramp. The uphill mouth sits above the crest.
            const up = passage === 'up'
            const lip = up ? 2.78 : .59
            // The downhill trail hooks around the rock so the overhang doesn't hide the path.
            const arch = (s: number, h: number, d: number) => up
                ? point(s - .18, h, d - .72)
                : point(.2 * s + .98 * d - .60, h, -.98 * s + .2 * d - .20)
            const ring = (radius: number, top: number, depth: number, salt: number) =>
                passageProfile.map(([s, h], i) => arch(s * radius,
                    -1.45 + (top + 1.45) * h + (cavernRandom(i, salt + 7, seed) - .5) * .28,
                    depth + (cavernRandom(i, salt, seed) - .5) * .38))
            const edge = ring(1, lip, 0, 13)
            const ridge = ring(1.46, lip + .51, -.48, 14)
            const back = up ? ring(1.86, .54, -1.54, 15)
                : shelfSeam.map(({side, depth}, i) => point(side, shelf?.[i].height ?? -.18, depth))
            const throat = ring(.84, lip - .24, -1.08, 16)
            const vertex = (p: number[], darkness: number) => {
                const index = positions.length / 3
                positions.push(...p)
                surface.push(darkness, .68, 0, .22)
                biomes.push(biome === 1 ? 255 : 0, biome === 2 ? 255 : 0, biome === 3 ? 255 : 0)
                return index
            }
            const strip = (a: number[], b: number[]) => {
                for (let i = 1; i < a.length; i++) {
                    indices.push(a[i - 1], a[i], b[i], b[i], b[i - 1], a[i - 1])
                }
            }
            const crest = ridge.map(p => vertex(p, 0))
            const rear = back.map((p, i) => {
                const index = vertex(p, 0)
                if (shelf) edgeNormals.push(index * 3, ...shelf[i].normal)
                return index
            })
            if (!up) {
                // Fan out from the narrow rim and round the shoulders before burying them in the terrain.
                const shoulder = ridge.map(([rx, ry, rz], i) => {
                    const [bx, by, bz] = back[i]
                    return vertex([(rx + bx) / 2, ry * .52 + by * .48 + .10, (rz + bz) / 2], .10)
                })
                strip(rear, shoulder)
                strip(shoulder, crest)
            } else strip(rear, crest)
            strip(crest, edge.map(p => vertex(p, biome === 2 ? -.19 : 0)))
            const inner = throat.map(p => vertex(p, up ? .82 : .97))
            strip(edge.map(p => vertex(p, .09)), inner)
            const end = vertex(arch(0, -1.9, -1.2), up ? .93 : 1)
            for (let i = 1; i < inner.length; i++) indices.push(inner[i - 1], inner[i], end)
            if (biome === 2) {
                for (const i of [2, 3, 5, 7, 8]) {
                    const [px, py, pz] = edge[i]
                    const tip = vertex([px + .035, py - .14 - .36 * cavernRandom(i, 44, seed), pz], -.58)
                    const base = Array.from({length: 5}, (_, j) => vertex([px + .077 * Math.cos(j * Math.PI * .4),
                        py + .065, pz + .077 * Math.sin(j * Math.PI * .4)], -.17))
                    for (let j = 0; j < 5; j++) indices.push(base[j], base[(j + 1) % 5], tip)
                }
            }
            continue
        }
        const brokenDepth = (i: number, depth: number) =>
            depth + (cavernRandom(i, depth < 0 ? 123 : 71, seed) - 0.5) * (2 * ENTRANCE_DEPTH_JITTER)
        const shoulders = join ? wallSurround : surround
        const inner = opening.map(([side, height], i) => point(side, height,
            brokenDepth(i, join ? RECESSED_LIP_DEPTH : 0.87)))
        const outer = shoulders.map(([side, height], i) => point(side, height,
            brokenDepth(i + 9, join ? -0.60 - Math.max(0, Math.abs(side) - 1.1) * 0.34 : 0.55)))
        const innerRear = opening.map(([side, height], i) => point(side, height, brokenDepth(i, -0.88)))
        const outerRear = shoulders.map(([side, height], i) => join
            ? point(side * 1.08, height * 0.97, brokenDepth(i + 9, -1.29))
            : point(side, height, brokenDepth(i + 9, -0.94)))
        const innerWall = join && opening.map(([side], i) => point(side * 0.78, join.inner[i], -join.depth))
        const outerWall = join && shoulders.map(([side], i) => point(side * 1.09, join.outer[i], -join.depth))
        const quad = (a: number[], b: number[], c: number[], d: number[], ridge = 0, contact = 0.22) => {
            const index = positions.length / 3
            const points = [a, b, c, d]
            if (ridge) points.push([(a[0] + b[0] + c[0] + d[0]) / 4 + ridge * dx,
                (a[1] + b[1] + c[1] + d[1]) / 4 - 0.09, (a[2] + b[2] + c[2] + d[2]) / 4 + ridge * dz])
            for (const p of points) {
                positions.push(...p)
                surface.push(0, 0.16, join ? 0 : 2, p[1] < y + 0.1 ? 0.72 : contact)
                biomes.push(biome === 1 ? 255 : 0, biome === 2 ? 255 : 0, biome === 3 ? 255 : 0)
            }
            if (ridge) {
                for (let i = 0; i < 4; i++) indices.push(index + i, index + (i + 1) % 4, index + 4)
            } else {
                indices.push(index, index + 1, index + 2, index, index + 2, index + 3)
            }
        }
        for (let i = 0; i < opening.length - 1; i++) {
            const j = i + 1
            const ridge = 0.10 + cavernRandom(i, 291, seed) * 0.17
            quad(outer[i], outer[j], inner[j], inner[i], ridge)
            quad(inner[i], inner[j], innerRear[j], innerRear[i])
            quad(outerRear[i], outerRear[j], outer[j], outer[i])
            if (innerWall && outerWall) {
                quad(innerRear[i], innerRear[j], innerWall[j], innerWall[i], 0, 0.63)
                quad(outerWall[i], outerWall[j], outerRear[j], outerRear[i])
            } else {
                quad(innerRear[i], innerRear[j], outerRear[j], outerRear[i], -ridge * 0.68)
            }
        }
    }
    const IndexArray = positions.length / 3 <= 65536 ? Uint16Array : Uint32Array
    return {
        positions: new Float32Array(positions), indices: new IndexArray(indices),
        normals: buildCavernNormals(positions, indices, edgeNormals), surface: new Float32Array(surface),
        ranges: new Float32Array(0), biomeWeights: new Uint8Array(biomes),
    }
}
