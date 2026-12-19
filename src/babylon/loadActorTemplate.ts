import { loadAssetContainerAsync, type Scene } from '@babylonjs/core'
import { GLTFLoaderAnimationStartMode } from '@babylonjs/loaders/glTF'

// Only instances play clips. Babylon otherwise animates the source rig every
// frame, even when the container supplies just a distant LOD's geometry.
export function loadActorTemplate(url: string, scene: Scene) {
    return loadAssetContainerAsync(url, scene, {
        pluginOptions: { gltf: { animationStartMode: GLTFLoaderAnimationStartMode.NONE } },
    })
}
