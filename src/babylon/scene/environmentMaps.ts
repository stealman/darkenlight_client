import {CubeTexture} from '@babylonjs/core'
import type {BaseTexture, Scene} from '@babylonjs/core'
import {environmentMaps, type EnvironmentMapId} from '@game/world/environmentMaps'

const mapUrls = new Map(environmentMaps.map(({id, url}) => [id, url]))
const environments = new WeakMap<Scene, {requested?: EnvironmentMapId; textures: Map<EnvironmentMapId, CubeTexture>}>()

function environmentFor(scene: Scene) {
    let environment = environments.get(scene)
    if (!environment) {
        environment = {textures: new Map()}
        environments.set(scene, environment)
    }
    return environment
}

export function getEnvironmentTexture(scene: Scene, id: EnvironmentMapId) {
    const environment = environmentFor(scene)
    const cached = environment.textures.get(id)
    if (cached) return cached
    const texture = CubeTexture.CreateFromPrefilteredData(mapUrls.get(id)!, scene)
    if (id === 'dark-cavern') texture.level = 0.65
    environment.textures.set(id, texture)
    texture.onLoadObservable.addOnce(() => {
        if (environment.requested === id && !scene.isDisposed) scene.environmentTexture = texture
    })
    return texture
}

export function setSceneEnvironmentMap(scene: Scene, id: EnvironmentMapId) {
    const environment = environmentFor(scene)
    if (environment.requested === id) return
    environment.requested = id
    const texture = getEnvironmentTexture(scene, id)
    // Keep the outgoing reflection usable until the requested map has finished uploading.
    if (texture.isReady() || !scene.environmentTexture) scene.environmentTexture = texture
}

export function restoreSceneEnvironmentTexture(scene: Scene, texture: BaseTexture | null) {
    environmentFor(scene).requested = undefined
    scene.environmentTexture = texture
}
