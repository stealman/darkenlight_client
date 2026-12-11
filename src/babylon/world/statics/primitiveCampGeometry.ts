import { Color3, Vector3, VertexData } from '@babylonjs/core'
import { primitiveDwellings, PRIMITIVE_ENTRANCE_WIDTH, PRIMITIVE_LODGE, PRIMITIVE_TEEPEE,
    TEEPEE_ENTRANCE_WIDTH, TEEPEE_RADIUS, TEEPEE_RING, type PrimitiveDwellingType } from '@game/world/buildings/primitiveDwelling'
import { visitLanternFrame } from './lanternFrame'
import { hasPrimitiveCampRoof, LEGACY_PRIMITIVE_CAMP_SUPPLIES, PrimitiveCamp, type PrimitiveCampId } from '@game/world/statics/primitiveCamp'

type Point = readonly [number, number, number]
type Surface = readonly [string, number]
const teepeePeak = {x: -.15, z: -.07}
const teepeeEntranceTop = .594
const wood: Surface = ['#594334', 0]
const bark: Surface = ['#413025', 0]
const paleWood: Surface = ['#926b48', 0]
const cut: Surface = ['#ad8054', 1]
const weatheredWood: Surface = ['#927d67', 6]
const weatheredPaleWood: Surface = ['#a5937d', 6]
const weatheredOldWood: Surface = ['#857361', 6]
const weatheredCut: Surface = ['#ad987c', 1]
const rope: Surface = ['#ae8960', 4]
const metal: Surface = ['#373033', 5]
const bone: Surface = ['#ddd2af', 5]
const dark: Surface = ['#2d2420', 5]
export const CAMP_LEATHER_SURFACE = 2.25
export const CAMP_CERAMIC_SURFACE = 5.25
const brickHide: Surface = ['#735047', CAMP_LEATHER_SURFACE]
const canvas: Surface = ['#9b8067', CAMP_LEATHER_SURFACE]
const fur: Surface = ['#665448', 2]
const hides = [brickHide, canvas, fur, ['#ab947c', 2], ['#695247', 2], ['#9a7354', CAMP_LEATHER_SURFACE]] as const
const TAU = Math.PI * 2
const dwellingHideDetail = {
    high: {
        wall: [22, 8], roof: [10, 5], eave: [12, 8], entrance: [15, 7], rugRings: 4,
        bed: {bedding: [10, 9], blanket: [10, 7], bowedRails: true, pillowBase: true},
        teepee: {wall: [10, 7], middle: [9, 5], crown: [8, 4]},
    },
    medium: {
        wall: [16, 7], roof: [8, 4], eave: [10, 6], entrance: [12, 5], rugRings: 3,
        bed: {bedding: [8, 5], blanket: [6, 4], bowedRails: false, pillowBase: true},
        teepee: {wall: [8, 5], middle: [7, 4], crown: [6, 3]},
    },
    low: {
        wall: [12, 6], roof: [6, 3], eave: [9, 5], entrance: [10, 4], rugRings: 2,
        bed: {bedding: [5, 3], blanket: [4, 3], bowedRails: false, pillowBase: false},
        teepee: {wall: [7, 4], middle: [6, 3], crown: [5, 2]},
    },
} as const

// Pack the roof rows closer to the ends, where the hides curl and hang over the frame.
const roofedCampHideDetail = {
    high: {
        roof: [13, [0, 1/12, 2/12, 4/12, .5, 8/12, 10/12, 11/12, 1]],
        leanToEdge: [11, [0, 1/8, 2/8, .5, 6/8, 7/8, 1]], leanToInner: [8, 4], curtain: [15, 5],
    },
    medium: {
        roof: [10, [0, .09, .22, .5, .78, .91, 1]], leanToEdge: [9, 5], leanToInner: [7, 4], curtain: [11, 4],
    },
    low: {
        roof: [8, [0, .13, .5, .87, 1]], leanToEdge: [7, 4], leanToInner: [6, 3], curtain: [8, 3],
    },
} as const

function campGeometryDetail(sides: number) {
    return sides <= 4 ? 'low' : sides <= 6 ? 'medium' : 'high'
}

export const campFenceVariants = {rails: 3, hide: 4, broken: 5} as const
export const FALLEN_FENCE_WOOD_PART = -1
export const FIRST_FENCE_POST_PART = 1
export const WIND_CLOTH_PART = -2
export const LEAN_TO_ROOF_PART = 1
export const TEEPEE_LANTERN_MOUNT = [.73, 1.80, 1.40] as const

type TimberSweep = {bow: number, rise: number, twist: number}
type StraightTimberProfile = 'straight' | 'straightWithoutCaps'

function isTimber(surface: Surface) {
    return surface[1] === 0 || surface[1] === 6
}

function timberEnd(surface: Surface) {
    return surface[1] === 6 ? weatheredCut : surface[1] === 0 ? cut : surface
}

function woodPoint(center: Vector3, u: Vector3, v: Vector3, axis: Vector3, x: number, z: number, along: number): Point {
    return [center.x + u.x*x + v.x*z + axis.x*along, center.y + u.y*x + v.y*z + axis.y*along,
        center.z + u.z*x + v.z*z + axis.z*along]
}

function hideNotch(index: number, segments: number, phase: number) {
    if (index === 0 || index === segments) return 0
    const depth = index % 2 === 0 ? .022 : .156
    return .023 + depth * (.63 + .37 * Math.sin(index * 2.71 + phase)) + .019 * Math.sin(index * 1.17 - phase)
}

function hideRectangle(x: number, z: number) {
    return [[-x, z], [-x, -z], [x, -z], [x, z]] as const
}

class CampGeometry {
    readonly positions: number[] = []
    readonly indices: number[] = []
    readonly colors: number[] = []
    readonly uvs: number[] = []
    readonly parts: number[] = []
    part = 0
    private randomState: number
    private timberState: number

    constructor(seed: number, readonly sides: number, private readonly straightTimber = false) {
        this.randomState = seed
        this.timberState = (seed ^ 0x7a64fc31) >>> 0
    }

    private timberOffset(range: number) {
        this.timberState = (Math.imul(this.timberState, 1664525) + 1013904223) >>> 0
        return (this.timberState / 0x80000000 - 1) * range
    }

    random() {
        this.randomState = (Math.imul(this.randomState, 1664525) + 1013904223) >>> 0
        return this.randomState / 0x100000000
    }

    uneven(range: number) { return (this.random() - 0.5) * 2 * range }

    private vertices(points: readonly Point[], uv: readonly (readonly [number, number])[], surface: Surface, tint = 1) {
        const base = this.positions.length / 3
        const c = Color3.FromHexString(surface[0]).toLinearSpace().scale(tint)
        for (const [i, point] of points.entries()) {
            this.positions.push(...point)
            this.uvs.push(...uv[i])
            this.colors.push(c.r, c.g, c.b, surface[1])
            this.parts.push(this.part)
        }
        return base
    }

    private grid(rows: Point[][], surface: Surface, uScale = 1, vScale = 1, reverse = false, tint = 1,
        vSamples?: readonly number[]) {
        const cols = rows[0].length
        const base = this.vertices(rows.flat(), rows.flatMap((row, y) => row.map((_, x) =>
            [x / (cols - 1) * uScale, (vSamples?.[y] ?? y / (rows.length - 1)) * vScale] as const)), surface, tint)
        for (let y = 0; y < rows.length - 1; y++) for (let x = 0; x < cols - 1; x++) {
            const a = base + y * cols + x, b = a + 1, c = a + cols, d = c + 1
            if (reverse) this.indices.push(a, c, b, b, c, d)
            else this.indices.push(a, b, c, b, d, c)
        }
    }

