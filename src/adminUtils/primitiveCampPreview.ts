import {
    ArcRotateCamera, Color3, Color4, DirectionalLight, DynamicTexture, HemisphericLight, Mesh,
    ParticleSystem, PointLight, Scene, Texture,
    ShadowGenerator, TransformNode, Vector3, VertexData,
} from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { FROSTMERE_CAMP, FROSTMERE_HEARTH, frostmereCampDwellings, frostmereCampPlacements } from '@game/world/statics/frostmereCamp'
import { hasPrimitiveCampRoof, normalizePrimitiveCamp, PrimitiveCamp, primitiveCampInfo } from '@game/world/statics/primitiveCamp'
import { HIGH_DETAIL_WOOD_SIDES, PrimitiveCampBatches, buildingLanternPosition, campYaw, workshopLanternPosition } from '@/babylon/world/statics/primitiveCampBatches'
import { isCampBoneSoil, isPrimitiveCampBone, packCampBoneGround, packCampGroundContact } from '@/babylon/world/statics/primitiveCampGround'
import { StaticFireParticleManager } from '@/babylon/world/statics/staticFireParticleManager'
import { TreeRenderer } from '@/babylon/world/trees/treeRenderer'
import { TreeVariants } from '@/babylon/world/trees/treeGenerator'
import { requiresTreePrefab, TREE_SPECIES_BY_TYPE } from '@/babylon/world/trees/treeSpecies'
import { worldTreePrefab } from '@/babylon/world/trees/treePrefabs'
import { MaterialEnum1, TerrainEnum1 } from '@/babylon/materials'
import { FireplaceLarge } from '@/babylon/world/statics/objects/fireplace'
import { StaticFireBatches } from '@/babylon/world/statics/staticFireBatches'
import { StoneBatch } from '@/babylon/world/stoneBatch'
import { LANTERN_FIRE_DROP, LANTERN_LIGHT_COLOR, registerLanternFlame } from '@/babylon/world/statics/lanternFrame'
import { isPrimitiveDwelling, PRIMITIVE_LODGE, PRIMITIVE_TEEPEE, primitiveDwellings } from '@game/world/buildings/primitiveDwelling'
import { getHouseVisibility, houseWallMask } from '@/babylon/world/buildings/houseVisibility'
import { primitiveDwellingSlot } from '@/babylon/world/buildings/primitiveCampBuildingView'
import { projectScreenReveal } from '@/babylon/world/screenReveal'
import { clothSurfaceShader } from '@/babylon/world/clothSurfaceShader'
import { getTerrainTypeByColor } from '@/vue/views/gm/worldMaps/terrainMapEditor'

const site = FROSTMERE_CAMP
const placements = frostmereCampPlacements()
const dwellings = frostmereCampDwellings()
const lodge = dwellings.find(room => room.type === PRIMITIVE_LODGE)!
const lodgeSize = primitiveDwellings[PRIMITIVE_LODGE]
const lodgeX = lodge.x - site.x + (lodgeSize.width - 1) / 2
const lodgeZ = lodge.z - site.z + (lodgeSize.depth - 1) / 2
const teepee = dwellings.find(room => room.type === PRIMITIVE_TEEPEE)!
const teepeeSize = primitiveDwellings[PRIMITIVE_TEEPEE]
const teepeeX = teepee.x - site.x + (teepeeSize.width - 1) / 2
const teepeeZ = teepee.z - site.z + (teepeeSize.depth - 1) / 2
const leanTo = placements.find(prop => prop.type === PrimitiveCamp.leanTo)!
const terrainRadius = 33
const groundOffset = -.06

async function readCampMap(kind: 'height' | 'surface' | 'terrain') {
    const source = new Image()
    source.src = `${import.meta.env.BASE_URL}world/assets/maps/${site.mapId}_map_${kind}.png`
    await source.decode()
    const size = terrainRadius * 2 + 5
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const context = canvas.getContext('2d')!
    context.drawImage(source, site.x - terrainRadius - 2, site.z - terrainRadius - 2, size, size, 0, 0, size, size)
    return context.getImageData(0, 0, size, size)
}

