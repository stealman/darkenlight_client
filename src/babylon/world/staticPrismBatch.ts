import {staticContainers, type ContainerModel} from '@game/world/statics/staticContainers'
import {chestGeometry} from './statics/chestGeometry'
import { Mesh, VertexData } from '@babylonjs/core'
import type { Matrix, Scene, TransformNode, Vector2 } from '@babylonjs/core'
import { barrelGeometry } from './statics/campProps'
import { GreyveinThornBatch } from './trees/greyveinThorn'
import { FrostmereCampWood, Materials, MaterialEnum1 } from '@/babylon/materials'
import { configureStumpSurface, STUMP_COUNT, stumpGeometry } from './statics/stumpPrefabs'
import { treeBarkTextures } from './trees/treeBark'
import { Settings } from '@/settings/settings'
import { Prefab, WorldRenderer } from './worldRenderer'
import { WOOD_POST_TOP_MOISTURE } from './statics/palisadeWoodJoin'
import { configureStaticBlockDamage } from './statics/staticBlockDamage'
import { StaticTerrainContact } from './statics/staticTerrainContact'

function createPrismGeometry(sides: 8 | 12) {
    const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = []
    const step = 2 * Math.PI / sides
    // The axis-aligned faces sit at ±0.5, matching the dimensions of a wrapped block.
    const radius = 0.5 / Math.cos(step / 2)
    const ring = Array.from({length: sides}, (_, i) => ({
        x: radius * Math.cos((i + 0.5) * step),
        z: radius * Math.sin((i + 0.5) * step),
    }))
    for (let i = 0; i < sides; i++) {
        const a = ring[i], b = ring[(i + 1) % sides]
        const start = positions.length / 3
        const nx = Math.cos((i + 1) * step), nz = Math.sin((i + 1) * step)
        positions.push(a.x, -0.5, a.z, a.x, 0.5, a.z, b.x, 0.5, b.z, b.x, -0.5, b.z)
        normals.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz)
        uvs.push(i / sides, 0, i / sides, 1, (i + 1) / sides, 1, (i + 1) / sides, 0)
        indices.push(start, start + 2, start + 1, start, start + 3, start + 2)
    }
    for (const sign of [-1, 1]) {
        const start = positions.length / 3
        for (const {x, z} of ring) {
            positions.push(x, sign * 0.5, z)
            normals.push(0, sign, 0)
            uvs.push(x + 0.5, sign * z + 0.5)
        }
        for (let i = 1; i < sides - 1; i++) {
            if (sign > 0) indices.push(start, start + i, start + i + 1)
            else indices.push(start, start + i + 1, start + i)
        }
    }
    const data = new VertexData()
    Object.assign(data, {positions, normals, uvs, indices})
    return data
}

const octagonalGeometry = createPrismGeometry(8)
const dodecagonalGeometry = createPrismGeometry(12)

function getPrismGeometry() {
    if (Settings.isDetalLevelLow()) return undefined
    return Settings.isDetalLevelHigh() ? dodecagonalGeometry : octagonalGeometry
}

// One triangular iron shaft and a flared point. Its foot is inside the stone sill.
function createFenceSpearGeometry() {
    const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = []
    const section = [[0, -0.5], [0.48, 0.32], [-0.48, 0.32]]
    for (const [i, [x, z]] of section.entries()) {
        const [u, v] = section[(i + 1) % section.length]
        const start = positions.length / 3
        positions.push(x * 0.55, -0.5, z * 0.55, u * 0.55, -0.5, v * 0.55,
            u * 0.55, 0.414, v * 0.55, x * 0.55, 0.414, z * 0.55,
            0, 0.5, 0, x, 0.405, z, u, 0.405, v)
        indices.push(start, start + 1, start + 2, start, start + 2, start + 3, start + 4, start + 5, start + 6)
        uvs.push(0, 0, 1, 0, 1, 0.9, 0, 0.9, 0.5, 1, 0, 0.9, 1, 0.9)
    }
    VertexData.ComputeNormals(positions, indices, normals)
    const data = new VertexData()
    Object.assign(data, {positions, normals, uvs, indices})
    return data
}

type ShapeMaterial = {material: ReturnType<typeof Materials.createBlockMat1>, contact: StaticTerrainContact}
const stumpMaterials = new WeakMap<Scene, ShapeMaterial>()
const containerMaterials = new WeakMap<Scene, ShapeMaterial>()
const lowStumpMaterials = new WeakMap<Scene, ReturnType<typeof Materials.createBlockMat1>>()