    beam(a: Point, b: Point, r: number, surface = wood, tip = r * 0.88, sharpen = false, sides = this.sides,
        profile?: TimberSweep | StraightTimberProfile) {
        const start = Vector3.FromArray(a), end = Vector3.FromArray(b)
        const axis = end.subtract(start)
        const length = axis.length()
        axis.scaleInPlace(1 / length)
        const u = Vector3.Cross(Math.abs(axis.y) > 0.9 ? Vector3.Forward() : Vector3.Up(), axis).normalize()
        const v = Vector3.Cross(axis, u)
        const baseAngle = sharpen ? this.uneven(1) : 0
        const offsets = Array.from({length: sides}, () => 1 + this.uneven(0.095))
        const ring = (center: Vector3, radius: number) => Array.from({length: sides + 1}, (_, i) => {
            const theta = baseAngle + TAU * i / sides
            const scale = radius * offsets[i % sides]
            const p = center.add(u.scale(Math.cos(theta) * scale)).addInPlace(v.scale(Math.sin(theta) * scale))
            return [p.x, p.y, p.z] as const
        })
        let rows: Point[][]
        if (isTimber(surface)) {
            const sweep = typeof profile === 'object' ? profile : undefined
            // Different end profiles and a slight sweep show up in the silhouette, even at four sides.
            const endProfile = (radius: number, endAngle: number) => ({
                angle: endAngle + this.timberOffset(.27),
                width: radius * (1 + this.timberOffset(.21)),
                depth: radius * (1 + this.timberOffset(.20)),
                ridge: this.timberOffset(.16),
                chamfer: this.timberOffset(.22),
                edge: Array.from({length: sides}, () => this.timberOffset(.115)),
                cut: Array.from({length: sides}, () => this.timberOffset(.15)),
            })
            const foot = endProfile(r, baseAngle), crown = endProfile(tip, foot.angle)
            const bend = Math.min(r * .33, length * .045)
            const bowX = this.timberOffset(bend), bowZ = this.timberOffset(bend)
            const stations = sweep ? [0, 1/6, 2/6, .5, 4/6, 5/6, 1] : profile || this.straightTimber ? [0, 1] : [0, .47, 1]
            rows = stations.map(t => {
                const mid = Math.sin(t * Math.PI)
                const sideways = bowX * mid + (sweep ? sweep.bow * Math.sin(t * TAU) : 0)
                const rise = (bowZ + (sweep?.rise ?? 0)) * mid
                const center = Vector3.Lerp(start, end, t).addInPlace(u.scale(sideways)).addInPlace(v.scale(rise))
                const angle = foot.angle + (crown.angle - foot.angle) * t + (sweep?.twist ?? 0) * mid
                const turnCos = Math.cos(angle), turnSin = Math.sin(angle)
                return Array.from({length: sides + 1}, (_, i) => {
                    const j = i % sides
                    const theta = TAU * j / sides
                    const cos = Math.cos(theta), sin = Math.sin(theta)
                    const bump = offsets[j] * (1 + foot.edge[j] * (1-t) + crown.edge[j] * t)
                    const x = cos * (foot.width + (crown.width - foot.width) * t) * bump
                    const z = sin * (foot.depth + (crown.depth - foot.depth) * t) * bump
                    const cutSkew = foot.ridge * cos + foot.chamfer * sin + foot.cut[j]
                    const topSkew = crown.ridge * cos + crown.chamfer * sin + crown.cut[j]
                    const along = t === 0 ? cutSkew * r : t === 1 ? topSkew * tip : 0
                    return woodPoint(center, u, v, axis, x * turnCos - z * turnSin, x * turnSin + z * turnCos, along)
                })
            })
        } else {
            rows = [ring(start, r), ring(end, tip)]
        }
        const lower = rows[0], upper = rows[rows.length - 1]
        const endSurface = timberEnd(surface)
        const tint = 1 + this.uneven(0.22)
        this.grid(rows, surface, TAU * r, length, false, tint)
        if (sharpen) {
            const point = end.add(axis.scale(r * (1.5 + this.random() * 1.15))).addInPlace(u.scale(r * 0.24))
            const peak: Point = [point.x, point.y, point.z]
            for (let i = 0; i < sides; i++) {
                const corners = [upper[i], upper[i + 1], peak]
                const base = this.vertices(corners, [[0, 0], [1, 0], [0.55, 1]], endSurface, tint * (0.66 + this.random() * 0.50))
                this.indices.push(base, base + 1, base + 2)
            }
        } else if (profile !== 'straightWithoutCaps') {
            for (const [endIndex, edge] of [lower, upper].entries()) {
                const center = endIndex ? b : a
                const base = this.vertices([center, ...edge], [[0.5, 0.5], ...edge.map((_, i) =>
                    [0.5 + Math.cos(TAU * i / sides) * 0.5, 0.5 + Math.sin(TAU * i / sides) * 0.5] as const)],
                    endSurface, tint * 0.85)
                for (let i = 0; i < sides; i++) {
                    if (endIndex) this.indices.push(base, base + i + 2, base + i + 1)
                    else this.indices.push(base, base + i + 1, base + i + 2)
                }
            }
        }
    }

    rafter(a: Point, b: Point, radius: number) {
        const direction = this.timberOffset(1) < 0 ? -1 : 1
        this.beam(a, b, radius, weatheredPaleWood, .044, false, this.sides, {
            bow: direction * (.083 + Math.abs(this.timberOffset(.071))),
            rise: this.timberOffset(.12),
            twist: this.timberOffset(.22),
        })
    }

    plank(a: Point, b: Point, width: number, depth: number, surface = wood) {
        const start = Vector3.FromArray(a), end = Vector3.FromArray(b)
        const axis = end.subtract(start)
        const length = axis.length()
        axis.scaleInPlace(1 / length)
        const u = Vector3.Cross(Math.abs(axis.y) > 0.9 ? Vector3.Forward() : Vector3.Up(), axis).normalize()
        const v = Vector3.Cross(axis, u)
        const timber = isTimber(surface)
        const signs = [[1,1],[-1,1],[-1,-1],[1,-1]] as const
        const stock = (angle: number) => ({
            roll: angle,
            width: width / 2 * (1 + this.timberOffset(.16)),
            depth: depth / 2 * (1 + this.timberOffset(.20)),
            skew: this.timberOffset(.34),
            bevelU: this.timberOffset(.21),
            bevelV: this.timberOffset(.21),
            nicks: signs.map(() => this.timberOffset(.17)),
        })
        let rings: Point[][]
        const size = Math.max(width, depth)
        if (timber) {
            const roll = this.timberOffset(.27)
            const direction = this.timberOffset(1) < 0 ? -1 : 1
            const foot = stock(roll), tip = stock(roll + direction * (.26 + Math.abs(this.timberOffset(.25))))
            const bowU = this.timberOffset(size * .31), bowV = this.timberOffset(size * .28)
            const lean = this.timberOffset(.14)
            rings = [0, 1/3, 2/3, 1].map(t => {
                const mid = Math.sin(t * Math.PI)
                const center = Vector3.Lerp(start, end, t).addInPlace(u.scale(bowU * mid)).addInPlace(v.scale(bowV * mid))
                const twist = foot.roll + (tip.roll - foot.roll) * t + lean * mid
                const turnCos = Math.cos(twist), turnSin = Math.sin(twist)
                const w = foot.width + (tip.width - foot.width) * t
                const d = foot.depth + (tip.depth - foot.depth) * t
                const skew = foot.skew + (tip.skew - foot.skew) * t
                const cap = t === 0 ? foot : t === 1 ? tip : undefined
                return signs.map(([sx, sz], i) => {
                    const x = w * (sx + sz * skew), z = sz * d
                    const edge = cap ? (sx * cap.bevelU + sz * cap.bevelV + cap.nicks[i]) * size : 0
                    return woodPoint(center, u, v, axis, x * turnCos - z * turnSin, x * turnSin + z * turnCos, edge)
                })
            })
        } else {
            rings = [start, end].map(center => signs.map(([sx, sz]) => woodPoint(center, u, v, axis, sx*width/2, sz*depth/2, 0)))
        }
        const tint = timber ? 1 + this.timberOffset(.17) : 1
        for (let i = 0; i < 4; i++) {
            const j = (i + 1) % 4
            this.grid(rings.map(ring => [ring[i], ring[j]]), surface, width, length, false, tint)
        }
        for (const [i, ring] of [rings[0], rings[rings.length-1]].entries()) {
            this.grid([[ring[0],ring[1]],[ring[3],ring[2]]], timberEnd(surface), 1, 1, i > 0, tint * .91)
        }
    }

    // One helical strip supplies the silhouette, the shader supplies the twisted fibres.
    bind(center: Point, width: number, depth = width, turns = 4) {
        const [x, y, z] = center
        const rows: Point[][] = [[], []]
        for (let i = 0; i <= turns * 8; i++) {
            const a = i / 8 * TAU
            const h = y + (i / 8 - turns / 2) * 0.023
            for (let edge = 0; edge < 2; edge++) {
                rows[edge].push([x + Math.cos(a) * width, h + (edge - 0.5) * 0.028, z + Math.sin(a) * depth])
            }
        }
        this.grid(rows, rope, turns, 1, true)
    }

