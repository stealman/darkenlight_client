import { Matrix, Vector3 } from '@babylonjs/core'
import { MaterialEnum1 } from '@/babylon/materials'
import { createStaticVariation } from '../statics/staticVariation'
import { HOUSE_PART, type BuildingDetail, type BuildingStonePart, type BuildingTimberPart } from './buildingWear'
import { FLOOR_HEIGHT, MAUSOLEUM_ENTRANCE_COLLISION_WIDTH, MAUSOLEUM_SIZE, type BuildingFacing } from './buildingGeometry'

// Local-space prefabs. Only placement and the stone atlas variation change per building.
type Stone = {matrix: Matrix, exposed: boolean, dressed: boolean}
function block(w: number, h: number, d: number, x: number, y: number, z: number, roll = 0) {
    return Matrix.Scaling(w, h, d).multiply(Matrix.RotationZ(roll)).setTranslationFromFloats(x, y, z)
}

function pier(simple: boolean) {
    const pieces: Stone[] = []
    const tier = (size: number, y: number, h: number, cap = false) => {
        pieces.push({matrix: block(size, h, size, 0, y + h / 2, 0), exposed: cap, dressed: true})
    }
    tier(.73, -.075, .34)
    if (simple) {
        tier(.55, .25, 1.79)
        tier(.72, 2.01, .20, true)
        tier(.48, 2.20, .20, true)
        return pieces
    }
    tier(.64, .25, .15)
    for (let i = 0; i < 4; i++) tier(i % 2 ? .54 : .56, .39 + i * .385, .39)
    tier(.60, 1.91, .115)
    tier(.72, 2.01, .17, true)
    tier(.59, 2.17, .12, true)
    tier(.43, 2.28, .12, true)
    return pieces
}

// Chords of a circular segment. Adjacent blocks meet at the outside radius.
function arch(radius: number, sweep: number, count: number, thickness: number, depth: number, key: number) {
    const pieces: Stone[] = []
    const step = sweep / count
    const width = 2 * (radius + thickness / 2) * Math.tan(step / 2)
    for (let i = 0; i < count; i++) {
        const angle = (i - (count - 1) / 2) * step
        const rise = i === (count - 1) / 2 ? key : 0
        pieces.push({matrix: block(width + .008, thickness + rise, depth + rise, Math.sin(angle) * radius,
            Math.cos(angle) * radius, 0, -angle), exposed: true, dressed: !!key})
    }
    return pieces
}

function gateLeaf(detail: BuildingDetail) {
    const parts: {matrix: Matrix, accent: boolean, casts: boolean}[] = []
    const iron = (w: number, h: number, d: number, x: number, y: number, z: number,
        angle = 0, accent = false, casts = false) => {
        parts.push({matrix: block(w, h, d, x, y, z, angle), accent, casts})
    }
    for (let i = 0; i < 5; i++) {
        const x = .055 + i * .162
        const top = 1.51 + Math.sqrt(.735 ** 2 - (.75 - x) ** 2)
        const width = i === 0 || i === 4 ? .057 : .036
        iron(width, top - .26, .054, x, (top + .26) / 2, 0, 0, false, i % 2 === 0)
        if (detail === 'low') continue
        iron(.087, .087, .072, x, top - .014, 0, Math.PI / 4, true)
        if (detail === 'high') iron(.065, .075, .072, x, 1.39, 0, 0, true)
    }
    for (const y of [.32, .94, 1.51]) iron(.72, .065, .072, .374, y, .012, 0, false, y !== .94)
    if (detail !== 'low') for (const sign of [-1, 1]) {
        iron(.052, .39, .041, .375 + sign * .118, 1.74, .034, sign * .66)
        iron(.052, .39, .041, .375 + sign * .118, 1.44, .034, -sign * .66)
        if (detail === 'high') iron(.095, .135, .12, .055, .92 + sign * .57, 0, 0, true)
    }
    iron(.156, .156, .062, .61, .94, .063, Math.PI / 4, true)
    if (detail === 'high') iron(.055, .075, .079, .61, .94, .115)
    return parts
}

