import { Mesh, MeshBuilder, Scene, Vector2 } from '@babylonjs/core'
import { Materials } from '@/babylon/materials'
import { Lights } from '@/babylon/scene/lights'
import { Prefab, WorldRenderer } from '../worldRenderer'

// A variant is an atlas cell, never a new mesh or material.
export const StaticSurfaceAtlas = {
    columns: 16,
    rows: 4,
    inscriptions: [new Vector2(0, 2), new Vector2(1, 2), new Vector2(2, 2)],
    banner(index: number) { return new Vector2(Number.isInteger(index) && index >= 0 && index < 16 ? index : 0, 3) },
}
const scenes = new WeakMap<Scene, Prefab>()
export const StaticSurfacePlanes = {
    all: new Set<Prefab>(),
    getPrefab(): Prefab {
        const parent = WorldRenderer.worldParentNode!
        const scene = parent.getScene()
        const existing = scenes.get(scene)
        if (existing) return existing
        const mesh = MeshBuilder.CreatePlane('staticSurfacePlanes', {
            size: 1, sideOrientation: Mesh.DOUBLESIDE,
        }, scene)
        mesh.parent = parent
        mesh.material = Materials.staticSurfaceMaterial
        mesh.isPickable = false
        mesh.alwaysSelectAsActiveMesh = true
        mesh.receiveShadows = true
        mesh.setEnabled(false)
        const prefab = new Prefab(mesh)
        scenes.set(scene, prefab)
        this.all.add(prefab)
        scene.onDisposeObservable.addOnce(() => this.all.delete(prefab))
        Lights.addShadowCaster(mesh, true)
        return prefab
    },
    clear() { this.all.forEach(prefab => prefab.clearMatrices()) },
    flush() {
        this.all.forEach(prefab => {
            prefab.setThinInstanceBuffers()
            prefab.mesh.setEnabled(prefab.matrices.length > 0)
            Lights.registerSharedLightMesh(prefab.mesh)
        })
    },
}
