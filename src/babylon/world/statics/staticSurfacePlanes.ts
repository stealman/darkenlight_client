import { Mesh, Scene, Vector2, VertexData } from '@babylonjs/core'
import { Materials } from '@/babylon/materials'
import { Lights } from '@/babylon/scene/lights'
import { Prefab, WorldRenderer } from '../worldRenderer'

// A variant is an atlas cell, never a new mesh or material.
export const StaticSurfaceAtlas = {
    columns: 16,
    rows: 4,
    inscriptions: [new Vector2(0, 2), new Vector2(1, 2), new Vector2(2, 2)],
    banner(index: number) { return new Vector2(Number.isInteger(index) && index >= 0 && index < 16 ? index : 0, 3) },
    fur: new Vector2(1, 1),
    campFur: new Vector2(2, 1),
    cobweb: new Vector2(0, 0),
}
const scenes = new WeakMap<Scene, Prefab>()
const cobwebScenes = new WeakMap<Scene, Prefab>()

function createFlexiblePlane(scene: Scene, cobweb: boolean) {
    const mesh = new Mesh('staticSurfacePlanes', scene)
    const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = []
    const horizontalDivisions = cobweb ? 4 : 6
    const verticalDivisions = cobweb ? 4 : 8
    for (const normal of [1, -1]) {
        const base = positions.length / 3
        for (let y = 0; y <= verticalDivisions; y++) for (let x = 0; x <= horizontalDivisions; x++) {
            const u = x / horizontalDivisions, v = y / verticalDivisions
            positions.push(u - 0.5, v - 0.5, 0)
            normals.push(0, 0, normal)
            uvs.push(u, v)
        }
        for (let y = 0; y < verticalDivisions; y++) for (let x = 0; x < horizontalDivisions; x++) {
            const a = base + y * (horizontalDivisions + 1) + x
            const b = a + 1, c = a + horizontalDivisions + 1, d = c + 1
            if (normal < 0) indices.push(a, b, c, b, d, c)
            else indices.push(a, c, b, b, c, d)
        }
    }
    const data = new VertexData()
    data.positions = positions
    data.normals = normals
    data.uvs = uvs
    data.indices = indices
    data.applyToMesh(mesh)
    return mesh
}

export const StaticSurfacePlanes = {
    all: new Set<Prefab>(),
    createPrefab(scene: Scene, cobweb: boolean) {
        const mesh = createFlexiblePlane(scene, cobweb)
        mesh.parent = WorldRenderer.worldParentNode!
        mesh.material = Materials.staticSurfaceMaterial
        mesh.isPickable = false
        mesh.alwaysSelectAsActiveMesh = true
        mesh.receiveShadows = !cobweb
        mesh.setEnabled(false)
        const prefab = new Prefab(mesh)
        this.all.add(prefab)
        scene.onDisposeObservable.addOnce(() => this.all.delete(prefab))
        if (!cobweb) Lights.addShadowCaster(mesh, true)
        return prefab
    },
    getPrefab(cobweb = false): Prefab {
        const parent = WorldRenderer.worldParentNode!
        const scene = parent.getScene()
        const cache = cobweb ? cobwebScenes : scenes
        const existing = cache.get(scene)
        if (existing) return existing
        const prefab = this.createPrefab(scene, cobweb)
        cache.set(scene, prefab)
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
