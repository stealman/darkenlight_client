import { Matrix, Vector3 } from '@babylonjs/core'
import { MaterialEnum1 } from '@/babylon/materials'
import { createStaticVariation } from '../statics/staticVariation'
import { BUILDING_WEAR_DEFAULTS, SHELTER_SHAPE_DEFAULTS } from '@game/world/buildings/buildingAppearance'
import type { BuildingAppearance } from '@game/world/buildings/buildingAppearance'
import { applyBuildingWear, HOUSE_PART } from './buildingWear'
import type { BuildingStonePart, BuildingTimberPart } from './buildingWear'
import type { HumanHouseOptions } from './humanHouseLayout'

type Facing = NonNullable<HumanHouseOptions['facing']>
type SideFills = Partial<Record<Facing, 'NONE' | 'CAMP_FENCE'>>

export const SHELTER_POST_SIZE = SHELTER_SHAPE_DEFAULTS.postSize
export const SHELTER_FENCE_THICKNESS = 0.10
export const humanShelterDefaults = {
    width: 5, depth: 3, facing: '+Z', seed: 1, roofSnow: 'auto',
    ...SHELTER_SHAPE_DEFAULTS, ...BUILDING_WEAR_DEFAULTS,
    sideFills: {'-X': 'NONE', '+X': 'CAMP_FENCE', '-Z': 'CAMP_FENCE', '+Z': 'NONE'},
} as const

export interface HumanShelterOptions extends BuildingAppearance {
    width?: number
    depth?: number
    facing?: Facing
    sideFills?: SideFills
}

const directions: Record<Facing, {x: number, z: number, yaw: number}> = {
    '+Z': {x: 0, z: 1, yaw: 0}, '-Z': {x: 0, z: -1, yaw: Math.PI},
    '+X': {x: 1, z: 0, yaw: Math.PI / 2}, '-X': {x: -1, z: 0, yaw: -Math.PI / 2},
}

function bounded(value: number | undefined, fallback: number, min: number, max: number) {
    return Number.isFinite(value) ? Math.min(max, Math.max(min, value!)) : fallback
}

