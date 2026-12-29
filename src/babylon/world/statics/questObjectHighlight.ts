import {Color3, DynamicTexture, MeshBuilder, StandardMaterial, type Mesh, type Scene} from '@babylonjs/core'
import {Renderer} from '@/babylon/scene/renderer'
import {TerrainManager} from '@/babylon/world/terrainManager'

let marker: Mesh | undefined

function createMarker(scene: Scene) {
    const texture = new DynamicTexture('quest-object-highlight', 64, scene, false)
    texture.hasAlpha = true
    const context = texture.getContext()
    const glow = context.createRadialGradient(32, 32, 0, 32, 32, 31)
    glow.addColorStop(0, 'rgba(255, 197, 83, .4)')
    glow.addColorStop(.63, 'rgba(255, 197, 83, .3)')
    glow.addColorStop(.76, 'rgba(255, 217, 134, .85)')
    glow.addColorStop(1, 'rgba(255, 197, 83, 0)')
    context.fillStyle = glow
    context.fillRect(0, 0, 64, 64)
    texture.update()

    const material = new StandardMaterial('quest-object-highlight', scene)
    material.disableLighting = true
    material.diffuseColor = Color3.Black()
    material.specularColor = Color3.Black()
    material.emissiveTexture = texture
    material.opacityTexture = texture
    material.disableDepthWrite = true
    const mesh = MeshBuilder.CreateGround('quest-object-highlight', {width: 2, height: 2}, scene)
    mesh.material = material
    mesh.isPickable = false
    mesh.alwaysSelectAsActiveMesh = true
    return mesh
}

export function showQuestObjectHighlight(x?: number, z?: number, scale = 1) {
    const terrain = TerrainManager.currentCavern
    const y = x !== undefined && z !== undefined ? terrain?.sampleWalkSurface(x, z)
        ?? terrain?.sampleSurface(x, z) : undefined
    if (x === undefined || z === undefined || y === undefined) {
        if (marker && !marker.isDisposed()) marker.setEnabled(false)
        return
    }
    if (!marker || marker.isDisposed()) marker = createMarker(Renderer.scene)
    marker.position.set(x, y + .04, z)
    marker.scaling.set(scale, 1, scale)
    marker.setEnabled(true)
}
