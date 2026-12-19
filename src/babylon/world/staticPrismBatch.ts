import { Mesh, VertexData } from '@babylonjs/core'
import type { Matrix, Scene, TransformNode, Vector2 } from '@babylonjs/core'
import { barrelGeometry } from './statics/campProps'
import { Materials, MaterialEnum1 } from '@/babylon/materials'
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

function createPyramidGeometry() {
    const base = [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]]
    const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = []
    for (const [i, corner] of base.entries()) {
        positions.push(0, 0.5, 0, ...corner, ...base[(i + 1) % base.length])
        indices.push(i * 3, i * 3 + 1, i * 3 + 2)
        uvs.push(0.5, 1, 0, 0, 1, 0)
    }
    for (const [x, y, z] of [...base].reverse()) {
        positions.push(x, y, z)
        uvs.push(x + 0.5, 0.5 - z)
    }
    indices.push(12, 13, 14, 12, 14, 15)
    VertexData.ComputeNormals(positions, indices, normals)
    const data = new VertexData()
    Object.assign(data, {positions, normals, uvs, indices})
    return data
}

function createShapeBatch(name: string, getGeometry: () => VertexData | undefined, prism = false) {
    return {
        prefab: null as Prefab | null,
        contact: null as StaticTerrainContact | null,
        geometry: undefined as VertexData | undefined,
        variant: null as {material: ReturnType<typeof Materials.createBlockMat1>, contact: StaticTerrainContact} | null,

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
            if (enabled && !this.variant) {
                const material = Materials.createBlockMat1(mesh.getScene(), prism)
                material.maxSimultaneousLights = Materials.blockMat1!.maxSimultaneousLights
                const contact = new StaticTerrainContact(material)
                if (prism) configureStaticBlockDamage(material, false)
                this.variant = {material, contact}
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

const prismBatch = createShapeBatch('staticPrisms', getPrismGeometry, true)
const lowDetailDodecagonalBatch = createShapeBatch('lowDetailDodecagonalPrisms',
    () => Settings.isDetalLevelLow() ? dodecagonalGeometry : undefined, true)

export const StaticPrisms = {
    get geometry() { return prismBatch.geometry },
    get prefab() { return this.geometry ? prismBatch.prefab : null },
    get contact() { return this.geometry ? prismBatch.contact : null },

    refreshGeometry() {
        prismBatch.refreshGeometry()
        lowDetailDodecagonalBatch.refreshGeometry()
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

export const LowDetailDodecagonalPrisms = {
    get geometry() { return lowDetailDodecagonalBatch.geometry },
    get prefab() { return this.geometry ? lowDetailDodecagonalBatch.prefab : null },
    get contact() { return this.geometry ? lowDetailDodecagonalBatch.contact : null },
}

function createBarrelBatch(part: 'barrel' | 'lid') {
    let data: VertexData | undefined
    return createShapeBatch('campBarrel.' + part, () => {
        const wood = part === 'lid' ? MaterialEnum1.WOOD_2.uv : MaterialEnum1.WOOD_1.uv
        const iron = MaterialEnum1.STEEL_1.uv
        return data ??= barrelGeometry(part, iron.x - wood.x, iron.y - wood.y)
    })
}

export const BarrelBodies = createBarrelBatch('barrel')
export const BarrelLids = createBarrelBatch('lid')

const pyramidGeometry = createPyramidGeometry()
export const PyramidalBlocks = createShapeBatch('staticPyramids', () => pyramidGeometry)

export const staticShapeBatches = [
    {batch: prismBatch, castsSunShadow: true},
    {batch: lowDetailDodecagonalBatch, castsSunShadow: true},
    {batch: BarrelBodies, castsSunShadow: true},
    {batch: BarrelLids, castsSunShadow: true},
    {batch: PyramidalBlocks, castsSunShadow: true},
]