    hide(at: (u: number, v: number) => Point, surface: Surface, columns = 8,
        rows: number | readonly number[] = 5, reverse = false) {
        const rowCount = typeof rows === 'number' ? rows + 1 : rows.length
        const vSamples = typeof rows === 'number' ? undefined : rows
        this.grid(Array.from({length: rowCount}, (_, j) =>
            Array.from({length: columns + 1}, (_, i) => at(i / columns, vSamples?.[j] ?? j / (rowCount - 1)))),
            surface, 1, 1, reverse, 1, vSamples)
    }

    frayedRug(at: (u: number, v: number) => Point, surface: Surface, width: number, depth: number, phase: number, rings = 4) {
        this.frayedHide(hideRectangle(width / 2, depth / 2), surface, phase, rings,
            (x, z) => at(x / width + .5, z / depth + .5))
    }

    floorHide(outline: readonly (readonly [number, number])[], surface: Surface) {
        this.frayedHide(outline, surface, 0, 1, (x, z) => [x, .115, z])
    }

    private frayedHide(outline: readonly (readonly [number, number])[], surface: Surface, phase: number, rings: number,
        at: (x: number, z: number) => Point) {
        const rim: [number, number][] = []
        for (const [i, [ax, az]] of outline.entries()) {
            const [bx, bz] = outline[(i + 1) % outline.length]
            const dx = bx - ax, dz = bz - az
            const segments = Math.ceil(Math.hypot(dx, dz) * 8)
            for (let k = 0; k < segments; k++) {
                const t = k / segments, x = ax + dx*t, z = az + dz*t
                // Pull cuts toward the centre so neighbouring triangles keep their order.
                const scale = 1 - hideNotch(k, segments, phase + i*1.93) / Math.hypot(x, z)
                rim.push([x*scale, z*scale])
            }
        }
        const width = 2 * Math.max(...outline.map(([x]) => Math.abs(x)))
        const depth = 2 * Math.max(...outline.map(([, z]) => Math.abs(z)))
        const points: Point[] = [at(0, 0)]
        const uvs: [number, number][] = [[.5, .5]]
        for (let ring = 1; ring <= rings; ring++) {
            const radius = ring / rings
            for (const [x, z] of rim) {
                points.push(at(x*radius, z*radius))
                uvs.push([.5 + x*radius/width, .5 + z*radius/depth])
            }
        }
        const base = this.vertices(points, uvs, surface), count = rim.length
        for (let i = 0; i < count; i++) {
            const next = (i + 1) % count
            let a = base + 1 + i, b = base + 1 + next
            this.indices.push(base, a, b)
            for (let ring = 1; ring < rings; ring++) {
                this.indices.push(a, a+count, b, a+count, b+count, b)
                a += count
                b += count
            }
        }
    }

    narrowFencePost(from: Point, to: Point, firstCoordinate: number) {
        // Shrink the cross section around the leaning axis while preserving every height, including the cut or point.
        const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2]
        for (let i = firstCoordinate; i < this.positions.length; i += 3) {
            const t = (this.positions[i+1] - from[1]) / dy
            const axisX = from[0] + dx*t, axisZ = from[2] + dz*t
            this.positions[i] = axisX + (this.positions[i] - axisX) * .85
            this.positions[i+2] = axisZ + (this.positions[i+2] - axisZ) * .85
        }
    }

    lathe(x: number, y: number, z: number, profile: readonly (readonly [number, number, number?])[], surface: Surface, aspect = 1, sides = 10) {
        const offsets = Array.from({length: sides}, () => 1 + this.uneven(0.125))
        this.grid(profile.map(([height, radius, shift]) => Array.from({length: sides + 1}, (_, i) => {
            const a = i / sides * TAU, r = radius * offsets[i % sides]
            return [x + (shift ?? 0) + Math.cos(a) * r, y + height, z + Math.sin(a) * r * aspect]
        })), surface, 1, 1, true, 1 + this.uneven(0.2))
    }

    finish() {
        const normals: number[] = []
        VertexData.ComputeNormals(this.positions, this.indices, normals)
        const data = new VertexData()
        Object.assign(data, {positions: this.positions, normals, indices: this.indices})
        return {data, colors: this.colors, uvs: this.uvs, parts: this.parts}
    }
}

function hangingHide(g: CampGeometry, x: number, top: number, z: number, width: number, length: number, surface: Surface,
    windy = false, [columns, rows]: readonly [number, number] = [15, 7]) {
    const phase = g.random() * 7
    const part = g.part
    const bannerClearance = surface[1] === 3 ? .125 : 0
    if (windy && g.sides === 9) g.part = WIND_CLOTH_PART
    g.hide((u, v) => {
        const edge = Math.sin(u * 23 + phase) * 0.041 + Math.sin(u * 67) * 0.035
        const sag = Math.sin(u * Math.PI) * 0.13
        const taper = 1 - v * (0.17 + Math.cos(u * 5 + phase) * 0.12)
        return [x + (u - 0.5) * width * taper, top - v * (length + edge) - sag,
            z + bannerClearance * v + Math.sin(u * 19 + phase + v * 3) * 0.066 * (0.3 + v)]
    }, surface, columns, rows)
    g.part = part
}

function fence(g: CampGeometry, variant: number) {
    const rails = variant === campFenceVariants.rails
    const hide = variant === campFenceVariants.hide
    const broken = variant === campFenceVariants.broken
    const posts = rails ? [-.41, .40] : hide ? [-.40, .37] : broken ? [-.37, -.11, .38] : [-.37, -.12, .13, .37]
    const z = g.uneven(.055), drift = rails ? .16 : .20
    const braceHeight = .99 + g.uneven(.14)
    for (const [i, slot] of posts.entries()) {
        const x = slot + g.uneven(.068)
        const stockRadius = .083 + g.random() * .047
        const plankPost = rails || i === variant % 3
        const snapped = broken && i === 1
        // Square stock reads wider, especially beside the four-sided logs on low detail.
        const widePost = plankPost ? stockRadius > .11 : g.sides > 4 && stockRadius > .12
        const r = widePost && !snapped ? stockRadius * .85 : stockRadius
        const height = 1.30 * (rails ? .99 + g.uneven(.15) : hide ? 1.15 + g.uneven(.15) : .93 + g.uneven(.28))
        const footSide = (i % 2 === 0 ? 1 : -1) * (.075 + g.random() * drift)
        const baseY = -.50 - g.random() * .10
        const top: Point = [x + g.uneven(.19), snapped ? .48 : height, z + footSide * .32 + g.uneven(.18)]
        // Continue the same lean into the ground so the end stays buried on downhill edges.
        const embed = .36
        const extension = embed / (top[1] - baseY)
        const foot: Point = [x + (x - top[0]) * extension, baseY - embed,
            z + footSide + (z + footSide - top[2]) * extension]
        const timber = i % 3 === 0 ? weatheredPaleWood : weatheredWood
        const firstCoordinate = g.positions.length
        g.part = snapped ? 0 : FIRST_FENCE_POST_PART + i
        if (plankPost) g.plank(foot, top, r * 1.65, r * 1.27, timber)
        else g.beam(foot, top, r, timber, r * .78, snapped || (!hide && (i + variant) % 3 === 1))
        g.narrowFencePost(foot, top, firstCoordinate)
    }
    g.part = 0

    for (const [level, y] of [.46, braceHeight].entries()) {
        const left: Point = [-.67, y + g.uneven(.09), z + .032 + g.uneven(.042)]
        const right: Point = [.67, y + g.uneven(.09), z + .032 + g.uneven(.042)]
        if (broken && level === 1) {
            g.plank(left, [-.19, y - .25, z + .18], .093, .13, weatheredOldWood)
            g.beam(right, [.30, y - .15, z - .084], .059, weatheredWood, .037, true)
            continue
        }
        const elbow: Point = [g.uneven(.13), y + (level === 0 ? g.uneven(.15) : -.12 + g.uneven(.13)), z + g.uneven(.21)]
        const plank = rails || level === 1
        const railWood = rails || variant === 1 ? weatheredPaleWood : weatheredOldWood
        if (plank) {
            g.plank(left, [elbow[0] + .061, elbow[1], elbow[2]], .078, .14, railWood)
            g.plank([elbow[0] - .058, elbow[1] - .035, elbow[2] + .026], right, .081, .119, railWood)
        } else {
            g.beam(left, elbow, .058, weatheredOldWood)
            g.beam(elbow, right, .053, weatheredWood)
        }
    }
    if (broken) {
        g.part = FALLEN_FENCE_WOOD_PART
        g.plank([-.30, .055, z + .35], [.32, .14, z + .46], .096, .138, weatheredPaleWood)
        g.beam([.19, .053, z + .27], [.46, .090, z + .34], .052, weatheredWood, .042, true)
        g.part = 0
    } else if (hide) {
        hangingHide(g, g.uneven(.085), braceHeight + .014, z + .15, 1.23, .95, canvas)
    } else if (variant === 1) {
        g.plank([-.61, .14, z + .18], [.54, .93, z + .15], .082, .12, weatheredPaleWood)
    }
}

