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

// Frostmere Ice Passage. Yaw 0 points feet towards +Z.
const bodies: Body[] = [
    // Entrance and upper alcove
    {model: 'soldier', pose: 'side', x: 472.25, z: 124.55, yaw: 36, frost: .81},
    {model: 'soldier', pose: 'front', x: 460.93, z: 125.07, yaw: 59, frost: .63},
    {model: 'soldier', pose: 'seated', x: 477.28, z: 126.51, yaw: 13, frost: .58},
    {model: 'watcher', pose: 'slumped', x: 468.99, z: 129.16, yaw: -15, frost: .72},
    {model: 'watcher', pose: 'back', x: 475.4, z: 130.12, yaw: 111, frost: .42},
    // First lake and the two side passages
    {model: 'soldier', pose: 'back', x: 461.95, z: 138.45, yaw: 126, frost: .76},
    {model: 'watcher', pose: 'seated', x: 452.51, z: 152.97, yaw: 97, frost: .61},
    {model: 'watcher', pose: 'front', x: 473.6, z: 160.22, yaw: -29, frost: .38},
    {model: 'soldier', pose: 'slumped', x: 469.74, z: 160.81, yaw: -16, frost: .74},
    {model: 'watcher', pose: 'back', x: 434.07, z: 166.21, yaw: -123, frost: .84},
    {model: 'soldier', pose: 'front', x: 477.29, z: 175.13, yaw: 95, frost: .47},
    {model: 'watcher', pose: 'slumped', x: 478.95, z: 184.73, yaw: 1, frost: .71},
    // Central loop and the fork to the two pools
    {model: 'soldier', pose: 'side', x: 484.04, z: 202.08, yaw: 102, frost: .65},
    {model: 'watcher', pose: 'seated', x: 500.32, z: 211.89, yaw: -102, frost: .52},
    {model: 'soldier', pose: 'front', x: 469.8, z: 213.65, yaw: -88, frost: .81},
    {model: 'soldier', pose: 'slumped', x: 496.63, z: 224.05, yaw: -34, frost: .42},
    {model: 'watcher', pose: 'back', x: 479.68, z: 225.52, yaw: 6, frost: .56},
    {model: 'soldier', pose: 'side', x: 480.86, z: 229.98, yaw: -147, frost: .68},
    {model: 'soldier', pose: 'front', x: 456.35, z: 241.59, yaw: -63, frost: .72},
    {model: 'watcher', pose: 'side', x: 464.92, z: 251.44, yaw: -62, frost: .73},
    {model: 'soldier', pose: 'back', x: 503.02, z: 254.4, yaw: 71, frost: .65},
    // Lower lakes and the west branch
    {model: 'soldier', pose: 'side', x: 467.85, z: 281.56, yaw: 7, frost: .49},
    {model: 'watcher', pose: 'slumped', x: 479.43, z: 293.66, yaw: -99, frost: .87},
    {model: 'soldier', pose: 'front', x: 458.01, z: 304.04, yaw: -92, frost: .69},
    {model: 'soldier', pose: 'back', x: 472.34, z: 307.54, yaw: -142, frost: .72},
    {model: 'watcher', pose: 'side', x: 437.27, z: 308.8, yaw: 38, frost: .57},
    {model: 'watcher', pose: 'side', x: 475, z: 323.83, yaw: 14, frost: .67},
    // Last bend and the southern chamber
    {model: 'soldier', pose: 'front', x: 473.39, z: 334.94, yaw: -93, frost: .51},
    {model: 'watcher', pose: 'front', x: 457.36, z: 348.73, yaw: 89, frost: .83},
    {model: 'soldier', pose: 'slumped', x: 468.58, z: 354.03, yaw: -115, frost: .88},
    {model: 'soldier', pose: 'back', x: 460.19, z: 356.44, yaw: -117, frost: .58},
]

type Weapon = {
    model: keyof typeof EquipSlotModelsCb
    x: number; z: number; yaw: number; height: number
    /** Degrees above horizontal towards the tip. Negative angles expose the grip. */
    tilt?: number
}

