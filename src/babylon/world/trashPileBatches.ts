import { Color3, Matrix, Mesh, Quaternion, TransformNode, Vector3, VertexData } from '@babylonjs/core'
import { normalizeTrashPile, type TrashPileMetadata } from '@game/world/statics/trashPile'
import type { CavernBiome } from '@game/world/cavernTerrain'
import { MaterialEnum1 } from '../materials'
import { Lights } from '../scene/lights'
import { appendLooseCavernRock, buildCavernNormals } from './cavernDecoration'
import { cavernBiomes } from './cavernBiomes'
import { cavernWebRandom, type CavernWebHeightAt } from './cavernWebGeometry'
import { createCavernRockMaterial } from './rockyCavern'
import type { CavernDetail } from './rockyCavernSurface'
import { applyNestPrefab, type BeddingPart } from './nestPrefabs'
import { configureTrashPileWeather, createBeddingMaterial, createTrashPileMaterial } from './trashPileMaterials'

export interface TrashPilePlacement {x: number; z: number; metadata: TrashPileMetadata}

const colors = (hex: string[]) => hex.map(value => Color3.FromHexString(value).toLinearSpace())
const ragColors = [
    colors(['#C3B398', '#ADA087']),
    colors(['#995951', '#86464F']),
    colors(['#597F94', '#7696A8']),
    colors(['#678455', '#81975E']),
    colors(['#846C88', '#6D5279']),
    colors(['#B28B50', '#A17848']),
    colors(['#566069', '#444C58']),
]
const sediment = colors(['#665952', '#4D433E', '#859499', '#8B7358'])
const goldenAngle = Math.PI * (3 - Math.sqrt(5))
const turn = Math.PI * 2
const partNames = ['sheet', 'fold', 'roll', 'wood', 'blade', 'strap', 'stone', 'burrow', 'straw', 'bones'] as const
type Part = typeof partNames[number]
type Surface = 'cloth' | 'scrap' | 'stone' | 'bedding'
type PileMaterial = ReturnType<typeof createTrashPileMaterial>
type BiomeAt = ((x: number, z: number) => CavernBiome | undefined) | undefined
type Batch = {matrices: number[]; tints: number[]; weather: number[]; ground: number[]}
type Point = {x: number; y: number; z: number}
type MudAt = (x: number, z: number) => boolean

function isBedding(part: Part): part is BeddingPart {
    return part === 'burrow' || part === 'straw' || part === 'bones'
}

function isCloth(part: Part): part is 'sheet' | 'fold' | 'roll' {
    return part === 'sheet' || part === 'fold' || part === 'roll'
}

const ragGrid = {HIGH: [6, 8], MEDIUM: [5, 5], LOW: [3, 4]} as const

function ragMesh(mesh: Mesh, profile: number, detail: CavernDetail) {
    const positions: number[] = [], indices: number[] = [], uv: number[] = []
    // Sample across the folds on sheets, around the circumference on rolls.
    const [short, long] = ragGrid[detail]
    const columns = profile === 2 ? long : short, rows = profile === 2 ? short : long
    for (let row = 0; row <= rows; row++) for (let column = 0; column <= columns; column++) {
        const u = column / columns, v = row / rows
        const x = u - 0.5, z = v - 0.5
        const core = Math.max(0, 1 - (x * 1.77) ** 2 - (z * 1.75) ** 2)
        const fold = Math.sin(z * (profile === 2 ? 19 : 25) + x * 4.7 + Math.sin(x * 13 + profile) * 0.72)
        const wrinkle = Math.sin(x * 19.5 - z * 7.9 + profile * 2.2)
        const edgeX = Math.abs(x) ** 5 * 30, edgeZ = Math.abs(z) ** 5 * 30
        const tear = (cavernWebRandom(714 + profile, row, column) - 0.5) * 0.15
        const curl = (edgeX + edgeZ) * (0.024 + Math.max(0, Math.sin(x * 9.6 + z * 10 + profile)) * 0.071)
        if (profile === 2) {
            const angle = u * turn
            const width = 0.35 + Math.sin(z * 6.5 + 2.8) * 0.09 + fold * 0.034
            const bulge = 0.10 + core * 0.047 + wrinkle * 0.013
            positions.push(Math.sin(angle) * width + Math.sin(z * 4.7) * 0.072,
                0.035 + (1 + Math.cos(angle)) * bulge + fold * 0.021,
                z + Math.sin(angle * 2.0) * 0.053 + edgeZ * tear)
        } else {
            const lift = profile === 0 ? 0.13 : 0.29
            const y = 0.032 + core * lift + fold * (0.023 + core * 0.064) + wrinkle * 0.023 + curl
            positions.push(x + Math.sin(z * 9.5 + profile) * 0.061 + edgeX * tear,
                y, z + Math.sin(x * 13.1 + profile * 2) * 0.049 + edgeZ * tear)
        }
        uv.push(u, v)
        if (row === rows || column === columns) continue
        const a = row * (columns + 1) + column, b = a + columns + 1
        indices.push(a, a + 1, b, a + 1, b + 1, b)
    }
    applySurface(mesh, positions, indices, uv)
}