function gate(g: CampGeometry) {
    for (const side of [-1, 1]) {
        const x = side * 1.55
        const knee: Point = [x + side * 0.13, 1.55 + g.uneven(0.09), -0.04]
        const top: Point = [x + side * 0.07, 2.92 + g.uneven(0.12), 0.055]
        const foot: Point = [x + side * 0.28, -0.28, 0.08]
        let firstCoordinate = g.positions.length
        g.beam(foot, knee, 0.18, weatheredOldWood, 0.16)
        g.narrowFencePost(foot, knee, firstCoordinate)
        firstCoordinate = g.positions.length
        g.beam(knee, top, 0.164, weatheredWood, 0.113, true)
        g.narrowFencePost(knee, top, firstCoordinate)
        g.beam([x + side * 0.47, -0.22, -0.63], [x + side * 0.09, 1.77, -0.07], 0.083, weatheredWood)
        g.beam([x + side * 0.08, 2.7, 0.02], [x + side * 0.37, 3.05, 0.16], 0.056, bone, 0.023)
    }
    g.beam([-1.85, 2.59, 0.105], [1.84, 2.52, 0.081], 0.104, weatheredOldWood)
    hangingHide(g, -0.30, 2.56, 0.17, 1.68, 0.52, brickHide)
    hangingHide(g, 0.76, 2.56, 0.14, 0.58, 0.37, canvas)
}

function dwellingPeak(type: PrimitiveDwellingType): Point {
    const {ridge} = primitiveDwellings[type]
    return type === PRIMITIVE_LODGE ? [-.34, ridge, -.53] : [.21, ridge, -.26]
}

function dwelling(g: CampGeometry, type: PrimitiveDwellingType) {
    const {width, depth, eave, ridge} = primitiveDwellings[type]
    const w = width / 2, d = depth / 2
    const lodge = type === PRIMITIVE_LODGE
    const detail = dwellingHideDetail[campGeometryDetail(g.sides)]
    const door = PRIMITIVE_ENTRANCE_WIDTH / 2
    const apex = dwellingPeak(type)
    // Shared joints keep the roofing and hide panels tied to the same crooked framework.
    const corners = [
        [-w, d], [-door, d], [door, d], [w, d], [w, .20],
        [w, -d], [.12, -d], [-w, -d], [-w, -.19],
    ]
    const joints = corners.map(([x, z], i) => {
        if (i === 1 || i === 2) {
            const sign = Math.sign(x)
            return {
                foot: [x + sign * .085, -.15, z + g.uneven(.10)] as Point,
                crown: [x + sign * (.13 + g.random() * .15), eave + .10 + g.uneven(.026), z + g.uneven(.12)] as Point,
            }
        }
        return {
            foot: [x + g.uneven(.11), -.23 + g.uneven(.06), z + g.uneven(.13)] as Point,
            crown: [x + g.uneven(.31), eave + g.uneven(.22), z + g.uneven(.32)] as Point,
        }
    })
    const runs = [
        {mask: 8, nodes: [0,1,2,3], normal: [0,1]},
        {mask: 2, nodes: [3,4,5], normal: [1,0]},
        {mask: 4, nodes: [5,6,7], normal: [0,-1]},
        {mask: 1, nodes: [7,8,0], normal: [-1,0]},
    ]
    for (const {mask, nodes, normal: [bumpX, bumpZ]} of runs) {
        for (let i = 0; i < nodes.length - 1; i++) {
            const left = joints[nodes[i]], right = joints[nodes[i+1]]
            const [x, y, z] = left.crown, [nx, ny, nz] = right.crown
            const atDoor = mask === 8 && i === 1
            g.part = mask
            g.beam(left.foot, [x, y + .14 + g.uneven(.13), z], .077 + g.uneven(.018), weatheredWood, .066)
            const phase = g.random() * TAU
            const sway = g.uneven(.17)
            const sag = atDoor ? .027 : .095 + g.random() * .12
            const rail = (u: number): Point => {
                const arch = Math.sin(u * Math.PI)
                return [x + (nx-x)*u + bumpX*sway*arch, y + (ny-y)*u - sag*arch,
                    z + (nz-z)*u + bumpZ*sway*arch]
            }
            const knee = rail(.48)
            g.beam(left.crown, knee, .065, weatheredOldWood, .060)
            g.beam(knee, right.crown, .060, weatheredOldWood, .069)
            if (!atDoor) {
                g.hide((u, v) => {
                    const [tx, ty, tz] = rail(u)
                    const [fx, , fz] = left.foot, [gx, , gz] = right.foot
                    const slack = Math.pow(Math.sin(Math.PI * u), .72)
                    const belly = Math.sin(Math.PI * v) * (.17 + .08 * Math.cos(u * 7 + phase))
                    const folds = (.063 + v * .081) * Math.sin(u * 18 + phase + v * 3.7)
                        + .037 * Math.sin(u * 36 + phase - v * 5.2)
                    const wind = slack * (belly + folds)
                    const drag = slack * (.084 * Math.sin(v * 7 + phase) + v * .073 * Math.sin(u * 9 + phase))
                    const hem = .015 + .096 * Math.sin(u * 13 + phase) + .064 * Math.sin(u * 37 + phase)
                    return [tx * (1-v) + (fx+(gx-fx)*u)*v + bumpX * (.034 + wind) + bumpZ * drag,
                        ty * (1-v) + hem * v - slack * Math.sin(v * Math.PI) * .069,
                        tz * (1-v) + (fz+(gz-fz)*u)*v + bumpZ * (.034 + wind) - bumpX * drag]
                }, hides[(i + mask) % hides.length], ...detail.wall)
            }
            g.part = 16 + mask
            g.rafter([x + bumpX * .15, y - .06, z + bumpZ * .15],
                [apex[0] - x*.14, ridge + .39 + g.random() * .28, apex[2] - z*.15], lodge ? .079 : .064)
            const sections = lodge && !atDoor ? 2 : 1
            for (let section = 0; section < sections; section++) {
                for (let band = 0; band < 3; band++) {
                    const phase = g.random() * 6.28, hide = hides[(i + section * 3 + band + Math.floor(g.random()*hides.length)) % hides.length]
                    // The bottom band extends past the roof frame and needs the most samples for its drape.
                    const [columns, rows] = band === 2 ? detail.eave : detail.roof
                    g.hide((u, v) => {
                        const t = (section + u) / sections
                        const r = .008 + band * .31 + v * (band === 2 ? .43 : .348)
                        const lip = Math.max(0, r - .87) / .188
                        const [px, py, pz] = rail(t)
                        const gathering = Math.sin(u*11+phase)*.048 + Math.sin(u*26+phase)*.023
                        const droop = Math.max(0, Math.min(1, lip)) ** 1.5 * (atDoor ? .17 : .43 + gathering * 2.4)
                        const bulge = Math.sin(t*Math.PI) * Math.sin(Math.PI * Math.min(r,1)) * .13
                        const overhang = Math.min(1,r) * .22 + lip*.15 + bulge
                        return [apex[0] + (px-apex[0])*Math.min(1,r) + bumpX*overhang,
                            ridge + (py - ridge) * Math.min(.95,r) - droop + gathering*v + .089*(2-band),
                            apex[2] + (pz-apex[2])*Math.min(1,r) + bumpZ*overhang]
                    }, hide, columns, rows)
                }
            }
        }
    }
    g.part = 16
    if (lodge) {
        g.beam([-.43,ridge+.14,-.47],[-.91,ridge+.55,-.65],.065,bone,.043)
        g.beam([-.91,ridge+.55,-.65],[-1.02,ridge+.83,-.80],.043,bone,.014)
    }
    g.part = 8
    for (const index of [1,2]) {
        const {foot, crown} = joints[index]
        const [x,y,z] = crown
        const side = Math.sign(x)
        g.beam([foot[0] + side*.20,-.26,foot[2]+.32], [x, y-.045,z+.035], .064, weatheredWood, .050)
        hangingHide(g, x+side*.17, y-.061, z+.095, .46, 1.19, side===1 ? brickHide : canvas, false, detail.entrance)
    }
    g.part = 0
    const floorX = w + .0375, floorZ = d + .0375
    g.floorHide(hideRectangle(floorX, floorZ), ['#564136', 5])
    const bed = detail.bed
    const pillowTop = [[.085, .25, 0], [.17, .029, -.035]] as const
    const pillowProfile = bed.pillowBase ? [[0, .20, 0] as const, ...pillowTop] : pillowTop
    const bedBeam = (start: Point, end: Point, radius: number, surface: Surface, profile?: StraightTimberProfile) =>
        g.beam(start, end, radius, surface, undefined, false, g.sides, profile)
    // Low furnishings leave a clear aisle between the entrance and the sleeping area.
    for (const side of [-1,1]) {
        const baseX = side * (w - .74), foot = -d + .49, length = lodge ? 2.16 : 1.96
        for (const z of [foot, foot + length]) {
            bedBeam([baseX-.42,.22,z], [baseX+.41,.24,z],.085,paleWood, 'straight')
            // The floor and crossbar conceal the leg ends.
            for (const dx of [-.30,.30]) bedBeam([baseX+dx,.11,z], [baseX+dx,.29,z],.052,bark, 'straightWithoutCaps')
        }
        for (const dx of [-.37,.37]) bedBeam([baseX+dx,.26,foot-.035],[baseX+dx,.28,foot+length+.035],.051,bark,
            bed.bowedRails ? undefined : 'straight')
        g.hide((u,v)=>[baseX+(u-.5)*(.91+.10*Math.sin(v*18)), .22 + .18*Math.sin(u*Math.PI)**.8,
            foot + v*length + .07*Math.sin(u*19)*v], side===1 ? fur : canvas, ...bed.bedding)
        g.hide((u,v)=>[baseX+(u-.5)*.81, .226 + .183*Math.sin(u*Math.PI)**.8,
            foot + .63 + v*(length-.54) + .11*Math.sin(u*22)*v], side===1 ? brickHide : hides[3], ...bed.blanket)
        g.lathe(baseX, .33, foot+.20, pillowProfile, fur, .63, 9)
        crock(g, side * (w-.46), d-.75, .59)
    }
    const runnerSpan = d - .82
    const pieceLength = runnerSpan + .14
    for (let piece=0;piece<2;piece++) {
        const phase = g.random() * TAU
        g.frayedRug((u,v)=>[(u-.5)*(1.43+.08*Math.cos(v*5+phase))+.038*Math.sin(v*5+phase),
            .141 + piece*.020 + Math.sin(u*13+v*8)*.008,
            -d+.68 + piece*runnerSpan + v*pieceLength+.035*Math.sin(u*13+phase)*v],
            piece===0 ? fur : brickHide, 1.43, pieceLength, phase, detail.rugRings)
    }
    crock(g,-.69,-d+.49,.79)
    crock(g,-.12,-d+.58,.46)
    crock(g,.39,-d+.49,.57)
}

