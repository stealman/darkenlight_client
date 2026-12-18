export interface CavernWebPoint {x: number; y: number; z: number}
export type CavernWebHeightAt = (x: number, z: number) => number | undefined

export interface CavernWebClusterData {
    x: number
    y: number
    z: number
    yaw: number
    scale: number
    density: number
    seed: number
    salt: number
    fixedScale?: boolean
    nest?: boolean
    withinNest?: (point: CavernWebPoint) => boolean
}

export function cavernWebRandom(seed: number, a: number, b: number) {
    let bits = Math.imul(a + 107, 0x9e3779b1) ^ Math.imul(b + 53, 0x85ebca77) ^ Math.imul(seed, 0xc2b2ae3d)
    bits = Math.imul(bits ^ (bits >>> 16), 0x27d4eb2d)
    return ((bits ^ (bits >>> 15)) >>> 0) / 0x100000000
}

function curvedLine(from: CavernWebPoint, to: CavernWebPoint, sag: number, segments: number) {
    const points: CavernWebPoint[] = []
    for (let i = 0; i <= segments; i++) {
        const t = i / segments
        points.push({
            x: from.x + (to.x - from.x) * t,
            y: from.y + (to.y - from.y) * t - Math.sin(t * Math.PI) * sag,
            z: from.z + (to.z - from.z) * t,
        })
    }
    return points
}

type WebPointAt = (x: number, y: number, depth?: number) => CavernWebPoint
const MAX_SUPPORT_LENGTH = 1.4

function orbWeb(point: WebPointAt,
    cx: number, cy: number, radiusX: number, radiusY: number, density: number, salt: number) {
    const frame: CavernWebPoint[][] = [], threads: CavernWebPoint[][] = []
    const spokes = Math.max(16, Math.round(20 * density))
    const rings = Math.max(6, Math.round(9 * density))
    const hubX = cx + (cavernWebRandom(salt, 1, 1) - 0.5) * radiusX * 0.22
    const hubY = cy + (cavernWebRandom(salt, 2, 1) - 0.5) * radiusY * 0.22
    const warpPhase = cavernWebRandom(salt, 7, 7) * Math.PI * 2
    const tearCenter = Math.floor(cavernWebRandom(salt, 7, 11) * spokes)
    const tearWidth = 0.13 + cavernWebRandom(salt, 7, 12) * 0.15
    const rays = Array.from({length: spokes}, (_, spoke) => {
        const angle = spoke / spokes * Math.PI * 2 + (cavernWebRandom(salt, spoke, 3) - 0.5) * 0.14
        const offset = Math.abs(spoke - tearCenter)
        const distance = Math.min(offset, spokes - offset) / spokes
        // Cut a whole sector back toward the hub, with an uneven fringe around the tear.
        const tear = Math.max(0, 1 - distance / tearWidth)
        const warp = Math.sin(angle * 2 + warpPhase) * 0.17 + Math.sin(angle * 3 - warpPhase * 0.7) * 0.08
        return {
            x: Math.cos(angle) * radiusX * (0.94 + warp),
            y: Math.sin(angle) * radiusY * (0.94 + warp),
            limit: Math.min(1, 1.03 - tear * 0.82 - cavernWebRandom(salt, spoke, 4) * 0.16),
        }
    })
    for (const [spoke, ray] of rays.entries()) {
        if (ray.limit < 0.38 && cavernWebRandom(salt, spoke, 5) < 0.55) continue
        const edge = point(hubX + ray.x * ray.limit, hubY + ray.y * ray.limit, 0.025)
        const sag = radiusY * (0.025 + cavernWebRandom(salt, spoke, 6) * 0.09)
        frame.push(curvedLine(point(hubX, hubY, 0.025), edge, sag, 3))
    }
    for (let ring = 1; ring <= rings; ring++) {
        const radius = (ring - 0.35 + cavernWebRandom(salt, ring, 13) * 0.66) / (rings + 0.35)
        let strand: CavernWebPoint[] = []
        for (let spoke = 0; spoke <= spokes; spoke++) {
            const index = (tearCenter + spoke) % spokes
            const ray = rays[index]
            const reach = radius * (0.91 + cavernWebRandom(salt + ring, index, 8) * 0.18)
            if (reach > ray.limit) {
                if (strand.length > 1) threads.push(strand)
                strand = []
                continue
            }
            strand.push(point(hubX + ray.x * reach, hubY + ray.y * reach, 0.02 + ring * 0.003))
        }
        if (strand.length > 1) threads.push(strand)
    }
    return {frame, threads}
}