const shardOutlines = {
    wood: [[-0.44, -0.41], [-0.08, -0.51], [0.19, -0.38], [0.46, -0.46], [0.39, 0.23],
        [0.08, 0.51], [-0.17, 0.31], [-0.46, 0.43]] as const,
    blade: [[-0.29, -0.47], [0.12, -0.57], [0.48, -0.13], [0.34, 0.38], [0.16, 0.52],
        [-0.04, 0.30], [-0.22, 0.42], [-0.39, 0.15]] as const,
    strap: [[-0.45, -0.49], [0.18, -0.44], [0.42, -0.11], [0.31, 0.36], [0.13, 0.51],
        [-0.35, 0.37], [-0.25, 0.03]] as const,
}

function shardMesh(mesh: Mesh, shape: keyof typeof shardOutlines) {
    const outline = shardOutlines[shape]
    const positions: number[] = [], indices: number[] = [], uv: number[] = []
    const cap = (x: number, z: number) => shape === 'strap' ? z * z * 1.6 + x * 0.24 : x * (shape === 'blade' ? 0.42 : 0.12)
    const triangle = (a: Point, b: Point, c: Point) => {
        for (const point of [a, b, c]) {
            indices.push(positions.length / 3)
            positions.push(point.x, point.y, point.z)
            uv.push(point.x + 0.5, point.z + 0.5)
        }
    }
    const bottom = outline.map(([x, z]) => ({x, y: cap(x, z) - 0.29, z}))
    const upper = outline.map(([x, z]) => ({x: x * 0.89, y: cap(x, z) + (shape === 'blade' && x > 0 ? 0.10 : 0.38), z: z * 0.94}))
    for (let i = 0; i < outline.length; i++) {
        const j = (i + 1) % outline.length
        triangle(upper[i], upper[j], {x: 0, y: 0.37, z: 0})
        triangle(bottom[j], bottom[i], {x: 0, y: -0.29, z: 0})
        triangle(bottom[i], bottom[j], upper[i])
        triangle(bottom[j], upper[j], upper[i])
    }
    applySurface(mesh, positions, indices, uv)
}

function applySurface(mesh: Mesh, positions: number[], indices: number[], uv: number[]) {
    const vertices = new VertexData()
    vertices.positions = positions
    vertices.indices = indices
    vertices.normals = buildCavernNormals(positions, indices)
    vertices.applyToMesh(mesh)
    mesh.setVerticesData('pileUv', uv, false, 2)
}

function rockMesh(mesh: Mesh) {
    const positions: number[] = [], indices: number[] = [], surface: number[] = []
    appendLooseCavernRock(positions, indices, surface, 3379, 0, 0, 0, 0.52, 0.63, 227, {sides: 5, capWidth: 0.62, lean: 0.44})
    const vertices = new VertexData()
    vertices.positions = positions
    vertices.indices = indices
    vertices.normals = buildCavernNormals(positions, indices)
    vertices.applyToMesh(mesh)
    mesh.setVerticesData('cavernSurface', surface, false, 4)
}

