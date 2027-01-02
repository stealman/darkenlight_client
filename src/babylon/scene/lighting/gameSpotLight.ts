import { SpotLight, type Effect, type Scene } from '@babylonjs/core'

const slotNames = Array.from({length: 8}, (_, i) => ({block: 'Light' + i, index: String(i)}))

// Every material has its own effect, but the spotlight UBO belongs to the
// light. Let Babylon update it on the first bind or whenever its inputs change.
export class GameSpotLight extends SpotLight {
    private specularBound?: boolean

    override _bindLight(index: number, scene: Scene, effect: Effect, specular: boolean, receiveShadows = true) {
        const slot = slotNames[index]
        const ubo = this._uniformBuffer
        if (slot && this._renderId === scene.getRenderId() && this.specularBound === specular
            && ubo.useUbo && ubo.isSync && !this.projectionTexture && !scene.getEngine().isWebGPU) {
            const buffer = ubo.getBuffer()
            if (buffer) {
                if (scene.shadowsEnabled && this.shadowEnabled && receiveShadows) {
                    const shadow = this.getShadowGenerator(scene.activeCamera) ?? this.getShadowGenerator()
                    shadow?.bindShadowLight(slot.index, effect)
                    if (!ubo.isSync) {
                        ubo.bindToEffect(effect, slot.block)
                        ubo.update()
                        return
                    }
                }
                effect.bindUniformBuffer(buffer, slot.block)
                return
            }
        }
        super._bindLight(index, scene, effect, specular, receiveShadows)
        this.specularBound = specular
    }
}