function teepee(g: CampGeometry) {
    const {ridge} = primitiveDwellings[PRIMITIVE_TEEPEE]
    const {x: peakX, z: peakZ} = teepeePeak
    const {teepee: detail, rugRings} = dwellingHideDetail[campGeometryDetail(g.sides)]
    const shoulder = .41
    const entranceTop = teepeeEntranceTop
    for (const [i, [ax, az]] of TEEPEE_RING.entries()) {
        const [bx, bz] = TEEPEE_RING[(i + 1) % TEEPEE_RING.length]
        const front = i === TEEPEE_RING.length - 1
        const mx = (ax + bx) / 2, mz = (az + bz) / 2
        const length = Math.hypot(mx, mz)
        const nx = mx / length, nz = mz / length
        const wall = (nx < -.4 ? 1 : nx > .4 ? 2 : 0) | (nz < -.4 ? 4 : nz > .4 ? 8 : 0)
        const phase = g.random() * TAU
        const rim = g.uneven(.14)
        const pelt = (left: number, right: number, bottom: number, top: number, surface: Surface, roof = false,
            [columns, rows]: readonly [number, number] = detail.wall) => {
            g.part = wall + (roof ? 16 : 0)
            g.hide((u, v) => {
                const across = left + (right-left)*u
                const scallop = .011*Math.sin(u*19 + phase) + .008*Math.sin(u*37 - phase)
                const t = bottom + (top-bottom)*v + scallop * (2*v-1)
                const edgeX = ax + (bx-ax)*across, edgeZ = az + (bz-az)*across
                const folds = (.041*Math.sin(u*13 + t*8 + phase) + .018*Math.cos(u*29 - t*7 + phase)) * (1-t)
                const sag = Math.sin(Math.PI * u) * Math.sin(Math.PI * t) * .069
                const lift = .016 + folds + sag + (roof ? .028 : 0)
                return [edgeX + (peakX-edgeX)*t + nx*lift,
                    .028 + (ridge-.028)*t + rim*(1-t)*Math.sin(Math.PI*u),
                    edgeZ + (peakZ-edgeZ)*t + nz*lift]
            }, surface, columns, rows)
        }

        g.part = 16 + wall
        const crown: Point = [peakX - ax * .17 + g.uneven(.08), ridge + .38 + g.random() * .24, peakZ - az * .15 + g.uneven(.08)]
        g.beam([ax, -.22, az], crown, .066 + g.uneven(.012), i % 3 ? weatheredWood : weatheredPaleWood, .040)
        if (front) {
            const inset = (1 - TEEPEE_ENTRANCE_WIDTH / (ax-bx)) / 2
            pelt(0, inset, -.018, shoulder + .026, hides[4])
            pelt(1-inset, 1, -.018, shoulder + .026, hides[3])
            pelt(-.012, inset-.025, shoulder-.025, entranceTop+.024, brickHide, true)
            pelt(1-inset+.025, 1.012, shoulder-.025, entranceTop+.024, canvas, true)
            pelt(-.035, 1.035, entranceTop, .80, fur, true)
            pelt(-.043, 1.043, .765, .993, hides[3], true, detail.crown)
        } else {
            pelt(-.027, 1.027, -.018, shoulder + .026, hides[(i+2)%hides.length])
            pelt(-.044, 1.044, shoulder-.018 + rim*.14, .755 + rim*.19, hides[(i+4)%hides.length], true, detail.middle)
            pelt(-.055, 1.055, .712 + rim*.16, .995, hides[(i+1)%hides.length], true, detail.crown)
        }

    }
    const doorPost = TEEPEE_ENTRANCE_WIDTH / 2
    for (const side of [-1, 1]) {
        g.part = 8
        g.beam([side*doorPost, -.12, TEEPEE_RADIUS+.025], [side*.38, 1.94, .72], .054, weatheredOldWood, .042)
    }
    g.part = 0
    g.floorHide(TEEPEE_RING, ['#58463a', 5])
    g.frayedRug((u,v)=>[(u-.5)*1.36, .127 + .08*Math.sin(u*Math.PI)**1.5,
        -1.02 + v*.86 + (u-.5)*.053], fur, 1.36, .86, 2.14, rugRings)
    g.frayedRug((u,v)=>{
        const x = (u-.5)*1.17-.10
        const rise = .08 * Math.max(0, Math.cos(x*Math.PI/1.36)) ** 1.5
        return [x, .145 + rise, -.77 + v*.68 - (u-.5)*.061]
    }, hides[3], 1.17, .68, 4.68, rugRings)
    crock(g, .89, -.33, .57)
}

