import {Matrix, Mesh, Quaternion, SceneLoader, Texture, Vector2, Vector3, type Scene, type TransformNode} from '@babylonjs/core'
import {PBRCustomMaterial} from '@babylonjs/materials'
import {modelAssetUrl} from '@/babylon/modelAssetUrl'
import {EquipManager, type EquipThinInstance} from '@/babylon/item/equipManager'
import {EquipSlotModelsCb} from '@/data/items/item'
import {MonsterTemplates, PALE_SIZE} from '@/babylon/monsters/codebook/monsterTemplates'
import {Lights} from '@/babylon/scene/lights'
import {CAVERN_CHUNK_SIZE, sampleCavernGrid, type CavernChunk} from './cavernChunks'
import {cavernFrostShader} from './cavernFrost'
import {terrainNoiseShader} from './terrainNoiseShader'

type Body = {
    model: 'soldier' | 'watcher'
    pose: 'seated' | 'slumped' | 'back' | 'front' | 'side'
    x: number; z: number; yaw: number; frost: number
}

// Frostmere Ice Passage, from the stairs westwards. Yaw 0 points feet towards +Z.
const bodies: Body[] = [
    {model: 'soldier', pose: 'seated', x: 477, z: 126.75, yaw: 4, frost: .58},
    {model: 'watcher', pose: 'back', x: 475.4, z: 130.12, yaw: 111, frost: .42},
    {model: 'soldier', pose: 'side', x: 472.25, z: 124.55, yaw: 36, frost: .81},
    {model: 'watcher', pose: 'slumped', x: 468.99, z: 129.16, yaw: -15, frost: .72},
    {model: 'soldier', pose: 'front', x: 464.37, z: 129.43, yaw: -52, frost: .63},
]

const weapons = [
    {model: 'PALE_SWORD', x: 477.68, z: 127.02, yaw: 32, height: .033},
    {model: 'PALE_RECURVE', x: 475.54, z: 130.8, yaw: 74, height: .024},
    {model: 'PALE_AXE', x: 471.23, z: 124.48, yaw: -167, height: .045},
    {model: 'PALE_LONGBOW', x: 467.96, z: 129.7, yaw: 22, height: .024},
    {model: 'PALE_SWORD', x: 465.12, z: 129.93, yaw: 112, height: .028},
] as const

const radians = Math.PI / 180
const sink = {seated: .085, slumped: .058, side: .071, front: .064, back: .039}
const atWall = (body: Body) => body.pose === 'seated' || body.pose === 'slumped'
const key = (body: Body) => body.model + '-' + body.pose

