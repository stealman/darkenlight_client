import { Matrix, Mesh } from '@babylonjs/core'
import type { Bone, Geometry, Light, Material, TransformNode } from '@babylonjs/core'
import { MeshAnimation } from '@/babylon/animations/animation'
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

    constructor(readonly mesh: Mesh, readonly sourceGeometry: Geometry, lights: readonly Light[]) {
        sourceGeometry.applyToMesh(mesh)
        // Babylon stores thin-instance buffers on the geometry. Isolate this batch before binding them.
        mesh.makeGeometryUnique()
        updateWorldInstanceBuffers(mesh, [Matrix.Identity()], [], false)
        this.setLights(lights)
    }

    get size() { return this.matrices.size }

    matches(body: Mesh, geometry = body.geometry, material = body.material) {
        return this.sourceGeometry === geometry && this.mesh.material === material
            && sameLights(this.lights, body.lightSources)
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
    private rig?: MonsterTemplate
    private idleAnimation?: MeshAnimation
    private inverseBody?: Matrix
    private skeletonFrame = -1
    private readonly batches: MonsterIdleBodyBatch[] = []
    private readonly bones = new Map<string, Bone>()
    private readonly joints = new Map<string, {node: TransformNode, matrix: Matrix, frame: number}>()

    constructor(private readonly template: MonsterTemplate, private readonly needsShadowPose: () => boolean) {}

    private getRig(): MonsterTemplate {
        if (this.rig) return this.rig
        const rig = this.rig = this.template.createVisualClone()
        rig.node.setEnabled(false)
        this.inverseBody = rig.mesh.computeWorldMatrix(true).clone().invert()
        const scene = rig.mesh.getScene()
        scene.onBeforeAnimationsObservable.add(() => this.idleAnimation?.onAnimFrame())
        // Publish batch visibility before ActiveMeshFreezer checks its active mesh list.
        scene.onBeforeRenderObservable.add(() => this.flush(), -1, true)
        return rig
    }

    get skeleton() { return this.getRig().skeleton }

    get frame(): number | undefined {
        return this.idleAnimation?.running ? this.idleAnimation.animation.getCurrentFrame() : undefined
    }

    getSkinMatrices(): Float32Array {
        this.skeleton.prepare()
        return this.skeleton.getTransformMatrices(this.getRig().mesh)
    }

    getBatch(body: Mesh, geometry = body.geometry, material: Material | null = body.material): MonsterIdleBodyBatch | undefined {
        if (this.skeleton.needInitialSkinMatrix || !geometry || body.morphTargetManager?.numInfluencers) return
        let batch = this.batches.find(candidate => candidate.matches(body, geometry, material))
        if (!batch) {
            batch = this.batches.find(candidate => candidate.size === 0 && candidate.ready && candidate.sourceGeometry === geometry)
            if (batch) {
                batch.mesh.material = material
                batch.setLights(body.lightSources)
            } else {
                const mesh = new Mesh(`${this.template.meshName}:idle-body`, body.getScene())
                mesh.setEnabled(false)
                mesh.skeleton = this.skeleton
                mesh.numBoneInfluencers = body.numBoneInfluencers
                mesh.sideOrientation = body.sideOrientation
                mesh.receiveShadows = body.receiveShadows
                mesh.material = material
                mesh.isPickable = false
                mesh.alwaysSelectAsActiveMesh = true
                mesh.doNotSyncBoundingInfo = true
                batch = new MonsterIdleBodyBatch(mesh, geometry, body.lightSources)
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
        if (this.idleAnimation?.running) return
        // A native loop started and sought before its first tick can apply the clip's start frame twice.
        const animation = this.idleAnimation ??= new MeshAnimation(this.getRig().animation, idle.fromFrame, idle.toFrame)
        animation.start(false, 1, true)
        animation.actualFrame = Math.max(0, idle.animation.getCurrentFrame() - idle.fromFrame)
        ActiveMeshFreezer.setSkeletonActive(this.skeleton, true)
    }

    synchronize(idle: MeshAnimation) {
        if (this.idleAnimation?.running) idle.actualFrame = this.idleAnimation.actualFrame
    }

    getBoneMatrix(bone: Bone): Matrix | undefined {
        const sharedBone = this.getSharedBone(bone)
        if (!sharedBone) return
        const frame = this.skeleton.getScene().getFrameId()
        if (this.skeletonFrame !== frame) {
            this.skeleton.prepare(true)
            this.skeletonFrame = frame
        }
        return sharedBone.getFinalMatrix()
    }

    private getSharedBone(bone: Bone): Bone | undefined {
        let sharedBone = this.bones.get(bone.name)
        if (!sharedBone) {
            sharedBone = this.skeleton.bones.find(candidate => candidate.name === bone.name)
            if (sharedBone) this.bones.set(bone.name, sharedBone)
        }
        return sharedBone
    }

    getJoint(bone: Bone): Matrix | undefined {
        let joint = this.joints.get(bone.name)
        if (!joint) {
            const node = this.getSharedBone(bone)?.getTransformNode()
            if (!node) return
            joint = {node, matrix: Matrix.Identity(), frame: -1}
            this.joints.set(bone.name, joint)
        }
        const frame = joint.node.getScene().getFrameId()
        if (joint.frame !== frame) {
            joint.node.computeWorldMatrix(true).multiplyToRef(this.inverseBody!, joint.matrix)
            joint.frame = frame
        }
        return joint.matrix
    }

    private flush() {
        for (const batch of this.batches) batch.flush()
        if (this.idleAnimation?.running && !this.needsShadowPose() && this.batches.every(batch => batch.size === 0)) {
            this.idleAnimation.stop()
            ActiveMeshFreezer.setSkeletonActive(this.skeleton, false)
        }
    }
}