function appendPile(pile: TrashPilePlacement, groundAt: CavernWebHeightAt,
    biomeAt: BiomeAt, mudAt: MudAt | undefined, batches: Record<Part, Batch>) {
    const {x, z} = pile
    const floor = groundAt(x, z)
    if (floor === undefined) return
    const {trashSize, trashSeed} = normalizeTrashPile(pile.metadata)
    const roll = (index: number, salt: number) => cavernWebRandom(trashSeed, index, salt)
    const sizeStep = trashSize - 3
    const pileScale = trashSize === 1 ? .60 : trashSize === 2 ? .80 : 1
    const pieceScale = pileScale * 1.066 * (0.87 + roll(-1, 0) * 0.26)
    const spread = pieceScale * Math.sqrt(1 + sizeStep * 0.22)
    const phase = roll(-1, 1) * turn
    const biome = biomeAt ? biomeAt(x, z) ?? 0 : 3
    const dirt = sediment[biome]
    const wet = Math.min(1, cavernBiomes[biome].wetness * (0.18 + roll(-1, 2) * 0.75))
    const {r: dustR, g: dustG, b: dustB} = dirt

    const at = (index: number, radius: number) => {
        const a = phase + goldenAngle * index + (roll(index, 6) - 0.5) * 0.44
        const xx = x + Math.cos(a) * radius, zz = z + Math.sin(a) * radius
        const y = groundAt(xx, zz)
        if (y === undefined || Math.abs(y - floor) > 0.51) return
        return {x: xx, y, z: zz, groundY: y}
    }
    const submit = (part: Part, i: number, p: Point & {groundY: number}, width: number, height: number, length: number, lean: number) => {
        const yaw = phase + roll(i, 7) * turn
        const rotation = Quaternion.RotationYawPitchRoll(yaw, (roll(i, 8) - 0.5) * lean, (roll(i, 9) - 0.5) * lean)
        const matrix = Matrix.Compose(new Vector3(width, height, length), rotation, new Vector3(p.x, p.y, p.z))
        batches[part].matrices.push(...matrix.m)
        batches[part].ground.push(p.groundY, mudAt?.(p.x, p.z) ? 1 : 0)
    }

    const hasBurrow = trashSize >= 3
    if (hasBurrow) {
        submit('burrow', 200, {x, y: floor, z, groundY: floor}, pieceScale, pieceScale, pieceScale, 0)
    }
    for (let i = 0; i < 2 + trashSize; i++) {
        const index = 210 + i
        const p = at(index, spread * (0.49 + roll(index, 10) * 0.42))
        if (!p) continue
        const size = pieceScale * (0.69 + roll(index, 11) * 0.56)
        submit('straw', index, p, size, size, size, 0.13)
    }
    for (let i = 0; i < (trashSize >= 4 ? 2 : 1); i++) {
        const index = 230 + i
        const p = at(index, spread * (0.93 + roll(index, 10) * 0.08))
        if (!p) continue
        const size = pieceScale * (0.71 + roll(index, 11) * 0.32)
        submit('bones', index, p, size, size, size, 0.09)
    }

    const ragCount = 10 + sizeStep * 2 + Math.floor(roll(-1, 3) * 3)
    const firstHue = Math.floor(roll(-1, 21) * ragColors.length)
    const hueStep = 1 + Math.floor(roll(-1, 22) * (ragColors.length - 1))
    for (let i = 0; i < ragCount; i++) {
        const core = i < 3
        const reach = core && !hasBurrow ? spread * i * 0.16
            : spread * (0.44 + Math.sqrt(i / ragCount) * 0.31 + roll(i, 10) * 0.12)
        const p = at(i, reach)
        if (!p) continue
        const variety = roll(i, 11)
        const part = i === 0 ? 'fold' : i === 1 || variety < 0.42 ? 'sheet' : variety < 0.75 ? 'fold' : 'roll'
        const strip = part === 'sheet' && !core && roll(i, 20) < 0.37
        const width = pieceScale * (core ? 0.43 + roll(i, 12) * 0.21
            : strip ? 0.12 + roll(i, 12) * 0.13 : 0.19 + roll(i, 12) * 0.28)
        const length = width * (strip ? 2.0 + roll(i, 13) * 1.28 : part === 'roll' ? 1.37 + roll(i, 13) * 0.44 : 0.68 + roll(i, 13) * 0.76)
        const height = pieceScale * (core ? 0.48 + roll(i, 14) * 0.36 : 0.16 + roll(i, 14) * 0.39)
        p.y += pieceScale * (core && !hasBurrow ? 0.036 + roll(i, 15) * 0.075 : roll(i, 15) * 0.032)
        submit(part, i, p, width, height, length, core ? 0.25 : 0.37)
        const hue = ragColors[(firstHue + i * hueStep) % ragColors.length]
        const tint = hue[roll(i, 16) < 0.45 ? 0 : 1]
        const light = 0.82 + roll(i, 17) * 0.37
        batches[part].tints.push(tint.r * light, tint.g * light, tint.b * light, roll(i, 18))
        batches[part].weather.push(dustR, dustG, dustB, Math.min(1, wet * (0.60 + roll(i, 19) * 0.58)))
    }

    const scrapCount = 7 + sizeStep * 2 + Math.floor(roll(-1, 4) * 3)
    const woodCells = [MaterialEnum1.WOOD_1.uv, MaterialEnum1.WOOD_3.uv, MaterialEnum1.WOOD_PLANKS_DARK.uv]
    for (let i = 0; i < scrapCount; i++) {
        const index = i + 70
        const reach = spread * (hasBurrow ? 0.58 + roll(index, 10) * 0.33
            : i < 2 ? 0.53 + roll(index, 10) * 0.22 : 0.34 + roll(index, 10) * 0.60)
        const p = at(index, reach)
        if (!p) continue
        const material = roll(index, 11)
        const part = i === 0 ? 'wood' : i === 1 ? 'blade' : material < 0.55 ? 'wood' : material < 0.76 ? 'blade' : 'strap'
        const isMetal = part !== 'wood'
        const size = pieceScale * (0.69 + roll(index, 12) * 0.45)
        const width = size * (isMetal ? 0.10 + roll(index, 13) * 0.21 : 0.12 + roll(index, 13) * 0.24) * (i < 2 ? 1.15 : 1)
        const length = size * (isMetal ? 0.22 + roll(index, 14) * 0.39 : 0.38 + roll(index, 14) * 0.43) * (i < 2 ? 1.20 : 1)
        const height = size * (isMetal ? 0.047 + roll(index, 15) * 0.033 : 0.085 + roll(index, 15) * 0.084)
        p.y += height * 0.44 + pieceScale * (i < 2 ? 0.055 : Math.max(0, 0.53 - reach / spread) * 0.74)
        submit(part, index, p, width, height, length, isMetal ? 0.42 : 0.37)
        const tone = 0.72 + roll(index, 16) * 0.42
        const cell = isMetal ? MaterialEnum1.STEEL_1.uv : woodCells[Math.floor(roll(index, 17) * woodCells.length)]
        batches[part].tints.push(tone, tone * (0.76 + roll(index, 18) * 0.19), tone * 0.83, roll(index, 19))
        batches[part].weather.push(cell.x, cell.y, Number(isMetal), wet * (0.38 + roll(index, 20) * 0.49))
    }

    const stoneCount = 3 + trashSize + Math.floor(roll(-1, 5) * 5)
    for (let i = 0; i < stoneCount; i++) {
        const index = i + 140, p = at(index, spread * (0.37 + roll(index, 10) * 0.71))
        if (!p) continue
        const size = pieceScale * (0.064 + roll(index, 11) ** 1.4 * 0.204)
        submit('stone', index, p, size, size * (0.62 + roll(index, 12) * 0.58), size * (0.75 + roll(index, 13) * 0.47), 0.69)
        if (biomeAt) {
            const color = biomeAt(p.x, p.z) ?? biome
            batches.stone.weather.push(Number(color === 1), Number(color === 2), Number(color === 3))
        }
    }
}

