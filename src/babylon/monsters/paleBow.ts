import { Color3, Matrix, Quaternion, StandardMaterial, Vector3, VertexData } from '@babylonjs/core'
import type { TransformNode } from '@babylonjs/core'
import { EquipBatchMesh, EquipItemType, EquipManager, type EquipItem, type EquipThinInstance } from '@/babylon/item/equipManager'
import type { MonsterModel } from './monsterModel'
import { PALE_BOW } from './codebook/monsterCodebook'
import { EquipSlotModelsCb } from '@/data/items/item'

// Nocks after the glTF root reflection is baked into the equipment mesh.
const nocks = new Map([
    [EquipSlotModelsCb.HUNTINGBOW.modelId, [new Vector3(-.1541, -.5434, -.0062), new Vector3(-.1541, .5827, -.0062)]],
    [EquipSlotModelsCb.PALE_RECURVE.modelId, [new Vector3(-.191, -.584, 0), new Vector3(-.195, .599, 0)]],
    [EquipSlotModelsCb.PALE_LONGBOW.modelId, [new Vector3(-.197, -.607, 0), new Vector3(-.197, .608, 0)]],
])
const batches = new WeakMap<EquipItemType, {bow: EquipItemType, string: EquipItemType}>()

export function supportsPaleBow(modelId: number) {
    return nocks.has(modelId)
}

function withoutFixedString(source: EquipItemType) {
    // Keep the original rigid string on every other user's bow. Only the
    // cord has triangles spanning both limbs of the hunting bow.
    const bow: EquipItemType = new EquipItemType(source.cbData, async () => {
        await EquipManager.requestModel(source)
        const mesh = source.mesh
        if (!mesh || mesh.isDisposed()) return
        const data = VertexData.ExtractFromMesh(mesh, true, true)
        const indices = data.indices!, positions = data.positions!
        const body = []
        for (let i = 0; i < indices.length; i += 3) {
            const a = indices[i], b = indices[i + 1], c = indices[i + 2]
            const y0 = positions[a * 3 + 1], y1 = positions[b * 3 + 1], y2 = positions[c * 3 + 1]
            if (Math.max(y0, y1, y2) - Math.min(y0, y1, y2) < .9) body.push(a, b, c)
        }
        data.indices = body
        const scene = mesh.getScene()
        const limbs = new EquipBatchMesh('pale-hunting-bow', scene)
        data.applyToMesh(limbs)
        limbs.material = mesh.material
        bow.weaponBoundsInMesh = source.weaponBoundsInMesh
        bow.initializeBatchMesh(mesh.parent as TransformNode, limbs)
    }, false)
    return bow
}

function createBatches(source: EquipItemType) {
    const bow = source.id === EquipSlotModelsCb.HUNTINGBOW.modelId ? withoutFixedString(source) : source
    const string = new EquipItemType(source.cbData, async () => {
        await EquipManager.requestModel(bow)
        if (!bow.mesh || bow.mesh.isDisposed()) return
        const scene = bow.mesh.getScene()
        const cord = new EquipBatchMesh('pale-bowstring', scene)
        VertexData.CreateCylinder({diameter: .009, height: 1, tessellation: 6}).applyToMesh(cord)
        const material = new StandardMaterial('pale-bowstring', scene)
        material.diffuseColor = new Color3(.81, .72, .56)
        material.specularColor.set(.2, .18, .13)
        material.emissiveColor.set(.12, .10, .08)
        cord.material = material
        string.initializeBatchMesh(bow.mesh.parent as TransformNode, cord, false)
    }, false)
    const pair = {bow, string}
    batches.set(source, pair)
    return pair
}

export function preparePaleBow(item: EquipItem, model: MonsterModel) {
    const endpoints = nocks.get(item.type.id)
    if (!endpoints) return
    const [lower, upper] = endpoints
    const brace = Vector3.Center(lower, upper)
    const {bow, string} = batches.get(item.type) ?? createBatches(item.type)
    item.type = bow
    const nock = new Vector3(), fingers = new Vector3(), direction = new Vector3()
    function strand(tip: Vector3): EquipThinInstance {
        const position = new Vector3(), quaternion = Quaternion.Identity(), scaleMatrix = Matrix.Identity()
        return {
            type: string, position, quaternion, scaleMatrix, matVector: item.matVector,
            updateSharedBoneAttachment() {
                if (tip === lower) {
                    item.transformMeshPointToRef(brace, nock)
                    const clip = model.attackBowAnim
                    if (clip?.running) {
                        const frame = clip.fromFrame + clip.actualFrame % (clip.toFrame - clip.fromFrame)
                        const pull = Math.min(1, (frame - PALE_BOW.grab + 3) / 3, (PALE_BOW.release + 2 - frame) / 2)
                        if (pull > 0) {
                            model.lhandBone.getAbsolutePositionToRef(model.mesh, fingers)
                            Vector3.LerpToRef(nock, fingers, pull * clip.weight, nock)
                        }
                    }
                }
                item.transformMeshPointToRef(tip, position)
                nock.subtractToRef(position, direction)
                Vector3.CenterToRef(position, nock, position)
                Matrix.ScalingToRef(item.scale.x, direction.length(), item.scale.z, scaleMatrix)
                Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, direction.normalize(), quaternion)
            },
        }
    }
    item.parts = [strand(lower), strand(upper)]
}