function createShapeBatch(name: string, getGeometry: () => VertexData | undefined, style?: 'prism' | 'stump' | 'container') {
    return {
        prefab: null as Prefab | null,
        contact: null as StaticTerrainContact | null,
        geometry: undefined as VertexData | undefined,
        variant: null as ShapeMaterial | null,

        initialize(scene: Scene, parent: TransformNode, useContact: boolean) {
            const mesh = new Mesh(name, scene)
            mesh.parent = parent
            mesh.position.y = -0.5
            mesh.receiveShadows = true
            mesh.alwaysSelectAsActiveMesh = true
            mesh.setEnabled(false)
            this.prefab = new Prefab(mesh)
            this.geometry = undefined
            this.refreshGeometry()
            this.variant = null
            this.setTerrainContactEnabled(useContact)
        },

        refreshGeometry() {
            const geometry = getGeometry()
            if (geometry === this.geometry) return
            this.geometry = geometry
            geometry?.applyToMesh(this.prefab!.mesh)
        },

        setTerrainContactEnabled(enabled: boolean) {
            const mesh = this.prefab!.mesh
            const scene = mesh.getScene()
            if (!enabled && style === 'stump') {
                let material = lowStumpMaterials.get(scene)
                if (!material) {
                    material = Materials.createBlockMat1(scene)
                    material.maxSimultaneousLights = Materials.blockMat1!.maxSimultaneousLights
                    configureStumpSurface(material, treeBarkTextures(scene).color)
                    lowStumpMaterials.set(scene, material)
                }
                mesh.material = material
                this.contact = null
                return
            }
            if (enabled && !this.variant) {
                const cache = style === 'stump' ? stumpMaterials : style === 'container' ? containerMaterials : undefined
                const shared = cache?.get(scene)
                const material = shared?.material ?? Materials.createBlockMat1(scene, style === 'prism')
                material.maxSimultaneousLights = Materials.blockMat1!.maxSimultaneousLights
                if (style === 'stump' && !shared) configureStumpSurface(material, treeBarkTextures(scene).color)
                const contact = new StaticTerrainContact(shared?.contact ?? material)
                if (style === 'prism') {
                    configureStaticBlockDamage(material, false)
                }
                this.variant = {material, contact}
                if (!shared) cache?.set(scene, this.variant)
            }
            mesh.material = enabled ? this.variant!.material : Materials.blockMat1!
            this.contact = enabled ? this.variant!.contact : null
        },

        add(matrix: Matrix, uv: Vector2) {
            this.prefab!.matrices.push(matrix)
            this.prefab!.uvData.push(uv)
        },

        clear() {
            this.prefab?.clearMatrices()
            this.contact?.clear()
        },

        flush() {
            const prefab = this.prefab!
            prefab.setThinInstanceBuffers()
            this.contact?.upload(prefab.mesh, prefab.matrices.length)
            prefab.mesh.setEnabled(prefab.matrices.length > 0)
        },
    }
}

const prismBatch = createShapeBatch('staticPrisms', getPrismGeometry, 'prism')

export const StaticPrisms = {
    get geometry() { return prismBatch.geometry },
    get prefab() { return this.geometry ? prismBatch.prefab : null },
    get contact() { return this.geometry ? prismBatch.contact : null },

    refreshGeometry() {
        prismBatch.refreshGeometry()
    },

    add(matrix: Matrix, uv: Vector2) {
        const prefab = this.prefab ?? WorldRenderer.block1!
        prefab.matrices.push(matrix)
        prefab.uvData.push(uv)
    },

    addWeatheredWood(matrix: Matrix, uv: Vector2) {
        WorldRenderer.addTerrainContactBlock(matrix, uv, false, undefined, undefined, undefined, this)
        if (Settings.isDetalLevelHigh() && this.contact) {
            this.contact.addWoodWeathering(this.prefab!.matrices.length - 1, 'patina', false, WOOD_POST_TOP_MOISTURE)
        }
    },
}

export const StumpBatches = Array.from({length: STUMP_COUNT}, (_, slot) => {
    let data: VertexData | undefined
    return createShapeBatch('stump.' + slot, () => {
        const {cut, dark} = FrostmereCampWood
        return data ??= stumpGeometry(slot, cut.x - dark.x, cut.y - dark.y)
    }, 'stump')
})

function containerPart(model: ContainerModel, lid: boolean) {
    let data: VertexData | undefined
    return createShapeBatch(model.style + (lid ? '.lid' : '.body'), () => {
        const wood = lid ? MaterialEnum1.WOOD_2.uv : MaterialEnum1.WOOD_1.uv
        const iron = MaterialEnum1.STEEL_1.uv
        return data ??= model.style === 'barrel'
            ? barrelGeometry(lid ? 'lid' : 'barrel', iron.x - wood.x, iron.y - wood.y)
            : chestGeometry(model, lid, wood, FrostmereCampWood.pale, iron)
    }, 'container')
}

export const containerBatches = new Map(Array.from(staticContainers, ([id, model]) =>
    [id, {body: containerPart(model, false), lid: containerPart(model, true)}] as const))

const spearGeometry = createFenceSpearGeometry()
export const FenceSpears = createShapeBatch('fenceSpears', () => spearGeometry)

export const staticShapeCasters = [
    {batch: prismBatch, castsSunShadow: true},
    ...StumpBatches.map(batch => ({batch, castsSunShadow: true})),
    ...Array.from(containerBatches.values()).flatMap(({body, lid}) =>
        [{batch: body, castsSunShadow: true}, {batch: lid, castsSunShadow: true}]),
    {batch: FenceSpears, castsSunShadow: true},
]

// The thorn submits its own simplified geometry for both sun and local lights.
export const staticShapeBatches = [...staticShapeCasters, {batch: GreyveinThornBatch}]
