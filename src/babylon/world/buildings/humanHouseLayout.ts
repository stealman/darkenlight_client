import { Matrix, Vector3 } from '@babylonjs/core'
import { MaterialEnum1 } from '@/babylon/materials'
import { createStaticVariation } from '../statics/staticVariation'
import { BUILDING_WEAR_DEFAULTS } from '@game/world/buildings/buildingAppearance'
import type { BuildingAppearance } from '@game/world/buildings/buildingAppearance'
import { applyBuildingWear, buildingWoodStyle, HOUSE_PART, roofTileToneIndex } from './buildingWear'
import type { BuildingStonePart, BuildingTimberPart } from './buildingWear'

const foundationStyles = {
    stone: {beige: false, roughness: 0.36},
}

export const HUMAN_HOUSE_WIDTH = 5
export const HUMAN_HOUSE_DEPTH = 3
export const HUMAN_HOUSE_FLOOR_Y = 0.12
export const HOUSE_DOOR_OPEN_ANGLE = -Math.PI / 2
export const humanHouseDefaults = {
    width: HUMAN_HOUSE_WIDTH, depth: HUMAN_HOUSE_DEPTH, facing: '+Z', seed: 1, chimney: true, porch: true, doorOpen: false,
    foundationMaterial: 'stone', wallMaterial: 'wood', roofSnow: 'auto', roofTone: 'terracotta', woodTone: 'weathered',
    ...BUILDING_WEAR_DEFAULTS,
} as const

export interface HumanHouseOptions extends BuildingAppearance {
    width?: number
    depth?: number
    facing?: '+Z' | '-Z' | '+X' | '-X'
    doorOpen?: boolean
    foundationMaterial?: keyof typeof foundationStyles
    wallMaterial?: 'wood'
}

function dimension(value: number | undefined, fallback: number, min: number, max: number) {
    return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value!))) : fallback
}

