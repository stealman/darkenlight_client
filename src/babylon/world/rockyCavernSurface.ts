export type CavernTile = number | 'VOID' | 'DEPTHS'
export type CavernDetail = 'LOW' | 'MEDIUM' | 'HIGH'

export interface CavernLayout {
    readonly tiles: readonly (readonly CavernTile[])[]
    readonly seed: number
}

const detailSettings = {
    LOW: {subdivisions: 3, relief: 0.55, rubble: 0.39, mistLayers: 0},
    MEDIUM: {subdivisions: 5, relief: 0.82, rubble: 0.75, mistLayers: 2},
    HIGH: {subdivisions: 10, relief: 1, rubble: 1, mistLayers: 3},
} as const
const SHELL_WIDTH = 3.15
const SHELL_MARGIN = Math.ceil(SHELL_WIDTH)
const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n))
const smooth = (n: number) => { const t = clamp(n); return t * t * (3 - 2 * t) }
const mix = (a: number, b: number, t: number) => a + (b - a) * t

function cavernRandom(x: number, z: number, seed: number) {
    let bits = Math.imul(x + 107, 0x9e3779b1) ^ Math.imul(z + 53, 0x85ebca77) ^ Math.imul(seed, 0xc2b2ae3d)
    bits = Math.imul(bits ^ (bits >>> 16), 0x27d4eb2d)
    return ((bits ^ (bits >>> 15)) >>> 0) / 0x100000000
}

function cavernNoise(x: number, z: number, seed: number) {
    const ix = Math.floor(x), iz = Math.floor(z)
    const u = smooth(x - ix), v = smooth(z - iz)
    return mix(mix(cavernRandom(ix, iz, seed), cavernRandom(ix + 1, iz, seed), u),
        mix(cavernRandom(ix, iz + 1, seed), cavernRandom(ix + 1, iz + 1, seed), u), v)
}

function rockPlane(u: number, v: number, seed: number) {
    const x = Math.floor(u), z = Math.floor(v)
    const a = u - x, b = v - z
    const east = cavernRandom(x + 1, z, seed), north = cavernRandom(x, z + 1, seed)
    return a + b < 1
        ? cavernRandom(x, z, seed) * (1 - a - b) + east * a + north * b
        : cavernRandom(x + 1, z + 1, seed) * (a + b - 1) + east * (1 - b) + north * (1 - a)
}

function cubic(a: number, b: number, c: number, d: number, t: number) {
    const value = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
    return clamp(value, Math.min(b, c), Math.max(b, c))
}

function createCavernContour(tiles: CavernLayout['tiles'], width: number, depth: number) {
    const padding = SHELL_MARGIN + 3
    const stride = depth + padding * 2
    const values = new Float32Array((width + padding * 2) * stride)
    const onFloor = (x: number, z: number) => typeof tiles[x]?.[z] === 'number'
    for (let x = -padding; x < width + padding; x++) {
        for (let z = -padding; z < depth + padding; z++) {
            const floor = onFloor(x, z)
            let nearest = padding * padding
            for (let dx = -padding; dx <= padding; dx++) {
                const x2 = Math.max(0, Math.abs(dx) - 0.5) ** 2
                for (let dz = -padding; dz <= padding; dz++) {
                    const distance = x2 + Math.max(0, Math.abs(dz) - 0.5) ** 2
                    if (distance < nearest && onFloor(x + dx, z + dz) !== floor) nearest = distance
                }
            }
            values[(x + padding) * stride + z + padding] = Math.sqrt(nearest) * (floor ? -1 : 1)
        }
    }
    // Interpolate the signed distance before warping it, so outside corners never trace an individual tile.
    return (x: number, z: number) => {
        const ix = Math.floor(x), iz = Math.floor(z)
        const u = x - ix, v = z - iz
        const base = (ix + padding - 1) * stride + iz + padding - 1
        const row = (offset: number) => {
            const start = base + offset * stride
            return cubic(values[start], values[start + 1], values[start + 2], values[start + 3], v)
        }
        return cubic(row(0), row(1), row(2), row(3), u)
    }
}

