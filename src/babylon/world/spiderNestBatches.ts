import { Color3, Matrix, Mesh, Quaternion, TransformNode, Vector3, VertexData } from '@babylonjs/core'
import type { CavernBiome } from '@game/world/cavernTerrain'
import { normalizeSpiderNest, SPIDER_NEST_COLORS, SPIDER_NEST_THEMES,
    type SpiderNestColor, type SpiderNestMetadata, type SpiderNestTheme } from '@game/world/statics/spiderNest'
import { ActiveMeshFreezer } from '../scene/activeMeshFreezer'
import { Lights } from '../scene/lights'
import { createCavernWebMaterial } from './cavernWebDecoration'
import { appendCavernWebCluster, cavernWebRandom, type CavernWebHeightAt, type CavernWebPoint } from './cavernWebGeometry'
import { createBrokenSpiderEggMesh, createSpiderEggMesh, spiderEggBreakRim } from './spiderEggMaterial'
import { appendWebRemnant, createWebRemnantMesh, submitWebRemnants, webRemnantsAreSeparated,
    type WebRemnantInstances, type WebRemnantRoll } from './cavernWebRemnants'

export interface SpiderNestPlacement {
    x: number
    z: number
    metadata: SpiderNestMetadata
    destroyed?: boolean
}

const shellColors: Record<SpiderNestColor, Color3> = {
    Ivory: Color3.FromHexString('#D4B385').toLinearSpace(),
    Amber: Color3.FromHexString('#BC894E').toLinearSpace(),
    Ash: Color3.FromHexString('#A3A39C').toLinearSpace(),
    Jade: Color3.FromHexString('#9AA47D').toLinearSpace(),
}
const shellThemeColors = {
    Ice: ['#9FCFE9', '#77B7DA', '#C7EAF2'],
    Dark: ['#413846', '#514557', '#322D3B'],
    Verdant: ['#688241', '#7C984A', '#4E6F3C'],
    Lava: ['#332829', '#433035', '#342D31'],
} satisfies Record<Exclude<SpiderNestTheme, 'Cavern'>, string[]>
const shellPalettes = Object.fromEntries(Object.entries(shellThemeColors).map(([theme, hexColors]) =>
    [theme, hexColors.map(hex => Color3.FromHexString(hex).toLinearSpace())]))
const dustColors = ['#9E8266', '#77695E', '#A1B5BD'].map(Color3.FromHexString)
const linearDustColors = dustColors.map(color => color.toLinearSpace())
const goldenAngle = Math.PI * (3 - Math.sqrt(5))
const tau = Math.PI * 2
type CavernBiomeAt = (x: number, z: number) => CavernBiome | undefined
type RemnantAnchor = {point: CavernWebPoint; inner: CavernWebPoint; outer: CavernWebPoint; elevated: boolean; roomFacing: boolean}
const eggInstances = () => ({matrices: [] as number[], styles: [] as number[], dust: [] as number[]})

function nearestWall(x: number, z: number, wallAt: (x: number, z: number) => boolean, yaw: number) {
    let nearest: {yaw: number; distance: number} | undefined
    const tx = Math.round(x), tz = Math.round(z)
    for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
        const px = tx + dx - x, pz = tz + dz - z
        const distance = Math.hypot(px, pz)
        if (distance > 2.8 || (nearest && distance >= nearest.distance) || !wallAt(tx + dx, tz + dz)) continue
        nearest = {yaw: Math.atan2(pz, px) + yaw, distance}
    }
    return nearest
}

function findNestFloor(x: number, z: number, floorAt: CavernWebHeightAt) {
    const height = floorAt(x, z)
    if (height !== undefined) return {x, y: height, z}
    // A tile center can be covered by a procedural rock slab or the curved foot of a wall.
    for (const radius of [0.26, 0.48, 0.68]) for (let i = 0; i < 8; i++) {
        const px = x + Math.cos(i * tau / 8) * radius, pz = z + Math.sin(i * tau / 8) * radius
        const y = floorAt(px, pz)
        if (y !== undefined) return {x: px, y, z: pz}
    }
}

class NestSilk {
    readonly positions: number[] = []
    readonly coverage: number[] = []
    readonly tints: number[] = []
    readonly indices: number[] = []
    sediment = dustColors[0]
    sedimentSeed = 0

