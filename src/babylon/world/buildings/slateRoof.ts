import { Matrix, type Vector2 } from '@babylonjs/core'
import { MaterialEnum1 } from '@/babylon/materials'
import type { createStaticVariation } from '../statics/staticVariation'
import { HOUSE_PART, type BuildingTimberPart } from './buildingWear'

// The Blender panel runs from the high edge (-Z) to the lip (+Z).
// Place the backing and all courses in the same frame so wear cannot open a gap.
export function appendSlateRoof(shell: BuildingTimberPart[], panels: Matrix[], place: Matrix, beam: Vector2,
    seed: number, span: number, run: number, columns: number, rows = 1) {
    const thickness = span < 1.8 ? 0.065 : 0.11
    const base = Matrix.Scaling(span, thickness, run - 0.012)
        .setTranslationFromFloats(0, -thickness / 2, 0).multiply(place)
    shell.push({matrix: base, uv: beam, kind: HOUSE_PART.roof, detail: 0, seed, wearProfile: 'fixed'})
    const w = span / columns, d = run / rows
    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < columns; col++) {
            const panel = Matrix.Scaling(w, thickness, d)
                .setTranslationFromFloats((col + 0.5 - columns / 2) * w, thickness * 0.255, (row + 0.5 - rows / 2) * d)
            panels.push(panel.multiply(place))
        }
    }
    return base
}

export function appendSlateDebris(shell: BuildingTimberPart[], turn: Matrix, variation: ReturnType<typeof createStaticVariation>,
    width: number, depth: number, damage: number) {
    for (let i = 0; i < damage; i++) {
        const side = i % 2 ? 1 : -1
        const matrix = Matrix.Scaling(0.22, 0.045, 0.25).multiply(Matrix.RotationY(variation.signed(i, 37) * Math.PI))
            .setTranslationFromFloats(variation.signed(600 + i) * width / 2, 0.04, side * (depth / 2 + 0.42 + variation.unit(i, 35) * 0.44))
            .multiply(turn)
        shell.push({matrix, uv: MaterialEnum1.ROOF_TILE.uv, kind: HOUSE_PART.tileDebris, seed: variation.unit(shell.length + 32, 9), detail: 1})
    }
}