function leanToRoof(g: CampGeometry, w: number, d: number, yAt: (x: number, z: number) => number) {
    const detail = roofedCampHideDetail[campGeometryDetail(g.sides)]
    const courses = [
        {back: -1.18, front: -.28, seams: [-1.63, -.93, .32, 1.64], pelts: [fur, hides[4], canvas]},
        {back: -.57, front: .56, seams: [-1.66, -.42, .24, 1.08, 1.65], pelts: [hides[3], brickHide, fur, hides[4]]},
        {back: .29, front: 1.21, seams: [-1.61, -.86, -.01, .95, 1.66], pelts: [hides[4], canvas, hides[3], fur]},
    ] as const
    g.part = LEAN_TO_ROOF_PART
    for (const [layer, {back, front, seams, pelts}] of courses.entries()) {
        for (const [i, pelt] of pelts.entries()) {
            const phase = g.random() * TAU
            const left = seams[i] - .085, right = seams[i+1] + .085
            const start = back + g.uneven(.12), end = front + g.uneven(.15)
            const skew = g.uneven(.22), roll = g.uneven(.17)
            const lift = .074 + layer * .041 + (i % 2) * .029
            const edge = layer !== 1 || i === 0 || i === pelts.length - 1
            const [columns, rows] = edge ? detail.leanToEdge : detail.leanToInner
            g.hide((u, v) => {
                const rag = Math.sin(u*16 + phase) * .057 + Math.sin(u*38 - phase) * .026
                const narrowed = (u - .5) * .14 * Math.sin(v*4.6 + phase)
                const sideTear = (.039*Math.sin(v*19 + phase) + .019*Math.cos(v*37 + phase)) * Math.abs(2*u-1)
                const x = left + (right-left)*u + (v-.5)*skew + narrowed + sideTear
                const z = start + (end-start)*v + (u-.5)*roll + rag * (2*v-1)
                const wrap = Math.min(1, Math.max(0, (Math.abs(z) - d*.89) / .42))
                const sideWrap = Math.min(1, Math.max(0, (Math.abs(x) - w) / .33))
                const drape = wrap ** 1.65 * (z > 0 ? .43 + rag : .20 + rag) + sideWrap ** 2 * .11
                const folds = .036*Math.sin(u*10 + v*3 + phase) + .016*Math.sin(u*23 - v*5 + phase)
                const curledHem = .029 * Math.max(0, 1 - v*7) ** 2
                return [x, yAt(x,z) + lift + folds + curledHem - drape, z]
            }, pelt, columns, rows)
        }
    }
    g.part = 0
}

const roofedCampProfiles = {
    [PrimitiveCamp.workshop]: {w: 1.85, d: 1.37, h: 2.10, pitch: .15},
    [PrimitiveCamp.leanTo]: {w: 1.41, d: .91, h: 1.65, pitch: .23},
    [PrimitiveCamp.woodStore]: {w: .94, d: .91, h: 1.32, pitch: .23},
} as const
type RoofedCampType = keyof typeof roofedCampProfiles

function campRoofHeight(type: RoofedCampType, x: number, z: number) {
    const {h, pitch} = roofedCampProfiles[type]
    return h + z * pitch - x * .052
}

function roofed(g: CampGeometry, type: RoofedCampType) {
    const workshop = type === PrimitiveCamp.workshop, storage = type === PrimitiveCamp.woodStore
    const {w, d} = roofedCampProfiles[type]
    const detail = roofedCampHideDetail[campGeometryDetail(g.sides)]
    const yAt = (x: number, z: number) => campRoofHeight(type, x, z)
    for (const side of [-1, 1]) {
        for (const front of [-1, 1]) {
            const x = side * w * 0.85, z = front * d * 0.82
            g.beam([x + g.uneven(0.17), -0.28, z + 0.12], [x, yAt(x, z), z], 0.115, weatheredWood, 0.092, workshop || storage)
            if (front === 1) g.beam([x, yAt(x, z) - 0.59, z], [x - side * 0.49, yAt(x, z) - 0.13, z], 0.052, weatheredOldWood)
        }
        const x = side * w * 0.84
        g.beam([x, yAt(x, -d) - 0.055, -d - 0.12], [x, yAt(x, d) - 0.048, d + 0.15], 0.085, weatheredWood)
    }
    const panels = workshop ? 10 : storage ? 6 : 0
    g.part = 16
    for (let i = 0; i < panels; i++) {
        const x = (2 * i / (panels - 1) - 1) * w
        const overhang = d + (storage ? .17 + g.random() * .16 : .15 + g.random() * .27)
        const lift = g.uneven(.046)
        g.beam([x, yAt(x, -overhang) + lift, -overhang], [x + g.uneven(0.05), yAt(x, overhang) + lift, overhang],
            storage ? w / panels * .99 + .015 : w / panels * .96 + .01 + g.uneven(.022), i % 4 === 1 ? weatheredPaleWood : weatheredWood)
    }
    if (panels) {
        const [columns, rows] = detail.roof
        const pieces = workshop ? [
            [-1.77, .44, -1.51, .79, canvas],
            [-.24, 1.77, -1.13, 1.35, fur],
            [-1.48, .47, .28, 1.66, brickHide],
        ] as const : [
            [-.96, .37, -1.14, .67, hides[3]],
            [-.40, .91, -.55, 1.22, fur],
        ] as const
        for (const [layer, [left, right, back, front, pelt]] of pieces.entries()) {
            const phase = g.random() * TAU
            const skew = g.uneven(.23)
            g.hide((u, v) => {
                const sideTear = (.048 * Math.sin(v*18 + phase) + .028 * Math.cos(v*37 + phase)) * Math.abs(2*u-1)
                const rag = .079 * Math.sin(u*19 + phase) + .034 * Math.sin(u*33 - phase)
                const x = left + (right-left)*u + (v-.5)*skew + sideTear
                const z = back + (front-back)*v + rag*(2*v-1) + (u-.5)*.24*Math.sin(phase)
                const hem = Math.max(0, Math.min(1, (Math.abs(z) - d - .14) / .27))
                // Overlapping pieces follow the same folds where they rest on the frame.
                const folds = .025*Math.sin(x*10 + z*3) + .012*Math.cos(x*18 - z*5) + .007*Math.sin(u*8 + v*5 + phase)
                const crown = Math.cos((x+w) * (panels-1) / (2*w) * TAU) * .023
                return [x, yAt(x,z) + (workshop ? .28 : .23) + crown + layer*.054 + folds - hem**1.4*(.32+rag), z]
            }, pelt, columns, rows)
        }
    }
    g.part = 0
    if (workshop) {
        for (const x of [-.87, .83]) {
            g.beam([x - .68, yAt(x, d) + .13, d + .27], [x + .67, yAt(x, d) + .09, d + .29], .042, weatheredOldWood)
            hangingHide(g, x, yAt(x, d) + .09, d + .31, 1.28, .32, x < 0 ? canvas : brickHide, false, detail.curtain)
        }
        for (let row = 0; row < 7; row++) {
            const y = 0.02 + row * 0.245
            g.beam([-w + 0.17, y, -d * 0.80], [w - 0.12, y + g.uneven(0.04), -d * 0.80], 0.134, weatheredWood)
            for (const side of [-1, 1]) {
                const x = side * w * 0.86
                g.beam([x, y, -d * 0.91], [x + g.uneven(0.08), y + g.uneven(0.04), d * 0.67], 0.124, row % 3 ? weatheredOldWood : weatheredWood)
            }
        }
        for (const side of [-1, 1]) for (let i = 0; i < (side === -1 ? 3 : 5); i++) {
            const x = side * (0.51 + i * 0.22)
            g.beam([x, -0.25, d * 0.86], [x + g.uneven(0.09), yAt(x, d) - 0.01, d * 0.85], 0.12, weatheredWood, 0.095)
        }
        bench(g, 0.56, d * 1.05, 0.64)
        crock(g, -1.02, 0.13, 0.46)
    } else if (storage) {
        for (let row = 0; row < 4; row++) for (let i = row % 2; i < 6; i++) {
            const x = (i - 2.5) * 0.24
            const y = 0.12 + row * 0.223
            g.beam([x, y, -0.70 + g.uneven(0.12)], [x + g.uneven(0.072), y + g.uneven(0.06), 0.72 + g.uneven(0.17)],
                0.11 + g.uneven(0.023), i % 3 ? bark : paleWood)
        }
    } else {
        leanToRoof(g, w, d, yAt)
        for (const x of [-0.77, 0.49]) {
            hangingHide(g, x, yAt(x, -d) - 0.03, -d * 0.87, 1.18, 1.24, x < 0 ? fur : canvas, false, detail.curtain)
        }
        bench(g, -0.10, 0.18, 0.72)
        crock(g, 0.98, 0.26, 0.58)

        // Crooked poles hold the overlapping pelts down. Each sweep keeps the grain continuous.
        const onRoof = (x: number, z: number, lift: number): Point => [x, yAt(x, z) + lift, z]
        g.part = LEAN_TO_ROOF_PART
        g.beam(onRoof(-1.14, -.92, .13), onRoof(-.92, .93, .17), .058, weatheredWood, .044, false, g.sides,
            {bow: .096, rise: .072, twist: .24})
        g.beam(onRoof(-.30, -.83, .11), onRoof(.24, 1.06, .12), .060, weatheredOldWood, .042, false, g.sides,
            {bow: -.107, rise: .114, twist: -.29})
        g.beam(onRoof(.93, -.64, .13), onRoof(1.13, .80, .20), .048, weatheredWood, .038, false, g.sides,
            {bow: .087, rise: .049, twist: .22})
        g.part = 0
    }
}