export class TrashPileBatches {
    private readonly parts = new Map<Part, Mesh>()
    private readonly materials = new Map<Surface, PileMaterial>()
    private mixedBiomes = false
    private detail: CavernDetail = 'HIGH'

    constructor(private readonly parent: TransformNode, private readonly lighting: 'shared' | 'scene' = 'shared') {}

    render(piles: readonly TrashPilePlacement[], groundAt: CavernWebHeightAt,
        biomeAt: BiomeAt, detail: CavernDetail, mudAt?: MudAt) {
        if (!piles.length && !this.parts.size) return
        if (detail !== this.detail || this.mixedBiomes !== !!biomeAt) {
            this.mixedBiomes = !!biomeAt
            this.dispose()
            this.detail = detail
        }
        const batches = Object.fromEntries(partNames.map((part): [Part, Batch] =>
            [part, {matrices: [], tints: [], weather: [], ground: []}])) as Record<Part, Batch>
        for (const pile of piles) appendPile(pile, groundAt, biomeAt, mudAt, batches)
        for (const part of partNames) {
            const batch = batches[part]
            const existing = this.parts.get(part)
            if (!batch.matrices.length) {
                existing?.setEnabled(false)
                continue
            }
            const mesh = existing ?? this.createPart(part)
            mesh.thinInstanceSetBuffer('matrix', new Float32Array(batch.matrices), 16)
            mesh.thinInstanceSetBuffer('trashGround', new Float32Array(batch.ground), 2)
            if (part === 'stone') {
                if (biomeAt) mesh.thinInstanceSetBuffer('cavernBiome', new Float32Array(batch.weather), 3)
            } else if (!isBedding(part)) {
                mesh.thinInstanceSetBuffer('trashTint', new Float32Array(batch.tints), 4)
                mesh.thinInstanceSetBuffer('trashWeather', new Float32Array(batch.weather), 4)
            }
            mesh.thinInstanceRefreshBoundingInfo()
            mesh.setEnabled(true)
        }
    }

