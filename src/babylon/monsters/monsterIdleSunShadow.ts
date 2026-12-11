import { BoundingInfo, Material, Matrix, Mesh, StandardMaterial, Vector3, VertexBuffer, VertexData } from '@babylonjs/core'
import type { Scene, ShadowGenerator } from '@babylonjs/core'
import type { MeshAnimation } from '@/babylon/animations/animation'
import { SunShadowProxyBatch } from '@/babylon/world/sunShadowProxyBatch'
import geometry from './codebook/monsterIdleShadowGeometry.json'
import type { MonsterIdleModel } from './monsterIdleModel'
import type { MonsterTemplate } from './codebook/monsterTemplates'

type IdleShadowGeometry = (typeof geometry)[keyof typeof geometry]
const shadowGeometry: Readonly<Record<string, IdleShadowGeometry>> = geometry
const shadowMaterials = new WeakMap<Scene, StandardMaterial>()

export class MonsterIdleSunShadow {
    private readonly batch: SunShadowProxyBatch
    private readonly mesh: Mesh
    private readonly geometry: IdleShadowGeometry
    private readonly posedPositions: Float32Array
    private readonly instances = new Map<Mesh, Matrix>()
    private idleModel?: MonsterIdleModel
    private idleClip?: MeshAnimation
    private renderedFrame?: number
    private dirty = false

    constructor(template: MonsterTemplate, scene: Scene, private readonly sun: ShadowGenerator) {
        const name = template.meshName.replace(/\.gltf$/, '')
        const mesh = this.mesh = new Mesh(`${name}:idle-sun-shadow`, scene)
        const { positions, indices, minimum, maximum } = this.geometry = shadowGeometry[template.modelPath]
        this.posedPositions = new Float32Array(positions)
        const data = new VertexData()
        data.positions = this.posedPositions
        data.indices = indices
        data.normals = []
        VertexData.ComputeNormals(positions, indices, data.normals)
        data.applyToMesh(mesh, true)
        const min = Vector3.FromArray(minimum), max = Vector3.FromArray(maximum)
        mesh.rawBoundingInfo = new BoundingInfo(min, max)
        mesh.setBoundingInfo(new BoundingInfo(min, max))
        mesh.sideOrientation = Material.ClockWiseSideOrientation
        let material = shadowMaterials.get(scene)
        if (!material) {
            material = new StandardMaterial('monster-idle-sun-shadow', scene)
            material.backFaceCulling = false
            shadowMaterials.set(scene, material)
        }
        mesh.material = material
        this.batch = new SunShadowProxyBatch(mesh, undefined, {
            registerCaster: caster => sun.addShadowCaster(caster, false),
            trackBounds: true,
        })
        // Retain a matrix buffer so the existing shadow warm-up compiles the instanced shader.
        this.batch.add(Matrix.Identity())
        this.batch.flush()
        this.batch.clear()
        this.batch.flush()
        scene.onBeforeRenderObservable.add(() => this.flush())
    }

    setIdleModel(model: MonsterIdleModel) {
        this.idleModel = model
        this.sun.getShadowMap()?.onBeforeBindObservable.add(() => this.updatePose())
    }

    get needsAnimatedPose() {
        return this.idleModel !== undefined && this.instances.size > 0 && this.sun.getDarkness() < 1
    }

    useIdleCaster(body: Mesh, idle: MeshAnimation) {
        if (this.idleModel) this.idleClip ??= idle
        const matrix = body.getWorldMatrix()
        const previous = this.instances.get(body)
        if (previous) {
            if (previous.equals(matrix)) return
            previous.copyFrom(matrix)
        } else {
            this.instances.set(body, matrix.clone())
            this.sun.removeShadowCaster(body, false)
        }
        this.dirty = true
    }

    useAnimatedCaster(body: Mesh) {
        if (!this.instances.delete(body)) return
        this.sun.addShadowCaster(body, false)
        this.dirty = true
    }

    private flush() {
        if (this.needsAnimatedPose && this.idleClip) this.idleModel?.start(this.idleClip)
        this.idleClip = undefined
        if (!this.dirty) return
        this.batch.clear()
        for (const matrix of this.instances.values()) this.batch.add(matrix)
        this.batch.flush()
        this.dirty = false
    }

    private updatePose() {
        if (!this.needsAnimatedPose || !this.idleModel) return
        const frame = this.idleModel.frame
        if (frame === undefined || frame === this.renderedFrame) return

        // Skin one low-poly mesh per template. All instances use the updated vertex buffer.
        const matrices = this.idleModel.getSkinMatrices()
        const { bindPositions, bones, weights } = this.geometry
        for (let position = 0, joint = 0; position < bindPositions.length; position += 3, joint += 4) {
            const x = bindPositions[position], y = bindPositions[position + 1], z = bindPositions[position + 2]
            let posedX = 0, posedY = 0, posedZ = 0
            for (let i = joint; i < joint + 4; i++) {
                const weight = weights[i]
                if (weight === 0) continue
                const m = bones[i] * 16
                posedX += weight * (x * matrices[m] + y * matrices[m + 4] + z * matrices[m + 8] + matrices[m + 12])
                posedY += weight * (x * matrices[m + 1] + y * matrices[m + 5] + z * matrices[m + 9] + matrices[m + 13])
                posedZ += weight * (x * matrices[m + 2] + y * matrices[m + 6] + z * matrices[m + 10] + matrices[m + 14])
            }
            this.posedPositions[position] = posedX
            this.posedPositions[position + 1] = posedY
            this.posedPositions[position + 2] = posedZ
        }
        this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.posedPositions)
        this.renderedFrame = frame
    }
}
