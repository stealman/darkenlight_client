import { Matrix, Vector3 } from '@babylonjs/core'
import { MaterialEnum1 } from '@/babylon/materials'
import { appendSlateDebris, appendSlateRoof } from './slateRoof'
import { createStaticVariation } from '../statics/staticVariation'
import { BUILDING_WEAR_DEFAULTS } from '@game/world/buildings/buildingAppearance'
import type { BuildingAppearance } from '@game/world/buildings/buildingAppearance'
import { applyBuildingWear, buildingWoodStyle, HOUSE_PART, roofTileToneIndex } from './buildingWear'
import type { BuildingDetail, BuildingStonePart, BuildingTimberPart } from './buildingWear'

const foundationStyles = {
    stone: {beige: false, roughness: 0.36},
}

export const HUMAN_HOUSE_WIDTH = 5
export const HUMAN_HOUSE_DEPTH = 3
export const HUMAN_HOUSE_FLOOR_Y = 0.12
export const HOUSE_DOOR_OPEN_ANGLE = -Math.PI / 2

// Door pieces already include the building's yaw. Both the visible leaf and its shadow
// rotate around the same world-space hinge, with opposite rotations for a paired gate.
export function setDoorTransform(out: Matrix, origin: Vector3, layout: {doorHinge: Vector3, secondHinge?: Vector3},
    progress: number, right: boolean, offsetY = 0) {
    const hinge = right && layout.secondHinge ? layout.secondHinge : layout.doorHinge
    Matrix.RotationYToRef((right ? -1 : 1) * progress * HOUSE_DOOR_OPEN_ANGLE, out)
    out.setTranslationFromFloats(origin.x + hinge.x, origin.y + hinge.y + offsetY, origin.z + hinge.z)
    return out
}

export const humanHouseDefaults = {
    width: HUMAN_HOUSE_WIDTH, depth: HUMAN_HOUSE_DEPTH, facing: '+Z', seed: 1, chimney: true, porch: true, doorOpen: false,
    foundationMaterial: 'stone', roofSnow: 'auto', roofTone: 'terracotta', woodTone: 'weathered',
    ...BUILDING_WEAR_DEFAULTS,
} as const

export interface HumanHouseOptions extends BuildingAppearance {
    width?: number
    depth?: number
    facing?: '+Z' | '-Z' | '+X' | '-X'
    logWalls?: boolean
    doorOpen?: boolean
    foundationMaterial?: keyof typeof foundationStyles
}

function dimension(value: number | undefined, fallback: number, min: number, max: number) {
    return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value!))) : fallback
}

