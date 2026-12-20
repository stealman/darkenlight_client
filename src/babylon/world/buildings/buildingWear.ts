import { Matrix, Vector2, Vector3 } from '@babylonjs/core'
import { BUILDING_WEAR_DEFAULTS, ROOF_TILE_TONES } from '@game/world/buildings/buildingAppearance'
import type { BuildingAppearance } from '@game/world/buildings/buildingAppearance'
import { createStaticVariation } from '../statics/staticVariation'
import { MaterialEnum1 } from '@/babylon/materials'

export type BuildingDetail = 'low' | 'medium' | 'high'

export const HOUSE_PART = {board: 0, roof: 1, roofTimber: 2, hardware: 3, timber: 4, tileDebris: 5,
    plaster: 6, fieldstone: 7, planks: 8, shutter: 9, floor: 10, foundation: 11, log: 12, roofPlaster: 13, roofWindow: 14, ridge: 15} as const
export const roofTileToneLabels = {
    terracotta: 'Terracotta', weatheredClay: 'Weathered clay', smokedClay: 'Smoked clay', paleClay: 'Pale clay',
    dirtyGray: 'Dirty gray', ashGray: 'Ash gray', slateGray: 'Slate gray',
} as const

export const buildingWoodToneLabels = {weathered: 'Weathered wood', pale: 'Pale wood', dark: 'Dark wood'} as const

export function buildingWoodStyle(tone: BuildingAppearance['woodTone']) {
    if (tone === 'pale') return {boards: MaterialEnum1.WOOD_1.uv, beams: MaterialEnum1.WOOD_2.uv}
    if (tone === 'dark') return {boards: MaterialEnum1.WOOD_PLANKS_DARK.uv, beams: MaterialEnum1.WOOD_3.uv}
    return {boards: MaterialEnum1.WOOD_2.uv, beams: MaterialEnum1.WOOD_3.uv}
}

export interface BuildingTimberPart {
    matrix: Matrix
    uv: Vector2
    kind: typeof HOUSE_PART[keyof typeof HOUSE_PART]
    seed: number
    detail: number
    wearProfile?: 'post' | 'fence' | 'fixed'
}

export interface BuildingStonePart {
    matrix: Matrix
    seed: number
    roof: boolean
    exposed: boolean
    footing?: boolean
    wall?: boolean
    dressed?: boolean
}

export function roofTileToneIndex(tone: BuildingAppearance['roofTone']) {
    return Math.max(0, ROOF_TILE_TONES.indexOf(tone ?? ROOF_TILE_TONES[0]))
}

export function isRoofTile(kind: BuildingTimberPart['kind']) {
    return kind === HOUSE_PART.tileDebris || kind === HOUSE_PART.ridge
}