export function createHumanHouse(options: HumanHouseOptions) {
    const width = dimension(options.width, humanHouseDefaults.width, 4, 8)
    const depth = dimension(options.depth, humanHouseDefaults.depth, 3, 6)
    const seed = Number.isFinite(options.seed) ? options.seed! | 0 : humanHouseDefaults.seed
    const facing = options.facing ?? humanHouseDefaults.facing
    const yaw = facing === '+X' ? Math.PI / 2 : facing === '-X' ? -Math.PI / 2 : facing === '-Z' ? Math.PI : 0
    const turned = facing === '+X' || facing === '-X'
    const halfExtentX = (turned ? depth : width) / 2
    const halfExtentZ = (turned ? width : depth) / 2
    const turn = Matrix.RotationY(yaw)
    const variety = createStaticVariation(seed, {x: width, z: depth}, 1)
    const wood = buildingWoodStyle(options.woodTone)
    const stone = foundationStyles[options.foundationMaterial ?? 'stone'] ?? foundationStyles.stone
    const shell: BuildingTimberPart[] = []
    const doorParts: typeof shell = []
    const masonry: BuildingStonePart[] = []
    const windows: Matrix[] = []
    const porchShadowBoxes: Matrix[] = []
    const left = -width / 2, right = width / 2, back = -depth / 2, front = depth / 2
    const sill = 0.39
    const eaveY = 2.55 + variety.signed(0) * 0.055
    const pitch = 0.58 + variety.signed(1) * 0.055
    const roofRise = Math.tan(pitch)
    const ridgeShift = variety.signed(2) * 0.085
    const ridgeY = eaveY + roofRise * front
    const wallTop = (z: number) => ridgeY - Math.abs(z - ridgeShift) * roofRise - 0.075
    const door = {x: 0, y: HUMAN_HOUSE_FLOOR_Y, width: 1.30, height: 1.84}
    const win = {x: Math.max(1.26, width * 0.26), y: 1.28, width: 0.85, height: 0.62}
    const doorLeft = door.x - door.width / 2, doorRight = door.x + door.width / 2
    const winLeft = win.x - win.width / 2, winRight = win.x + win.width / 2
    const hasPorch = options.porch ?? humanHouseDefaults.porch
    const plank = wood.boards, beam = wood.beams

    const box = (w: number, h: number, d: number, x: number, y: number, z: number, uv = plank,
        kind: BuildingTimberPart['kind'] = HOUSE_PART.timber, rotationX = 0, rotationY = 0, rotationZ = 0, detail = 0, parts = shell) => {
        const matrix = Matrix.Scaling(w, h, d).multiply(Matrix.RotationYawPitchRoll(rotationY, rotationX, rotationZ))
            .setTranslationFromFloats(x, y, z).multiply(turn)
        parts.push({matrix, uv, kind, seed: variety.unit(parts.length + (parts === shell ? 32 : 2048), 9), detail})
        return matrix
    }
    const rock = (w: number, h: number, d: number, x: number, y: number, z: number,
        yaw = 0, roof = false, exposed = false) => {
        const part = masonry.length + 13
        const matrix = Matrix.Scaling(w, h, d).multiply(Matrix.RotationY(yaw + variety.signed(part, 11) * 0.055))
            .setTranslationFromFloats(x, y, z).multiply(turn)
        masonry.push({matrix, seed: variety.unit(part, 10), roof, exposed})
    }
    const courses = (a: number, b: number, z: number, yaw: number, bottom: number, height: number,
        rows: number, thickness: number, onRoof = false) => {
        const count = Math.max(1, Math.round((b - a) / 0.48))
        const step = (b - a) / count
        const lift = height / rows
        for (let row = 0; row < rows; row++) {
            let from = a
            const stagger = row % 2 !== 0 && count > 1
            const cuts = count + Number(stagger)
            for (let i = 1; i <= cuts; i++) {
                const part = masonry.length + 20
                const to = i === cuts ? b : a + step * (i - (stagger ? 0.5 : 0)) + variety.signed(part, 12) * step * 0.12
                const x = (from + to) / 2
                const y = bottom + lift * (row + 0.5) + variety.signed(part, 13) * 0.015
                const across = z + variety.signed(part, 14) * 0.025
                const center = Vector3.TransformCoordinates(new Vector3(x, y, across), Matrix.RotationY(yaw))
                rock(to - from + 0.01, lift + 0.02, thickness + variety.signed(part, 15) * 0.035,
                    center.x, center.y, center.z, yaw, onRoof, onRoof && row === rows - 1)
                from = to
            }
        }
    }
    for (const [a, b, z, yaw] of [
        [left - 0.17, right + 0.17, back, 0], [left - 0.17, doorLeft, front, 0], [doorRight, right + 0.17, front, 0],
        [back + 0.16, front - 0.16, right, Math.PI / 2], [back + 0.16, front - 0.16, left, Math.PI / 2],
    ]) courses(a, b, z, yaw, -0.08, sill + 0.08, 2, 0.37)
    for (let i = 0; i < 4; i++) rock(0.33, 0.16, 0.44, door.x + (i - 1.5) * 0.32, 0.08, front + 0.22, 0, false, true)

    const boards = (a: number, b: number, outer: number, yaw: number, low: number, top: number | ((at: number) => number)) => {
        const count = Math.max(1, Math.round((b - a) / 0.18))
        const step = (b - a) / count
        const rotation = Matrix.RotationY(yaw)
        let from = a
        for (let i = 1; i <= count; i++) {
            const part = shell.length + 32
            const to = i === count ? b : a + i * step + variety.signed(part, 0) * step * 0.24
            const x = (from + to) / 2
            const upper = typeof top === 'number' ? top : top(x)
            const slope = typeof top === 'number' ? 0 : (top(to) - top(from)) / Math.max(upper - low, 0.01)
            const center = Vector3.TransformCoordinates(new Vector3(x, (low + upper) / 2,
                outer + variety.signed(part, 1) * 0.016), rotation)
            box(to - from + 0.004, upper - low, 0.19 + variety.unit(part, 2) * 0.023, center.x, center.y, center.z,
                plank, HOUSE_PART.board, 0, yaw, 0, slope)
            from = to
        }
    }
    const frontTop = wallTop(front)
    boards(left, right, back, 0, sill - 0.02, wallTop(back))
    boards(left, doorLeft, front, 0, sill - 0.02, frontTop)
    boards(doorLeft, doorRight, front, 0, door.y + door.height, frontTop)
    boards(doorRight, winLeft, front, 0, sill - 0.02, frontTop)
    boards(winLeft, winRight, front, 0, sill - 0.02, win.y)
    boards(winLeft, winRight, front, 0, win.y + win.height, frontTop)
    boards(winRight, right, front, 0, sill - 0.02, frontTop)
    for (const side of [left, right]) {
        const yaw = Math.PI / 2
        const profile = (x: number) => wallTop(-x)
        boards(back, -ridgeShift, side, yaw, sill - 0.02, profile)
        boards(-ridgeShift, front, side, yaw, sill - 0.02, profile)
    }
    for (const x of [left, right]) for (const z of [back, front]) {
        const h = wallTop(z) - sill + 0.025
        box(0.25, h, 0.25, x, sill + h / 2 - 0.025, z, beam, HOUSE_PART.timber, 0,
            variety.signed(shell.length, 4) * 0.055, variety.signed(shell.length, 6) * 0.015)
    }
    for (const z of [back, front]) box(0.20, width + 0.22, 0.24, 0, wallTop(z) - 0.08, z, beam, HOUSE_PART.timber, 0, 0, Math.PI / 2)

    const frame = (x: number, y: number, w: number, h: number, window: boolean) => {
        for (const side of [-1, 1]) box(0.115, h + 0.11, 0.16, x + side * (w / 2 + 0.025), y + h / 2, front + 0.09, beam)
        box(0.135, w + 0.31, 0.18, x, y + h + 0.035, front + 0.11, beam, HOUSE_PART.timber, 0, 0, Math.PI / 2)
        if (window) box(0.105, w + 0.30, 0.235, x, y - 0.03, front + 0.13, beam, HOUSE_PART.timber, 0, 0, Math.PI / 2)
    }
    frame(door.x, door.y, door.width, door.height, false)
    frame(win.x, win.y, win.width, win.height, true)
    box(0.047, win.height, 0.07, win.x, win.y + win.height / 2, front + 0.04, beam)
    box(0.044, win.width, 0.07, win.x, win.y + win.height / 2, front + 0.045, beam, HOUSE_PART.timber, 0, 0, Math.PI / 2)
    windows.push(Matrix.Scaling(win.width, win.height, 1)
        .setTranslationFromFloats(win.x, win.y + win.height / 2, front + 0.005).multiply(turn))

    const hingeX = doorLeft + 0.029
    const hingeZ = front + 0.025
    const doorHinge = Vector3.TransformCoordinates(new Vector3(hingeX, 0, hingeZ), turn)
    const doorBox = (w: number, h: number, d: number, x: number, y: number, z: number, uv = plank,
        kind: BuildingTimberPart['kind'] = HOUSE_PART.board, rotationZ = 0) => {
        box(w, h, d, x, y, z, uv, kind, 0, 0, rotationZ, 0, doorParts)
    }
    const leafWidth = door.width - 0.056
    for (let i = 0; i < 5; i++) doorBox(leafWidth / 5 - 0.005, door.height - 0.05, 0.093,
        (i + 0.5) * leafWidth / 5, door.y + door.height / 2, 0)
    for (const y of [door.y + 0.28, door.y + door.height - 0.31]) {
        doorBox(0.096, leafWidth - 0.08, 0.047, leafWidth / 2, y, 0.062, beam, HOUSE_PART.timber, Math.PI / 2)
        for (const inset of [0.09, leafWidth - 0.09]) {
            doorBox(0.034, 0.034, 0.020, inset, y, 0.09, MaterialEnum1.STEEL_1.uv, HOUSE_PART.hardware)
        }
    }
    doorBox(0.08, 0.085, 0.051, leafWidth - 0.13, door.y + door.height * 0.49, 0.064, MaterialEnum1.STEEL_1.uv, HOUSE_PART.hardware)

    const tiles = (length: number, slopeLength: number, surface: (x: number, down: number) => Vector3, angle: number,
        yaw = 0) => {
        // Rows overlap down the slope. A continuous underside covers the narrow tile joints.
        const mid = surface(0, slopeLength / 2)
        box(length - 0.07, 0.095, slopeLength - 0.025, mid.x, mid.y - 0.045, mid.z, beam, HOUSE_PART.roof, angle, yaw)
        shell[shell.length - 1].wearProfile = 'roofDeck'
        const rows = Math.ceil(slopeLength / 0.39)
        const stride = slopeLength / rows
        const columns = Math.round(length / 0.27)
        const spacing = length / columns
        for (let row = 0; row < rows; row++) {
            let from = -length / 2
            const stagger = row % 2
            for (let c = 1; c <= columns + stagger; c++) {
                const part = shell.length + 32
                const to = c === columns + stagger ? length / 2
                    : -length / 2 + (c - stagger * 0.5) * spacing + variety.signed(part, 1) * spacing * 0.15
                const down = (row + 0.5) * stride + variety.signed(part, 3) * 0.011
                const center = surface((from + to) / 2, down)
                box(to - from - 0.009, 0.048, stride + 0.038, center.x, center.y + variety.signed(part, 4) * 0.009,
                    center.z, MaterialEnum1.ROOF_TILE.uv, HOUSE_PART.tile, angle * 0.88, yaw,
                    variety.signed(part, 5) * 0.025, Math.sign(angle) * down / slopeLength)
                from = to
            }
        }
    }
    const roofLength = width + 0.74
    for (const sign of [-1, 1]) {
        const length = (front + 0.29 - ridgeShift * sign) / Math.cos(pitch)
        const surface = (x: number, down: number) => new Vector3(x, ridgeY - down * Math.sin(pitch),
            ridgeShift + sign * down * Math.cos(pitch))
        tiles(roofLength, length, surface, sign * pitch)
        for (const x of [left - 0.35, right + 0.35]) {
            const center = surface(x, length / 2)
            box(0.13, 0.18, length + 0.11, center.x, center.y - 0.02, center.z, beam, HOUSE_PART.roofTimber, sign * pitch)
        }
        const lip = surface(0, length - 0.03)
        box(0.17, roofLength + 0.03, 0.16, lip.x, lip.y - 0.14, lip.z, beam, HOUSE_PART.roof, 0, 0, Math.PI / 2)
    }
    box(0.14, roofLength + 0.16, 0.22, 0, ridgeY + 0.04, ridgeShift, beam, HOUSE_PART.roofTimber, 0, 0, Math.PI / 2)

    if (hasPorch) {
        const side = options.porchSide === 'right' ? 1 : -1
        const start = side < 0 ? left + 0.095 : right - 0.095
        const run = 1.26, angle = 0.37, length = run / Math.cos(angle)
        const span = Math.min(depth - 0.18, 2.7)
        const roofSurface = (across: number, down: number) => new Vector3(start + side * down * Math.cos(angle),
            2.37 - down * Math.sin(angle), 0.15 - across)
        tiles(span, length, roofSurface, side * angle, Math.PI / 2)
        const roofCenter = roofSurface(0, length / 2)
        porchShadowBoxes.push(Matrix.Scaling(span, 0.10, length)
            .multiply(Matrix.RotationYawPitchRoll(Math.PI / 2, side * angle, 0))
            .setTranslationFromFloats(roofCenter.x, roofCenter.y - 0.045, roofCenter.z).multiply(turn))
        const crossbeam = roofSurface(0, length - 0.09)
        box(0.145, span + 0.05, 0.16, crossbeam.x, crossbeam.y - 0.12, crossbeam.z, beam, HOUSE_PART.roof, Math.PI / 2)
        for (const z of [0.15 - span / 2, 0.15 + span / 2]) {
            const x = start + side * (run - 0.075)
            const beamEnd = roofSurface(0.15 - z, length / 2)
            rock(0.27, 0.20, 0.27, x, 0.10, z, 0, false, true)
            masonry[masonry.length - 1].footing = true
            porchShadowBoxes.push(box(0.15, 1.72, 0.17, x, 1.02, z, beam, HOUSE_PART.timber,
                0, 0, variety.signed(shell.length, 6) * 0.025))
            shell[shell.length - 1].wearProfile = 'post'
            box(0.10, 0.50, 0.11, x - side * 0.15, 1.66, z, beam, HOUSE_PART.timber, 0, 0, side * 0.73)
            box(0.11, 0.14, length + 0.06, beamEnd.x, beamEnd.y - 0.02, z, beam, HOUSE_PART.roofTimber, side * angle, Math.PI / 2)
        }
    }

    let chimney: {center: Vector3, height: number} | undefined
    if (options.chimney ?? humanHouseDefaults.chimney) {
        const x = left + width * (0.20 + variety.signed(2, 7) * 0.035)
        const z = ridgeShift - front * 0.32
        const base = ridgeY - Math.abs(z - ridgeShift) * roofRise - 0.20
        const height = 0.94 + variety.unit(3, 7) * 0.13
        chimney = {center: Vector3.TransformCoordinates(new Vector3(x, base + (height + 0.11) / 2, z), turn), height: height + 0.11}
        for (const offset of [-1, 1]) {
            courses(x - 0.33, x + 0.33, z + offset * 0.245, 0, base, height, 4, 0.17, true)
            courses(-z - 0.18, -z + 0.18, x + offset * 0.245, Math.PI / 2, base, height, 4, 0.17, true)
            rock(0.70, 0.13, 0.19, x, base + height + 0.045, z + offset * 0.25, 0, true, true)
            rock(0.34, 0.13, 0.19, x + offset * 0.255, base + height + 0.045, z, Math.PI / 2, true, true)
        }
    }

    const roofSnow: 'auto' | number = typeof options.roofSnow === 'number' && Number.isFinite(options.roofSnow)
        ? Math.min(1, Math.max(0, options.roofSnow)) : 'auto'
    const wear = applyBuildingWear(shell, masonry, seed, width, depth, options, chimney)
    if (wear.imprecision > 0) {
        const sin = Math.sin(yaw), cos = Math.cos(yaw)
        for (const {kind, matrix, detail} of wear.shell) {
            if (kind !== HOUSE_PART.board) continue
            const {m} = matrix
            let shorten = 0
            // Fit the skewed tops under both roof slopes while keeping the bottom of each plank in place.
            for (const x of [-0.5, 0.5]) {
                const y = 0.5 + x * detail
                for (const z of [-0.5, 0.5]) {
                    const px = m[12] + x * m[0] + y * m[4] + z * m[8]
                    const pz = m[14] + x * m[2] + y * m[6] + z * m[10]
                    const py = m[13] + x * m[1] + y * m[5] + z * m[9]
                    shorten = Math.max(shorten, (py - wallTop(px * sin + pz * cos)) / (y + 0.5))
                }
            }
            if (shorten > 0) {
                matrix.setRowFromFloats(1, m[4], m[5] - shorten, m[6], 0)
                    .setTranslationFromFloats(m[12], m[13] - shorten * 0.5, m[14])
            }
        }
    }
    return {shell: wear.shell, doorParts, doorHinge, masonry: wear.masonry, windows, width, depth, halfExtentX, halfExtentZ,
        stone: {...stone, roughness: stone.roughness + wear.imprecision * 0.53},
        yaw, eaveY, ridgeY, roofLength, chimney: wear.chimney, roofSnow, roofTone: roofTileToneIndex(options.roofTone),
        door, win, leafWidth, porchShadowBoxes} as const
}
