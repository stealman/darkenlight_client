import { Matrix, Mesh, SceneLoader, Vector2, Vector3, type TransformNode } from '@babylonjs/core'
import { humanRemains } from '@game/world/statics/humanRemains'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'
import { Lights } from '@/babylon/scene/lights'
import { isShadowCasterBoundsInRange } from '@/babylon/scene/lighting/meshLighting'
import { TerrainManager } from '../../terrainManager'
import { addDecorationFrost } from '../../decorationFrost'
import { Prefab, WorldRenderer } from '../../worldRenderer'
import { campYaw } from '../primitiveCampBatches'
import { packCampBoneGround } from '../primitiveCampGround'
import { BaseStaticObject } from './baseStaticObject'
import type { CampObjectFacing } from './campObjects'

export class RemainsBatches {
    readonly prefabs = new Map<number, Prefab>()
    private loading?: Promise<void>

    constructor(private readonly parent: TransformNode) {}

    load() {
        return this.loading ??= this.loadModels().catch(error => {
            this.loading = undefined
            throw error
        })
    }

    getPrefab(type: number) {
        if (!this.loading) void this.load().catch(error => console.error('Cannot load human remains', error))
        return this.prefabs.get(type) ?? null
    }

    private async loadModels() {
        const scene = this.parent.getScene()
        const url = modelAssetUrl('/models/resources/remains.glb', scene)
        const container = await SceneLoader.LoadAssetContainerAsync('', url, scene)
        if (scene.isDisposed || this.parent.isDisposed()) {
            container.dispose()
            return
        }
        const sources = new Map<number, Mesh>()
        for (const [type, {variant}] of humanRemains) {
            const name = 'Remains_' + variant
            const source = container.meshes.find(mesh => mesh.name === name)
            if (!(source instanceof Mesh)) {
                container.dispose()
                throw new Error('Missing mesh ' + name)
            }
            sources.set(type, source)
        }
        container.addAllToScene()
        for (const [type, source] of sources) {
            // Bake the glTF root conversion once, keeping the shared material and vertex colours.
            const mesh = new Mesh(source.name, scene)
            const orientation = mesh.sideOrientation
            Mesh.MergeMeshes([source], true, undefined, mesh)
            mesh.sideOrientation = orientation
            mesh.parent = this.parent
            mesh.isPickable = false
            mesh.receiveShadows = true
            mesh.setEnabled(false)
            addDecorationFrost(mesh.material, true)
            this.prefabs.set(type, new Prefab(mesh))
            Lights.registerSharedLightMesh(mesh)
            Lights.addShadowCaster(mesh, true, true, false, true,
                (position, rangeSquared) => isShadowCasterBoundsInRange(mesh, position, rangeSquared))
        }
        container.rootNodes.forEach(root => root.dispose())
        WorldRenderer.pendingStreamingRender = true
    }

    clear() {
        for (const prefab of this.prefabs.values()) {
            prefab.matrices.length = 0
            prefab.uvData.length = 0
        }
    }

    flush() {
        for (const prefab of this.prefabs.values()) {
            if (!prefab.matrices.length && !prefab.mesh.thinInstanceCount) continue
            prefab.setThinInstanceBuffers()
            prefab.mesh.setEnabled(prefab.matrices.length > 0)
        }
    }
}

export class HumanRemains extends BaseStaticObject {
    declare status: {facing: CampObjectFacing}
    private renderedGround?: number
    private readonly weatherContact = Vector2.Zero()

    constructor(type: number, position: Vector3, facing: CampObjectFacing = '+Z') {
        super(type, position, campYaw(facing), Vector2.Zero(), null)
        this.status = {facing}
    }

    prepare(batches: RemainsBatches) {
        this.prefab ??= batches.getPrefab(this.type)
        return !!this.prefab
    }

    needsCavernGroundRefresh() {
        const {x, z} = this.renderPosition
        const ground = TerrainManager.sampleIndoorSurface(x, z)
        return ground !== undefined && ground !== this.renderedGround
    }

    render() {
        const {x, y, z} = this.renderPosition
        this.renderedGround = TerrainManager.sampleIndoorSurface(x, z)
        const variant = humanRemains.get(this.type)!.variant
        const looseBones = variant === 'Bones' || variant === 'Curled' || variant === 'Scatter'
        const inset = looseBones && !Lights.indoor ? WorldRenderer.boneSnowInset(this.renderPosition) : 0
        if (inset) {
            // The skeleton can extend off the snowy tile onto bare soil or paving.
            const [snow] = packCampBoneGround(this.renderPosition, (tx, tz) => {
                if (tx === Math.round(x) && tz === Math.round(z)) return 'snow'
                const height = WorldRenderer.getSnowSurfaceHeight(tx, tz)
                if (height !== undefined && Math.abs(y - height) < .15) return 'snow'
            })
            this.weatherContact.set(snow, -inset)
        } else this.weatherContact.set(TerrainManager.decorationWeatherAt(x, z), 0)
        this.prefab!.uvData.push(this.weatherContact)
        this.prefab!.matrices.push(Matrix.RotationY(this.rotation).setTranslationFromFloats(x, (this.renderedGround ?? y) - inset, z))
    }

    getContactShadowSize() {
        return {width: .68, depth: .68}
    }
}
