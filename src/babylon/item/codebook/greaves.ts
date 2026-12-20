import type { Scene } from '@babylonjs/core'
import { EquipSlotModelsCb } from '@/data/items/item'
import { createWardrobeSurface } from '@/babylon/character/characterMaterial'

// Keep the procedural pattern stable when switching between garment types.
export const greavesWeatheringSeed = EquipSlotModelsCb.LEGS_PLATE.modelId

export const greavesStyles = new Map([
    [EquipSlotModelsCb.LEGS_PLATE.modelId, 'plate'],
    [EquipSlotModelsCb.CHAIN_GREAVES.modelId, 'mail'],
    [EquipSlotModelsCb.LEATHER_GREAVES.modelId, 'leather'],
])

export function createGreavesMaterial(scene: Scene, style: string) {
    const material = createWardrobeSurface(scene, style)
    material.AddAttribute('uvc')
    material.Vertex_Definitions('attribute vec2 uvc;')
    // Geometry starts in the correct wardrobe quadrant. Each step is one 256 px tile.
    material.Vertex_Before_PositionUpdated(`
        #ifdef UV1
            uvUpdated += uvc * 0.125;
        #endif
    `)
    return material
}