    contact(x: number, y: number, z: number, radius: number, floorAt: CavernWebHeightAt) {
        const first = this.coverage.length
        this.positions.push(x, y + 0.012, z)
        this.coverage.push(-0.74)
        const {r, g, b} = this.sediment
        this.tints.push(r, g, b, this.sedimentSeed)
        for (let i = 0; i < 12; i++) {
            const angle = i * tau / 12
            const px = x + Math.cos(angle) * radius, pz = z + Math.sin(angle) * radius
            this.positions.push(px, (floorAt(px, pz) ?? y) + 0.014, pz)
            this.coverage.push(0)
            this.tints.push(r, g, b, this.sedimentSeed)
            this.indices.push(first, first + 1 + i, first + 1 + (i + 1) % 12)
        }
    }

    strand(points: readonly CavernWebPoint[], width: number, opacity: number) {
        const first = this.coverage.length
        const {r, g, b} = this.sediment
        for (let i = 0; i < points.length; i++) {
            const point = points[i], previous = points[Math.max(0, i - 1)], next = points[Math.min(i + 1, points.length - 1)]
            // A mostly horizontal ribbon with a slight twist so steep fibers are still visible.
            const dx = next.x - previous.x, dz = next.z - previous.z, dy = next.y - previous.y
            const sideX = dz + dy * 0.32, sideZ = -dx, sideY = -dx * 0.32
            const half = width * (0.25 + 0.75 * Math.sin(Math.PI * i / (points.length - 1))) /
                (Math.hypot(sideX, sideY, sideZ) || 1)
            for (const edge of [-1, 0, 1]) {
                this.positions.push(point.x + sideX * half * edge, point.y + sideY * half * edge, point.z + sideZ * half * edge)
                this.coverage.push(edge === 0 ? opacity : 0)
                this.tints.push(r, g, b, this.sedimentSeed)
            }
            if (i === 0) continue
            const n = first + i * 3
            this.indices.push(n - 3, n, n - 2, n - 2, n, n + 1, n - 2, n + 1, n - 1, n - 1, n + 1, n + 2)
        }
    }
}

function appendRemnants(anchors: readonly RemnantAnchor[], count: number, roll: WebRemnantRoll,
    silk: NestSilk, instances: WebRemnantInstances) {
    const floor = anchors.filter(anchor => !anchor.elevated)
    const raised = anchors.filter(anchor => anchor.elevated)
    const front = floor.filter(anchor => anchor.roomFacing)
    const picked: CavernWebPoint[] = []
    for (let i = 0; i < count; i++) {
        const choose = (pool: readonly RemnantAnchor[]) => {
            const start = Math.floor(roll(i, 510) * pool.length)
            for (let step = 0; step < pool.length; step++) {
                const candidate = pool[(start + step) % pool.length]
                if (picked.every(point => webRemnantsAreSeparated(point, candidate.point, 0.24))) return candidate
            }
        }
        const anchor = choose(i === 0 ? front : i % 2 ? raised : floor) ?? choose(anchors)
        if (!anchor) break
        const {point, inner, outer, elevated} = anchor
        picked.push(point)
        const scale = i === 0 ? 0.085 + roll(i, 511) * 0.045 : 0.052 + roll(i, 511) * 0.060
        const matrix = appendWebRemnant(instances, point, i, roll, scale, scale * (elevated ? 0.24 : 0.72))
        // Tie each body back into the strand on both sides.
        const abdomen = Vector3.TransformCoordinates(new Vector3(-0.45, 0.26, -0.34), matrix)
        const thorax = Vector3.TransformCoordinates(new Vector3(0.30, 0.36, 0.56), matrix)
        silk.strand([inner, abdomen, thorax, outer], scale * 0.060, 0.79)
        for (const z of [-0.31, 0.17, 0.47]) {
            const thread = Array.from({length: 5}, (_, j) => {
                const t = j / 4
                return Vector3.TransformCoordinates(new Vector3((t - 0.5) * 2.3, Math.sin(t * Math.PI) * 0.56 - 0.14,
                    z + (t - 0.5) * 0.51), matrix)
            })
            silk.strand(thread, scale * 0.055, 0.73)
        }
    }
}

