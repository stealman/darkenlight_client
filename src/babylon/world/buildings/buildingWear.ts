import { Matrix, Vector2, Vector3 } from '@babylonjs/core'
import { BUILDING_WEAR_DEFAULTS } from '@game/world/buildings/buildingAppearance'
import type { BuildingAppearance } from '@game/world/buildings/buildingAppearance'
import { createStaticVariation } from '../statics/staticVariation'

export const HOUSE_PART = {board: 0, tile: 1, roof: 2, roofTimber: 3, hardware: 4, timber: 5, tileDebris: 6} as const

export interface BuildingTimberPart {
    matrix: Matrix
    uv: Vector2
    kind: typeof HOUSE_PART[keyof typeof HOUSE_PART]
    seed: number
    detail: number
}

export interface BuildingStonePart {
    matrix: Matrix
    seed: number
    roof: boolean
    exposed: boolean
}

export function applyBuildingWear(shell: BuildingTimberPart[], masonry: BuildingStonePart[],
    seed: number, width: number, depth: number, options: BuildingAppearance,
    chimney?: {center: Vector3, height: number}) {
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
        const {kind, matrix} = part
        const isTile = kind === HOUSE_PART.tile
        const isBoard = kind === HOUSE_PART.board
        const lengths = dimensions(matrix)
        const longest = Math.max(...lengths)
        const axis = lengths.indexOf(longest)
        const longBeam = (kind === HOUSE_PART.timber || kind === HOUSE_PART.roofTimber) && longest > 1.45
        const breakBeam = longBeam && damage >= 0.3 && variation.unit(index, 17) < damage * 0.38
        const breakPart = (isTile || isBoard) && variation.unit(index, 16) < damage * (isTile ? 0.24 : 0.15)
        const breakBoard = breakPart && isBoard && longest > 0.7 && variation.unit(index, 18) < 0.65
        const pieces = longBeam && (imprecision > 0.25 || breakBeam) ? 4 : breakBoard ? 2 : 1
        const lostPiece = breakBeam || breakBoard ? Math.floor(variation.unit(index, 19) * pieces) : breakPart ? 0 : -1
        for (let piece = 0; piece < pieces; piece++) {
            const seedIndex = index * 4 + piece + 10000
            let segment = matrix
            if (pieces > 1) {
                const scale = [1, 1, 1], offset = [0, 0, 0]
                scale[axis] = (breakBeam || breakBoard ? 1.006 : 1.035) / pieces
                offset[axis] = (piece + 0.5) / pieces - 0.5
                segment = Matrix.Scaling(scale[0], scale[1], scale[2]).setTranslationFromFloats(offset[0], offset[1], offset[2])
                    .multiply(matrix)
            }
            if (piece === lostPiece) {
                timber.push({...part, kind: isTile ? HOUSE_PART.tileDebris : HOUSE_PART.timber, matrix: fallen(segment, seedIndex)})
            } else {
                const strength = Math.max(imprecision, breakBeam ? damage * 0.5 : 0)
                timber.push({...part, matrix: irregular(segment, seedIndex, strength, isTile ? 0.045 : 0.075)})
            }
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
            stones.push({...part, matrix: irregular(part.matrix, partIndex, imprecision, 0.065)})
        }
    }
    if (chimney && damage >= 0.2 && highest > base) {
        const center = chimney.center.clone()
        center.y = (base + highest) / 2
        chimney = {center, height: highest - base}
    }
    return {shell: timber, masonry: stones, chimney, imprecision}
}