export function createHumanHouse(options: HumanHouseOptions, detailLevel: BuildingDetail = 'high') {
    const simple = detailLevel === 'low'
    const full = detailLevel === 'high'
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
    const detailShadows: Matrix[] = []
    const left = -width / 2, right = width / 2, back = -depth / 2, front = depth / 2
    const sill = 0.39
    const style = options.logWalls ? 3 : (seed - 1) & 3
    const eaveY = [2.59, 2.54, 2.60, 2.63][style] + variety.signed(0) * 0.055
    const pitch = options.logWalls ? 0.635 : [0.655, 0.64, 0.59, 0.555][style] + variety.signed(1) * 0.055
    const roofRise = Math.tan(pitch)
    const ridgeShift = options.logWalls ? 0 : variety.signed(2) * 0.085
    const ridgeY = eaveY + roofRise * front
    const wallTop = (z: number) => ridgeY - Math.abs(z - ridgeShift) * roofRise - 0.085
    const door = {x: 0, y: HUMAN_HOUSE_FLOOR_Y, width: 1.30, height: 1.84}
    const win = options.logWalls ? {x: 1.31, y: 1.075, width: 0.72, height: 0.73} : {x: Math.max(1.26, width * 0.285), y: 1.1, width: 0.85, height: 0.81}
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
    // The foundation uses broad fieldstone panels, with raised individual corner blocks.
    for (const [a, b, z, ry] of [
        [left, right, back, 0], [left, doorLeft, front, 0], [doorRight, right, front, 0],
        [back, front, left, Math.PI / 2], [back, front, right, Math.PI / 2],
    ]) {
        const p = Vector3.TransformCoordinates(new Vector3((a + b) / 2, 0, z), Matrix.RotationY(ry))
        box(b - a, sill + 0.09, 0.34, p.x, (sill - 0.09) / 2, p.z, plank, HOUSE_PART.foundation, 0, ry)
        shell[shell.length - 1].wearProfile = 'fixed'
    }
    for (const x of [left, right]) for (const z of [back, front]) {
        if (simple) {
            rock(.44, .47, .44, x, .185, z, 0, false, true)
            continue
        }
        rock(0.44, 0.25, 0.39, x, 0.08, z)
        rock(0.39, 0.24, 0.44, x, 0.298, z, 0, false, true)
    }
    if (simple) rock(1.30, .16, .44, door.x, .08, front + .22, 0, false, true)
    else for (let i = 0; i < 4; i++) rock(0.33, 0.16, 0.44, door.x + (i - 1.5) * 0.32, 0.08, front + 0.22, 0, false, true)

    // Each bay is a closed panel. Keep reveals, braces and the door in relief.
    const wall = style === 1 ? HOUSE_PART.fieldstone : style === 3 ? HOUSE_PART.planks : HOUSE_PART.plaster
    type Kind = BuildingTimberPart['kind']
    const fixed = (w: number, h: number, d: number, x: number, y: number, z: number,
        kind: Kind, rx = 0, ry = 0, rz = 0, slope = 0) => {
        box(w, h, d, x, y, z, kind === HOUSE_PART.roof || kind === HOUSE_PART.roofTimber ? beam : plank, kind, rx, ry, rz, slope)
        shell[shell.length - 1].wearProfile = 'fixed'
    }
    const post = (x: number, z: number, bottom: number, top: number, size = 0.16) =>
        box(size, top - bottom, size, x, (top + bottom) / 2, z, beam)
    const rail = (x: number, y: number, z: number, length: number, h = 0.14, d = 0.17, ry = 0) =>
        box(h, length, d, x, y, z, beam, HOUSE_PART.timber, 0, ry, Math.PI / 2)
    const brace = (x: number, y: number, z: number, dx: number, dy: number, ry = 0, size = 0.115) =>
        box(size, Math.hypot(dx, dy), size, x, y, z, beam, HOUSE_PART.timber, 0, ry, -Math.atan2(dx, dy))
    const panel = (a: number, b: number, z: number, lo: number, hi: number, kind: Kind) => {
        if (b <= a) return
        const x = (a + b) / 2
        if (style === 2 && lo === low) {
            const belt = 1.03
            fixed(b - a, belt - lo, 0.225, x, (lo + belt) / 2, z, HOUSE_PART.fieldstone)
            lo = belt
        }
        fixed(b - a, hi - lo, 0.19, x, (lo + hi) / 2, z, kind)
    }
    // A continuous floor replaces the individual paving stones. Split it for UV density.
    for (const sign of [-1, 1]) {
        fixed(width / 2, HUMAN_HOUSE_FLOOR_Y + 0.08, depth, width * sign / 4, HUMAN_HOUSE_FLOOR_Y / 2 - 0.04, 0, HOUSE_PART.floor)
    }
    const low = sill - 0.05
    if (options.logWalls) {
        // Paired trapezoids form a hewn log, with shared grain and end rings across the seam.
        const courses = simple ? 6 : 9
        const course = (eaveY - 0.145 - low) / courses
        const log = (a: number, b: number, y: number, across: number, side = false, height = course) => {
            const grain = variety.unit(shell.length, 23)
            const radius = 0.153 + variety.signed(shell.length, 22) * 0.009
            const mid = (a + b) / 2
            // Squared logs retain end grain and shaded edges with one instance per course.
            for (const half of full ? [-1, 1] : [0]) {
                box(full ? height / 2 : height, b - a, 2 * radius, side ? across : mid, y + half * height / 4,
                    side ? mid : across, plank, HOUSE_PART.log, 0, side ? Math.PI / 2 : 0, Math.PI / 2, half)
                const part = shell[shell.length - 1]
                part.wearProfile = 'fixed'
                part.seed = grain
            }
        }
        // Align the taller front courses to the existing openings without overlapping the lintel.
        const frontEdges = [low, low + course, win.y, win.y + win.height / 2,
            win.y + win.height, door.y + door.height + 0.05, eaveY - 0.145]
        for (let i = 0; i < courses; i++) {
            const y = low + (i + 0.5) * course
            const end = right + 0.26 + variety.signed(i, 17) * 0.046
            log(-end, end, y, back)
            const mid = simple ? (frontEdges[i] + frontEdges[i + 1]) / 2 : y
            const height = simple ? frontEdges[i + 1] - frontEdges[i] : course
            if (mid < door.y + door.height) {
                log(-end, doorLeft, mid, front, false, height)
                if (mid > win.y && mid < win.y + win.height) {
                    log(doorRight, winLeft, mid, front, false, height)
                    log(winRight, end, mid, front, false, height)
                } else log(doorRight, end, mid, front, false, height)
            } else log(-end, end, mid, front, false, height)
        }
        for (const sign of [-1, 1]) {
            // Stagger the corner joints by half a course. Shorter upper logs follow the pitch.
            for (let i = 0; ; i++) {
                const y = low + i * course
                const run = (ridgeY - y - course / 2 - 0.025) / roofRise
                if (run < 0.08) break
                const end = front + 0.27 + variety.signed(i, 19) * 0.045
                log(Math.max(-end, ridgeShift - run), Math.min(end, ridgeShift + run), y, right * sign, true)
            }
            // Recessed planks close the triangular gaps between the saw cuts and the rafters.
            const bottom = eaveY - 0.42
            for (const dir of [-1, 1]) {
                const h = ridgeY - front * roofRise / 2 - bottom - 0.08
                fixed(front, h, 0.12, sign * right, bottom + h / 2, dir * front / 2,
                    HOUSE_PART.planks, 0, Math.PI / 2, 0, dir * front * roofRise / h)
            }
            const out = sign * (right + 0.153)
            rail(out, eaveY - 0.23, 0, depth + 0.25, 0.14, 0.15, Math.PI / 2)
            if (simple) continue
            post(out, ridgeShift, eaveY + 0.32, ridgeY - 0.11, 0.13)
            const vent = eaveY + 0.09
            fixed(0.52, 0.46, 0.05, out, vent, 0, HOUSE_PART.hardware, 0, Math.PI / 2)
            for (const dir of [-1, 1]) post(out, dir * 0.28, vent - 0.24, vent + 0.25, 0.078)
            for (let j = -2; j <= 2; j += full ? 1 : 2) rail(out + sign * 0.042, vent + j * 0.087, 0,
                0.5, 0.043, 0.064, Math.PI / 2)
            rail(out, vent + 0.24, 0, 0.71, 0.07, 0.15, Math.PI / 2)
            for (const dir of [-1, 1]) brace(out, eaveY + 0.012, ridgeShift + dir * 0.63,
                dir * 0.62, 0.46, Math.PI / 2, 0.095)
        }
    } else {
        for (const z of [front, back]) {
            const outside = z + Math.sign(z) * 0.096
            const high = wallTop(z) - 0.048
            if (z === front) {
                panel(left, doorLeft, z, low, high, wall)
                panel(doorLeft, doorRight, z, door.y + door.height, high, HOUSE_PART.planks)
                panel(doorRight, winLeft, z, low, high, wall)
                panel(winLeft, winRight, z, low, win.y, wall)
                panel(winLeft, winRight, z, win.y + win.height, high, wall)
                panel(winRight, right, z, low, high, wall)
            } else {
                if (simple) panel(left, right, z, low, high, wall)
                else for (let i = 0; i < 3; i++) panel(left + i * width / 3, left + (i + 1) * width / 3, z, low, high, wall)
                for (const sign of [-1, 1]) {
                    if (!simple) post(sign * width / 6, outside, low, high - 0.15)
                    brace(sign * width / 3, 1.41, outside, sign * (width / 3 - 0.18), 1.62)
                }
            }
            rail(0, high - 0.253, outside, width + 0.38, 0.18, 0.2)
            for (const sign of [-1, 1]) {
                const end = sign * right
                const from = z === front ? door.width / 2 : 0
                if (!simple || z === front) rail(sign * (right + from) / 2, sill + 0.05, outside, right - from + 0.13)
                post(end, z, low, high - 0.135, 0.31)
                if (!simple) brace(end - sign * 0.31, high - 0.56, outside + Math.sign(z) * 0.02, sign * 0.51, -0.62)
            }
        }

        // Half-timbered gables with a recessed louvred attic vent.
        for (const sign of [-1, 1]) {
            const x = right * sign, out = x + sign * 0.115
            for (const [a, b] of [[back, ridgeShift], [ridgeShift, front]]) {
                const high = (wallTop(a) + wallTop(b)) / 2 + 0.055
                fixed(b - a, high - low, 0.19, x, (high + low) / 2, (a + b) / 2,
                    wall, 0, Math.PI / 2, 0, (wallTop(a) - wallTop(b)) / (high - low))
                const mid = (a + b) / 2
                brace(out, 1.4, mid, -Math.sign(mid) * (b - a - 0.15), 1.68, Math.PI / 2, 0.15)
                if (!simple) post(out, mid, eaveY - 0.3, high - 0.128, 0.105)
            }
            rail(out, sill + 0.05, 0, depth + 0.33, 0.16, 0.18, Math.PI / 2)
            rail(out, eaveY - 0.28, 0, depth + 0.08, 0.16, 0.18, Math.PI / 2)
            if (!simple) post(out, 0, low, eaveY - 0.18)
            const ventY = eaveY + 0.23
            fixed(0.52, 0.55, 0.055, out, ventY, 0, HOUSE_PART.hardware, 0, Math.PI / 2)
            if (simple) continue
            for (const z of [-0.29, 0.29]) post(out, z, ventY - 0.31, ventY + 0.32, 0.084)
            for (let i = -2; i <= 2; i += full ? 1 : 2) rail(out + sign * 0.05, ventY + i * 0.103, 0, 0.53, 0.056, 0.072, Math.PI / 2)
            rail(out, ventY - 0.29, 0, 0.79, 0.085, 0.23, Math.PI / 2)
        }
    }

    const trim = options.logWalls ? 0.055 : 0
    const winY = win.y + win.height / 2
    for (const side of [-1, 1]) {
        post(side * (door.width / 2 + 0.055), front + 0.095, door.y, wallTop(front) - 0.186, 0.16)
        post(win.x + side * (win.width / 2 + 0.026), front + trim + 0.1, win.y - 0.07, win.y + win.height + 0.07, 0.11)
        const sx = win.x + side * (win.width / 2 + 0.243)
        fixed(0.305, win.height + 0.05, 0.07, sx, winY, front + trim + 0.145, HOUSE_PART.shutter, 0, -side * 0.18)
        if (!simple) for (const h of [-0.217, 0.217]) rail(sx, winY + h, front + trim + 0.2, 0.31, 0.046, 0.043)
    }
    rail(0, door.y + door.height + 0.063, front + 0.128, 1.79, 0.18, 0.24)
    rail(win.x, win.y - 0.055, front + 0.16, 1.2, 0.11, 0.32)
    rail(win.x, win.y + win.height + 0.04, front + 0.115, 1.17, 0.105, 0.2)
    for (const offset of simple ? [0] : [-0.14, 0.14]) post(win.x + offset, front + 0.052, win.y, win.y + win.height, 0.04)
    rail(win.x, winY + 0.06, front + 0.051, win.width, 0.044, 0.067)
    windows.push(Matrix.Scaling(win.width, win.height, 1)
        .setTranslationFromFloats(win.x, winY, front + 0.005).multiply(turn))

    const blank = (left + doorLeft) / 2
    if (style === 0 || style === 2) {
        rail(blank, 1.06, front + 0.102, doorLeft - left)
        if (style === 2) {
            rail(-blank, 1.06, front + 0.102, doorLeft - left)
            rail(0, 1.06, back - 0.102, width + 0.15)
        }
        const apex = wallTop(front) - 0.29
        post(blank, front + 0.107, 1.05, apex, 0.13)
        for (const sign of [-1, 1]) brace(blank + sign * (doorLeft - left) * 0.22, (1.06 + apex) / 2,
            front + trim + 0.1, -sign * (doorLeft - left) * 0.44, apex - 1.06)
    } else {
        // Closed pair of shutters over a deep-set opening.
        fixed(1.05, 0.99, 0.09, blank, 1.45, front + 0.11, HOUSE_PART.hardware)
        for (const side of [-1, 1]) {
            const x = blank + side * 0.236
            fixed(0.45, 0.85, 0.105, x, 1.45, front + trim + 0.15, HOUSE_PART.shutter)
            if (simple) continue
            brace(x, 1.45, front + 0.22, side * 0.36, 0.57, 0, 0.058)
            for (const y of [1.13, 1.77]) rail(x, y, front + trim + 0.225, 0.46, 0.064, 0.05)
        }
        rail(blank, 0.95, front + 0.17, 1.25, 0.12, 0.29)
        rail(blank, 1.95, front + 0.17, 1.21, 0.115, 0.23)
    }

    const hingeX = doorLeft + 0.029
    const hingeZ = front + 0.025
    const doorHinge = Vector3.TransformCoordinates(new Vector3(hingeX, 0, hingeZ), turn)
    const doorBox = (w: number, h: number, d: number, x: number, y: number, z: number, uv = plank,
        kind: BuildingTimberPart['kind'] = HOUSE_PART.board, rotationZ = 0) => {
        box(w, h, d, x, y, z, uv, kind, 0, 0, rotationZ, 0, doorParts)
    }
    const leafWidth = door.width - 0.056
    const boards = simple ? 1 : 5
    for (let i = 0; i < boards; i++) doorBox(leafWidth / boards - 0.005, door.height - 0.05, 0.093,
        (i + 0.5) * leafWidth / boards, door.y + door.height / 2, 0)
    for (const y of [door.y + 0.28, door.y + door.height - 0.31]) {
        doorBox(0.096, leafWidth - 0.08, 0.047, leafWidth / 2, y, 0.062, beam, HOUSE_PART.timber, Math.PI / 2)
        if (simple) continue
        doorBox(0.06, 0.45, 0.036, 0.23, y, 0.096, MaterialEnum1.STEEL_1.uv, HOUSE_PART.hardware, Math.PI / 2)
        if (full) for (const inset of [0.09, leafWidth - 0.09]) {
            doorBox(0.034, 0.034, 0.020, inset, y, 0.09, MaterialEnum1.STEEL_1.uv, HOUSE_PART.hardware)
        }
    }
    const latchY = door.y + door.height * 0.49
    doorBox(0.14, 0.14, 0.042, leafWidth - 0.16, latchY, 0.067, MaterialEnum1.STEEL_1.uv, HOUSE_PART.hardware, Math.PI / 4)
    doorBox(0.063, 0.09, 0.075, leafWidth - 0.16, latchY, 0.121, beam)
    for (const sign of [-1, 1]) {
        if (!simple) brace(sign * 0.63, 1.905, front + 0.202, -sign * 0.22, 0.23, 0, 0.106)
        fixed(0.215, 0.17, 0.23, sign * 0.705, 0.228, front + 0.11, HOUSE_PART.fieldstone)
    }

    const panels: Matrix[] = []
    const cover = (span: number, run: number, x: number, y: number, z: number, angle: number, ry: number, count: number) => {
        const place = Matrix.RotationYawPitchRoll(ry, angle, 0).setTranslationFromFloats(x, y, z).multiply(turn)
        return appendSlateRoof(shell, panels, place, beam, variety.unit(shell.length, 6), span, run, count)
    }

    const roofLength = width + (style === 3 ? 1.04 : 0.84)
    const overhang = options.logWalls ? 0.44 : style === 1 ? 0.22 : 0.33
    for (const sign of [-1, 1]) {
        const run = front + overhang - ridgeShift * sign
        const length = run / Math.cos(pitch)
        const y = ridgeY - run * roofRise / 2, z = ridgeShift + sign * run / 2
        cover(roofLength, length, 0, y, z, pitch, sign > 0 ? 0 : Math.PI, 2)
        for (const side of [-1, 1]) {
            const x = side * roofLength / 2
            fixed(0.165, 0.21, length + (style === 3 && !options.logWalls ? 0.58 : 0.17), x, y - 0.015, z,
                HOUSE_PART.roofTimber, sign * pitch)
            if (!simple) fixed(0.115, 0.12, length + 0.04, x - side * 0.19, y - 0.15, z, HOUSE_PART.roof, sign * pitch)
            if (sign > 0) fixed(0.14, 0.42, 0.16, x, ridgeY + 0.11, ridgeShift, HOUSE_PART.roofTimber, 0, 0, -side * 0.14)
        }
        const lipY = ridgeY - run * roofRise
        fixed(0.18, roofLength + 0.08, 0.16, 0, lipY - 0.12, sign * (front + overhang - 0.056),
            HOUSE_PART.roof, 0, 0, Math.PI / 2)
        if (simple) continue
        for (let i = 0; i <= 8; i += full ? 1 : 2) {
            const x = width * (i / 8 - 0.5)
            // Leave the full swing of the outward-opening door clear under low eaves.
            if (sign > 0 && Math.abs(x) < door.width / 2 + 0.06) continue
            fixed(0.105, 0.16, 0.46, x, lipY - 0.09, sign * (front + overhang - 0.176), HOUSE_PART.roof, sign * pitch)
        }
    }
    const ridge = (x: number, y: number, z: number, span: number, ry: number, size: number) => {
        for (const side of [-1, 1]) {
            const offset = side * size * 0.39
            fixed(span, size * 0.39, size * 1.14, x + Math.sin(ry) * offset, y + size * 0.29,
                z + Math.cos(ry) * offset, HOUSE_PART.ridge, side * 0.60, ry)
        }
    }
    ridge(0, ridgeY, ridgeShift, roofLength + 0.22, 0, 0.215)

    const dormer = (x: number, scale: number) => {
        const z = front + 0.026, y = ridgeY - (z - ridgeShift) * roofRise - 0.05
        // Keep a pitched gable even on the shallower roofs.
        const height = Math.min(1.24 * scale, ridgeY - y - 0.04)
        const half = scale * 0.55, h = height * 0.58, rise = height - h
        const reach = Math.min(z - ridgeShift + 0.06, (h + rise) / roofRise + 0.13)
        const axis = z + 0.09 - reach / 2
        detailShadows.push(Matrix.Scaling(half * 2, h + rise * 0.42, reach * 0.68)
            .setTranslationFromFloats(x, y + (h + rise * 0.42) / 2, z - reach * 0.32).multiply(turn))
        // Tuck both plaster faces into the deck and follow its pitch across the cheek thickness.
        const cheek = h - 0.03, gable = cheek + rise / 2
        const postHeight = h - 0.052 * rise / half
        for (const sign of [-1, 1]) {
            const sideX = x + sign * half
            fixed(half, gable, 0.12, x + sign * half / 2, y + gable / 2, z,
                HOUSE_PART.roofPlaster, 0, 0, 0, -sign * rise / gable)
            fixed(0.11, cheek, reach * 0.59, sideX, y + cheek / 2, z - reach * 0.295,
                HOUSE_PART.roofPlaster, 0, 0, 0, -sign * 0.11 * rise / (half * cheek))
            fixed(0.103, postHeight + 0.03, 0.14, sideX, y + (postHeight - 0.03) / 2, z + 0.055, HOUSE_PART.roof)
            const a = Math.atan2(rise, half), slope = (half + 0.12) / Math.cos(a)
            const top = y + h + rise, midY = top - Math.sin(a) * slope / 2
            const midX = x + sign * (half + 0.12) / 2
            cover(reach + 0.19, slope, midX, midY, axis, a, sign * Math.PI / 2, 1)
            fixed(0.12, 0.15, slope + 0.08, midX, midY, z + 0.19, HOUSE_PART.roofTimber, a, sign * Math.PI / 2)
        }
        ridge(x, y + h + rise, axis, reach + 0.27, Math.PI / 2, 0.14)
        fixed(half * 1.55, h * 0.80, 0.06, x, y + h * 0.51, z + 0.079, HOUSE_PART.roofWindow)
        for (const k of simple ? [0] : [-1, 0, 1]) fixed(0.065, h * 0.86, 0.093, x + half * 0.78 * k, y + h * 0.51, z + 0.11, HOUSE_PART.roof)
        for (const k of simple ? [0.12] : [0.12, 0.55, 0.91]) fixed(0.073, 2 * half + 0.09, 0.13,
            x, y + h * k, z + 0.109, HOUSE_PART.roof, 0, 0, Math.PI / 2)
        fixed(0.086, rise, 0.13, x, y + h + rise / 2, z + 0.083, HOUSE_PART.roof)
    }
    if (style === 0) dormer(0, 1.27)
    if (style === 1) for (const side of [-1, 1]) dormer(side * width * 0.25, 0.78)
    if (style === 2) dormer(blank, 1.06)

    // Bracketed door hood. Keep clearance for the outward swing and hanging light.
    if (style === 2 || style === 3) {
        const hood = 0.20
        const hoodY = Math.max(2.19, wallTop(front) - 0.26)
        detailShadows.push(cover(1.86, 0.82, 0, hoodY, front + 0.44, hood, 0, 1))
        for (const sign of [-1, 1]) {
            fixed(0.11, 0.135, 0.86, sign * 0.86, hoodY - 0.051, front + 0.43, HOUSE_PART.roofTimber, hood)
            brace(sign * 0.75, hoodY - 0.305, front + 0.37, -0.47, 0.38, Math.PI / 2, 0.09)
        }
    }

    if (hasPorch) {
        const side = options.porchSide === 'right' ? 1 : -1
        const start = side < 0 ? left + 0.095 : right - 0.095
        const run = 1.26, angle = 0.37, length = run / Math.cos(angle)
        const span = Math.min(depth - 0.18, 2.7)
        const roofSurface = (across: number, down: number) => new Vector3(start + side * down * Math.cos(angle),
            2.37 - down * Math.sin(angle), 0.15 - across)
        const roofCenter = roofSurface(0, length / 2)
        detailShadows.push(cover(span, length, roofCenter.x, roofCenter.y, roofCenter.z, angle, side * Math.PI / 2, 1))
        const crossbeam = roofSurface(0, length - 0.09)
        box(0.145, span + 0.05, 0.16, crossbeam.x, crossbeam.y - 0.12, crossbeam.z, beam, HOUSE_PART.roof, Math.PI / 2)
        for (const z of [0.15 - span / 2, 0.15 + span / 2]) {
            const x = start + side * (run - 0.075)
            const beamEnd = roofSurface(0.15 - z, length / 2)
            rock(0.27, 0.20, 0.27, x, 0.10, z, 0, false, true)
            masonry[masonry.length - 1].footing = true
            detailShadows.push(box(0.15, 1.72, 0.17, x, 1.02, z, beam, HOUSE_PART.timber,
                0, 0, variety.signed(shell.length, 6) * 0.025))
            shell[shell.length - 1].wearProfile = 'post'
            box(0.10, 0.50, 0.11, x - side * 0.15, 1.66, z, beam, HOUSE_PART.timber, 0, 0, side * 0.73)
            box(0.11, 0.14, length + 0.06, beamEnd.x, beamEnd.y - 0.02, z, beam, HOUSE_PART.roofTimber, side * angle, Math.PI / 2)
        }
    }

    let chimney: {center: Vector3, height: number} | undefined
    if (options.chimney ?? humanHouseDefaults.chimney) {
        const x = left + width * ((options.logWalls || style === 1 || style === 2 ? 0.78 : 0.20) + variety.signed(2, 7) * 0.035)
        const z = ridgeShift - front * 0.32
        const base = ridgeY - Math.abs(z - ridgeShift) * roofRise - 0.38
        const height = (style === 1 ? 1.66 : 1.32) + variety.unit(3, 7) * 0.13
        chimney = {center: Vector3.TransformCoordinates(new Vector3(x, base + (height + 0.11) / 2, z), turn), height: height + 0.11}
        if (simple) rock(.66, height, .66, x, base + height / 2, z, 0, true)
        for (const offset of [-1, 1]) {
            for (let row = 0; !simple && row < 4; row++) {
                const y = base + (row + 0.5) * height / 4
                rock(0.66, height / 4 + 0.012, 0.17, x, y, z + offset * 0.245, 0, true, row === 3)
                rock(0.17, height / 4 + 0.012, 0.36, x + offset * 0.245, y, z, 0, true, row === 3)
            }
            rock(0.81, 0.15, 0.22, x, base + height + 0.045, z + offset * 0.28, 0, true, true)
            rock(0.37, 0.15, 0.22, x + offset * 0.29, base + height + 0.045, z, Math.PI / 2, true, true)
        }
    }

    // Broken slates on the ground keep damaged houses readable at game scale.
    const damage = dimension(options.damage, 0, 0, 10)
    if (!simple) appendSlateDebris(shell, turn, variety, width, depth, damage)
    const roofSnow: 'auto' | number = typeof options.roofSnow === 'number' && Number.isFinite(options.roofSnow)
        ? Math.min(1, Math.max(0, options.roofSnow)) : 'auto'
    const wear = applyBuildingWear(shell, masonry, seed, width, depth, options, detailLevel, chimney)
    return {panels, style, damage, shell: wear.shell, doorParts, doorHinge, masonry: wear.masonry, windows, width, depth, halfExtentX, halfExtentZ,
        stone: {...stone, roughness: stone.roughness + wear.imprecision * 0.53},
        yaw, eaveY, ridgeY, roofLength, overhang, chimney: wear.chimney, roofSnow, roofTone: roofTileToneIndex(options.roofTone),
        door, win, leafWidth, detailShadows} as const
}