function bench(g: CampGeometry, x: number, z: number, w: number) {
    for (const dx of [-w * 0.78, w * 0.78]) for (const dz of [-0.18, 0.18]) {
        g.beam([x + dx * 1.12, -0.12, z + dz * 1.20], [x + dx, 0.56, z + dz], 0.064, bark)
    }
    for (const dz of [-0.188, 0, 0.188]) g.beam([x - w, 0.55, z + dz], [x + w, 0.55 + g.uneven(0.03), z + dz], 0.108, paleWood)
}

function crock(g: CampGeometry, x: number, z: number, scale: number) {
    const profile: Point[] = [[0, 0.26, 0], [0.1, 0.38, 0], [0.47, 0.44, 0], [0.78, 0.33, 0], [0.86, 0.22, 0], [0.94, 0.245, 0], [0.94, 0.17, 0], [0.74, 0.145, 0]]
    g.lathe(x, -0.01, z, profile.map(([a, b, c]) => [a * scale, b * scale, c]), ['#795842', CAMP_CERAMIC_SURFACE])
    g.bind([x, scale * 0.85, z], scale * 0.255, scale * 0.255, 2)
}

function rack(g: CampGeometry) {
    for (const side of [-1, 1]) {
        for (const z of [-0.29, 0.33]) g.beam([side * 0.90, -0.25, z], [side * 0.77, 1.51, 0], 0.065, weatheredPaleWood, 0.049, true)
    }
    g.beam([-1.03, 1.36, 0.04], [1.02, 1.41, 0.04], 0.052, paleWood)
    hangingHide(g, -0.45, 1.38, 0.11, 0.73, 1.05, canvas, true)
    hangingHide(g, 0.42, 1.39, 0.12, 0.70, 0.86, fur, true)
}

function standard(g: CampGeometry) {
    g.beam([-0.04, -0.29, 0.06], [0.06, 2.43, -0.05], 0.102, wood, 0.066, true)
    g.beam([-0.73, 2.13, 0.03], [0.74, 2.21, 0.063], 0.054, paleWood)
    hangingHide(g, 0.01, 2.19, 0.126, 1.22, 1.28, ['#824235', 3], true)
}

function animalSkull(g: CampGeometry) {
    for (const side of [-1, 1]) {
        const base: Point = [side*.17, .28, -.20]
        const bend: Point = [side*.38, .52, -.29]
        const outer: Point = [side*.53, .51, -.24]
        g.beam(base, bend, .069, bone, .051)
        g.beam(bend, outer, .051, bone, .032)
        g.beam(outer, [side*.64, .37, -.18], .032, bone, .012)
    }
    g.lathe(.01, .055, -.07, [[0, .07, 0], [.11, .21, 0], [.28, .19, 0], [.33, 0, 0]], bone, .82, 8)
    for (const x of [-.073, .077]) g.beam([x, .22, .05], [x, .21, .095], .05, dark)
    g.beam([0, .17, 0], [0, .09, .21], .085, bone, .061)
}

function animalRibs(g: CampGeometry) {
    for (let i = 0; i < 3; i++) {
        const x = -.28 + i * .085, z = -.21 + i * .17
        const lift = [0, .068, .025][i]
        const bend: Point = [x + .13, .15 + lift, z - .04]
        const tip: Point = [x + .31, .17 + lift, z - .075]
        g.beam([x, -.014, z], bend, .044, bone, .038)
        g.beam(bend, tip, .038, bone, .029)
        g.beam(tip, [x + .43, .055, z - .082], .029, bone, .011)
    }
}

function longBone(g: CampGeometry) {
    g.beam([-.34, .068, -.13], [.34, .078, .14], .042, bone, .045)
    for (const side of [-1, 1]) for (const offset of [-1, 1]) {
        const x = side*.34, z = side*.135
        g.beam([x-side*.035, .066, z], [x+side*.07, .063, z+offset*.047],
            .058, bone, .048, false, 6)
    }
}

function animalJawbone(g: CampGeometry) {
    const chin: Point = [.02, .048, .27]
    for (const side of [-1, 1]) {
        const hinge: Point = [side*.21, .085, -.25]
        const knee: Point = [side*.15, .043, .07]
        g.beam(hinge, knee, .059, bone, .052)
        g.beam(knee, chin, .052, bone, .035)
        for (const [i, z] of [-.14, -.052, .043, .13].entries()) {
            const x = side*(.19 - i*.02)
            g.beam([x, .076, z], [x-side*.01, .13 + (i % 2)*.027, z+.01], .024, bone, .009, false, 4)
        }
    }
}

function boneFragments(g: CampGeometry) {
    g.beam([-.28, .023, -.21], [-.08, .045, -.12], .028, bone, .043, false, 5)
    g.beam([-.12, .043, .18], [.18, .029, -.03], .038, bone, .023, false, 6)
    g.beam([.12, .028, .30], [.30, .047, .28], .033, bone, .025, false, 5)
    g.beam([.19, .033, -.27], [.33, .033, -.13], .024, bone, .027, false, 5)
}

function woodScraps(g: CampGeometry) {
    g.plank([-.64, .045, -.11], [.34, .092, .27], .17, .086, weatheredWood)
    g.plank([-.25, .088, .24], [.31, .155, -.26], .132, .075, weatheredPaleWood)
    g.beam([-.43, .087, .13], [.08, .231, -.13], .066, weatheredOldWood, .049, true)
    g.plank([.29, .046, .02], [.76, .073, -.17], .117, .067, weatheredOldWood)
    g.beam([-.68, .055, .23], [-.40, .044, -.03], .058, weatheredPaleWood, .039, true)

    // Thin wedges scatter around the heavier pieces, including a few fresh splits.
    for (let i = 0; i < 13; i++) {
        const x = g.uneven(.78), z = g.uneven(.36)
        const angle = g.random() * TAU
        const length = .085 + g.random() * .16
        const radius = .018 + g.random() * .018
        const y = .018 + radius * .55
        g.beam([x, y, z], [x + Math.cos(angle) * length, y + g.uneven(.028), z + Math.sin(angle) * length],
            radius, i % 3 === 0 ? weatheredPaleWood : weatheredWood, radius * .59, i % 2 === 0, 4)
    }
}

function liddedBarrel(g: CampGeometry, x: number, z: number, size: number) {
    for (let i = 0; i < 13; i++) {
        const a = i / 13 * TAU
        const sn = Math.sin(a), cs = Math.cos(a)
        g.beam([x + cs * size * 0.76, -0.1, z + sn * size * 0.76],
            [x + cs * size, size * 0.84, z + sn * size], size * 0.22, i % 4 === 1 ? paleWood : wood, size * 0.21, false, 4)
        g.beam([x + cs * size, size * 0.84, z + sn * size],
            [x + cs * size * 0.83, size * 1.73, z + sn * size * 0.83], size * 0.21, i % 4 === 1 ? paleWood : wood, size * 0.19, false, 4)
    }
    g.lathe(x, size * 1.59, z, [[0, size * 0.81, 0], [.05, size * 0.81, 0], [.051, 0, 0]], cut)
    g.bind([x, size * 1.37, z], size * 1.08, size * 1.08, 3)
    g.bind([x, size * 0.35, z], size * 1.07, size * 1.07, 3)
}

function sacksAndCrock(g: CampGeometry) {
    crock(g, 0.64, 0.05, 0.72)
    g.lathe(-0.49, 0, 0.05, [[0, 0.31, 0], [0.13, 0.37, 0.03], [0.43, 0.31, 0.06],
        [0.58, 0.13, 0.07], [0.62, 0.14, 0.06]], canvas, 0.81)
    g.bind([-0.42, 0.56, 0.05], 0.139, 0.123, 3)
    g.lathe(0.02, 0, 0.15, [[0, 0.16, 0], [0.14, 0.25, 0], [0.36, 0.21, 0.025], [0.48, 0.1, 0.02]], fur, 0.84)
    g.bind([0.04, 0.43, 0.15], 0.129, 0.105, 3)
}