function appendNest(nest: SpiderNestPlacement, floorAt: CavernWebHeightAt, surfaceAt: CavernWebHeightAt,
    wallAt: (x: number, z: number) => boolean, biomeAt: CavernBiomeAt,
    eggs: {intact: ReturnType<typeof eggInstances>; broken: ReturnType<typeof eggInstances>}, silk: NestSilk,
    remnants: WebRemnantInstances) {
    const groundPoint = findNestFloor(nest.x, nest.z, floorAt)
    if (!groundPoint) return
    const {x, y: floor, z} = groundPoint
    const {nestSize, nestColor, nestTheme, nestSeed, offsetX, offsetY, offsetZ} = normalizeSpiderNest(nest.metadata)
    const roll = (part: number, channel: number) => cavernWebRandom(nestSeed, part, channel)
    const scale = (0.44 + (nestSize - 1) * 0.165) * (0.91 + roll(-1, 2) * 0.18)
    const yawJitter = (roll(-1, 3) - 0.5) * 0.38
    const baseYaw = nearestWall(x, z, wallAt, yawJitter)?.yaw ?? roll(-1, 4) * tau
    const insetX = x - Math.cos(baseYaw) * scale * 0.18, insetZ = z - Math.sin(baseYaw) * scale * 0.18
    const canInset = floorAt(insetX, insetZ) !== undefined
    const baseX = canInset ? insetX : x, baseZ = canInset ? insetZ : z
    const originX = baseX + offsetX, originZ = baseZ + offsetZ
    const wall = nearestWall(originX, originZ, wallAt, yawJitter)
    const biome = biomeAt(originX, originZ) ?? biomeAt(x, z) ?? 0
    const sediment = linearDustColors[biome]
    const themeIndex = SPIDER_NEST_THEMES.indexOf(nestTheme)
    const palette = nestTheme === 'Cavern' ? undefined : shellPalettes[nestTheme]
    silk.sediment = dustColors[biome]
    silk.sedimentSeed = roll(-1, 16)
    const silkFloorAt = (px: number, pz: number) => {
        const ground = floorAt(px, pz) ?? surfaceAt(px, pz)
        return ground !== undefined && Math.abs(ground - floor) < 0.50 ? ground : undefined
    }
    const colorIndex = Math.floor(roll(-1, 1) * SPIDER_NEST_COLORS.length)
    const count = 2 + nestSize + Math.floor(roll(-1, 0) * (nestSize * 0.7 + 2))
    const destroyed = nest.destroyed === true
    const remnantCount = (nestSize <= 2 ? 2 : 3) + Math.floor(roll(-1, 500) * 2)
        + Number(nestSize >= 4 && roll(-1, 501) < 0.66)
    const eggFootprints: {x: number; z: number; radius: number; top: number}[] = []
    const remnantAnchors: RemnantAnchor[] = []
    const addRemnantAnchor = (strand: readonly CavernWebPoint[], fraction: number, elevated: boolean, roomFacing = false) => {
        if (strand.length < 3) return
        const last = strand.length - 1
        const index = Math.max(1, Math.min(last - 1, Math.round(last * fraction)))
        const point = strand[index]
        if (elevated && point.y - (surfaceAt(point.x, point.z) ?? floor) < 0.10) return
        remnantAnchors.push({point, inner: strand[Math.max(0, index - 2)], outer: strand[Math.min(last, index + 2)],
            elevated, roomFacing})
    }
    let breakAt = roll(-1, 505) < 0.28 + nestSize * 0.02 ? 1 + Math.floor(roll(-1, 506) * (count - 1)) : count
    const startAngle = roll(-1, 8) * tau
    let hub = {x: originX, y: floor + offsetY + 0.18, z: originZ}
    for (let i = 0; i < count; i++) {
        const angle = startAngle + goldenAngle * i + (roll(i, 1) - 0.5) * 0.56
        const spacing = i === 0 ? 0 : (0.23 + Math.sqrt(i) * 0.195) * (0.83 + roll(i, 2) * 0.30) * scale
        const radius = scale * (i === 0 ? 0.32 + roll(i, 3) * 0.085 : 0.105 + roll(i, 3) ** 1.45 * 0.18)
        const eggX = baseX + Math.cos(angle) * spacing, eggZ = baseZ + Math.sin(angle) * spacing
        const ground = floorAt(eggX, eggZ)
        if (ground === undefined || Math.abs(ground - floor) > 0.45) continue
        const px = eggX + offsetX, pz = eggZ + offsetZ
        const sy = radius * (0.99 + roll(i, 4) * 0.37)
        eggFootprints.push({x: px, z: pz, radius, top: ground + offsetY + sy * 1.77})
        const broken = destroyed || i >= breakAt
        if (broken) breakAt = count
        const batch = broken ? eggs.broken : eggs.intact
        const rotation = Quaternion.RotationYawPitchRoll(roll(i, 5) * tau, (roll(i, 6) - 0.5) * (broken ? 1.10 : 0.65),
            (roll(i, 7) - 0.5) * (broken ? 0.97 : 0.63))
        const matrix = Matrix.Compose(new Vector3(radius * (0.87 + roll(i, 8) * 0.2), sy, radius),
            rotation, new Vector3(px, ground + offsetY + sy * 0.72, pz))
        batch.matrices.push(...matrix.m)
        const color = palette ? palette[Math.floor(roll(i, 12) * palette.length)]
            : shellColors[nestColor ?? SPIDER_NEST_COLORS[(colorIndex + (roll(i, 11) < 0.19 ? 1 : 0)) % SPIDER_NEST_COLORS.length]]
        const tint = 0.74 + roll(i, 9) * 0.50
        // Negative seeds select the slime coating while keeping the shell's variation.
        const seed = roll(i, 10)
        batch.styles.push(color.r * tint, color.g * tint, color.b * tint, destroyed ? -1 - seed : seed)
        batch.dust.push(sediment.r, sediment.g, sediment.b, themeIndex)
        if (i === 0) hub = {x: px, y: ground + offsetY + sy * 1.41, z: pz}
        const restingHeight = silkFloorAt(px, pz)
        if (restingHeight !== undefined && Math.abs(ground + offsetY - restingHeight) < radius) {
            silk.contact(px, restingHeight, pz, radius * 1.35, silkFloorAt)
        }

        const wraps = i === 0 ? 44 : 18
        for (let j = 0; j < wraps; j++) {
            const start = roll(i, 20 + j) * tau
            const reach = 1.8 + roll(i, 70 + j) * 4.2
            const lower = j % 3 !== 0
            if (broken && !lower) continue
            const latitude = lower ? -0.75 + roll(i, 120 + j) * 0.72 : (roll(i, 120 + j) - 0.29) * 1.66
            const tilt = (roll(i, 170 + j) - 0.5) * (lower ? 0.78 : 1.24)
            const points = Array.from({length: 13}, (_, k) => {
                const a = start + reach * k / 12
                const top = broken ? spiderEggBreakRim(a) - 0.06 : 0.94
                const y = Math.max(-0.88, Math.min(top, latitude + Math.sin(a + j) * tilt + Math.sin(a * 6 + i) * 0.055))
                const width = Math.sqrt(1 - y * y) * (1.044 - y * 0.18 + Math.sin(a * 2 + j) * 0.027)
                return Vector3.TransformCoordinates(new Vector3(Math.cos(a) * width + y * y * 0.045,
                    y * 1.02, Math.sin(a) * width), matrix)
            })
            silk.strand(points, radius * (lower ? 0.014 + roll(i, 220 + j) ** 2 * 0.054 : 0.009 + roll(i, 220 + j) ** 2 * 0.03), 0.72)
        }
        for (let j = 0; j < (i === 0 ? 18 : 6); j++) {
            const angle = j * goldenAngle + roll(i, 360 + j) * tau
            const reach = radius * (1.24 + roll(i, 380 + j) * 1.28)
            const gx = px + Math.cos(angle) * reach, gz = pz + Math.sin(angle) * reach
            const floorY = silkFloorAt(gx, gz)
            if (floorY === undefined || Math.abs(ground + offsetY - floorY) > scale * 1.3) continue
            const startY = -0.59 + roll(i, 400 + j) * 0.55
            const start = Vector3.TransformCoordinates(new Vector3(Math.cos(angle) * 1.07,
                broken ? Math.min(startY, spiderEggBreakRim(angle) - 0.07) : startY, Math.sin(angle) * 1.07), matrix)
            const points = Array.from({length: 7}, (_, k): CavernWebPoint => {
                const t = k / 6
                const qx = start.x + (gx - start.x) * t, qz = start.z + (gz - start.z) * t
                const drape = start.y + (floorY + 0.036 - start.y) * t - Math.sin(t * Math.PI) * radius * 0.37
                return {x: qx, y: Math.max(drape, (silkFloorAt(qx, qz) ?? floorY) + 0.028), z: qz}
            })
            silk.strand(points, radius * (0.02 + roll(i, 420 + j) ** 2 * 0.10), 0.68)
            if (j % 2 === 0) addRemnantAnchor(points, 0.33 + roll(i, 445 + j) * 0.43, true)
        }
    }

    // The mat fans out from under the eggs. Outer strands follow the actual floor contours.
    for (let i = 0; i < 44 + nestSize * 8; i++) {
        const angle = startAngle + goldenAngle * i + roll(i, 251) * 0.48
        const reach = scale * (0.32 + roll(i, 252) * 1.03)
        const bend = (roll(i, 253) - 0.5) * 0.95
        const points: CavernWebPoint[] = []
        for (let j = 0; j <= 10; j++) {
            const t = j / 10
            const a = angle + bend * (1 - t)
            const gx = originX + Math.cos(a) * reach * t, gz = originZ + Math.sin(a) * reach * t
            const y = silkFloorAt(gx, gz)
            if (y === undefined) break
            points.push({x: gx, y: y + 0.022 + Math.sin(t * Math.PI) * scale * (0.035 + roll(i, 254) * 0.13), z: gz})
        }
        if (points.length > 1) silk.strand(points, scale * (0.009 + roll(i, 255) ** 2 * 0.070), 0.47 + roll(i, 256) * 0.46)
        if (points.length >= 9 && reach > scale * 0.86 && Math.cos(angle - baseYaw) < -0.22) {
            addRemnantAnchor(points, 0.80, false, true)
        } else addRemnantAnchor(points, 0.50 + roll(i, 257) * 0.37, false)
    }
    for (let i = 0; i < 36 + nestSize * 9; i++) {
        const angle = startAngle + goldenAngle * i + roll(i, 320) * 0.7
        const reach = scale * (0.19 + roll(i, 321) * 1.02)
        const arc = 0.33 + roll(i, 322) * 2.14
        const points: CavernWebPoint[] = []
        for (let j = 0; j <= 12; j++) {
            const a = angle + arc * j / 12
            const r = reach * (0.89 + Math.sin(a * 3 + i) * 0.10 + Math.sin(a * 7 + i) * 0.045)
            const gx = originX + Math.cos(a) * r, gz = originZ + Math.sin(a) * r
            const y = silkFloorAt(gx, gz)
            if (y === undefined) break
            points.push({x: gx, y: y + 0.024 + Math.sin(Math.PI * j / 12) * scale * 0.10, z: gz})
        }
        if (points.length > 1) silk.strand(points, scale * (0.007 + roll(i, 323) ** 2 * 0.050), 0.62)
        if (i % 3 === 0) addRemnantAnchor(points, 0.19 + roll(i, 324) * 0.63, false)
    }
    if (wall && wall.distance <= 0.88 + scale * 1.13) {
        const wallLines: CavernWebPoint[][] = []
        const wallReach = Math.max(0, wall.distance - 0.86)
        const top = hub.y + scale * (0.72 + roll(-1, 271) * 0.27)
        const reach = scale * 1.26
        const withinNest = (p: CavernWebPoint) => p.y <= top && Math.hypot(p.x - hub.x, p.z - hub.z) <= reach
        appendCavernWebCluster(wallLines, surfaceAt, {
            x: originX + Math.cos(wall.yaw) * wallReach, y: floor, z: originZ + Math.sin(wall.yaw) * wallReach,
            yaw: wall.yaw, scale: scale * 0.62, density: 1.41 + roll(-1, 6) * 0.57,
            seed: nestSeed, salt: 0, fixedScale: true, nest: true,
            withinNest,
        })
        for (const [i, line] of wallLines.entries()) {
            silk.strand(line, scale * (0.005 + roll(i, 268) ** 2 * 0.025), 0.52 + roll(i, 269) * 0.38)
            if (!line.every(withinNest)) continue
            if (i % 3 === 0) addRemnantAnchor(line, 0.25 + roll(i, 272) * 0.50, true)
            if (i % 4 !== 0) continue
            const anchor = line[Math.floor(line.length * 0.55)]
            if (anchor.y < hub.y + 0.08) continue
            const points = Array.from({length: 9}, (_, j): CavernWebPoint => {
                const t = j / 8
                return {x: hub.x + (anchor.x - hub.x) * t, z: hub.z + (anchor.z - hub.z) * t,
                    y: hub.y + (anchor.y - hub.y) * t - Math.sin(Math.PI * t) * scale * 0.15}
            })
            silk.strand(points, scale * (0.009 + roll(i, 270) ** 2 * 0.021), 0.68)
            addRemnantAnchor(points, 0.48 + roll(i, 273) * 0.31, true)
        }
    }
    const clearAnchors = remnantAnchors.filter(({point}) => eggFootprints.every(egg =>
        point.y > egg.top + 0.06 || Math.hypot(point.x - egg.x, point.z - egg.z) > egg.radius + 0.13))
    appendRemnants(clearAnchors, remnantCount, roll, silk, remnants)
}

