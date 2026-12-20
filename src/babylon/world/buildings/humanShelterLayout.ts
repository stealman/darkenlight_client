import { Matrix, Vector3 } from '@babylonjs/core'
import { appendSlateDebris, appendSlateRoof } from './slateRoof'
import { createStaticVariation } from '../statics/staticVariation'
import { BUILDING_WEAR_DEFAULTS, SHELTER_SHAPE_DEFAULTS } from '@game/world/buildings/buildingAppearance'
import type { BuildingAppearance } from '@game/world/buildings/buildingAppearance'
import { applyBuildingWear, buildingWoodStyle, HOUSE_PART, roofTileToneIndex } from './buildingWear'
import type { BuildingDetail, BuildingStonePart, BuildingTimberPart } from './buildingWear'
import type { HumanHouseOptions } from './humanHouseLayout'

type Facing = NonNullable<HumanHouseOptions['facing']>
type SideFills = Partial<Record<Facing, 'NONE' | 'CAMP_FENCE'>>

export const SHELTER_POST_SIZE = SHELTER_SHAPE_DEFAULTS.postSize
export const SHELTER_FENCE_THICKNESS = 0.10
export const humanShelterDefaults = {
    width: 5, depth: 3, facing: '+Z', seed: 1, roofSnow: 'auto', roofTone: 'terracotta',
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

export function createHumanShelter(options: HumanShelterOptions, detail: BuildingDetail = 'high') {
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
    const postBase = options.stoneFeet === false ? 0 : 0.125
    const seed = Number.isFinite(options.seed) ? options.seed! | 0 : 1
    const roofSnow = Number.isFinite(options.roofSnow) ? bounded(options.roofSnow as number, 0, 0, 1) : 'auto'
    const turn = Matrix.RotationY(facing.yaw)
    const variation = createStaticVariation(seed, {x: worldWidth, z: worldDepth}, 2)
    const slope = Math.tan(pitch)
    const roofY = (z: number) => height + (z + depth / 2) * slope
    const shell: BuildingTimberPart[] = []
    const masonry: BuildingStonePart[] = []
    const shadowBoxes: Matrix[] = []
    const wood = buildingWoodStyle(options.woodTone)
    const timber = wood.beams
    const board = wood.boards
    const box = (w: number, h: number, d: number, x: number, y: number, z: number,
        kind: BuildingTimberPart['kind'], uv = timber, pitch = 0, roll = 0) => {
        const matrix = Matrix.Scaling(w, h, d).multiply(Matrix.RotationYawPitchRoll(0, pitch, roll))
            .setTranslationFromFloats(x, y, z).multiply(turn)
        shell.push({matrix, uv, kind, seed: variation.unit(shell.length, 7), detail: 0})
        return matrix
    }

    for (const x of [-width / 2, width / 2]) {
        for (const z of [-depth / 2, depth / 2]) {
            const index = shell.length
            const h = roofY(z) - postBase - 0.06
            const post = box(postSize, h, postSize, x, postBase + h / 2, z,
                HOUSE_PART.timber, timber, 0, variation.signed(index, 4) * 0.026)
            const foot = Vector3.TransformCoordinates(new Vector3(x, postBase, z), turn)
            post.setTranslationFromFloats(foot.x + post.m[4] / 2, foot.y + post.m[5] / 2, foot.z + post.m[6] / 2)
            shell[index].wearProfile = 'post'
            shadowBoxes.push(post)
            if (postBase > 0) {
                const matrix = Matrix.Scaling(postSize + 0.14, 0.18, postSize + 0.14)
                    .multiply(Matrix.RotationY(variation.signed(index, 2) * 0.10))
                    .setTranslationFromFloats(x, 0.065, z).multiply(turn)
                masonry.push({matrix, seed: variation.unit(index, 6), roof: false, exposed: true, footing: true})
            }
            const side = Math.sign(x)
            box(0.105, 0.58, 0.13, x - side * 0.19, roofY(z) - 0.34, z,
                HOUSE_PART.timber, timber, 0, -side * 0.71)
        }
    }

    const roofWidth = width + 2 * overhang
    const roofDepth = (depth + 2 * overhang) / Math.cos(pitch)
    const panels: Matrix[] = []
    // Shed facing marks the high side. Turn the courses downhill before rotating into world axes.
    const place = Matrix.RotationYawPitchRoll(Math.PI, pitch, 0).setTranslationFromFloats(0, roofY(0), 0).multiply(turn)
    shadowBoxes.push(appendSlateRoof(shell, panels, place, timber, variation.unit(shell.length, 7),
        roofWidth, roofDepth, Math.ceil(roofWidth / 4), Math.ceil(roofDepth / 4)))
    for (const x of [-roofWidth / 2, roofWidth / 2]) {
        box(0.13, 0.17, roofDepth + 0.06, x, roofY(0) - 0.03, 0, HOUSE_PART.roofTimber, timber, -pitch)
    }
    for (const z of [-depth / 2 - overhang, depth / 2 + overhang]) {
        box(roofWidth + 0.11, 0.16, 0.13, 0, roofY(z) - 0.11, z, HOUSE_PART.roofTimber)
    }
    for (const z of [-depth / 2, depth / 2]) {
        box(width + 0.16, 0.20, 0.19, 0, roofY(z) - 0.15, z, HOUSE_PART.roof)
    }

    // Cap the exposed upper ends of the slates and support the deck between the posts.
    const high = depth / 2 + overhang
    box(roofWidth + 0.12, 0.095, 0.18, 0, roofY(high) + 0.025, high, HOUSE_PART.ridge, timber, -pitch)
    shell[shell.length - 1].wearProfile = 'fixed'
    const bays = Math.ceil(width / (detail === 'low' ? 1.5 : 0.76))
    for (let i = 1; i < bays; i++) {
        box(0.11, 0.135, roofDepth + 0.19, width * (i / bays - 0.5), roofY(0) - 0.16 / Math.cos(pitch), 0,
            HOUSE_PART.roof, timber, -pitch)
        shell[shell.length - 1].wearProfile = 'fixed'
    }

    for (const [side, dir] of Object.entries(directions)) {
        if (options.sideFills?.[side as Facing] !== 'CAMP_FENCE') continue
        const x = (dir.x * facing.z - dir.z * facing.x) * width / 2
        const z = (dir.x * facing.x + dir.z * facing.z) * depth / 2
        const length = (x ? depth : width) - postSize / 2
        const section = shell.length
        const slope = variation.signed(section, 28) * 0.024
        const sideTurn = Matrix.RotationY(x ? -Math.PI / 2 : 0)
        const placement = sideTurn.setTranslationFromFloats(x, 0, z).multiply(turn)
        for (const y of [0.41, 0.92]) {
            const index = shell.length
            const r = (channel: number) => variation.signed(index, channel)
            const rail = Matrix.FromValues(length, r(12) * 0.048, r(13) * 0.034, 0,
                r(14) * 0.018, 0.13 + r(15) * 0.039, r(16) * 0.034, 0,
                0, 0, SHELTER_FENCE_THICKNESS * (1 + r(17) * 0.26), 0, 0, y + r(18) * 0.02, 0, 1)
                .multiply(Matrix.RotationZ(slope)).multiply(placement)
            shell.push({matrix: rail, uv: timber, kind: HOUSE_PART.timber, seed: variation.unit(index, 7), detail: 0})
            shadowBoxes.push(rail)
        }
        const count = Math.max(1, Math.floor(length / 0.58))
        for (let i = 0; i < count; i++) {
            const index = shell.length
            const r = (channel: number) => variation.signed(index, channel)
            const at = ((i + 0.5) / count - 0.5) * length + r(19) * 0.053
            const h = 0.90 + r(20) * 0.12
            const w = 0.131 + r(21) * 0.037, d = 0.076 + r(22) * 0.022
            const slat = Matrix.FromValues(w, r(23) * 0.064, r(24) * 0.022, 0,
                0, h, 0, 0, r(25) * 0.020, r(26) * 0.038, d, 0, 0, 0, 0, 1)
                .multiply(Matrix.RotationYawPitchRoll(r(27) * 0.34, r(28) * 0.065, r(29) * 0.11))
            const {m} = slat
            slat.setTranslationFromFloats(at + m[4] / 2, 0.17 + r(30) * 0.037 + m[5] / 2, r(31) * 0.023 + m[6] / 2)
            shell.push({matrix: slat.multiply(placement), uv: board, kind: HOUSE_PART.board,
                seed: variation.unit(index, 7), detail: 0, wearProfile: 'fence'})
        }
    }
    const damage = Math.round(bounded(options.damage, BUILDING_WEAR_DEFAULTS.damage, 0, 10))
    if (detail !== 'low') appendSlateDebris(shell, turn, variation, width, depth, damage)
    const wear = applyBuildingWear(shell, masonry, seed, width, depth, options, detail)
    return {panels, damage, shell: wear.shell, masonry: wear.masonry, shadowBoxes, stone: {beige: false, roughness: 0.36 + wear.imprecision * 0.53},
        roofSnow, roofTone: roofTileToneIndex(options.roofTone),
        width, depth, halfExtentX: worldWidth / 2, halfExtentZ: worldDepth / 2, yaw: facing.yaw,
        ridgeY: roofY(depth / 2 + overhang)} as const
}
