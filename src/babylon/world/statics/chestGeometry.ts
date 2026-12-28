import meshes from './chestMeshes.json'
import {VertexData, type Vector2} from '@babylonjs/core'
import type {ContainerModel} from '@game/world/statics/staticContainers'

type Tint = [number, number, number]
type Point = [number, number, number]

const pine: Tint = [.96, .82, .64]
const oak: Tint = [.60, .40, .25]
const iron: Tint = [.34, .32, .30]
const recess: Tint = [.07, .045, .035]
const walnut: Tint = [.43, .21, .13]

// Blender exports share the camp atlas. Per vertex: signed XYZ in tenths of a
// millimetre, U (high bit selects steel), V, and square-root encoded RGB with
// baked ambient occlusion. Indices are little-endian uint16.
function treasuryGeometry(style: keyof typeof meshes, lid: boolean, model: ContainerModel,
    origin: Vector2, wood: Vector2, steel: Vector2) {
    const source = meshes[style][lid ? 'lid' : 'body']
    const bytes = Uint8Array.from(atob(source.vertices), ch => ch.charCodeAt(0))
    const view = new DataView(bytes.buffer)
    const indices = new Uint16Array(Uint8Array.from(atob(source.indices), ch => ch.charCodeAt(0)).buffer)
    const count = bytes.length / 11
    const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3)
    const uvs = new Float32Array(count * 2), colors = new Float32Array(count * 4)
    const bottom = lid ? model.seam : 0
    const h = lid ? model.height - bottom : model.seam
    for (let i = 0, offset = 0; i < count; i++, offset += 11) {
        positions[i * 3] = view.getInt16(offset, true) / 10000 / model.width
        positions[i * 3 + 1] = (view.getInt16(offset + 2, true) / 10000 - bottom) / h - .5
        positions[i * 3 + 2] = view.getInt16(offset + 4, true) / 10000 / model.depth
        const u = bytes[offset + 6]
        const cell = u & 128 ? steel : wood
        uvs[i * 2] = (u & 127) / 126 + cell.x - origin.x
        uvs[i * 2 + 1] = bytes[offset + 7] / 254 + cell.y - origin.y
        for (let c = 0; c < 3; c++) colors[i * 4 + c] = (bytes[offset + 8 + c] / 104) ** 2
        colors[i * 4 + 3] = 1
    }
    VertexData.ComputeNormals(positions, indices, normals)
    const data = new VertexData()
    Object.assign(data, {positions, indices, normals, uvs, colors})
    return data
}

export function chestGeometry(model: ContainerModel, lid: boolean, origin: Vector2, wood: Vector2, steel: Vector2) {
    const {style, width, depth, seam, height} = model
    if (style === 'iron' || style === 'merchant' || style === 'royal') {
        return treasuryGeometry(style, lid, model, origin, wood, steel)
    }
    const h = lid ? height - seam : seam
    const positions: number[] = [], indices: number[] = [], uvs: number[] = [], colors: number[] = [], normals: number[] = []

    function box(tint: Tint, x: number, y: number, z: number, length: number, sizeY: number, d: number,
        roll = 0, yaw = 0, shade = 1) {
        const a = d / 2, b = sizeY / 2
        const profile = [[-a, -b], [a, -b], [a, b], [-a, b]]
        const cell = tint === iron ? steel : wood
        const cos = Math.cos(roll), sin = Math.sin(roll), cy = Math.cos(yaw), sy = Math.sin(yaw)
        function face(points: Point[], light: number, end = false) {
            const start = positions.length / 3
            const seed = (start * .618034) % 1
            for (const [a, b, c] of points) {
                const rx = a * cos - b * sin
                positions.push((x + rx * cy + c * sy) / width, (y + a * sin + b * cos) / h - .5,
                    (z + c * cy - rx * sy) / depth)
                const u = end ? c : a
                const v = end ? b : (b - points[0][1]) + (c - points[0][2]) * .72
                uvs.push(cell.x - origin.x + .5 + Math.max(-.46, Math.min(.46, v * .72 + (seed - .5) * .34)),
                    cell.y - origin.y + .5 + u * .94)
                colors.push(tint[0] * light, tint[1] * light, tint[2] * light, 1)
            }
            for (let i = 2; i < points.length; i++) indices.push(start, start + i - 1, start + i)
        }
        const left = profile.map(([c, b]): Point => [-length / 2, b, c])
        const right = profile.map(([c, b]): Point => [length / 2, b, c])
        for (let i = 0; i < profile.length; i++) {
            const j = (i + 1) % profile.length
            face([left[i], left[j], right[j], right[i]], shade)
        }
        face(right, shade * .85, true)
        face(left.reverse(), shade * .85, true)
    }

    const rough = style === 'rough'
    const timber = rough ? oak : pine
    const sides = [-1, 1]
    const w = width - .08, d = depth - .10
    const diamond = Math.PI / 4
    const battens = rough ? walnut : oak

    function planks(count: number, y: number, size: number, flat: boolean) {
        const pitch = (flat ? d : size) / count
        // Keep narrow seams dark even when the lid lifts against a bright sky.
        box(recess, 0, y, 0, w - .03, size - .018, d - .025)
        for (let i = 0; i < count; i++) {
            const offset = (i + .5 - count / 2) * pitch
            const gap = rough ? .012 : .006
            box(timber, 0, y + (flat ? 0 : offset), flat ? offset : 0,
                w + (rough ? .014 * Math.sin(i * 5) : 0), flat ? size : pitch - gap, flat ? pitch - gap : d,
                rough ? .009 * Math.cos(i * 4) : 0, 0, [.87, 1.07, .95, 1.15, .91][i])
        }
    }

    if (lid) {
        planks(rough ? 4 : 5, .029, .052, true)
        for (const side of sides) {
            const x = side * w * .36
            box(battens, x, .076, 0, d + .044, .045, .075, 0, Math.PI / 2 + (rough ? side * .06 : 0))
            for (const end of sides) box(iron, x, .099, end * (d / 2 - .04), .022, .002, .022)
        }
    } else {
        planks(rough ? 3 : 5, h / 2, h, false)
        for (const side of sides) {
            for (const end of sides) {
                const x = side * (w / 2 - .01), z = end * (d / 2 - .004)
                box(battens, x, h / 2, z, .092, h, .088, rough ? side * .016 : 0)
                for (const y of [.054, h - .054]) box(iron, x, y, z + end * .045, .024, .023, .008, diamond)
            }
            if (!rough) {
                for (const y of [.045, h - .045]) {
                    box(oak, 0, y, side * (d / 2 + .017), w - .07, .085, .042)
                    box(oak, side * (w / 2 + .01), y, 0, d - .07, .085, .046, 0, Math.PI / 2)
                }
                box(oak, 0, h / 2, side * (d / 2 + .013), .75, .094, .035, side * .68)
                box(oak, side * (w / 2 + .01), h / 2, 0, .70, .092, .035, side * .72, Math.PI / 2)
            } else {
                box(walnut, side * (w / 2 + .012), h - .075, 0, .22, .052, .042, 0, Math.PI / 2)
            }
        }
    }
    VertexData.ComputeNormals(positions, indices, normals)
    const data = new VertexData()
    Object.assign(data, {positions, indices, normals, uvs, colors})
    return data
}