    private getMaterial(surface: Surface) {
        let material = this.materials.get(surface)
        if (!material) {
            const scene = this.parent.getScene()
            material = surface === 'stone'
                ? configureTrashPileWeather(createCavernRockMaterial(scene, this.mixedBiomes ? 15 : 8, 'simple'), .70)
                : surface === 'bedding' ? createBeddingMaterial(scene)
                : createTrashPileMaterial(scene, surface === 'cloth')
            this.materials.set(surface, material)
        }
        return material
    }

    private createPart(part: Part) {
        const scene = this.parent.getScene()
        const mesh = new Mesh('trashPile-' + part, scene)
        mesh.parent = this.parent
        mesh.isPickable = false
        mesh.receiveShadows = true
        if (isCloth(part)) ragMesh(mesh, partNames.indexOf(part), this.detail)
        else if (isBedding(part)) applyNestPrefab(mesh, part, this.detail)
        else if (part === 'stone') rockMesh(mesh)
        else shardMesh(mesh, part)
        mesh.material = this.getMaterial(part === 'stone' ? 'stone' : isBedding(part) ? 'bedding' : isCloth(part) ? 'cloth' : 'scrap')
        if (this.lighting === 'shared') Lights.registerSharedLightMesh(mesh)
        Lights.addShadowCaster(mesh, true, true, false, false, undefined, false, false)
        this.parts.set(part, mesh)
        return mesh
    }

    dispose() {
        for (const mesh of this.parts.values()) {
            if (this.lighting === 'shared') Lights.unregisterSharedLightMesh(mesh)
            Lights.removeShadowCaster(mesh, true, true)
            mesh.dispose(false, false)
        }
        this.parts.clear()
        for (const material of this.materials.values()) material.dispose()
        this.materials.clear()
    }
}