function coordinateSampler({data, width: size}: ImageData, channel: (bytes: Uint8ClampedArray, index: number) => number) {
    const tile = (x: number, z: number) => {
        const col = Math.min(size - 1, Math.max(0, x + terrainRadius + 2))
        const row = Math.min(size - 1, Math.max(0, z + terrainRadius + 2))
        return channel(data, (row * size + col) * 4)
    }
    return (x: number, z: number) => {
        const ix = Math.floor(x), iz = Math.floor(z)
        const a = x - ix, b = z - iz
        return (tile(ix, iz) * (1 - a) + tile(ix + 1, iz) * a) * (1 - b)
            + (tile(ix, iz + 1) * (1 - a) + tile(ix + 1, iz + 1) * a) * b
    }
}

function createGround(scene: Scene, stage: TransformNode, height: (x: number, z: number) => number, snowAt: (x: number, z: number) => number, forest: string[]) {
    const mesh = new Mesh('frostmerePreviewGround', scene)
    const material = new PBRCustomMaterial('frostmerePreviewSnow', scene)
    material.roughness = 0.96
    material.metallic = 0
    material.specularIntensity = 0.27
    material.maxSimultaneousLights = 8
    material.usePhysicalLightFalloff = false
    const contact = new DynamicTexture('frostmerePreviewContact', 512, scene, false)
    const context = contact.getContext()
    context.fillStyle = '#fff'
    context.fillRect(0, 0, 512, 512)
    const stamp = (x: number, z: number, width: number, depth: number, strength: number) => {
        context.save()
        const side = terrainRadius * 2
        context.translate((x / side + .5) * 512, (z / side + .5) * 512)
        context.scale(width * 512 / side, depth * 512 / side)
        const gradient = context.createRadialGradient(0, 0, .13, 0, 0, 1)
        gradient.addColorStop(0, `rgba(0,0,0,${strength})`)
        gradient.addColorStop(.58, `rgba(0,0,0,${strength * .72})`)
        gradient.addColorStop(1, 'rgba(0,0,0,0)')
        context.fillStyle = gradient
        context.fillRect(-1, -1, 2, 2)
        context.restore()
    }
    for (const {x, z, type, metadata} of placements) {
        const {width, depth} = primitiveCampInfo.get(type)!
        const turned = metadata.facing === '+X' || metadata.facing === '-X'
        const w = turned ? depth : width, d = turned ? width : depth
        stamp(x - site.x + (w - 1) * .5, z - site.z + (d - 1) * .5, w * .68, d * .72, w >= 3 ? .67 : .47)
    }
    for (const {x, z, type} of dwellings) {
        if (!isPrimitiveDwelling(type)) continue
        const {width, depth} = primitiveDwellings[type]
        stamp(x-site.x+(width-1)/2,z-site.z+(depth-1)/2,width*.57,depth*.62,.71)
    }
    for (const tree of forest) {
        const [x, z] = tree.split(';').map(Number)
        stamp(x - site.x, z - site.z, 1.65, 1.28, .53)
    }
    contact.update(false)
    material.AddUniform('campContact', 'sampler2D', contact)
    material.AddAttribute('campTerrainSnow')
    material.Vertex_Definitions('attribute float campTerrainSnow; varying float vCampTerrainSnow;')
    material.Vertex_MainBegin('vCampTerrainSnow = campTerrainSnow;')
    material.Fragment_Definitions('varying float vCampTerrainSnow;\n' + clothSurfaceShader)
    material.Fragment_Before_Lights(/* glsl */ `
        vec2 p = vPositionW.xz;
        float broad = terrainProceduralNoise(p * 1.1);
        float snowPatch = terrainProceduralNoise(p * 3.8);
        float grit = clothStrands(p * 62.);
        float scatter = terrainProceduralNoise(p * 24.);
        float soil = 1. - smoothstep(.40,.66,vCampTerrainSnow + (snowPatch-.5) * .44);
        vec3 snow = mix(vec3(.38,.47,.65), vec3(.64,.72,.83), .25 + snowPatch * .61);
        snow *= .90 + grit * .24 + .12 * broad;
        vec3 mud = mix(vec3(.061,.047,.036), vec3(.199,.149,.112), scatter * .52 + snowPatch * .36 + broad * .10);
        float gravel = smoothstep(.78,.93, scatter) * smoothstep(.24,.69,snowPatch);
        mud = mix(mud, vec3(.272,.217,.17), gravel * .73);
        float groundContact = texture2D(campContact, p / ${2 * terrainRadius}.0 + .5).r;
        surfaceAlbedo = mix(snow, mud, soil) * mix(.45, 1., groundContact);
        normalW = clothReliefNormal(vPositionW, normalW, grit * mix(.008,.015,soil) + scatter * .015 + snowPatch * .05);
    `)
    const positions: number[] = [], indices: number[] = [], normals: number[] = []
    const snowWeights: number[] = []
    const steps = terrainRadius * 4
    for (let z = 0; z <= steps; z++) for (let x = 0; x <= steps; x++) {
        const px = x * 0.5 - terrainRadius, pz = z * 0.5 - terrainRadius
        const snow = snowAt(px, pz)
        snowWeights.push(snow)
        const ripple = (Math.sin(px * 2.04 + pz * 1.18) + Math.cos(pz * 1.49 - px * 1.05)) * 0.032 * (.35 + .65 * snow)
        positions.push(px, height(px, pz) + ripple + groundOffset, pz)
        if (x === steps || z === steps) continue
        const i = z * (steps + 1) + x
        indices.push(i, i + 1, i + steps + 1, i + 1, i + steps + 2, i + steps + 1)
    }
    VertexData.ComputeNormals(positions, indices, normals)
    const data = new VertexData()
    Object.assign(data, {positions, normals, indices})
    data.applyToMesh(mesh)
    mesh.setVerticesData('campTerrainSnow', snowWeights, false, 1)
    mesh.material = material
    mesh.parent = stage
    mesh.receiveShadows = true
    return mesh
}