function cornerSheet(point: WebPointAt,
    anchorX: number, anchorY: number, edgeX: number, lowY: number, highY: number, density: number, salt: number) {
    const frame: CavernWebPoint[][] = [], threads: CavernWebPoint[][] = []
    const strands = Math.max(5, Math.round(7 * density))
    const tear = 0.28 + cavernWebRandom(salt, 1, 14) * 0.44
    const height = highY - lowY
    const sheetPoint = (reach: number, t: number) => point(
        anchorX + (edgeX - anchorX) * reach,
        anchorY + (lowY + height * t - anchorY) * reach, 0.035,
    )
    for (let i = 0; i <= strands; i++) {
        const t = (i + (i > 0 && i < strands ? (cavernWebRandom(salt, i, 15) - 0.5) * 0.65 : 0)) / strands
        const torn = Math.abs(t - tear) < 0.17
        const reach = torn ? 0.39 + cavernWebRandom(salt, i, 16) * 0.17 : 1 - cavernWebRandom(salt, i, 16) * 0.10
        const sag = height * (0.07 + cavernWebRandom(salt, i, 17) * 0.23)
        frame.push(curvedLine(sheetPoint(0, t), sheetPoint(reach, t), sag, 5))
    }
    // Follow the sag of both outer strands so even the torn cross threads
    // have a connected end.
    const edgeAt = (line: CavernWebPoint[], reach: number) => {
        const offset = (line.length - 1) * reach
        const i = Math.floor(offset), t = offset - i
        const a = line[i], b = line[i + 1]
        return {x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t}
    }
    const cross = Math.max(3, Math.round(4 * density))
    for (let row = 1; row <= cross; row++) {
        const reach = (row + (cavernWebRandom(salt, row, 18) - 0.5) * 0.52) / (cross + 1)
        const sag = height * (0.025 + cavernWebRandom(salt, row, 19) * 0.08)
        const lower = edgeAt(frame[0], reach), upper = edgeAt(frame[strands], reach)
        if (reach < 0.45) {
            threads.push(curvedLine(lower, upper, sag, 4))
        } else {
            const gap = 0.12 + cavernWebRandom(salt, row, 20) * 0.10
            threads.push(curvedLine(lower, sheetPoint(reach, tear - gap), sag, 2))
            threads.push(curvedLine(sheetPoint(reach, tear + gap), upper, sag, 2))
        }
    }
    return {frame, threads}
}

