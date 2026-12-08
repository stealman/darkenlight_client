import { Color3, Matrix, Mesh, PBRMaterial, Quaternion, Vector3, VertexBuffer, VertexData, type Scene } from '@babylonjs/core'
import { cavernWebRandom, type CavernWebPoint } from './cavernWebGeometry'

export type WebRemnantInstances = {matrices: number[]; colors: number[]}
export type WebRemnantRoll = (part: number, channel: number) => number
const colors = ['#505151', '#513A2E', '#343131'].map(hex => Color3.FromHexString(hex).toLinearSpace())
const prefabs = new WeakMap<Scene, Mesh>()

export function appendWebRemnant(instances: WebRemnantInstances, point: CavernWebPoint, index: number,
    roll: WebRemnantRoll, scale: number, lift: number) {
    const yaw = roll(index, 512) * Math.PI * 2
    const rotation = Quaternion.RotationYawPitchRoll(yaw, (roll(index, 513) - 0.5) * 0.56, (roll(index, 514) - 0.5) * 0.65)
    const matrix = Matrix.Compose(new Vector3(scale * (0.66 + roll(index, 515) * 0.45), scale, scale),
        rotation, new Vector3(point.x, point.y + lift, point.z))
    instances.matrices.push(...matrix.m)
    const {r, g, b} = colors[Math.floor(roll(index, 517) * colors.length)]
    instances.colors.push(r, g, b, 1)
    return matrix
}

export function webRemnantsAreSeparated(a: CavernWebPoint, b: CavernWebPoint, distance: number) {
    return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 >= distance * distance
}

export function sampleCavernWebRemnants(lines: readonly (readonly CavernWebPoint[])[], firstLine: number, endLine: number,
    seed: number, salt: number, instances: WebRemnantInstances) {
    const lineCount = endLine - firstLine
    if (!lineCount) return
    const roll = (part: number, channel: number) => cavernWebRandom(seed, salt + part, channel)
    const count = 1 + Math.floor(roll(-1, 508) * 3)
    const picked: CavernWebPoint[] = []
    for (let attempt = 0; attempt < count * 8 && picked.length < count; attempt++) {
        const line = lines[firstLine + Math.floor(roll(attempt, 509) * lineCount)]
        if (!line || line.length < 2) continue
        const length = line.length - 1
        const distance = (0.14 + roll(attempt, 510) * 0.72) * length
        const segment = Math.floor(distance), t = distance - segment
        const start = line[segment], end = line[segment + 1]
        if (!webRemnantsAreSeparated(start, end, 0.035)) continue
        const point = {x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t, z: start.z + (end.z - start.z) * t}
        if (picked.some(other => !webRemnantsAreSeparated(point, other, 0.26))) continue
        const scale = 0.049 + roll(attempt, 511) * 0.051
        appendWebRemnant(instances, point, attempt, roll, scale, scale * 0.36)
        picked.push(point)
    }
}

export function createWebRemnantMesh(scene: Scene, name: string) {
    let prefab = prefabs.get(scene)
    if (!prefab) {
        prefab = createWebRemnantPrefab(scene)
        prefabs.set(scene, prefab)
    }
    const mesh = prefab.clone(name, null, true)
    // Thin-instance buffers live on the geometry in Babylon, so each batch needs its own slots.
    mesh.makeGeometryUnique()
    return mesh
}

export function submitWebRemnants(mesh: Mesh, {matrices, colors}: WebRemnantInstances, active = true) {
    mesh.setEnabled(false)
    if (!matrices.length) {
        mesh.thinInstanceCount = 0
        return
    }
    mesh.thinInstanceSetBuffer('matrix', new Float32Array(matrices), 16)
    mesh.thinInstanceSetBuffer(VertexBuffer.ColorInstanceKind, new Float32Array(colors), 4)
    mesh.thinInstanceRefreshBoundingInfo()
    mesh.setEnabled(active)
}

function createWebRemnantPrefab(scene: Scene) {
    const body = VertexData.CreateIcoSphere({radius: 1, subdivisions: 1, flat: true})
    body.transform(Matrix.Scaling(0.52, 0.34, 0.78))
    for (const [x, y, z, width, height, length, yaw] of [
        [0.02, -0.02, 0.56, 0.36, 0.28, 0.38, 0.12],
        [-0.06, 0.02, 0.86, 0.19, 0.19, 0.24, -0.30],
        [-0.48, -0.07, 0.43, 0.10, 0.08, 0.53, -1.02],
        [0.46, 0.02, 0.29, 0.09, 0.09, 0.51, 1.21],
        [-0.39, -0.10, -0.16, 0.09, 0.07, 0.43, -0.64],
        [0.45, 0.04, -0.30, 0.17, 0.07, 0.56, -0.34],
    ]) {
        const part = VertexData.CreateIcoSphere({radius: 1, subdivisions: 1, flat: true})
        part.transform(Matrix.Compose(new Vector3(width, height, length),
            Quaternion.RotationYawPitchRoll(yaw, 0, 0), new Vector3(x, y, z)))
        body.merge(part)
    }

    const mesh = new Mesh('cavernWebRemnantPrefab', scene)
    body.applyToMesh(mesh)
    const material = new PBRMaterial('cavernWebRemnant', scene)
    material.albedoColor = Color3.White()
    material.metallic = 0
    material.roughness = 0.81
    material.specularIntensity = 0.54
    material.usePhysicalLightFalloff = false
    material.maxSimultaneousLights = 6
    mesh.material = material
    mesh.isPickable = false
    mesh.receiveShadows = true
    mesh.setEnabled(false)
    return mesh
}