function addForestFloor(scene: Scene, stage: TransformNode, height: (x: number, z: number) => number) {
    const positions: number[] = [], normals: number[] = [], colors: number[] = [], indices: number[] = []
    let seed = 8723
    const rng = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 0x100000000
    }
    const grass = [Color3.FromHexString('#69634b').toLinearSpace(), Color3.FromHexString('#8d7e5d').toLinearSpace()]
    for (let i = 0; i < 980; i++) {
        const x = (rng() - .5) * 43, z = (rng() - .5) * 38
        const sheltered = dwellings.some(({x: bx, z: bz, type}) => isPrimitiveDwelling(type) && x >= bx-site.x-.5
            && z >= bz-site.z-.5 && x <= bx-site.x+primitiveDwellings[type].width-.5 && z <= bz-site.z+primitiveDwellings[type].depth-.5)
        if (sheltered || rng() < .34) continue
        const y = height(x, z) - .08
        const size = .12 + rng() * .29
        for (let b = 0; b < 4; b++) {
            const a = b * 2.4 + rng(), dx = Math.cos(a), dz = Math.sin(a)
            const c = grass[b % 2], j = positions.length / 3
            positions.push(x - dz * .023, y, z + dx * .023, x + dz * .023, y, z - dx * .023,
                x + dx * size * .72, y + size * (.48 + rng() * .55), z + dz * size * .72)
            normals.push(0, 1, 0, 0, 1, 0, dx * .4, .9, dz * .4)
            colors.push(c.r * .5, c.g * .5, c.b * .5, 1, c.r * .64, c.g * .64, c.b * .64, 1, c.r, c.g, c.b, 1)
            indices.push(j, j + 1, j + 2)
        }
    }
    const mesh = new Mesh('frostmerePreviewWinterGrass', scene)
    const material = new PBRCustomMaterial('frostmerePreviewWinterGrass', scene)
    material.backFaceCulling = false
    material.roughness = 1
    material.metallic = 0
    const geometry = new VertexData()
    Object.assign(geometry, {positions, normals, colors, indices})
    geometry.applyToMesh(mesh)
    mesh.parent = stage
    mesh.material = material
    mesh.receiveShadows = true
}

