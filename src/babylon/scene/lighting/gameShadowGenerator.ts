import { ShadowGenerator, Vector3 } from '@babylonjs/core'
import type { AbstractMesh, Effect, Material, Matrix, Scene, SubMesh, TransformNode } from '@babylonjs/core'

type ShadowBinding = {
    matrix: string
    sampler: string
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
    private bindingShadow = false
    private uniformTransform?: Matrix
    private shadowUniformRenderId = -1

    protected override _initializeShadowMap() {
        super._initializeShadowMap()
        this.renderedTransform = undefined
        this.renderedOrigin = undefined
        this.uniformTransform = undefined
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
        if (!this.bindingShadow) return super.getTransformMatrix()
        // A skipped map still needs the projection that drew it. Babylon also
        // rebuilds stationary spot matrices with a fresh updateFlag each pass.
        // Keep the flag stable for identical values so each effect can reuse
        // its uniform. A different light in the same slot still gets rebound.
        const cached = this.trackRenderedTransform && (this.getShadowMap()?.refreshRate ?? 0) > 1
        const projection = (cached ? this.renderedTransform : undefined) ?? super.getTransformMatrix()
        if (!this.uniformTransform) this.uniformTransform = projection.clone()
        else if (!this.uniformTransform.equals(projection)) this.uniformTransform.copyFrom(projection)
        return this.uniformTransform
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

        // Babylon keeps shadow parameters and depth limits in the light's
        // own UBO. Across shaders in one pass only the sampler and matrix
        // need rebinding. Other filters may require extra textures.
        if (this.shadowUniformRenderId === renderId) {
            effect.setMatrix(last?.matrix ?? "lightMatrix" + lightIndex, this.uniformTransform ?? super.getTransformMatrix())
            const sampler = last?.sampler ?? "shadowTexture" + lightIndex
            const map = this.getShadowMapForRendering()
            const depth = this.filter === ShadowGenerator.FILTER_PCF
            // The first bind of this pass has already applied the sampling
            // parameters. Only the texture unit can differ on the next shader.
            const texture = depth ? map?.depthStencilTexture : map?.getInternalTexture?.()
            if (texture?.isReady && !scene.getEngine().isWebGPU) effect._bindTexture(sampler, texture)
            else if (depth) effect.setDepthStencilTexture(sampler, map)
            else effect.setTexture(sampler, map)
        } else {
            this.bindingShadow = true
            try {
                super.bindShadowLight(lightIndex, effect)
            } finally {
                this.bindingShadow = false
            }
            const light = this.getLight()
            if (light._uniformBuffer?.useUbo
                && (this.filter === ShadowGenerator.FILTER_POISSONSAMPLING || this.filter === ShadowGenerator.FILTER_PCF)
                && !light.needCube() && this.getShadowMap() && scene.activeCamera) {
                this.shadowUniformRenderId = renderId
            }
        }
        if (last) {
            last.generator = this
            last.effect = effect
            last.renderId = renderId
        } else {
            bindings.set(lightIndex, {generator: this, effect, renderId,
                matrix: "lightMatrix" + lightIndex, sampler: "shadowTexture" + lightIndex})
        }
    }
}