function findVoidRegions(tiles: CavernLayout['tiles'], width: number, depth: number) {
    const visited = new Uint8Array(width * depth)
    const visit = (x: number, z: number, region: number[]) => {
        if (x < 0 || z < 0 || x >= width || z >= depth || tiles[x][z] !== 'VOID') return
        const key = x * depth + z
        if (!visited[key]) {
            visited[key] = 1
            region.push(key)
        }
    }
    const flood = (region: number[]) => {
        for (let i = 0; i < region.length; i++) {
            const x = Math.floor(region[i] / depth), z = region[i] % depth
            visit(x - 1, z, region)
            visit(x + 1, z, region)
            visit(x, z - 1, region)
            visit(x, z + 1, region)
        }
    }
    const boundary: number[] = []
    for (let x = 0; x < width; x++) {
        visit(x, 0, boundary)
        visit(x, depth - 1, boundary)
    }
    for (let z = 0; z < depth; z++) {
        visit(0, z, boundary)
        visit(width - 1, z, boundary)
    }
    flood(boundary)
    const exterior = visited.slice()
    const pillars: number[][] = []
    for (let x = 0; x < width; x++) {
        for (let z = 0; z < depth; z++) {
            if (visited[x * depth + z] || tiles[x][z] !== 'VOID') continue
            const pillar: number[] = []
            visit(x, z, pillar)
            flood(pillar)
            pillars.push(pillar)
        }
    }
    return {exterior, pillars}
}

const slabOutline = [
    [-0.91, -0.52], [-0.43, -1.04], [0.46, -0.87], [0.96, -0.31],
    [0.72, 0.66], [0.04, 0.94], [-0.72, 0.68],
] as const

function appendRockSlab(
    positions: number[], indices: number[], surface: number[],
    x: number, y: number, z: number, width: number, depth: number, height: number,
    yaw: number, seed: number, relief: number, damp: number,
) {
    const cos = Math.cos(yaw), sin = Math.sin(yaw)
    const lean = mix(-0.71, 0.71, cavernRandom(0, 501, seed))
    const slide = mix(-0.57, 0.59, cavernRandom(0, 508, seed))
    const taper = mix(0.30, 0.54, cavernRandom(0, 511, seed))
    const highest = Math.floor(cavernRandom(0, 518, seed) * slabOutline.length)
    const rings = [0, 1, 2, 3].map(ring => slabOutline.map(([u, v], side) => {
        const face = cavernRandom(side, 527, seed)
        const foot = cavernRandom(side, 531, seed)
        const flake = cavernRandom(side, 535, seed)
        const crest = (slabOutline.length + side - highest) % slabOutline.length
        const level = [-0.09, mix(0.16, 0.41, face), mix(0.53, 0.70, flake),
            crest < 3 ? mix(0.94, 1.02, foot) : mix(0.78, 0.91, foot)][ring]
        const breadth = [0.91 + foot * 0.20, 0.76 + face * 0.27,
            mix(0.55, 0.87, flake), taper * mix(0.81, 1.23, foot)][ring]
        const chip = ring === 2 ? (flake - 0.5) * 0.26 : 0
        const px = (u * (breadth + chip) + lean * level) * width
        const pz = (v * (breadth - chip) + slide * level) * depth
        return [x + cos * px - sin * pz, y + level * height, z + sin * px + cos * pz]
    }))
    const vertex = (point: readonly number[]) => {
        const index = positions.length / 3
        positions.push(point[0], point[1], point[2])
        surface.push(0, damp, 2, (1 - smooth((point[1] - y) / 0.52)) * 0.78)
        return index
    }
    // Duplicate the face boundaries to preserve the normals of the fractured planes.
    for (let side = 0; side < slabOutline.length; side++) {
        const next = (side + 1) % slabOutline.length
        for (let ring = 0; ring < rings.length - 1; ring++) {
            const points = [rings[ring][side], rings[ring][next], rings[ring + 1][next], rings[ring + 1][side]]
            const [a, b, c, d] = points.map(vertex)
            const chip = cavernRandom(side, ring + 553, seed) - 0.5
            const raised = chip * Math.min(width, depth) * relief * 0.21
            const rx = (points[0][0] + points[1][0]) * 0.5 - x, rz = (points[0][2] + points[1][2]) * 0.5 - z
            const length = Math.hypot(rx, rz) || 1
            const middle = vertex([
                mix((points[0][0] + points[1][0]) * 0.5, (points[2][0] + points[3][0]) * 0.5, 0.43) + rx / length * raised,
                mix((points[0][1] + points[1][1]) * 0.5, (points[2][1] + points[3][1]) * 0.5, 0.43),
                mix((points[0][2] + points[1][2]) * 0.5, (points[2][2] + points[3][2]) * 0.5, 0.43) + rz / length * raised,
            ])
            indices.push(a, b, middle, b, c, middle, c, d, middle, d, a, middle)
        }
    }
    const top = rings[rings.length - 1].map(vertex)
    const base = rings[0].map(vertex)
    for (let i = 1; i < top.length - 1; i++) {
        indices.push(top[0], top[i], top[i + 1], base[0], base[i + 1], base[i])
    }
}