function materialFor(scene: Scene, model: Body['model']) {
    const path = '/models/monsters/skeletons/pale-' + model
    const material = new PBRCustomMaterial('frozen-' + model, scene)
    const texture = (suffix: string) => new Texture(modelAssetUrl(path + suffix), scene, {invertY: false})
    material.albedoTexture = texture('.jpg')
    material.bumpTexture = texture('-normal.png')
    material.bumpTexture.gammaSpace = false
    material.metallicTexture = texture('-metallic.png')
    material.metallicTexture.gammaSpace = false
    material.useRoughnessFromMetallicTextureAlpha = false
    material.useRoughnessFromMetallicTextureGreen = true
    material.useMetallnessFromMetallicTextureBlue = true
    material.metallic = model === 'soldier' ? .5 : 1
    material.roughness = 1
    material.usePhysicalLightFalloff = false
    material.environmentIntensity = 1.4
    // The hem and hood are open sheets exposed by the folded poses.
    material.backFaceCulling = false
    material.twoSidedLighting = true
    if (model === 'soldier') material.albedoColor.set(3.6, 3.9, 4.8)
    else material.albedoColor.set(2, 2, 2)
    material.AddAttribute('iceCover')
    material.Vertex_Definitions('attribute vec2 iceCover; varying vec2 vRemains;')
    material.Vertex_MainBegin(`
        float floorGap = position.y;
        float backGap = position.z + .45;
        vRemains = vec2(iceCover.x, mix(floorGap, min(floorGap, backGap), iceCover.y));
    `)
    material.Fragment_Definitions(terrainNoiseShader + '\nvarying vec2 vRemains; float snowCover;')
    material.Fragment_Before_Lights(`
        vec3 p = vPositionW;
        vec2 grain = vec2(p.x + p.z * .57, p.z - p.x * .48);
        float broad = terrainProceduralNoise(grain * .27);
        float trickles = terrainProceduralNoise(vec2((p.x - p.z * .78) * 3.1, p.y * .58));
        ${cavernFrostShader}
        vec2 iceUv = grain + p.y * vec2(.37, .82);
        float chips = terrainProceduralNoise(iceUv * 13.0) * .68 + terrainProceduralNoise(iceUv * 73.0) * .32;
        float contact = 1.0 - smoothstep(.01, .31, vRemains.y + (chips - .5) * .17);
        float up = smoothstep(.05, .94, normalW.y);
        float crust = smoothstep(.46, .71, chips * .55 + frost * .24 + up * .38 + contact * .42);
        snowCover = vRemains.x * clamp(.18 + crust * .82 + contact * .32, 0., 1.);
        surfaceAlbedo = mix(surfaceAlbedo, vec3(.29, .46, .59) * (.54 + chips * .59), snowCover);
        surfaceAlbedo *= 1.0 - contact * .36;
    `)
    material.Fragment_Custom_MetallicRoughness(`
        metallicRoughness = mix(metallicRoughness, vec2(.02, .83), snowCover);
    `)
    return material
}

// Stamp soft contact into the existing rock shading channel once on upload.
// Keep the original chunk untouched so evicting and re-uploading cannot accumulate shade.
export function withPaleContacts(world: number, chunk: CavernChunk, origin: Vector3) {
    const {rock} = chunk
    if (world !== 2) return rock
    let surface: Float32Array | undefined
    for (const body of bodies) {
        const x = body.x - origin.x, z = body.z - origin.z
        if (x < chunk.x - 2 || x > chunk.x + CAVERN_CHUNK_SIZE + 2 ||
            z < chunk.z - 2 || z > chunk.z + CAVERN_CHUNK_SIZE + 2) continue
        surface ??= rock.surface.slice()
        const sin = Math.sin(body.yaw * radians), cos = Math.cos(body.yaw * radians)
        const seated = atWall(body)
        for (let i = 0, j = 0; i < rock.positions.length; i += 3, j += 4) {
            const dx = rock.positions[i] - x, dz = rock.positions[i + 2] - z
            if (Math.abs(dx) > 1.5 || Math.abs(dz) > 1.5) continue
            const across = dx * cos - dz * sin, along = dx * sin + dz * cos
            const u = (across + (body.pose === 'side' ? .16 : 0)) / .62
            const v = (along - (seated ? .13 : .02)) / (seated ? .78 : 1.34)
            let weight = 1 - u * u - v * v
            if (seated) {
                const leg = (Math.abs(across) - .31) / .31
                weight = Math.max(weight, .74 - leg * leg - ((along - .7) / .6) ** 2)
            }
            if (weight <= 0) continue
            surface[j + 3] = Math.max(surface[j + 3], weight * weight)
            surface[j] = Math.max(surface[j], weight * .42)
        }
    }
    return surface ? {...rock, surface} : rock
}

export class PaleRemains {
    private readonly active = new Map<Body, Matrix>()
    private readonly equipment = new Map<typeof weapons[number], EquipThinInstance>()
    private readonly meshes = new Map<string, Mesh>()
    private loading?: Promise<void>

    constructor(private readonly parent: TransformNode) {}