function createVaultPrefabs(detail: BuildingDetail) {
    const simple = detail === 'low'
    const segments = simple ? 7 : detail === 'medium' ? 9 : 13
    return {
        pillar: pier(simple),
        portal: arch(.893, Math.PI, simple ? 7 : 11, .26, .43, .14),
        vault: arch(2.48, 1.96, segments, .205, 1.49, 0),
        rib: arch(2.607, 1.96, segments, .17, .215, .065),
        gate: gateLeaf(detail),
    }
}

const prefabs: Partial<Record<BuildingDetail, ReturnType<typeof createVaultPrefabs>>> = {}

export function createMausoleum(facing: BuildingFacing, seed: number, detail: BuildingDetail = 'high') {
    const vaultPrefabs = prefabs[detail] ??= createVaultPrefabs(detail)
    const simple = detail === 'low'
    const yaw = facing === '+X' ? Math.PI / 2 : facing === '-X' ? -Math.PI / 2 : facing === '-Z' ? Math.PI : 0
    const turn = Matrix.RotationY(yaw)
    const random = createStaticVariation(seed, {x: 0, z: 0}, 3)
    const masonry: BuildingStonePart[] = []
    const shadowBoxes: Matrix[] = []
    const half = MAUSOLEUM_SIZE / 2
    const leaf = MAUSOLEUM_ENTRANCE_COLLISION_WIDTH / 2
    const stone = (matrix: Matrix, roof = false, exposed = false, dressed = false) => {
        masonry.push({matrix: matrix.multiply(turn), seed: random.unit(masonry.length, 7), roof, exposed,
            dressed, wall: !roof && matrix.m[13] > .32})
    }
    const place = (pieces: Stone[], x: number, y: number, z: number, roof = false) => {
        const at = Matrix.Translation(x, y, z)
        for (const part of pieces) stone(part.matrix.multiply(at), roof, part.exposed, part.dressed)
    }
    const shadow = (w: number, h: number, d: number, x: number, y: number, z: number, roll = 0) =>
        shadowBoxes.push(block(w, h, d, x, y, z, roll).multiply(turn))

    // Continuous recessed cores close the joints between the staggered courses of ashlar.
    const wall = (x: number, z: number, width: number, side = false) => {
        const axis = Matrix.RotationY(side ? Math.PI / 2 : 0).setTranslationFromFloats(x, 0, z)
        const lay = (w: number, h: number, d: number, dx: number, y: number, cap = false) =>
            stone(block(w, h, d, dx, y, 0).multiply(axis), false, cap, cap || y < .39)
        if (simple) {
            lay(width, .42, .39, 0, .155)
            for (let i = 0; i < 3; i++) lay(width, .61, .28, 0, .64 + i * .585)
            lay(width, .19, .455, 0, 2.17, true)
            return
        }
        lay(width, 2.24, .182, 0, 1.06)
        lay(width, .37, .39, 0, .13)
        lay(width, .105, .365, 0, .345)
        for (let row = 0; row < 5; row++) {
            let start = -width / 2
            while (start < width / 2) {
                const span = (row % 2 && start === -width / 2 ? .46 : .89) + random.signed(masonry.length, 1) * .092
                const end = start + span + .32 > width / 2 ? width / 2 : start + span
                lay(end - start + .008, .333, .28 + random.signed(masonry.length, 2) * .025,
                    (start + end) / 2, .55 + row * .33)
                start = end
            }
        }
        lay(width, .104, .36, 0, 2.075)
        const count = Math.ceil(width / 1.25)
        const span = width / count
        for (let i = 0; i < count; i++) lay(span + .012, .15, .455, (i + .5) * span - width / 2, 2.19, true)
    }
    wall(0, -half, 3.64)
    shadow(4, 2.2, .28, 0, 1.1, -half)
    for (const side of [-1, 1]) {
        wall(side * half, 0, 3.65, true)
        wall(side * 1.38, half, .92)
        shadow(.3, 2.22, 4, side * half, 1.11, 0)
        shadow(1.25, 2.2, .32, side * 1.375, 1.1, half)
        for (const end of [-1, 1]) {
            place(vaultPrefabs.pillar, side * half, 0, end * half)
            shadow(.57, 2.34, .57, side * half, 1.17, end * half)
        }
        if (simple) stone(block(.295, 1.46, .46, side * .892, .83, 2.063))
        else for (let j = 0; j < 4; j++) stone(block(.295, .37, .46, side * .892, .29 + j * .36, 2.063))
        for (const y of [.28, 1.55]) stone(block(.40, .15, .54, side * .91, y, 2.062), false, true, true)
        // Recessed cross panels on both long walls.
        const panel = Matrix.RotationY(side * Math.PI / 2).setTranslationFromFloats(side * half, 0, 0)
        for (const z of simple ? [0] : [-.88, .88]) {
            stone(block(.83, 1.24, .075, z, 1.22, .155).multiply(panel), false, false, true)
            stone(block(.14, .91, .10, z, 1.22, .214).multiply(panel))
            stone(block(.56, .145, .105, z, 1.39, .219).multiply(panel))
            for (const y of [.61, 1.85]) stone(block(.97, .108, .18, z, y, .19).multiply(panel), false, true)
        }
    }
    place(vaultPrefabs.portal, 0, 1.56, 2.074)
    for (let i = -1; i <= 1; i++) stone(block(.61, .20, .58, i * .61, FLOOR_HEIGHT - .09, 2.2), false, true)
    shadow(1.5, .61, .34, 0, 2.39, 2)

    // Taper the courses into the underside of the vault. The front opening follows the arch.
    const spring = .585
    for (const end of [-1, 1]) {
        for (const [row, span] of [1.79, 1.56, 1.29, .92].entries()) {
            const inner = end > 0 && row === 0 ? .535 : 0
            const count = !simple && span > 1.5 ? 2 : 1
            const width = (span - inner) / count
            for (const sign of [-1, 1]) {
                for (let i = 0; i < count; i++) {
                    const x = sign * (inner + (i + .5) * width)
                    stone(block(width + .025, .24, .27, x, 2.28 + row * .212, end * 2), true)
                }
            }
        }
        // Carved cross on a projecting diamond keystone.
        stone(block(.42, .42, .21, 0, 2.795, end * 2.218, Math.PI / 4), true, false, true)
        stone(block(.091, .355, .103, 0, 2.79, end * 2.34), true)
        stone(block(.255, .081, .109, 0, 2.835, end * 2.348), true)
    }
    for (let i = -1; i <= 1; i++) place(vaultPrefabs.vault, 0, spring, i * 1.452, true)
    for (let i = 0; i <= 3; i++) place(vaultPrefabs.rib, 0, spring, (i - 1.5) * 1.43, true)
    for (let i = -2; i <= 2; i++) {
        const angle = i * .386
        shadow(1.03, .255, 4.52, Math.sin(angle) * 2.52, spring + Math.cos(angle) * 2.52, 0, -angle)
    }

    const doorParts: BuildingTimberPart[] = []
    const gateBars: number[] = []
    const hinge = (sign: number) => Vector3.TransformCoordinates(new Vector3(sign * leaf, 0, 2.11), turn)
    const mirror = Matrix.Scaling(-1, 1, 1)
    for (const sign of [1, -1]) {
        for (const {matrix, accent, casts} of vaultPrefabs.gate) {
            const part = sign === 1 ? matrix : mirror.multiply(matrix).multiply(mirror)
            if (casts) gateBars.push(doorParts.length)
            doorParts.push({matrix: part.multiply(turn), seed: random.unit(doorParts.length, 11),
                uv: MaterialEnum1.STEEL_1.uv, kind: HOUSE_PART.hardware, detail: accent ? 2 : 1})
        }
    }
    return {yaw, width: MAUSOLEUM_SIZE, depth: MAUSOLEUM_SIZE, halfExtentX: half, halfExtentZ: half,
        ridgeY: spring + 2.74, shadowBoxes, masonry, stone: {beige: false, roughness: .16, collectSnow: true},
        doorHinge: hinge(-1), secondHinge: hinge(1), gateBars, doorParts, windows: [] as Matrix[],
        shell: [] as BuildingTimberPart[], panels: [] as Matrix[], damage: 0, roofTone: 0, roofSnow: 'auto' as const}
}