export function createPrimitiveCampPreview(scene: Scene, assetCamera: ArcRotateCamera) {
    const controls = document.createElement('section')
    controls.hidden = true
    controls.innerHTML = `
        <label class="admin-utils__field">Záběr
            <select id="primitiveCampView"><option value="overview">Celá osada</option>
                <option value="entrance">Brána</option><option value="fence">Palisáda</option><option value="lodge">Kožešinový stan</option>
                <option value="workshop">Dílna</option><option value="leanTo">Přístřešek</option><option value="interior">Interiér stanu</option>
                <option value="teepee">Teepee</option><option value="teepeeInside">Interiér teepee</option><option value="cloth">Prapor a sušák</option></select>
        </label>
        <label class="admin-utils__field">Detail dřeva
            <select id="primitiveCampDetail"><option value="9">Vysoký</option><option value="6">Střední</option><option value="4">Nízký</option></select>
        </label>
        <label class="admin-utils__field">Sníh na střechách
            <select id="primitiveCampRoofSnow"><option value="auto">Z terénu</option><option value="0">Bez sněhu</option>
                <option value="0.5">Poloviční pokrytí</option><option value="1">Plné pokrytí</option></select>
        </label>
        <output id="primitiveCampStatus" role="status"></output>`
    const view = controls.querySelector<HTMLSelectElement>('#primitiveCampView')!
    const detail = controls.querySelector<HTMLSelectElement>('#primitiveCampDetail')!
    const roofSnow = controls.querySelector<HTMLSelectElement>('#primitiveCampRoofSnow')!
    const status = controls.querySelector<HTMLOutputElement>('output')!
    const shots = {
        overview: {target: [-1.1, 0.65, -1.14], alpha: -1.12, beta: 0.93, zoom: 11.6},
        entrance: {target: [3.4, 1.26, -9.5], alpha: -1.21, beta: 1.1, zoom: 5.2},
        fence: {target: [-2.7, .69, -9.83], alpha: -1.32, beta: 1.19, zoom: 2.8},
        lodge: {target: [lodgeX + .16, 1.69, lodgeZ - .12], alpha: -1.19, beta: 1.17, zoom: 3.75},
        interior: {target: [lodgeX, .36, lodgeZ], alpha: -1.08, beta: .53, zoom: 3.25},
        workshop: {target: [0.7, 1.32, 3.6], alpha: -1.08, beta: 1.03, zoom: 4.3},
        leanTo: {target: [leanTo.x - site.x + .5, 1.13, leanTo.z - site.z + 1], alpha: -.55, beta: .86, zoom: 2.65},
        teepee: {target: [teepeeX, 1.56, teepeeZ], alpha: -2.57, beta: 1.12, zoom: 2.72},
        teepeeInside: {target: [teepeeX, .41, teepeeZ], alpha: -2.57, beta: .51, zoom: 2.34},
        cloth: {target: [2.4, 1.12, -1.7], alpha: -1.37, beta: 1.24, zoom: 2.85},
    } as const
    let stage: TransformNode | undefined
    let height: ((x: number, z: number) => number) | undefined
    let camera: ArcRotateCamera | undefined
    let batches: PrimitiveCampBatches | undefined
    let snowfall: ParticleSystem | undefined
    let hearth: FireplaceLarge | undefined
    let snowAt: ((x: number, z: number) => number) | undefined
    let exposedTerrainAt: ((x: number, z: number) => number) | undefined
    const lanternAnchors: Array<{position: Vector3, scale: number}> = []
    const house = getHouseVisibility(scene)
    const revealCenter = new Vector3()
    const projection = Vector3.Zero()
    let trees: TreeRenderer | undefined
    let stageLights: (DirectionalLight | HemisphericLight | PointLight)[] = []
    let oldLights: [typeof scene.lights[number], boolean][] = []
    let oldFog = scene.fogMode
    let oldEnvironment = scene.environmentTexture
    let oldShadows = scene.shadowsEnabled
    let zoom = 14
    let active = false

    const resize = () => {
        if (!camera || !active) return
        const engine = scene.getEngine()
        const aspect = engine.getRenderWidth() / engine.getRenderHeight()
        const radius = zoom * camera.radius / 36
        const z = aspect < 1.25 ? radius * 1.25 / aspect : radius
        camera.orthoTop = z
        camera.orthoBottom = -z
        camera.orthoLeft = -z * aspect
        camera.orthoRight = z * aspect
    }
    const applyShot = () => {
        if (!camera) return
        const shot = shots[view.value as keyof typeof shots]
        camera.target.set(shot.target[0], shot.target[1], shot.target[2])
        camera.alpha = shot.alpha
        camera.beta = shot.beta
        camera.radius = 36
        zoom = shot.zoom
        resize()
    }
    const submit = () => {
        if (!batches || !height || !snowAt || !exposedTerrainAt) return
        const getHeight = height, getSnow = snowAt, getTerrain = exposedTerrainAt
        const getMud = (x: number, z: number) => Number(getTerrain(x, z) === TerrainEnum1.TERRAIN_MUDDY_DIRT.index)
        const groundContact = (position: Vector3, sample: (x: number, z: number) => number) =>
            packCampGroundContact(position, (x, z) => sample(x, z) > .5 && Math.abs(getHeight(x, z) - position.y) <= .15)
        batches.clear()
        lanternAnchors.length = 0
        const fixedSnow = roofSnow.value === 'auto' ? undefined : Number(roofSnow.value)
        for (const placement of placements) {
            const {x, z, type, metadata: data} = placement
            const metadata = normalizePrimitiveCamp(type, data)
            const {width, depth} = primitiveCampInfo.get(type)!
            const turned = metadata.facing === '+X' || metadata.facing === '-X'
            const scale = metadata.campScale ?? 1
            const position = new Vector3(x - site.x + ((turned ? depth : width) * scale - 1) * .5,
                height(x - site.x, z - site.z) + groundOffset, z - site.z + ((turned ? width : depth) * scale - 1) * .5)
            const localX = x-site.x, localZ = z-site.z
            const baseSnow = snowAt(localX,localZ) || .29 * Math.max(snowAt(localX+1,localZ),snowAt(localX,localZ+1))
            const roof = hasPrimitiveCampRoof(type) ? fixedSnow ?? (typeof metadata.roofSnow === 'number' ? metadata.roofSnow : .83) : .83
            const ground = type === PrimitiveCamp.rack ? groundContact(position, getSnow)
                : hasPrimitiveCampRoof(type) ? groundContact(position, getMud)
                : isPrimitiveCampBone(type) ? packCampBoneGround(position, (x, z) => {
                    if (Math.abs(getHeight(x, z) - position.y) > .15) return
                    return getSnow(x, z) > .5 ? 'snow' : isCampBoneSoil(getTerrain(x, z)) ? 'soil' : undefined
                }) : undefined
            batches.add(type, position, metadata, placement, Number(detail.value), [roof, baseSnow, ground])
            if (metadata.lantern) {
                const yaw = campYaw(metadata.facing)
                const anchor = workshopLanternPosition(position, yaw, scale)
                batches.addBuildingLantern(anchor, yaw, scale)
                lanternAnchors.push({position: anchor, scale})
            }
        }
        for (const [index, {type, x, z, facing, appearance}] of dwellings.entries()) {
            if (!isPrimitiveDwelling(type)) continue
            const {width, depth} = primitiveDwellings[type]
            const localX = x-site.x, localZ = z-site.z
            const turned = facing === '+X' || facing === '-X'
            const position = new Vector3(localX+((turned ? depth : width)-1)/2, height(localX,localZ) + groundOffset,
                localZ+((turned ? width : depth)-1)/2)
            const yaw = campYaw(facing)
            const lantern = appearance?.lantern === true
            const roof = fixedSnow ?? (typeof appearance?.roofSnow === 'number' ? appearance.roofSnow : .83)
            batches.addDwelling(type, position, yaw, Number(detail.value), lantern,
                [roof, snowAt(localX,localZ), groundContact(position, getMud)],
                primitiveDwellingSlot(index))
            if (lantern) {
                const anchor = buildingLanternPosition(position, depth, yaw, type)
                batches.addBuildingLantern(anchor, yaw)
                lanternAnchors.push({position: anchor, scale: 1})
            }
        }
        batches.flush()
        const props = scene.meshes.filter(mesh => mesh.name.startsWith('primitiveCamp.') &&
            !mesh.name.endsWith('.cutout') && mesh.isEnabled())
        const count = props.reduce((sum, mesh) => sum + (mesh instanceof Mesh ? mesh.thinInstanceCount : 0), 0)
        status.value = `${count} objektů · ${props.length} dávek geometrie`
    }
    const initialize = async () => {
        status.value = 'Načítám terén Frostmere Isle…'
        const [heightImage, surfaceImage, terrainImage, world] = await Promise.all([readCampMap('height'), readCampMap('surface'), readCampMap('terrain'),
            fetch(`${import.meta.env.BASE_URL}world/world.json`).then(r => r.json())])
        const forestRecords = (world.worlds.find((entry: {id: number}) => entry.id === site.worldId).trees as string[]).filter(record => {
            const [x,z] = record.split(';').map(Number)
            return Math.abs(x - site.x) < 21 && Math.abs(z - site.z) < 18
        })
        height = coordinateSampler(heightImage,(bytes,i)=>Math.max(-2, Math.floor(bytes[i] / 8) - 12))
        snowAt = coordinateSampler(surfaceImage,(bytes,i)=>Number(bytes[i]===255 && bytes[i+1]===255 && bytes[i+2]===255))
        exposedTerrainAt = coordinateSampler(terrainImage, (bytes, i) => {
            const overlay = surfaceImage.data
            const covered = (overlay[i] === 255 && overlay[i+1] === 255 && overlay[i+2] === 255)
                || (overlay[i] === 128 && overlay[i+1] === 128 && overlay[i+2] === 128)
                || (overlay[i] === 192 && overlay[i+1] === 160 && overlay[i+2] === 112)
            return covered ? 0 : getTerrainTypeByColor(bytes[i], bytes[i+1], bytes[i+2], false)
        })
        if (!active) return
        const getHeight = height
        stage = new TransformNode('primitiveCampPreview', scene)
        camera = new ArcRotateCamera('primitiveCampCamera', -1.03, .94, 36, Vector3.Zero(), scene)
        camera.mode = ArcRotateCamera.ORTHOGRAPHIC_CAMERA
        camera.minZ = .1
        camera.maxZ = 100
        camera.lowerRadiusLimit = 12
        camera.upperRadiusLimit = 75
        camera.lowerBetaLimit = .25
        camera.upperBetaLimit = 1.49
        camera.wheelPrecision = 6
        camera.panningSensibility = 115
        camera.useAutoRotationBehavior = false
        camera.onViewMatrixChangedObservable.add(resize)
        scene.getEngine().onResizeObservable.add(resize)
        const sun = new DirectionalLight('frostmereSun', new Vector3(.49, -.74, .44), scene)
        sun.position.set(-14, 21, -12)
        sun.diffuse = Color3.FromHexString('#fff1db')
        sun.intensity = 2.24
        sun.shadowFrustumSize = 39
        sun.shadowMinZ = .1
        sun.shadowMaxZ = 60
        const sky = new HemisphericLight('frostmereSky', new Vector3(.06, 1, .1), scene)
        sky.diffuse = Color3.FromHexString('#cbdcff')
        sky.groundColor = Color3.FromHexString('#69778c')
        sky.intensity = .75
        stageLights = [sun, sky]
        const shadow = new ShadowGenerator(2048, sun)
        shadow.usePoissonSampling = true
        shadow.filteringQuality = ShadowGenerator.QUALITY_MEDIUM
        shadow.bias = .0014
        shadow.darkness = .07
        createGround(scene, stage, getHeight, snowAt, forestRecords)
        addForestFloor(scene, stage, getHeight)
        batches = new PrimitiveCampBatches(scene, stage, (mesh, castsShadows) => {
            if (castsShadows) shadow.addShadowCaster(mesh, false)
        }, () => refreshPreviewLights())
        const variants = new TreeVariants()
        trees = new TreeRenderer(scene, stage,
            mesh => shadow.addShadowCaster(mesh, false), mesh => shadow.removeShadowCaster(mesh, false))
        const forest = forestRecords.map((record, id) => {
            const [x, z, type, size] = record.split(';').map(Number)
            const kind = TREE_SPECIES_BY_TYPE.get(type)!
            const variant = requiresTreePrefab(kind) ? worldTreePrefab(kind, 0, id % 4, true, 'HIGH') : variants.get(kind, id)
            return {id, variant, position: new Vector3(x - site.x, getHeight(x - site.x, z - site.z) - .15, z - site.z),
                size: size * .82, snow: .63, detail: 'HIGH' as const, skipReveal: true}
        })
        trees.rebuild([...forest, ...forest.map(tree => ({...tree, detail: 'SHADOW' as const, shadowOnly: true}))])
        const fireX = FROSTMERE_HEARTH.x - site.x, fireZ = FROSTMERE_HEARTH.z - site.z
        hearth = new FireplaceLarge(FROSTMERE_HEARTH.type, new Vector3(fireX, getHeight(fireX,fireZ), fireZ),
            0, MaterialEnum1.WOOD_1.uv, false)
        const light = new PointLight('frostmereFirelight', hearth.renderPosition.add(new Vector3(0, 1.04, 0)), scene)
        light.diffuse = LANTERN_LIGHT_COLOR
        light.intensity = 5.2
        light.range = 6.9
        stageLights.push(light)
        snowfall = new ParticleSystem('frostmerePreviewSnowfall', 480, scene)
        snowfall.particleTexture = new Texture('images/gfx/flare-rect.png', scene)
        snowfall.emitter = new Vector3(0, 7.6, 0)
        snowfall.minEmitBox.set(-18, 0, -13)
        snowfall.maxEmitBox.set(18, 4, 14)
        snowfall.direction1.set(-.42, -1.7, -.5)
        snowfall.direction2.set(.65, -1.1, .41)
        snowfall.minSize = .025
        snowfall.maxSize = .075
        snowfall.minLifeTime = 3.4
        snowfall.maxLifeTime = 5.2
        snowfall.emitRate = 88
        snowfall.color1 = new Color4(.80, .88, 1, .58)
        snowfall.color2 = new Color4(.95, .96, 1, .42)
        snowfall.colorDead = new Color4(.83, .91, 1, 0)
        snowfall.blendMode = ParticleSystem.BLENDMODE_STANDARD
    }

    const refreshPreviewLights = () => {
        const fireMeshes = [StaticFireBatches.logs?.mesh, StaticFireBatches.flame?.mesh, StaticFireBatches.coal?.mesh,
            StaticFireBatches.sparks?.mesh, StoneBatch.prefab?.mesh]
        const litMeshes = scene.meshes.filter(mesh => (mesh.parent === stage && mesh.layerMask !== 0) || fireMeshes.includes(mesh as Mesh))
        for (const light of stageLights) light.includedOnlyMeshes = litMeshes
    }
    const lanternLights: PointLight[] = []
    const activateLanterns = () => {
        lanternAnchors.forEach(({position, scale}, index) => {
            registerLanternFlame(scene, 'previewCampLantern' + index, position, scale)
            let light = lanternLights[index]
            if (!light) {
                light = new PointLight('frostmereLantern', Vector3.Zero(), scene)
                light.diffuse = LANTERN_LIGHT_COLOR
                light.intensity = 2.25
                lanternLights.push(light)
                stageLights.push(light)
            }
            light.range = 3.2 * scale
            light.position.copyFrom(position)
            light.position.y += (.22 - LANTERN_FIRE_DROP) * scale
            light.setEnabled(true)
        })
    }

    const show = () => {
        if (!camera || !stage || !active || scene.activeCamera === camera) return
        stage.setEnabled(true)
        assetCamera.detachControl()
        scene.activeCamera = camera
        camera.attachControl(false)
        oldLights = scene.lights.filter(light => !stageLights.includes(light as typeof stageLights[number]))
            .map(light => [light, light.isEnabled()])
        oldLights.forEach(([light]) => light.setEnabled(false))
        stageLights.forEach(light => light.setEnabled(true))
        oldFog = scene.fogMode
        oldShadows = scene.shadowsEnabled
        scene.shadowsEnabled = true
        oldEnvironment = scene.environmentTexture
        scene.fogMode = Scene.FOGMODE_NONE
        scene.environmentTexture = null
        applyShot()
        submit()
        hearth?.render()
        StoneBatch.flush()
        StaticFireBatches.flush()
        activateLanterns()
        refreshPreviewLights()
        snowfall?.start()
        StaticFireParticleManager.flush()
    }
    detail.onchange = () => {
        roofSnow.disabled = Number(detail.value) < HIGH_DETAIL_WOOD_SIDES
        submit()
        refreshPreviewLights()
    }
    roofSnow.onchange = detail.onchange
    view.onchange = applyShot
    scene.onBeforeRenderObservable.add(() => {
        if (!active || !camera || scene.activeCamera !== camera) return
        const room = view.value === 'interior' ? lodge : view.value === 'teepeeInside' ? teepee : undefined
        house.interior.x = room ? primitiveDwellingSlot(dwellings.indexOf(room)) : -2
        house.player.z = 0
        if (room) {
            const size = room === teepee ? teepeeSize : lodgeSize
            revealCenter.set(room === teepee ? teepeeX : lodgeX, (height?.(room.x - site.x, room.z - site.z) ?? 0) + 1,
                room === teepee ? teepeeZ : lodgeZ)
            const eye = camera.globalPosition
            const dx = eye.x - revealCenter.x, dz = eye.z - revealCenter.z, yaw = campYaw(room.facing)
            const sin = Math.sin(yaw), cos = Math.cos(yaw)
            house.nearWalls.x = houseWallMask(dx*cos - dz*sin, dx*sin + dz*cos, size.width/2, size.depth/2)
            projectScreenReveal(camera, revealCenter, room === teepee ? 2.2 : 3.1, house.player, projection)
        }
        batches?.updateCutouts(camera)
    })
    scene.onDisposeObservable.addOnce(() => trees?.dispose())
    let loading: Promise<void> | undefined
    return {
        controls,
        setActive(next: boolean) {
            if (next === active) return
            active = next
            controls.hidden = !next
            if (next) {
                if (stage) show()
                else {
                    loading ??= initialize().finally(() => { loading = undefined })
                    void loading.then(show).catch(error => { status.value = String(error); console.error(error) })
                }
            } else if (stage && camera && scene.activeCamera === camera) {
                snowfall?.stop()
                snowfall?.reset()
                hearth?.dispose()
                StaticFireBatches.clear()
                StaticFireBatches.flush()
                StoneBatch.clear()
                StoneBatch.flush()
                for (let i=0;i<lanternAnchors.length;i++) StaticFireParticleManager.unregister('previewCampLantern' + i)
                house.reset()
                batches?.updateCutouts(null)
                StaticFireParticleManager.flush()
                stage.setEnabled(false)
                stageLights.forEach(light => light.setEnabled(false))
                oldLights.forEach(([light, enabled]) => light.setEnabled(enabled))
                scene.fogMode = oldFog
                scene.shadowsEnabled = oldShadows
                scene.environmentTexture = oldEnvironment
                camera.detachControl()
                scene.activeCamera = assetCamera
                assetCamera.attachControl(false)
            }
        },
    }
}