export class SpiderNestBatches {
    private egg?: Mesh
    private brokenEgg?: Mesh
    private remnants?: Mesh
    private webs?: Mesh

    constructor(private readonly parent: TransformNode) {}

    render(nests: readonly SpiderNestPlacement[], floorAt: CavernWebHeightAt, surfaceAt: CavernWebHeightAt,
        wallAt: (x: number, z: number) => boolean, biomeAt: CavernBiomeAt) {
        const eggs = {intact: eggInstances(), broken: eggInstances()}
        const remnants: WebRemnantInstances = {matrices: [], colors: []}
        const silk = new NestSilk()
        for (const nest of nests) appendNest(nest, floorAt, surfaceAt, wallAt, biomeAt, eggs, silk, remnants)
        if (!eggs.intact.matrices.length && !eggs.broken.matrices.length) {
            this.dispose()
            return
        }
        if (!this.egg) {
            const egg = this.egg = createSpiderEggMesh(this.parent.getScene())
            egg.parent = this.parent
            Lights.addShadowCaster(egg, true, true, false, false, undefined, false, false)
        }
        this.submitEggs(this.egg, eggs.intact)
        if (eggs.broken.matrices.length && !this.brokenEgg) {
            const egg = this.brokenEgg = createBrokenSpiderEggMesh(this.egg)
            egg.parent = this.parent
            Lights.addShadowCaster(egg, true, true, false, false, undefined, false, false)
        }
        if (this.brokenEgg) this.submitEggs(this.brokenEgg, eggs.broken)
        if (remnants.matrices.length && !this.remnants) {
            this.remnants = createWebRemnantMesh(this.parent.getScene(), 'spiderNestRemnants')
            this.remnants.parent = this.parent
        }
        if (this.remnants) submitWebRemnants(this.remnants, remnants)
        if (!this.webs) {
            const webs = this.webs = new Mesh('spiderNestSilk', this.parent.getScene())
            webs.parent = this.parent
            webs.isPickable = false
            webs.alphaIndex = 8
            webs.material = createCavernWebMaterial(this.parent, Lights.personalLight, true)
        }
        const vertices = new VertexData()
        vertices.positions = silk.positions
        vertices.indices = silk.indices
        vertices.applyToMesh(this.webs)
        this.webs.setVerticesData('webCoverage', silk.coverage, false, 1)
        this.webs.setVerticesData('webSediment', silk.tints, false, 4)
        // Applying new indices replaces the submesh cached by the frozen render list.
        ActiveMeshFreezer.invalidate()
    }

    private submitEggs(mesh: Mesh, batch: ReturnType<typeof eggInstances>) {
        mesh.setEnabled(batch.matrices.length > 0)
        if (!batch.matrices.length) return
        mesh.thinInstanceSetBuffer('matrix', new Float32Array(batch.matrices), 16)
        mesh.thinInstanceSetBuffer('eggStyle', new Float32Array(batch.styles), 4)
        mesh.thinInstanceSetBuffer('eggDust', new Float32Array(batch.dust), 4)
        mesh.thinInstanceRefreshBoundingInfo()
    }

    dispose() {
        if (this.brokenEgg) Lights.removeShadowCaster(this.brokenEgg, true, true)
        this.brokenEgg?.dispose(false, false)
        if (this.egg) Lights.removeShadowCaster(this.egg, true, true)
        this.egg?.dispose(false, true)
        this.webs?.dispose(false, true)
        this.remnants?.dispose(false, false)
        this.egg = this.brokenEgg = this.webs = this.remnants = undefined
    }
}