    setActive(world: number, chunk: CavernChunk, origin: Vector3, enabled: boolean) {
        const startX = origin.x + chunk.x - .5, startZ = origin.z + chunk.z - .5
        const inside = ({x, z}: {x: number; z: number}) => x >= startX && x < startX + CAVERN_CHUNK_SIZE
            && z >= startZ && z < startZ + CAVERN_CHUNK_SIZE
        const sample = (x: number, z: number) => sampleCavernGrid(chunk.grid, x - origin.x, z - origin.z)
        let changed = false
        for (const body of bodies) {
            if (!inside(body)) continue
            changed = this.active.delete(body) || changed
            if (!enabled || world !== 2) continue
            const {x, z} = body
            const angle = body.yaw * radians
            const forward = (d: number) => sample(x + Math.sin(angle) * d, z + Math.cos(angle) * d)
            const wall = atWall(body)
            const floor = forward(wall ? .48 : 0)
            if (floor === undefined) continue
            const pitch = wall ? 0 : Math.atan2((forward(-.74) ?? floor) - (forward(.74) ?? floor), 1.48)
            const template = body.model === 'soldier' ? MonsterTemplates.PALE_SOLDIER : MonsterTemplates.PALE_WATCHER
            this.active.set(body, Matrix.Compose(template.scale,
                Quaternion.FromEulerAngles(pitch, angle, 0), new Vector3(x, floor - sink[body.pose], z)))
            changed = true
        }
        if (changed) {
            if (this.meshes.size) this.refresh()
            else if (this.active.size) this.loading ??= this.load().catch(error => {
                this.loading = undefined
                console.warn('Could not load frozen bodies', error)
            })
        }
        for (const weapon of weapons) {
            if (!inside(weapon)) continue
            const previous = this.equipment.get(weapon)
            if (previous) {
                EquipManager.removeThinInstance(previous)
                this.equipment.delete(weapon)
            }
            if (!enabled || world !== 2) continue
            const {x, z, yaw, model, height} = weapon
            const floor = sample(x, z)
            const type = EquipManager.getItemType(EquipSlotModelsCb[model].modelId, 0)
            if (floor === undefined || !type) continue
            const item = {type, position: new Vector3(x, floor + height, z), matVector: Vector2.Zero(),
                frostContact: new Vector2(.95, height),
                scaleMatrix: Matrix.Scaling(PALE_SIZE, PALE_SIZE, PALE_SIZE),
                quaternion: Quaternion.FromEulerAngles(Math.PI / 2, yaw * radians, 0)}
            this.equipment.set(weapon, item)
            EquipManager.addThinInstance(item)
        }
    }

    private async load() {
        const scene = this.parent.getScene()
        const url = modelAssetUrl('/models/monsters/skeletons/pale-remains.glb')
        const result = await SceneLoader.ImportMeshAsync('', '', url, scene)
        if (scene.isDisposed) return
        const materials = {soldier: materialFor(scene, 'soldier'), watcher: materialFor(scene, 'watcher')}
        for (const mesh of result.meshes) {
            if (!(mesh instanceof Mesh) || !mesh.getTotalVertices()) continue
            mesh.setEnabled(false)
            mesh.parent = this.parent
            mesh.isPickable = false
            // glTF COLOR_0 is RGBA with solid alpha. Keep depth writes for folded limbs.
            mesh.hasVertexAlpha = false
            mesh.receiveShadows = true
            mesh.material = mesh.name.startsWith('soldier-') ? materials.soldier : materials.watcher
            Lights.registerSharedLightMesh(mesh)
            this.meshes.set(mesh.name, mesh)
        }
        result.meshes[0].dispose()
        this.refresh()
    }

    private refresh() {
        for (const [name, mesh] of this.meshes) {
            const matrices: number[] = [], cover: number[] = []
            for (const [body, matrix] of this.active) {
                if (key(body) !== name) continue
                matrices.push(...matrix.m)
                cover.push(body.frost, Number(atWall(body)))
            }
            if (cover.length) {
                mesh.thinInstanceSetBuffer('matrix', new Float32Array(matrices), 16)
                mesh.thinInstanceSetBuffer('iceCover', new Float32Array(cover), 2)
            }
            mesh.setEnabled(cover.length > 0)
        }
    }
}
