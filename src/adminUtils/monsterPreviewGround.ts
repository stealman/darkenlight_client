import { TransformNode } from '@babylonjs/core'
import type { Mesh, Scene } from '@babylonjs/core'
import { TerrainEnum1 } from '@/babylon/materials'
import { createGrassRenderer, type GrassTuft } from '@/babylon/world/grassRenderer'
import { MapBlock } from '@/data/worldDataManager'
import { createGrassAtlas } from './terrainAtlasPreview'
import { createTerrainFoliageRenderer } from './terrainFoliageRenderer'
import { createTerrainPreviewGeometry } from './terrainPreviewGeometry'
import { addImpactLighting } from '@/babylon/scene/lighting/impactLighting'

export function createMonsterPreviewGround(scene: Scene, ground: Mesh) {
    const radius = 12
    const size = radius * 2 + 1
    const type = TerrainEnum1.TERRAIN_GRASS.index
    const tile = new MapBlock(0, type)
    tile.computeData()
    const map = Array.from({length: size}, () => new Array<MapBlock>(size).fill(tile))
    const stage = new TransformNode('monsterPreviewGround', scene)
    stage.position.set(-radius, 0, -radius)

    const surface = createGrassAtlas(ground, 'monsterPreviewGrassSurface', type)
    addImpactLighting(surface.material)
    surface.mesh.parent = stage
    surface.render(createTerrainPreviewGeometry([type]).render(map, undefined, undefined, 0, 0, false))

    const tufts: GrassTuft[] = []
    const foliage = createTerrainFoliageRenderer(scene, stage, false, 1, false)
    foliage.render(map, {placeGrass: tuft => tufts.push(tuft)})
    const grass = createGrassRenderer(scene, stage, 0, 0, true)
    grass.setTufts(tufts)
    // Keep the entire patch populated when the camera orbits the monster.
    grass.render(radius, radius, 'high', 1)
    stage.onDisposeObservable.addOnce(() => grass.dispose())
    return stage
}