// Stream weapons independently of bodies. Editor placements stay in EquipmentDecorationsManager.
const weapons: Weapon[] = [
    // Entrance and upper alcove
    {model: 'PALE_AXE', x: 471.23, z: 124.48, yaw: -167, height: .045},
    {model: 'PALE_SWORD', x: 460.05, z: 125.48, yaw: 57, height: .033},
    {model: 'PALE_SWORD', x: 478.18, z: 126.74, yaw: 21, height: .033},
    {model: 'PALE_LONGBOW', x: 468.06, z: 129.97, yaw: 90, height: .031},
    {model: 'PALE_RECURVE', x: 475.54, z: 130.8, yaw: 74, height: .024},
    // First lake and the two side passages
    {model: 'PALE_LONGBOW', x: 453.23, z: 153.81, yaw: -86, height: .026},
    {model: 'PALE_RECURVE', x: 474.45, z: 160.35, yaw: -22, height: .025},
    {model: 'PALE_GREATSWORD', x: 468.43, z: 161.25, yaw: -165, height: .039},
    {model: 'PALE_LONGBOW', x: 433.67, z: 167.54, yaw: -163, height: .026},
    {model: 'PALE_AXE', x: 477.53, z: 176.78, yaw: -177, height: .051},
    // Central loop and the fork to the two pools
    {model: 'PALE_SPEAR', x: 483.53, z: 200.93, yaw: 83, height: .041},
    {model: 'PALE_LONGBOW', x: 499.88, z: 210.37, yaw: -50, height: .026},
    {model: 'PALE_SWORD', x: 469.83, z: 212.8, yaw: 90, height: .033},
    {model: 'PALE_AXE', x: 495.23, z: 224.18, yaw: -151, height: .05},
    {model: 'PALE_RECURVE', x: 480.88, z: 225.46, yaw: 170, height: .025},
    {model: 'PALE_GREATSWORD', x: 479.88, z: 229.56, yaw: 30, height: .039},
    {model: 'PALE_SPEAR', x: 503.09, z: 255.3, yaw: -108, height: .041},
    // Lower lakes and the west branch
    {model: 'PALE_LONGBOW', x: 478.75, z: 294.48, yaw: 77, height: .026},
    {model: 'PALE_AXE', x: 457.57, z: 303.11, yaw: 103, height: .043},
    {model: 'PALE_GREATSWORD', x: 471, z: 307.45, yaw: 24, height: .039},
    {model: 'PALE_RECURVE', x: 437.65, z: 308.1, yaw: 66, height: .025},
    {model: 'PALE_LONGBOW', x: 476.17, z: 323.61, yaw: 96, height: .026},
    // Last bend and the southern chamber
    {model: 'PALE_SWORD', x: 472.71, z: 333.99, yaw: 82, height: .033},
    {model: 'PALE_RECURVE', x: 457.41, z: 349.57, yaw: -89, height: .025},
    {model: 'PALE_SPEAR', x: 467.98, z: 352.71, yaw: 77, height: .044},
    {model: 'PALE_AXE', x: 460.66, z: 355.64, yaw: -131, height: .05},

    // Isolated weapons along the banks, in alcoves and among the bones.
    {model: 'PALE_SWORD', x: 463.48, z: 121.11, yaw: -92, height: .048, tilt: -11},
    {model: 'PALE_SPEAR', x: 464.55, z: 145.44, yaw: 89, height: -.025, tilt: 5},
    {model: 'PALE_AXE', x: 477.05, z: 153.41, yaw: 37, height: .046},
    {model: 'PALE_GREATSWORD', x: 425.48, z: 163.26, yaw: -96, height: -.089, tilt: 9},
    {model: 'PALE_SWORD', x: 450.98, z: 176.95, yaw: -52, height: .032},
    {model: 'PALE_SPEAR', x: 488.82, z: 199.66, yaw: 2, height: .019, tilt: -8},
    {model: 'PALE_AXE', x: 475.73, z: 217.9, yaw: 69, height: -.098, tilt: 14},
    {model: 'PALE_SWORD', x: 490.26, z: 240.58, yaw: 86, height: .031},
    {model: 'PALE_GREATSWORD', x: 448.66, z: 243.43, yaw: -65, height: .026, tilt: -7},
    {model: 'PALE_AXE', x: 477.89, z: 286.06, yaw: 136, height: -.036, tilt: 10},
    {model: 'PALE_SPEAR', x: 461.02, z: 293.42, yaw: -169, height: .038},
    {model: 'PALE_SWORD', x: 435.01, z: 301.14, yaw: 49, height: -.055, tilt: 8},
    {model: 'PALE_GREATSWORD', x: 476.53, z: 311.12, yaw: 7, height: .043},
    {model: 'PALE_SPEAR', x: 464.44, z: 343.45, yaw: -84, height: -.137, tilt: 10},
]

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
    private readonly equipment = new Map<Weapon, EquipThinInstance>()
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
            const {x, z, yaw, model, height, tilt = 0} = weapon
            const floor = sample(x, z)
            const type = EquipManager.getItemType(EquipSlotModelsCb[model].modelId, 0)
            if (floor === undefined || !type) continue
            const item = {type, position: new Vector3(x, floor + height, z), matVector: Vector2.Zero(),
                frostContact: new Vector2(.95, height),
                scaleMatrix: Matrix.Scaling(PALE_SIZE, PALE_SIZE, PALE_SIZE),
                quaternion: Quaternion.FromEulerAngles((90 - tilt) * radians, yaw * radians, 0)}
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
