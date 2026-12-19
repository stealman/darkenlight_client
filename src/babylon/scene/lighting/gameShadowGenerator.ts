import { ShadowGenerator } from '@babylonjs/core'
import type { Effect, Material, Matrix, Scene, SubMesh } from '@babylonjs/core'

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
    trackRenderedTransform = false
    private renderedTransform?: Matrix
    private bindingRenderedTransform = false
    private shadowUniformRenderId = -1

    protected override _initializeShadowMap() {
        super._initializeShadowMap()
        this.renderedTransform = undefined
        this.shadowUniformRenderId = -1
        const shadowMap = this.getShadowMap()
        shadowMap?.onBeforeRenderObservable.add(() => {
            if (!this.trackRenderedTransform || shadowMap.refreshRate <= 1) return
            const transform = super.getTransformMatrix()
            if (this.renderedTransform) this.renderedTransform.copyFrom(transform)
            else this.renderedTransform = transform.clone()
        })
    }

    protected override _renderSubMeshForShadowMap(subMesh: SubMesh, isTransparent?: boolean) {
        // Babylon's forceBackFacesOnly overrides the material even on open foliage cards.
        if (!this.forceBackFacesOnly || !GameShadowGenerator.twoSidedCasters.has(subMesh.getMaterial()!)) {
            return super._renderSubMeshForShadowMap(subMesh, isTransparent)
        }
        this.forceBackFacesOnly = false
        try {
            super._renderSubMeshForShadowMap(subMesh, isTransparent)
        } finally {
            this.forceBackFacesOnly = true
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