export function buildPrimitiveCampGeometry(id: PrimitiveCampId, variant: number, sides: number, lantern: boolean) {
    // Keep the original timber and textile variation for the two previously combined props.
    const seed = id === PrimitiveCamp.sacksAndCrock ? LEGACY_PRIMITIVE_CAMP_SUPPLIES * 9511
        : id === PrimitiveCamp.barrelPair ? LEGACY_PRIMITIVE_CAMP_SUPPLIES * 9511 + 116099
        : id * 9511 + variant * 116099
    const g = new CampGeometry(seed, sides, sides <= 4 && hasPrimitiveCampRoof(id))
    switch (id) {
        case PrimitiveCamp.fence: fence(g, variant); break
        case PrimitiveCamp.gate: gate(g); break
        case PrimitiveCamp.workshop:
        case PrimitiveCamp.leanTo:
        case PrimitiveCamp.woodStore: roofed(g, id); break
        case PrimitiveCamp.rack: rack(g); break
        case PrimitiveCamp.standard: standard(g); break
        case PrimitiveCamp.sacksAndCrock: sacksAndCrock(g); break
        case PrimitiveCamp.barrelPair:
            liddedBarrel(g, -0.44, 0.04, .36)
            liddedBarrel(g, 0.46, 0.08, .27)
            break
        case PrimitiveCamp.animalSkull: animalSkull(g); break
        case PrimitiveCamp.ribs: animalRibs(g); break
        case PrimitiveCamp.longBone: longBone(g); break
        case PrimitiveCamp.jawbone: animalJawbone(g); break
        case PrimitiveCamp.boneFragments: boneFragments(g); break
        case PrimitiveCamp.woodScraps: woodScraps(g); break
    }
    if (lantern) g.beam([-.88,2.0,1.34],[-.88,2.01,1.80],.048,weatheredPaleWood)
    return g.finish()
}

export function buildPrimitiveDwellingGeometry(type: PrimitiveDwellingType, sides: number, lantern: boolean) {
    const g = new CampGeometry(type * 9511, sides)
    if (type === PRIMITIVE_TEEPEE) teepee(g)
    else dwelling(g, type)
    if (lantern) {
        const {depth, eave} = primitiveDwellings[type]
        g.part = 8
        if (type === PRIMITIVE_TEEPEE) g.beam([.42,1.92,.70], TEEPEE_LANTERN_MOUNT, .047, weatheredPaleWood)
        else g.beam([1.13,eave+.09,depth/2-.06],[1.13,eave+.05,depth/2+.49],.052,weatheredPaleWood)
    }
    return g.finish()
}

function campShadowGeometry() {
    const positions: number[] = []
    const indices: number[] = []
    const panel = (...points: Point[]) => {
        const start = positions.length / 3
        for (const point of points) positions.push(...point)
        // The wall and roof are single sheets. Include both windings for sun and local lights.
        for (let i = 1; i < points.length - 1; i++) {
            indices.push(start, start + i, start + i + 1, start, start + i + 1, start + i)
        }
    }
    return {
        panel,
        finish() {
            const geometry = new VertexData()
            geometry.positions = positions
            geometry.indices = indices
            return geometry
        },
    }
}

export function buildPrimitiveDwellingShadowGeometry(type: PrimitiveDwellingType) {
    const {panel, finish} = campShadowGeometry()
    const {width, depth, eave, ridge} = primitiveDwellings[type]
    if (type === PRIMITIVE_TEEPEE) {
        const peak: Point = [teepeePeak.x, ridge, teepeePeak.z]
        const baseY = -.06
        const topY = ridge * teepeeEntranceTop
        const wallPoint = (x: number, z: number, heightFraction: number, y: number): Point =>
            [x + (peak[0] - x) * heightFraction, y, z + (peak[2] - z) * heightFraction]
        for (let i = 0; i < TEEPEE_RING.length - 1; i++) {
            const [[ax, az], [bx, bz]] = [TEEPEE_RING[i], TEEPEE_RING[i + 1]]
            panel([ax, baseY, az], [bx, baseY, bz], peak)
        }
        const [left, front] = TEEPEE_RING[0]
        const [right] = TEEPEE_RING[TEEPEE_RING.length - 1]
        const door = TEEPEE_ENTRANCE_WIDTH / 2
        const crownLeft = wallPoint(left, front, teepeeEntranceTop, topY)
        const crownRight = wallPoint(right, front, teepeeEntranceTop, topY)
        panel([left, baseY, front], [-door, baseY, front], wallPoint(-door, front, teepeeEntranceTop, topY), crownLeft)
        panel([door, baseY, front], [right, baseY, front], crownRight, wallPoint(door, front, teepeeEntranceTop, topY))
        panel(crownLeft, crownRight, peak)
    } else {
        const w = width / 2, d = depth / 2
        const wallTop = eave + .06
        const door = PRIMITIVE_ENTRANCE_WIDTH / 2 + .10
        const wall = (x: number, z: number, nextX: number, nextZ: number) =>
            panel([x, -.18, z], [nextX, -.18, nextZ], [nextX, wallTop, nextZ], [x, wallTop, z])
        wall(-w, -d, w, -d)
        wall(w, -d, w, d)
        wall(-w, d, -w, -d)
        wall(-w, d, -door, d)
        wall(door, d, w, d)

        const roofX = w + .28, roofZ = d + .27, roofY = eave - .09
        const rim: Point[] = [[-roofX, roofY, -roofZ], [roofX, roofY, -roofZ],
            [roofX, roofY, roofZ], [-roofX, roofY, roofZ]]
        const peak = dwellingPeak(type)
        for (let i = 0; i < rim.length; i++) panel(rim[i], rim[(i + 1) % rim.length], peak)
    }

    return finish()
}

export function buildPrimitiveRoofedPropShadowGeometry(type: RoofedCampType) {
    const {panel, finish} = campShadowGeometry()
    const {w, d} = roofedCampProfiles[type]
    const leanTo = type === PrimitiveCamp.leanTo
    const workshop = type === PrimitiveCamp.workshop
    const roofX = w + (leanTo ? .27 : .12)
    const roofZ = d + .27
    const roof = (x: number, z: number): Point => [x, campRoofHeight(type, x, z) + (leanTo ? .01 : .17), z]
    panel(roof(-roofX, -roofZ), roof(roofX, -roofZ), roof(roofX, roofZ), roof(-roofX, roofZ))

    const wall = (x: number, z: number, nextX: number, nextZ: number, bottom: number, top: number) =>
        panel([x, bottom, z], [nextX, bottom, nextZ], [nextX, top, nextZ], [x, top, z])
    // Two crossing faces per post leave the open sides of the shelters clear.
    for (const x of [-w * .85, w * .85]) for (const z of [-d * .82, d * .82]) {
        const top = campRoofHeight(type, x, z)
        wall(x - .095, z, x + .095, z, -.23, top)
        wall(x, z - .095, x, z + .095, -.23, top)
    }

    if (workshop) {
        const side = w * .86, rear = -d * .81, front = d * .67
        wall(-side, rear, side, rear, -.08, 1.61)
        wall(-side, rear, -side, front, -.08, 1.61)
        wall(side, rear, side, front, -.08, 1.61)
        for (const [left, right] of [[-1.04, -.44], [.44, 1.48]]) {
            wall(left, d * .85, right, d * .85, -.16, Math.min(campRoofHeight(type, left, d), campRoofHeight(type, right, d)))
        }
    } else if (leanTo) {
        const rear = -d * .87
        for (const x of [-.77, .49]) {
            const top = campRoofHeight(type, x, -d) - .03
            wall(x - .52, rear, x + .52, rear, top - 1.20, top)
        }
    } else {
        const left = -.72, right = .72, back = -.73, front = .78, top = .90
        wall(left, back, right, back, .06, top)
        wall(left, front, right, front, .06, top)
        wall(left, back, left, front, .06, top)
        wall(right, back, right, front, .06, top)
        panel([left, top, back], [right, top, back], [right, top, front], [left, top, front])
    }
    return finish()
}

export function buildMountedLanternGeometry() {
    const g = new CampGeometry(773, 4)
    g.plank([0,.028,-.32],[0,.028,.058], .037, .044, metal)
    g.plank([0,-.12,-.29],[0,.019,.004], .030, .041, metal)
    visitLanternFrame((w,h,d,x,y,z) => g.plank([x,y-h/2,z],[x,y+h/2,z],w,d,metal))
    return g.finish()
}