export function applyBuildingWear(shell: BuildingTimberPart[], masonry: BuildingStonePart[],
    seed: number, width: number, depth: number, options: BuildingAppearance,
    detail: BuildingDetail, chimney?: {center: Vector3, height: number}) {
    const level = (value: number | undefined, min: number, fallback: number) =>
        Number.isFinite(value) ? Math.max(min, Math.min(10, Math.round(value!))) : fallback
    const imprecision = (10 - level(options.precision, 1, BUILDING_WEAR_DEFAULTS.precision)) / 9
    const damage = level(options.damage, 0, BUILDING_WEAR_DEFAULTS.damage) / 10
    if (imprecision === 0 && damage === 0) return {shell, masonry, chimney, imprecision}

    const variation = createStaticVariation(seed, {x: width, z: depth}, 19)
    const length = (m: Matrix['m'], axis: number) => Math.hypot(m[axis * 4], m[axis * 4 + 1], m[axis * 4 + 2])
    const dimensions = (matrix: Matrix) => [length(matrix.m, 0), length(matrix.m, 1), length(matrix.m, 2)]
    const irregular = (matrix: Matrix, index: number, strength: number, drift: number) => {
        if (strength === 0) return matrix
        const r = (channel: number) => variation.signed(index, channel) * strength
        const shear = Matrix.FromValues(1 + r(0) * 0.12, r(3) * 0.094, r(4) * 0.094, 0,
            r(5) * 0.08, 1 + r(1) * 0.10, r(6) * 0.08, 0, r(7) * 0.09, r(8) * 0.09, 1 + r(2) * 0.12, 0, 0, 0, 0, 1)
        const {m} = matrix
        const rough = shear.multiply(matrix).multiply(Matrix.RotationYawPitchRoll(r(9) * 0.11, r(10) * 0.075, r(11) * 0.075))
        return rough.setTranslationFromFloats(m[12] + r(12) * drift, m[13] + r(13) * drift, m[14] + r(14) * drift)
    }
    const beamSection = (matrix: Matrix, index: number, axis: number, piece: number, pieces: number,
        strength: number) => {
        const crossing = [(axis + 1) % 3, (axis + 2) % 3]
        const {m} = matrix
        const span = axis * 4
        const endpoint = (t: number) => {
            const point = new Vector3(m[12] + m[span] * (t - 0.5),
                m[13] + m[span + 1] * (t - 0.5), m[14] + m[span + 2] * (t - 0.5))
            for (const [side, crossAxis] of crossing.entries()) {
                const along = crossAxis * 4
                const bow = variation.signed(index, 30 + side * 2)
                const kink = variation.signed(index, 31 + side * 2) * (t * 2 - 1)
                const amplitude = Math.min(0.48, 0.105 / Math.max(0.001, length(m, crossAxis)))
                const bend = 4 * t * (1 - t) * amplitude * strength * (bow + kink)
                point.addInPlaceFromFloats(m[along] * bend, m[along + 1] * bend, m[along + 2] * bend)
            }
            return point
        }
        // Adjacent sections share their ends, and both outer ends stay seated on the original supports.
        const from = endpoint(piece / pieces), to = endpoint((piece + 1) / pieces)
        const delta = to.subtract(from)
        const overlap = 1.025
        return matrix.clone().setRowFromFloats(axis, delta.x * overlap, delta.y * overlap, delta.z * overlap, 0)
            .setTranslationFromFloats((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2)
    }
    const fallen = (matrix: Matrix, index: number) => {
        const [long, medium, thin] = dimensions(matrix).sort((a, b) => b - a)
        const {m} = matrix
        const angle = variation.unit(index, 20) * Math.PI * 2
        const scatter = variation.unit(index, 21) * (0.3 + damage * 0.9)
        return Matrix.Scaling(long * (0.75 + variation.unit(index, 22) * 0.22), thin, medium)
            .multiply(Matrix.RotationYawPitchRoll(angle, variation.signed(index, 23) * 0.20, variation.signed(index, 24) * 0.24))
            .setTranslationFromFloats(m[12] + Math.cos(angle) * scatter, 0.10 + thin * 0.5, m[14] + Math.sin(angle) * scatter)
    }
    const timber: BuildingTimberPart[] = []
    for (const [index, part] of shell.entries()) {
        const {kind, matrix, wearProfile} = part
        if (wearProfile === 'fixed') {
            timber.push(part)
            continue
        }
        const isBoard = kind === HOUSE_PART.board
        const lengths = dimensions(matrix)
        const longest = Math.max(...lengths)
        const axis = lengths.indexOf(longest)
        const longBeam = (kind === HOUSE_PART.timber || kind === HOUSE_PART.roofTimber) && longest > 1.45
        const breakBeam = longBeam && damage >= 0.3 && variation.unit(index, 17) < damage * 0.38
        const breakPart = isBoard && variation.unit(index, 16) < damage * 0.15
        const breakBoard = breakPart && longest > 0.7 && variation.unit(index, 18) < 0.65
        // A broken beam needs a real gap even at low detail. Intact beams can stay in one piece.
        const pieces = breakBeam ? 4 : breakBoard ? 2 : detail === 'low' ? 1
            : longBeam && imprecision > 0.25 ? (detail === 'high' ? 4 : 2)
            : wearProfile === 'post' && imprecision > 0 ? 2 : 1
        const lostPiece = breakBeam || breakBoard ? Math.floor(variation.unit(index, 19) * pieces) : breakPart ? 0 : -1
        for (let piece = 0; piece < pieces; piece++) {
            const seedIndex = index * 4 + piece + 10000
            const segment = pieces > 1
                ? beamSection(matrix, index, axis, piece, pieces, Math.max(imprecision, breakBeam ? damage * 0.5 : 0))
                : matrix
            if (piece === lostPiece) {
                timber.push({...part, kind: HOUSE_PART.timber, matrix: fallen(segment, seedIndex)})
            } else if (pieces > 1) timber.push({...part, matrix: segment})
            else if (wearProfile === 'post' || (detail === 'low' && longBeam)) timber.push(part)
            else timber.push({...part, matrix: irregular(matrix, seedIndex, wearProfile === 'fence' ? imprecision * 0.45 : imprecision,
                wearProfile === 'fence' ? 0.014 : isBoard ? 0.030 : 0.022)})
        }
    }
    const stones: BuildingStonePart[] = []
    const base = chimney ? chimney.center.y - chimney.height / 2 : 0
    let highest = base
    for (const [index, part] of masonry.entries()) {
        const partIndex = 100000 + index
        const y = part.matrix.m[13]
        const chimneyStoneFalls = part.roof && chimney && damage >= 0.2
            && y > base + chimney.height * (1 - damage * 0.79 + variation.signed(partIndex, 19) * 0.11)
        if (chimneyStoneFalls) {
            stones.push({...part, matrix: fallen(part.matrix, partIndex), roof: false, exposed: true})
        } else {
            if (part.roof) highest = Math.max(highest, y + length(part.matrix.m, 1) / 2)
            stones.push({...part, matrix: irregular(part.matrix, partIndex,
                part.footing ? imprecision * 0.30 : imprecision, part.footing ? 0 : 0.065)})
        }
    }
    if (chimney && damage >= 0.2 && highest > base) {
        const center = chimney.center.clone()
        center.y = (base + highest) / 2
        chimney = {center, height: highest - base}
    }
    return {shell: timber, masonry: stones, chimney, imprecision}
}
