import { Texture } from '@babylonjs/core'
import type { Scene } from '@babylonjs/core'

const barkTextures = new WeakMap<Scene, {color: Texture, normal?: Texture}>()

function loadBarkTexture(scene: Scene, file: string) {
    const texture = new Texture('/textures/' + file, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE)
    texture.wrapU = Texture.WRAP_ADDRESSMODE
    texture.wrapV = Texture.CLAMP_ADDRESSMODE
    return texture
}

export function treeBarkTextures(scene: Scene, relief = false) {
    let textures = barkTextures.get(scene)
    if (!textures) {
        textures = {color: loadBarkTexture(scene, 'tree-bark-albedo-atlas.webp')}
        barkTextures.set(scene, textures)
    }
    if (relief && !textures.normal) {
        textures.normal = loadBarkTexture(scene, 'tree-bark-normal-atlas.webp')
        textures.normal.gammaSpace = false
    }
    return textures
}
