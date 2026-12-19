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

export const TREE_BARK_SAMPLE = `
        vec3 treeBarkSample(sampler2D atlas, vec2 uv, float row) {
            // Each 1024px row has 64px of wrapped padding on both edges along the trunk.
            const float scale = 896.0 / 2048.0;
            vec2 coord = vec2(uv.x, row + (fract(uv.y) - .5) * scale);
            #ifdef WEBGL2
                vec2 continuous = vec2(uv.x, uv.y * scale);
                return textureGrad(atlas, coord, dFdx(continuous), dFdy(continuous)).rgb;
            #else
                return texture2D(atlas, coord).rgb;
            #endif
        }
`