export function buildRockyCavern({tiles, seed}: CavernLayout, detail: CavernDetail) {
    const {subdivisions, relief, rubble, mistLayers} = detailSettings[detail]
    const width = tiles.length, depth = tiles[0]?.length ?? 0
    const {exterior, pillars} = findVoidRegions(tiles, width, depth)
    const contour = createCavernContour(tiles, width, depth)
    const field = (x: number, z: number) => {
        const tileX = Math.round(x), tileZ = Math.round(z)
        const landform = cavernNoise(x * 0.42, z * 0.43, seed) - 0.5
        const bend = cavernNoise(x * 0.27 - z * 0.19, z * 0.29, seed + 4) - 0.5
        const fractureOffset = cavernNoise(x * 1.13 + z * 0.53, z * 0.76, seed + 30) - 0.5
        const lateral = cavernNoise(z * 1.07 - x * 0.24, x * 0.82, seed + 302) - 0.5
        const warpedX = x + landform * 1.34 + fractureOffset * 0.46
        const warpedZ = z + bend * 1.47 + lateral * 0.44
        const signedDistance = contour(warpedX, warpedZ)
        if (signedDistance > SHELL_WIDTH) return
        const distance = Math.max(0, signedDistance)
        const edge = Math.max(0, -signedDistance)
        let nearestFloor = Infinity
        let closestHeight = 0, heightSum = 0, heightWeight = 0
        let sinkWeight = 0, wallWeight = 0, exteriorWeight = 0
        const reach = SHELL_MARGIN + 1
        for (let tx = tileX - reach; tx <= tileX + reach; tx++) {
            const dx = x - tx
            const column = tiles[tx]
            for (let tz = tileZ - reach; tz <= tileZ + reach; tz++) {
                const dz = z - tz
                const entry = column?.[tz]
                const centerDistance2 = dx * dx + dz * dz
                if (typeof entry === 'number') {
                    if (centerDistance2 < nearestFloor) {
                        nearestFloor = centerDistance2
                        closestHeight = entry
                    }
                    const weight = Math.max(0, 1 - centerDistance2 / 9) ** 2
                    heightSum += entry * weight
                    heightWeight += weight
                } else {
                    const weight = Math.max(0, 1 - ((warpedX - tx) ** 2 + (warpedZ - tz) ** 2) / 4.6) ** 2
                    if (entry === 'DEPTHS') sinkWeight += weight
                    else {
                        wallWeight += weight
                        if (entry === undefined || exterior[tx * depth + tz]) exteriorWeight += weight
                    }
                }
            }
        }
        // A compact kernel blends nearby elevations while retaining the nearest lip deep in a wall or pit.
        const floor = heightWeight > 0 ? heightSum / heightWeight : closestHeight
        const pit = sinkWeight > 0 ? smooth(sinkWeight / (sinkWeight + wallWeight)) : 0
        const outerWall = wallWeight > 0 ? exteriorWeight / wallWeight : 0
        const strike = x * 0.48 + z * 0.71 + bend * 0.8
        const dip = z * 0.43 - x * 0.62 + landform * 0.54
        const bedrock = rockPlane(strike * 0.57, dip * 0.67, seed + 193)
        const fault = rockPlane(strike * 1.26 + distance * 0.31, dip * 0.39, seed + 28)
        const crossFault = rockPlane(dip * 1.37 - distance * 0.26, strike * 0.53, seed + 98)
        const seam = clamp(1 - Math.abs(fault - 0.48) * 5.4)
        const split = clamp(1 - Math.abs(crossFault - 0.46) * 4.8)
        const chips = cavernNoise(strike * 3.5 + dip * 0.43, dip * 3.25, seed + 87) - 0.5
        const bank = smooth((distance - 0.12) / 0.80)
        const face = distance / mix(0.95, 1.78, bedrock)
        const shelf = clamp((face - 0.12) / 0.35) * 0.43 + clamp((face - 0.56) / 0.42) * 0.57
        const slope = mix(clamp(face) * smooth(face / 0.15), shelf, smooth((crossFault - 0.20) / 0.53) * 0.94)
        const rise = (3.63 + 2.8 * (bedrock - 0.5) + 1.90 * landform + 1.1 * bend)
            * (slope * 0.82 + smooth(distance / 3.15) * 0.18)
        const slumpField = cavernNoise(strike * 0.93 - dip * 0.29, dip * 0.71, seed + 388)
        const slump = smooth((slumpField - 0.39) / 0.44)
        const shelfDepth = mix(0.16, 0.64, crossFault)
        const drop = smooth((distance - shelfDepth * bedrock) / mix(1.18, 0.57, slump))
        const ledge = smooth(distance / 0.52) * mix(0.12, 0.35, bedrock)
        const fall = (4.02 + landform * 1.26 + bend * 0.82)
            * (drop * (0.80 - bedrock * 0.20) + ledge + smooth(distance / 2.78) * 0.12)
        const rim = 1 - smooth(Math.abs(signedDistance + 0.12) / mix(0.64, 1.63, slump))
        const brokenRim = pit * rim * (fractureOffset * 0.65 + lateral * 0.43
            + Math.max(0, bedrock - 0.48) * 0.91 - slump * 0.98)
        const crags = fractureOffset * 0.67 + chips * 0.35
            - seam * mix(0.20, 0.91, bedrock) - split * smooth((fault - 0.36) / 0.48) * 0.45
        const floorRelief = landform * 0.18 + bend * 0.11
        const y = floor + floorRelief + mix(rise, -fall, pit) + brokenRim + relief * bank * crags
        const darkness = Math.max(smooth((distance - 1.13) / 1.78) * mix(outerWall, 1, pit),
            smooth((distance - 2.65) / 0.43))
        const damp = smooth((cavernNoise(x * 0.49, z * 0.46, seed + 167) - 0.49) / 0.26)
            * Math.max(1 - smooth(edge / 1.9), pit * 0.64)
        const contact = (1 - smooth(edge / 1.05)) * (1 - smooth(distance / 0.4)) * (1 - pit)
            + bank * seam * relief * 0.33
        return {y, floor, darkness, damp, contact, pit, distance, edge}
    }

    const positions: number[] = [], surface: number[] = [], indices: number[] = []
    const mistPositions: number[] = [], mistUvs: number[] = [], mistIndices: number[] = []
    const slab = (x: number, y: number, z: number, w: number, d: number, height: number, yaw: number, salt: number, damp: number) =>
        appendRockSlab(positions, indices, surface, x, y, z, w, d, height, yaw, seed + salt, relief, damp)
    const row = (depth + SHELL_MARGIN * 2) * subdivisions + 1
    const vertices = new Int32Array(((width + SHELL_MARGIN * 2) * subdivisions + 1) * row).fill(-2)
    const vertex = (gx: number, gz: number) => {
        const key = gx * row + gz
        if (vertices[key] !== -2) return vertices[key]
        const x = gx / subdivisions - SHELL_MARGIN - 0.5, z = gz / subdivisions - SHELL_MARGIN - 0.5
        const sample = field(x, z)
        if (!sample) return vertices[key] = -1
        const index = positions.length / 3
        positions.push(x, sample.y, z)
        surface.push(sample.darkness, sample.damp, 0, sample.contact)
        return vertices[key] = index
    }
    const triangle = (a: number, b: number, c: number) => {
        if (a >= 0 && b >= 0 && c >= 0) indices.push(a, b, c)
    }
    const looseRock = (x: number, y: number, z: number, radius: number, height: number, salt: number) => {
        const start = positions.length / 3
        const sides = 5 + Math.floor(cavernRandom(salt, 174, seed) * 3)
        const angle = cavernRandom(salt, 1, seed) * Math.PI * 2
        const leanX = (cavernRandom(salt, 77, seed) - 0.5) * Math.min(height, radius * 2.2)
        const leanZ = (cavernRandom(salt, 78, seed) - 0.5) * Math.min(height, radius * 2.2)
        for (let ring = 0; ring < 3; ring++) {
            const widthFactor = [0.95, 1, 0.21][ring]
            for (let i = 0; i < sides; i++) {
                const a = angle + i / sides * Math.PI * 2 + ring * 0.11
                const r = radius * widthFactor * (0.68 + cavernRandom(salt, i, seed + 25) * 0.61)
                const py = [0, 0.43, 0.93][ring] + (cavernRandom(salt + ring, i, seed + 51) - 0.5) * 0.26
                positions.push(x + r * Math.cos(a) + ring * leanX * 0.5,
                    y + height * py, z + r * Math.sin(a) + ring * leanZ * 0.5)
                surface.push(0, 0, 1, ring === 0 ? 0.48 : 0)
                if (ring) {
                    const lower = start + (ring - 1) * sides
                    const next = (i + 1) % sides
                    indices.push(lower + i, lower + next, lower + sides + i,
                        lower + next, lower + sides + next, lower + sides + i)
                }
            }
        }
        for (let i = 1; i < sides - 1; i++) indices.push(start + 2 * sides, start + 2 * sides + i, start + 2 * sides + i + 1)
    }
    const mist = (x: number, y: number, z: number, radius: number, levels: number) => {
        for (let layer = 0; layer < levels; layer++) {
            const i = mistPositions.length / 3
            const cy = y + 0.19 * layer
            const cx = x - 0.13 * layer
            const cz = z + 0.14 * layer
            mistPositions.push(cx - radius, cy, cz - radius, cx + radius, cy, cz - radius,
                cx - radius, cy, cz + radius, cx + radius, cy, cz + radius)
            mistUvs.push(0, 0, 1, 0, 0, 1, 1, 1)
            mistIndices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2)
        }
    }
    for (let x = -SHELL_MARGIN; x < width + SHELL_MARGIN; x++) {
        for (let z = -SHELL_MARGIN; z < depth + SHELL_MARGIN; z++) {
            const center = field(x, z)
            if (!center && !field(x - 0.5, z - 0.5) && !field(x + 0.5, z - 0.5)
                && !field(x - 0.5, z + 0.5) && !field(x + 0.5, z + 0.5)) continue
            for (let dx = 0; dx < subdivisions; dx++) {
                for (let dz = 0; dz < subdivisions; dz++) {
                    const gx = (x + SHELL_MARGIN) * subdivisions + dx, gz = (z + SHELL_MARGIN) * subdivisions + dz
                    const a = vertex(gx, gz), b = vertex(gx + 1, gz)
                    const c = vertex(gx, gz + 1), d = vertex(gx + 1, gz + 1)
                    if ((gx + gz) % 2) { triangle(a, b, c); triangle(b, d, c) }
                    else { triangle(a, b, d); triangle(a, d, c) }
                }
            }
            if (!center) continue
            const chance = cavernRandom(x, z, seed + 91)
            if (typeof tiles[x]?.[z] === 'number' && chance < rubble * (center.edge < 1.3 ? 0.24 : 0.085)) {
                const cluster = center.edge < 1.4 && chance < 0.1
                for (let i = 0; i < (cluster ? 3 : 1); i++) {
                    const tx = x + (cavernRandom(x, z, seed + i * 7) - 0.5) * 0.76
                    const tz = z + (cavernRandom(x, z, seed + i * 7 + 1) - 0.5) * 0.76
                    const radius = (cluster && i === 0 ? 0.21 : 0.072) + cavernRandom(x, z, seed + i * 7 + 2) * 0.28
                    looseRock(tx, (field(tx, tz)?.y ?? center.y) - radius * 0.21, tz, radius, radius * (0.57 + chance * 3.6),
                        x * depth + z + i * 19)
                }
            }
            if (center.pit < 0.09 && center.distance < 0.22 && center.edge < 0.66
                && chance < rubble * 0.095 && cavernRandom(x, z, seed + 29) > 0.4) {
                const size = cavernRandom(x, z, seed + 19)
                looseRock(x, center.y - 0.13, z, 0.23 + size * 0.25, 0.54 + size * 1.52, x * depth + z + 287)
            }
            if (tiles[x]?.[z] === 'VOID' && exterior[x * depth + z] && center.pit < 0.2
                && center.distance > 0.21 && center.distance < 1.24 && chance < 0.29 * rubble) {
                const nx = contour(x + 0.34, z) - contour(x - 0.34, z)
                const nz = contour(x, z + 0.34) - contour(x, z - 0.34)
                const angle = Math.atan2(nz, nx)
                const size = cavernRandom(x, z, seed + 462)
                slab(x - Math.cos(angle) * 0.24, center.floor - 0.10, z - Math.sin(angle) * 0.24,
                    0.47 + size * 0.62, 0.58 + size * 0.63,
                    Math.max(1.38, center.y - center.floor + 0.41 + size * 1.05),
                    angle + (size - 0.5) * 0.74, x * depth + z + 487, center.damp * 0.78)
            }
            if (mistLayers && center.pit > 0.79 && center.distance >= 0.75 && chance < 0.34) {
                mist(x, Math.min(center.floor - 0.92, center.y + 1.04), z, 1.24 + chance * 3.6, mistLayers)
            } else if (mistLayers === 3 && center.distance < 0.35 && center.edge < 0.85 && center.damp > 0.79 && chance < 0.14) {
                mist(x, center.y + 0.14, z, 0.96 + chance * 3, 2)
            }
        }
    }
    for (const component of pillars) {
        const rocks = component.flatMap(key => {
            const x = Math.floor(key / depth), z = key % depth
            const sample = field(x, z)
            if (!sample || sample.pit > 0.48) return []
            const order = sample.distance + cavernRandom(x, z, seed + 270) * 0.58
            return [{x, z, sample, key, order}]
        }).sort((a, b) => b.order - a.order)
        const center = rocks.shift()
        if (!center) continue
        const extent = Math.sqrt(component.length)
        const size = cavernRandom(center.x, center.z, seed + 551)
        const yaw = (size - 0.5) * Math.PI + 0.46
        const height = Math.min(5.4, 2.12 + extent * 0.60 + size * 0.92)
        slab(center.x, center.sample.floor - 0.20, center.z, Math.min(1.27, 0.48 + extent * 0.15),
            Math.min(1.58, 0.57 + extent * 0.19), height, yaw, center.key + 995, center.sample.damp * 0.40)
        const placed = [center]
        const limit = Math.min(detail === 'LOW' ? 2 : 4, 1 + Math.floor(component.length / 3))
        for (const rock of rocks) {
            if (placed.length >= limit) break
            if (placed.some(other => Math.hypot(rock.x - other.x, rock.z - other.z) < 1.28)) continue
            const variation = cavernRandom(rock.x, rock.z, seed + 559)
            slab(rock.x, rock.sample.floor - 0.19, rock.z, 0.58 + variation * 0.36, 0.73 + variation * 0.32,
                Math.max(rock.sample.y - rock.sample.floor + 0.32, height * (0.30 + variation * 0.30)),
                yaw + (variation - 0.5) * 0.78, rock.key + 1048, rock.sample.damp * 0.55)
            placed.push(rock)
        }
    }
    return {positions, indices, surface, mistPositions, mistUvs, mistIndices, heightAt: (x: number, z: number) => field(x, z)?.y}
}
