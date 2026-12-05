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

function addOrbWeb(lines: CavernWebPoint[][], point: (x: number, y: number, depth?: number) => CavernWebPoint,
    cx: number, cy: number, radiusX: number, radiusY: number, density: number, salt: number) {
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
        lines.push(curvedLine(point(hubX, hubY, 0.025), edge, sag, 3))
    }
    for (let ring = 1; ring <= rings; ring++) {
        const radius = (ring - 0.35 + cavernWebRandom(salt, ring, 13) * 0.66) / (rings + 0.35)
        let strand: CavernWebPoint[] = []
        for (let spoke = 0; spoke <= spokes; spoke++) {
            const index = (tearCenter + spoke) % spokes
            const ray = rays[index]
            const reach = radius * (0.91 + cavernWebRandom(salt + ring, index, 8) * 0.18)
            if (reach > ray.limit) {
                if (strand.length > 1) lines.push(strand)
                strand = []
                continue
            }
            strand.push(point(hubX + ray.x * reach, hubY + ray.y * reach, 0.02 + ring * 0.003))
        }
        if (strand.length > 1) lines.push(strand)
    }
}

function addCornerSheet(lines: CavernWebPoint[][], point: (x: number, y: number, depth?: number) => CavernWebPoint,
    anchorX: number, anchorY: number, edgeX: number, lowY: number, highY: number, density: number, salt: number) {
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
        lines.push(curvedLine(sheetPoint(0, t), sheetPoint(reach, t), sag, 5))
    }
    const cross = Math.max(3, Math.round(4 * density))
    for (let row = 1; row <= cross; row++) {
        const reach = (row + (cavernWebRandom(salt, row, 18) - 0.5) * 0.52) / (cross + 1)
        const sag = height * (0.025 + cavernWebRandom(salt, row, 19) * 0.08)
        if (reach < 0.45) {
            lines.push(curvedLine(sheetPoint(reach, 0), sheetPoint(reach, 1), sag, 4))
        } else {
            const gap = 0.12 + cavernWebRandom(salt, row, 20) * 0.10
            lines.push(curvedLine(sheetPoint(reach, 0), sheetPoint(reach, tear - gap), sag, 2))
            lines.push(curvedLine(sheetPoint(reach, tear + gap), sheetPoint(reach, 1), sag, 2))
        }
    }
}

export function appendCavernWebCluster(lines: CavernWebPoint[][], heightAt: CavernWebHeightAt, data: CavernWebClusterData) {
    const firstLine = lines.length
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

    const salt = data.seed + data.salt * 101
    const variant = Math.floor(cavernWebRandom(data.seed, data.salt, 45) * 4)
    if (variant === 0) {
        addOrbWeb(lines, point, -width * 0.04, height * 0.48, width * 0.29, height * 0.34, data.density, salt)
        addCornerSheet(lines, point, width * 0.43, height * 0.69, width * 0.20,
            height * 0.16, height * 0.47, data.density * 0.72, salt + 11)
        lines.push(curvedLine(point(-width * 0.48, height * 0.88), point(-width * 0.22, height * 0.61), height * 0.08, 7))
        lines.push(curvedLine(point(width * 0.48, height * 0.72), point(width * 0.22, height * 0.53), height * 0.12, 8))
        lines.push(curvedLine(point(-width * 0.30, height * 0.18), point(width * 0.34, height * 0.16), height * 0.13, 9))
    } else if (variant === 1) {
        addOrbWeb(lines, point, -width * 0.23, height * 0.55, width * 0.20, height * 0.27, data.density * 0.93, salt)
        addOrbWeb(lines, point, width * 0.26, height * 0.34, width * 0.16, height * 0.22, data.density * 0.84, salt + 37)
        lines.push(curvedLine(point(-width * 0.49, height * 0.91), point(width * 0.45, height * 0.72), height * 0.23, 14))
        lines.push(curvedLine(point(-width * 0.35, height * 0.28), point(width * 0.47, height * 0.19), height * 0.15, 12))
        lines.push(curvedLine(point(-width * 0.06, height * 0.83), point(width * 0.41, height * 0.49), height * 0.12, 9))
    } else if (variant === 2) {
        addCornerSheet(lines, point, -width * 0.52, height * 0.91, width * 0.09,
            height * 0.08, height * 0.69, data.density * 1.08, salt)
        addOrbWeb(lines, point, width * 0.27, height * 0.38, width * 0.16, height * 0.23, data.density * 0.86, salt + 19)
        lines.push(curvedLine(point(-width * 0.51, height * 0.93), point(width * 0.46, height * 0.77), height * 0.20, 13))
        lines.push(curvedLine(point(-width * 0.20, height * 0.15), point(width * 0.46, height * 0.12), height * 0.12, 10))
    } else {
        addCornerSheet(lines, point, -width * 0.48, height * 0.82, -width * 0.05,
            height * 0.11, height * 0.56, data.density, salt)
        addCornerSheet(lines, point, width * 0.50, height * 0.69, width * 0.10,
            height * 0.06, height * 0.48, data.density * 0.88, salt + 53)
        addOrbWeb(lines, point, width * 0.02, height * 0.32, width * 0.12, height * 0.17, data.density * 0.78, salt + 71)
        lines.push(curvedLine(point(-width * 0.48, height * 0.84), point(width * 0.48, height * 0.71), height * 0.26, 15))
    }

    // Sample the final strand positions, including sag between the web's anchors.
    for (let i = firstLine; i < lines.length; i++) {
        for (const point of lines[i]) {
            const rock = heightAt(point.x, point.z)
            if (rock !== undefined) point.y = Math.max(point.y, rock + 0.03)
        }
    }
}
