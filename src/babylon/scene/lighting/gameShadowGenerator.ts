import { ShadowGenerator, Vector3 } from '@babylonjs/core'
import type { AbstractMesh, Effect, Material, Matrix, Scene, SubMesh, TransformNode } from '@babylonjs/core'

type ShadowBinding = {
    generator: ShadowGenerator
    effect: Effect
    renderId: number
}

// Light indices are effect slots. Different meshes using the same shader can
// put different light sources in the same slot.
const bindingsByScene = new WeakMap<Scene, Map<string, ShadowBinding>>()

export class GameShadowGenerator extends ShadowGenerator {
    static readonly twoSidedCasters = new WeakSet<Material>()
    // A cached depth map can put the moving character's lit surface inside its
    // own shadow. Use the far side of the solid torso for the personal light.
    backFaceCasters?: WeakSet<AbstractMesh>
    trackRenderedTransform = false
    private renderedTransform?: Matrix
    private renderedOrigin?: Vector3
    maxParentTravel?: number
    private bindingRenderedTransform = false
    private shadowUniformRenderId = -1

    protected override _initializeShadowMap() {
        super._initializeShadowMap()
        this.renderedTransform = undefined
        this.renderedOrigin = undefined
        this.shadowUniformRenderId = -1
        const shadowMap = this.getShadowMap()
        shadowMap?.onBeforeRenderObservable.add(() => {
            if (!this.trackRenderedTransform || shadowMap.refreshRate <= 1) return
            const transform = super.getTransformMatrix()
            if (this.renderedTransform) this.renderedTransform.copyFrom(transform)
            else this.renderedTransform = transform.clone()
            if (this.maxParentTravel != null) {
                const origin = this.parentPosition()
                if (origin && this.renderedOrigin) this.renderedOrigin.copyFrom(origin)
                else this.renderedOrigin = origin?.clone()
            }
        })
    }

    private parentPosition() {
        return (this.getLight().parent as TransformNode | null)?.getAbsolutePosition()
    }

    // Sample the cached map at the player's previous position. Other actors
    // and the scenery still use the original world-space projection.
    getBodyShadowOffset(mesh: AbstractMesh, offset: Vector3) {
        const parent = this.getLight().parent as TransformNode | null
        if (parent && this.renderedOrigin && this.getDarkness() < 1
            && (this.getShadowMap()?.refreshRate ?? 0) > 1 && mesh.isDescendantOf(parent)) {
            return this.renderedOrigin.subtractToRef(parent.getAbsolutePosition(), offset)
        }
        return offset.setAll(0)
    }

    refreshAfterMovement() {
        const limit = this.maxParentTravel
        if (limit == null || !this.renderedOrigin || this.getDarkness() === 1) return
        const current = this.parentPosition()
        if (current && Vector3.DistanceSquared(current, this.renderedOrigin) > limit * limit) {
            this.getShadowMap()?.resetRefreshCounter()
        }
    }

    protected override _renderSubMeshForShadowMap(subMesh: SubMesh, isTransparent?: boolean) {
        // Babylon's forceBackFacesOnly overrides the material even on open foliage cards.
        const previous = this.forceBackFacesOnly
        const backFacesOnly = previous
            ? !GameShadowGenerator.twoSidedCasters.has(subMesh.getMaterial()!)
            : this.backFaceCasters?.has(subMesh.getRenderingMesh()) ?? false
        if (previous === backFacesOnly) return super._renderSubMeshForShadowMap(subMesh, isTransparent)
        this.forceBackFacesOnly = backFacesOnly
        try {
            super._renderSubMeshForShadowMap(subMesh, isTransparent)
        } finally {
            this.forceBackFacesOnly = previous
        }
    }

    override isReady(subMesh: SubMesh, useInstances: boolean, isTransparent: boolean) {
        // Standalone ShadowDepthWrapper caches one base effect per submesh across
        // all lights. A PCF-only DEPTHPREPASS variant would evict every light's
        // depth shader whenever the camera or a campfire checks the same material.
        if (!this.usePercentageCloserFiltering || !subMesh.getMaterial()?.shadowDepthWrapper?.standalone) {
            return super.isReady(subMesh, useInstances, isTransparent)
        }
        const engine = this.getLight().getScene().getEngine()
        const colorWrite = engine.getColorWrite()
        // Only normalize the material readiness check. Babylon still generates
        // SM_DEPTHTEXTURE for PCF and draws into the depth attachment alone.
        engine.setColorWrite(true)
        try {
            return super.isReady(subMesh, useInstances, isTransparent)
        } finally {
            engine.setColorWrite(colorWrite)
        }
    }

    override getTransformMatrix() {
        return (this.bindingRenderedTransform ? this.renderedTransform : undefined) ?? super.getTransformMatrix()
    }

    override bindShadowLight(lightIndex: string, effect: Effect) {
        const scene = this.getLight().getScene()
        let bindings = bindingsByScene.get(scene)
        if (!bindings) {
            bindings = new Map()
            bindingsByScene.set(scene, bindings)
        }

        const renderId = scene.getRenderId()
        const last = bindings.get(lightIndex)
        // Only reuse the binding while the same effect is still bound and no
        // other light has replaced this slot during the current render pass.
        if (last?.generator === this && last.effect === effect && last.renderId === renderId
            && scene.getCachedEffect() === effect) return

        // Sample a skipped map with the transform that produced its contents.
        this.bindingRenderedTransform = this.trackRenderedTransform && (this.getShadowMap()?.refreshRate ?? 0) > 1
        try {
            // Babylon keeps shadow parameters and depth limits in the light's
            // own UBO. Across shaders in one pass only the sampler and matrix
            // need rebinding. Other filters may require extra textures.
            if (this.shadowUniformRenderId === renderId) {
                effect.setMatrix("lightMatrix" + lightIndex, this.getTransformMatrix())
                const sampler = "shadowTexture" + lightIndex
                const map = this.getShadowMapForRendering()
                if (this.filter === ShadowGenerator.FILTER_PCF) effect.setDepthStencilTexture(sampler, map)
                else effect.setTexture(sampler, map)
            } else {
                super.bindShadowLight(lightIndex, effect)
                const light = this.getLight()
                if (light._uniformBuffer?.useUbo
                    && (this.filter === ShadowGenerator.FILTER_POISSONSAMPLING || this.filter === ShadowGenerator.FILTER_PCF)
                    && !light.needCube() && this.getShadowMap() && scene.activeCamera) {
                    this.shadowUniformRenderId = renderId
                }
            }
        } finally {
            this.bindingRenderedTransform = false
        }
        if (last) {
            last.generator = this
            last.effect = effect
            last.renderId = renderId
        } else {
            bindings.set(lightIndex, {generator: this, effect, renderId})
        }
    }
}
