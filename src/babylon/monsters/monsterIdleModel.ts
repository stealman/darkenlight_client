import { Matrix, Mesh } from '@babylonjs/core'
import type { Bone, Light, TransformNode } from '@babylonjs/core'
import type { MeshAnimation } from '@/babylon/animations/animation'
import { updateWorldInstanceBuffers } from '@/babylon/world/worldInstanceBuffers'
import { ActiveMeshFreezer } from '@/babylon/scene/activeMeshFreezer'
import { sameLights } from '@/babylon/scene/lighting/meshLighting'
import type { MonsterTemplate } from './codebook/monsterTemplates'

export class MonsterIdleBodyBatch {
    private readonly matrices = new Map<Mesh, Matrix>()
    private readonly uploadMatrices: Matrix[] = []
    private dirty = false
    private lights: readonly Light[] = []
    ready = false

    constructor(readonly mesh: Mesh, lights: readonly Light[]) {
        updateWorldInstanceBuffers(mesh, [Matrix.Identity()], [], false)
        this.setLights(lights)
    }

    get size() { return this.matrices.size }

    matches(body: Mesh) {
        return this.mesh.geometry === body.geometry && sameLights(this.lights, body.lightSources)
    }

    setLights(lights: readonly Light[]) {
        this.lights = lights.slice()
        this.mesh._lightSources = lights.slice()
        this.mesh._markSubMeshesAsLightDirty()
        this.ready = false
    }

    use(body: Mesh) {
        const matrix = body.getWorldMatrix()
        const saved = this.matrices.get(body)
        if (saved) {
            if (saved.equals(matrix)) return
            saved.copyFrom(matrix)
        } else {
            this.matrices.set(body, matrix.clone())
        }
        this.dirty = true
    }

    remove(body: Mesh) {
        this.matrices.delete(body)
        this.dirty = true
    }

    flush() {
        if (this.size > 0 && !sameLights(this.mesh.lightSources, this.lights)) {
            this.mesh._lightSources = this.lights.slice()
            this.mesh._markSubMeshesAsLightDirty()
        }
        if (!this.dirty) return
        this.uploadMatrices.length = 0
        for (const matrix of this.matrices.values()) this.uploadMatrices.push(matrix)
        updateWorldInstanceBuffers(this.mesh, this.uploadMatrices, [], false)
        this.mesh.setEnabled(this.size > 0)
        this.dirty = false
    }
}

export class MonsterIdleModel {
    private readonly rig: MonsterTemplate
    private readonly inverseBody: Matrix
    private readonly batches: MonsterIdleBodyBatch[] = []
    private readonly joints = new Map<string, {node: TransformNode, matrix: Matrix, frame: number}>()

    constructor(template: MonsterTemplate, private readonly needsShadowPose: () => boolean) {
        this.rig = template.createVisualClone()
        this.rig.node.setEnabled(false)
        this.inverseBody = this.rig.mesh.computeWorldMatrix(true).clone().invert()
        this.rig.mesh.getScene().onBeforeRenderObservable.add(() => this.flush())
    }

    get skeleton() { return this.rig.skeleton }

    get frame(): number | undefined {
        return this.rig.animation.isStarted ? this.rig.animation.getCurrentFrame() : undefined
    }

    getSkinMatrices(): Float32Array {
        this.skeleton.prepare()
        return this.skeleton.getTransformMatrices(this.rig.mesh)
    }

    getBatch(body: Mesh): MonsterIdleBodyBatch | undefined {
        if (this.skeleton.needInitialSkinMatrix || !body.geometry) return
        let batch = this.batches.find(candidate => candidate.matches(body))
        if (!batch) {
            batch = this.batches.find(candidate => candidate.size === 0 && candidate.ready && candidate.mesh.geometry === body.geometry)
            if (batch) {
                batch.setLights(body.lightSources)
            } else {
                const mesh = new Mesh(`${this.rig.meshName}:idle-body`, body.getScene())
                body.geometry.applyToMesh(mesh)
                mesh.setEnabled(false)
                mesh.skeleton = this.skeleton
                mesh.numBoneInfluencers = body.numBoneInfluencers
                mesh.sideOrientation = body.sideOrientation
                mesh.receiveShadows = body.receiveShadows
                mesh.material = this.rig.material ?? null
                mesh.isPickable = false
                mesh.alwaysSelectAsActiveMesh = true
                mesh.doNotSyncBoundingInfo = true
                batch = new MonsterIdleBodyBatch(mesh, body.lightSources)
                this.batches.push(batch)
            }
        }
        if (!batch.ready) {
            // Babylon determines the thin-instance shader layout from a nonzero count.
            const mesh = batch.mesh
            mesh.thinInstanceCount = 1
            batch.ready = mesh.material?.isReadyForSubMesh(mesh, mesh.subMeshes[0], true) === true
            mesh.thinInstanceCount = 0
        }
        return batch.ready ? batch : undefined
    }

    start(idle: MeshAnimation) {
        if (this.rig.animation.isStarted) return
        this.rig.animation.start(true, 1, idle.fromFrame, idle.toFrame)
        this.rig.animation.goToFrame(idle.fromFrame + idle.actualFrame % (idle.toFrame - idle.fromFrame))
        ActiveMeshFreezer.setSkeletonActive(this.skeleton, true)
    }

    getJoint(bone: Bone): Matrix | undefined {
        let joint = this.joints.get(bone.name)
        if (!joint) {
            const node = this.skeleton.bones.find(candidate => candidate.name === bone.name)?.getTransformNode()
            if (!node) return
            joint = {node, matrix: Matrix.Identity(), frame: -1}
            this.joints.set(bone.name, joint)
        }
        const frame = joint.node.getScene().getFrameId()
        if (joint.frame !== frame) {
            joint.node.computeWorldMatrix(true).multiplyToRef(this.inverseBody, joint.matrix)
            joint.frame = frame
        }
        return joint.matrix
    }

    private flush() {
        for (const batch of this.batches) batch.flush()
        if (this.rig.animation.isStarted && !this.needsShadowPose() && this.batches.every(batch => batch.size === 0)) {
            this.rig.animation.stop(true)
            ActiveMeshFreezer.setSkeletonActive(this.skeleton, false)
        }
    }
}