export function createHumanShelter(options: HumanShelterOptions) {
    // The width, depth and side names are in world axes, as in the saved shed data.
    const worldWidth = Math.round(bounded(options.width, 5, 2, Infinity))
    const worldDepth = Math.round(bounded(options.depth, 3, 2, Infinity))
    const facing = directions[options.facing ?? '+Z'] ?? directions['+Z']
    const width = facing.x ? worldDepth : worldWidth
    const depth = facing.x ? worldWidth : worldDepth
    const pitch = bounded(options.roofPitch, SHELTER_SHAPE_DEFAULTS.roofPitch, 4, 30) * Math.PI / 180
    const height = bounded(options.height, SHELTER_SHAPE_DEFAULTS.height, 1.45, 3.4)
    const overhang = bounded(options.overhang, SHELTER_SHAPE_DEFAULTS.overhang, 0.12, 0.70)
    const postSize = bounded(options.postSize, SHELTER_POST_SIZE, 0.12, 0.34)
    const postBase = options.stoneFeet === false ? 0 : 0.14
    const seed = Number.isFinite(options.seed) ? options.seed! | 0 : 1
    const roofSnow = Number.isFinite(options.roofSnow) ? bounded(options.roofSnow as number, 0, 0, 1) : 'auto'
    const turn = Matrix.RotationY(facing.yaw)
    const variation = createStaticVariation(seed, {x: worldWidth, z: worldDepth}, 2)
    const slope = Math.tan(pitch)
    const roofY = (z: number) => height + (z + depth / 2) * slope
    const shell: BuildingTimberPart[] = []
    const masonry: BuildingStonePart[] = []
    const shadowBoxes: Matrix[] = []
    const timber = MaterialEnum1.WOOD_3.uv
    const board = MaterialEnum1.WOOD_2.uv
    const box = (w: number, h: number, d: number, x: number, y: number, z: number,
        kind: BuildingTimberPart['kind'], uv = timber, pitch = 0, roll = 0, detail = 0) => {
        const matrix = Matrix.Scaling(w, h, d).multiply(Matrix.RotationYawPitchRoll(0, pitch, roll))
            .setTranslationFromFloats(x, y, z).multiply(turn)
        shell.push({matrix, uv, kind, seed: variation.unit(shell.length, 7), detail})
        return matrix
    }

    for (const x of [-width / 2, width / 2]) {
        for (const z of [-depth / 2, depth / 2]) {
            const index = shell.length
            const h = roofY(z) - postBase - 0.06
            shadowBoxes.push(box(postSize, h, postSize, x, postBase + h / 2, z,
                HOUSE_PART.timber, timber, 0, variation.signed(index, 4) * 0.026))
            if (postBase > 0) {
                const matrix = Matrix.Scaling(postSize + 0.14, 0.18, postSize + 0.14)
                    .multiply(Matrix.RotationY(variation.signed(index, 2) * 0.10))
                    .setTranslationFromFloats(x, 0.065, z).multiply(turn)
                masonry.push({matrix, seed: variation.unit(index, 6), roof: false, exposed: true})
            }
            const side = Math.sign(x)
            box(0.105, 0.58, 0.13, x - side * 0.19, roofY(z) - 0.34, z,
                HOUSE_PART.timber, timber, 0, -side * 0.71)
        }
    }

    const roofWidth = width + 2 * overhang
    const roofDepth = (depth + 2 * overhang) / Math.cos(pitch)
    shadowBoxes.push(box(roofWidth, 0.10, roofDepth, 0, roofY(0) - 0.05, 0, HOUSE_PART.roof, timber, -pitch))
    for (const x of [-roofWidth / 2, roofWidth / 2]) {
        box(0.13, 0.17, roofDepth + 0.06, x, roofY(0) - 0.03, 0, HOUSE_PART.roofTimber, timber, -pitch)
    }
    for (const z of [-depth / 2 - overhang, depth / 2 + overhang]) {
        box(roofWidth + 0.11, 0.16, 0.13, 0, roofY(z) - 0.11, z, HOUSE_PART.roofTimber)
    }
    for (const z of [-depth / 2, depth / 2]) {
        box(width + 0.16, 0.20, 0.19, 0, roofY(z) - 0.15, z, HOUSE_PART.roof)
    }

    const rows = Math.ceil(roofDepth / 0.53)
    const cols = Math.round(roofWidth / 0.38)
    const spacing = roofWidth / cols
    const stride = roofDepth / rows
    for (let row = 0; row < rows; row++) {
        const stagger = row % 2
        const z = (roofDepth / 2 - (row + 0.5) * stride) * Math.cos(pitch)
        let from = -roofWidth / 2
        for (let col = 1; col <= cols + stagger; col++) {
            const index = shell.length
            const to = col === cols + stagger ? roofWidth / 2 : -roofWidth / 2
                + (col - stagger * 0.5 + variation.signed(index, 1) * 0.09) * spacing
            box(to - from - 0.009, 0.048, stride + 0.035, (from + to) / 2,
                roofY(z) + 0.025 + variation.signed(index, 3) * 0.006, z, HOUSE_PART.tile, MaterialEnum1.ROOF_TILE.uv,
                -pitch * 0.90, variation.signed(index, 5) * 0.018, -(row + 0.5) / rows)
            from = to
        }
    }

    for (const [side, dir] of Object.entries(directions)) {
        if (options.sideFills?.[side as Facing] !== 'CAMP_FENCE') continue
        const x = (dir.x * facing.z - dir.z * facing.x) * width / 2
        const z = (dir.x * facing.x + dir.z * facing.z) * depth / 2
        const dx = x ? 0 : 1, dz = x ? 1 : 0
        const length = (x ? depth : width) - postSize / 2
        for (const y of [0.41, 0.92]) {
            shadowBoxes.push(box(dx ? length : SHELTER_FENCE_THICKNESS, 0.13, dz ? length : SHELTER_FENCE_THICKNESS,
                x, y, z, HOUSE_PART.timber))
        }
        const count = Math.max(1, Math.floor(length / 0.58))
        for (let i = 0; i < count; i++) {
            const at = ((i + 0.5) / count - 0.5) * length
            const h = 0.87 + variation.signed(shell.length, 3) * 0.075
            box(dx ? 0.14 : 0.08, h, dz ? 0.14 : 0.08, x + dx * at, h / 2 + 0.17, z + dz * at,
                HOUSE_PART.board, board, 0, variation.signed(shell.length, 4) * 0.052)
        }
    }
    const wear = applyBuildingWear(shell, masonry, seed, width, depth, options)
    return {shell: wear.shell, masonry: wear.masonry, shadowBoxes, stone: {beige: false, roughness: 0.36 + wear.imprecision * 0.53}, roofSnow,
        width, depth, halfExtentX: worldWidth / 2, halfExtentZ: worldDepth / 2, yaw: facing.yaw,
        ridgeY: roofY(depth / 2 + overhang)} as const
}