export function appendCavernWebCluster(lines: CavernWebPoint[][], heightAt: CavernWebHeightAt, data: CavernWebClusterData) {
    const wallX = Math.cos(data.yaw), wallZ = Math.sin(data.yaw)
    const inwardX = -wallX, inwardZ = -wallZ
    const tangentX = -wallZ, tangentZ = wallX
    const sizeRoll = cavernWebRandom(data.seed, data.salt, 40)
    const sizeClass = data.fixedScale ? 1 : data.salt === 0 ? 1
        : sizeRoll < 0.68 ? 0.36 + cavernWebRandom(data.seed, data.salt, 46) * 0.22
            : sizeRoll < 0.91 ? 0.62 + cavernWebRandom(data.seed, data.salt, 47) * 0.20
                : 0.90 + cavernWebRandom(data.seed, data.salt, 48) * 0.12
    const scale = data.scale * sizeClass * (0.88 + cavernWebRandom(data.seed, data.salt, 41) * 0.25)
    const width = (2.75 + cavernWebRandom(data.seed, data.salt, 42) * 1.05) * scale * (data.nest ? 1.2 : 1)
    const height = (1.72 + cavernWebRandom(data.seed, data.salt, 43) * 0.62) * scale
    const originX = data.x + inwardX * 0.32
    const originZ = data.z + inwardZ * 0.32
    const wallBaseReach = sizeClass < 0.60 ? 0.76 + cavernWebRandom(data.seed, data.salt, 49) * 0.26
        : sizeClass < 0.86 ? 0.38 + cavernWebRandom(data.seed, data.salt, 49) * 0.18 : 0.12
    const lowerSurfaceY = heightAt(originX + wallX * wallBaseReach, originZ + wallZ * wallBaseReach) ?? data.y
    const upperReach = wallBaseReach + 2.18 * scale
    const upperSurfaceY = heightAt(originX + wallX * upperReach, originZ + wallZ * upperReach) ?? lowerSurfaceY + height
    const point = (x: number, y: number, lift = 0): CavernWebPoint => {
        const climb = Math.max(0, Math.min(1, y / height))
        const wallReach = wallBaseReach + climb * 2.18 * scale
        const surfaceX = originX + tangentX * x + wallX * wallReach
        const surfaceZ = originZ + tangentZ * x + wallZ * wallReach
        const surfaceY = heightAt(surfaceX, surfaceZ) ?? data.y + y
        const supportY = lowerSurfaceY + (upperSurfaceY - lowerSurfaceY) * climb
        const broadShape = supportY * 0.76 + surfaceY * 0.24
        const arch = Math.sin(climb * Math.PI)
        const bridgeLift = arch * (0.10 + 0.10 * scale + (data.nest ? 0.32 : 0))
        // Nest strands hang into the room while their upper tips stay at the rock.
        const clearance = 0.09 + (data.nest ? (1 - climb) * 0.58 + arch * 0.28 : 0)
        return {x: surfaceX - wallX * clearance,
            y: Math.max(broadShape + bridgeLift, surfaceY + 0.025) + lift,
            z: surfaceZ - wallZ * clearance}
    }

    // Keep the body clear of the rock, including the sag between the ends of each strand.
    const liftFromRock = (p: CavernWebPoint) => {
        const rock = heightAt(p.x, p.z)
        if (rock !== undefined) p.y = Math.max(p.y, rock + 0.03)
    }
    const clearRock = (line: CavernWebPoint[]) => {
        for (const p of line) liftFromRock(p)
        return !data.withinNest || line.every(data.withinNest)
    }

    // Search a fan towards the wall. A floor contact below the rim cannot
    // carry the top of a web, even when it is the closest surface.
    const upperAnchor = (tip: CavernWebPoint, side: number, minY: number, other?: CavernWebPoint) => {
        let best: CavernWebPoint | undefined
        let score = Infinity
        const reach = other ? MAX_SUPPORT_LENGTH : 0.45 + scale * 2.45
        for (const spread of [0.55, 0.25, 0.85, 0, -0.35, -0.75, -1.2, 1.2]) {
            const dx = Math.cos(data.yaw + side * spread), dz = Math.sin(data.yaw + side * spread)
            for (let step = 1; step <= 20; step++) {
                const distance = reach * step / 20
                const x = tip.x + dx * distance, z = tip.z + dz * distance
                const y = heightAt(x, z)
                if (y === undefined || y < minY) continue
                if (other && Math.hypot(x - other.x, z - other.z) < scale * 0.5) break
                const length = Math.hypot(distance, y - tip.y)
                if (other && length > MAX_SUPPORT_LENGTH) break
                const cost = length + Math.abs(y - tip.y - 0.45 * distance) * 0.25
                    + Math.abs(spread - 0.55) * scale * 0.24
                if (cost < score) {
                    best = {x, y, z}
                    score = cost
                }
                break
            }
        }
        return best
    }

    const junctions: CavernWebPoint[] = []
    const suspend = ({frame, threads}: {frame: CavernWebPoint[][]; threads: CavernWebPoint[][]}, moved = false) => {
        // Clip the nest first. Only the upper supports may extend beyond it to reach the wall.
        const spokes = frame.filter(clearRock)
        if (!spokes.length) return
        const cross = threads.filter(clearRock)
        const ends = spokes.map(line => line[line.length - 1])
        ends.push(spokes[0][0]) // Shared hub or corner apex.
        const attach = (tip: CavernWebPoint, anchor: CavernWebPoint) => {
            const index = ends.indexOf(tip)
            // A single continuation of the spoke, with less slack on steep runs.
            const span = Math.hypot(anchor.x - tip.x, anchor.z - tip.z)
            const sag = Math.min(span * (0.04 + 0.035 * cavernWebRandom(salt, index, 55)), Math.abs(anchor.y - tip.y) * 0.28)
            const [, near, far] = curvedLine(tip, anchor, sag, 3)
            liftFromRock(near)
            liftFromRock(far)
            if (index === spokes.length) spokes[0].unshift(anchor, far, near)
            else spokes[index].push(near, far, anchor)
        }
        const top = ends.reduce((a, b) => a.y > b.y ? a : b)
        let highest = top.y
        for (const line of spokes) for (const p of line) highest = Math.max(highest, p.y)
        for (const line of cross) for (const p of line) highest = Math.max(highest, p.y)
        const lateral = (p: CavernWebPoint) => (p.x - top.x) * tangentX + (p.z - top.z) * tangentZ
        const side = lateral(top === spokes[0][0] ? ends[0] : spokes[0][0]) > 0 ? -1 : 1
        const upper = upperAnchor(top, side, highest + scale * 0.12)
        if (!upper) return
        // Move the whole web towards a distant support, then recheck clearance
        // and all anchors against the new patch of rock.
        const length = Math.hypot(upper.x - top.x, upper.y - top.y, upper.z - top.z)
        if (length > MAX_SUPPORT_LENGTH) {
            if (moved) return
            const shift = 1 - MAX_SUPPORT_LENGTH * 0.88 / length
            const dx = (upper.x - top.x) * shift, dz = (upper.z - top.z) * shift
            for (const line of [...spokes, ...cross]) for (const p of line) {
                p.x += dx
                p.z += dz
            }
            suspend({frame: spokes, threads: cross}, true)
            return
        }
        attach(top, upper)

        const others = ends.filter(p => p !== top)
        const lower = others.reduce((a, b) => a.y < b.y ? a : b)
        let anchored = false
        for (const offset of [0.38, 0.2, 0]) {
            const x = lower.x - wallX * scale * offset, z = lower.z - wallZ * scale * offset
            const y = heightAt(x, z)
            if (y === undefined || y >= lower.y || Math.hypot(x - upper.x, z - upper.z) < scale * 0.32) continue
            if (Math.hypot(scale * offset, y - lower.y) > MAX_SUPPORT_LENGTH) continue
            const foot = {x, y, z}
            if (data.withinNest && !data.withinNest(foot)) continue
            attach(lower, foot)
            anchored = true
            break
        }

        const opposite = others.filter(p => p !== lower)
        if (opposite.length) {
            const rank = (p: CavernWebPoint) => p.y - side * lateral(p) * 0.85
            const tip = opposite.reduce((a, b) => rank(a) > rank(b) ? a : b)
            const support = upperAnchor(tip, -side, tip.y + scale * 0.1, upper)
            if (support) {
                attach(tip, support)
                anchored = true
            }
        }
        if (!anchored) return
        lines.push(...spokes, ...cross)
        junctions.push(...ends)
    }

    // Drape the long connecting strands between existing spokes.
    const nearest = (p: CavernWebPoint, from?: CavernWebPoint) => {
        let best: CavernWebPoint | undefined
        let distance = Infinity
        for (const q of junctions) {
            if (from && Math.hypot(q.x - from.x, q.z - from.z) < scale * 0.35) continue
            const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2 + (p.z - q.z) ** 2
            if (d >= distance) continue
            best = q
            distance = d
        }
        return best
    }
    const span = (from: CavernWebPoint, to: CavernWebPoint, sag: number, segments: number) => {
        const start = nearest(from), end = nearest(to, start)
        if (!start || !end) return
        const line = curvedLine(start, end, sag, segments)
        if (clearRock(line)) lines.push(line)
    }

    const salt = data.seed + data.salt * 101
    const variant = Math.floor(cavernWebRandom(data.seed, data.salt, 45) * 4)
    if (variant === 0) {
        suspend(orbWeb(point, -width * 0.04, height * 0.48, width * 0.29, height * 0.34, data.density, salt))
        suspend(cornerSheet(point, width * 0.43, height * 0.69, width * 0.20,
            height * 0.16, height * 0.47, data.density * 0.72, salt + 11))
        span(point(-width * 0.48, height * 0.88), point(-width * 0.22, height * 0.61), height * 0.08, 7)
        span(point(width * 0.48, height * 0.72), point(width * 0.22, height * 0.53), height * 0.12, 8)
        span(point(-width * 0.30, height * 0.18), point(width * 0.34, height * 0.16), height * 0.13, 9)
    } else if (variant === 1) {
        suspend(orbWeb(point, -width * 0.23, height * 0.55, width * 0.20, height * 0.27, data.density * 0.93, salt))
        suspend(orbWeb(point, width * 0.26, height * 0.34, width * 0.16, height * 0.22, data.density * 0.84, salt + 37))
        span(point(-width * 0.49, height * 0.91), point(width * 0.45, height * 0.72), height * 0.23, 14)
        span(point(-width * 0.35, height * 0.28), point(width * 0.47, height * 0.19), height * 0.15, 12)
        span(point(-width * 0.06, height * 0.83), point(width * 0.41, height * 0.49), height * 0.12, 9)
    } else if (variant === 2) {
        suspend(cornerSheet(point, -width * 0.52, height * 0.91, width * 0.09,
            height * 0.08, height * 0.69, data.density * 1.08, salt))
        suspend(orbWeb(point, width * 0.27, height * 0.38, width * 0.16, height * 0.23, data.density * 0.86, salt + 19))
        span(point(-width * 0.51, height * 0.93), point(width * 0.46, height * 0.77), height * 0.20, 13)
        span(point(-width * 0.20, height * 0.15), point(width * 0.46, height * 0.12), height * 0.12, 10)
    } else {
        suspend(cornerSheet(point, -width * 0.48, height * 0.82, -width * 0.05,
            height * 0.11, height * 0.56, data.density, salt))
        suspend(cornerSheet(point, width * 0.50, height * 0.69, width * 0.10,
            height * 0.06, height * 0.48, data.density * 0.88, salt + 53))
        suspend(orbWeb(point, width * 0.02, height * 0.32, width * 0.12, height * 0.17, data.density * 0.78, salt + 71))
        span(point(-width * 0.48, height * 0.84), point(width * 0.48, height * 0.71), height * 0.26, 15)
    }
}
