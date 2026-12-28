import monsterNames from 'virtual:admin-monster-names'
import { createMonsterEquipmentEditor } from './monsterEquipmentEditor'
import { createPreviewCharacter } from './previewCharacter'
import { SpecimenPrefabs } from '@/babylon/world/statics/objects/specimens'
import { ArcRotateCamera, Color3, Engine, LinesMesh, Mesh, Scene, TransformNode, Vector3, VertexBuffer, VertexData, type Matrix } from '@babylonjs/core'
import type { CharacterModel } from '@/babylon/character/characterModel'
import { AudioManager } from '@/babylon/audio/audioManager'
import { BodySoundTypes, MonsterAttackSoundTypes } from '@/babylon/audio/combatSoundTypes'
import type { Monster } from '@/babylon/monsters/monster'
import { MonsterModel } from '@/babylon/monsters/monsterModel'
import { MonsterCodebook, MonsterGroups, MonsterTypes } from '@/babylon/monsters/codebook/monsterCodebook'
import { MonsterTemplate, MonsterTemplates } from '@/babylon/monsters/codebook/monsterTemplates'
import { MonsterLoader } from '@/babylon/monsters/monsterLoader'
import { WorldRenderer, SymmetricBlock } from '@/babylon/world/worldRenderer'
import { Builder } from '@/babylon/builder'
import { Materials, TerrainEnum1 } from '@/babylon/materials'
import { MapBlock, WorldDataManager } from '@/data/worldDataManager'
import { StoneBatch } from '@/babylon/world/stoneBatch'
import { StaticFireBatches } from '@/babylon/world/statics/staticFireBatches'
import { StaticFireParticleManager } from '@/babylon/world/statics/staticFireParticleManager'
import { taperedBlockBatches } from '@/babylon/world/taperedBlockBatch'
import { masonryBatches } from '@/babylon/world/masonryBatch'
import { StaticPrisms, staticShapeBatches } from '@/babylon/world/staticPrismBatch'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { humanRemains } from '@game/world/statics/humanRemains'
import { StoneWall } from '@/babylon/world/statics/objects/stoneWall'
import { StaticObjectsCodebook } from '@/babylon/world/statics/staticsCodebook'
import { BuildingManager } from '@/babylon/world/buildings/buildingManager'
import { humanHouseDefaults } from '@/babylon/world/buildings/humanHouseLayout'
import { StaticEquipPartsRenderer } from '@/babylon/world/statics/staticEquipPartsRenderer'
import { EquipManager } from '@/babylon/item/equipManager'
import { lanternTool } from '@game/world/handTools'
import { FROSTMERE_CAMP } from '@game/world/statics/frostmereCamp'
import { WeaponModelsCb } from '@/babylon/item/codebook/weaponModelsCb'
import { PaleShieldModel, PaleWeaponModels, PrimitiveShieldModel, PrimitiveWeaponModels, registerMonsterEquipmentModels } from '@/babylon/item/codebook/monsterEquipmentModels'
import { MonsterBonesAnims } from '@/babylon/monsters/codebook/monsterBonesAnims'
import { supportsPaleBow } from '@/babylon/monsters/paleBow'
import { Renderer } from '@/babylon/scene/renderer'
import { Lights } from '@/babylon/scene/lights'
import type { MeshAnimation } from '@/babylon/animations/animation'
import { clearMonsterAttackEffects, getMonsterAttackAnimationSpeed, MonsterAttackEffect, MonsterAttackEffects,
    type MonsterAttackEffectKind } from '@/babylon/gfx/monsterAttackEffect'
import { createTerrainPreview } from './terrainPreview'
import { createMonsterPreviewGround } from './monsterPreviewGround'
import { configureSpellGlowLayer } from '@/babylon/gfx/spellGlowLayer'
import { createBloodLustEffect } from '@/babylon/gfx/bloodLustEffect'
import { createIndoorPreview, type IndoorWalkAnimation } from './indoorPreview'
import { createPrimitiveCampPreview } from './primitiveCampPreview'
import { createStaticBiomePreview } from './staticBiomePreview'
import { createProceduralTreePreview } from './proceduralTreePreview'
import { HumanHouseView } from '@/babylon/world/buildings/humanBuildingViews'
import { buildingTriangles, createHumanHousePreview } from './humanHousePreview'
import { humanShelterDefaults } from '@/babylon/world/buildings/humanShelterLayout'
import { ALL_TREE_SHADER_FEATURES, TREE_SHADER, TREE_SPECIES, TREE_SPECIES_BY_TYPE } from '@/babylon/world/trees/treeSpecies'
import type { TreeSpecies, TreeSurfaceDetail } from '@/babylon/world/trees/treeSpecies'
import { TreeRenderer } from '@/babylon/world/trees/treeRenderer'
import type { TreePlacement } from '@/babylon/world/trees/treeRenderer'
import type { TreeSnowFootprint } from '@/babylon/world/trees/treeGroundSurface'
import { createEntranceSnowCoverMask } from '@/babylon/world/snowCoverMask'
import { Settings } from '@/settings/settings'
import { EquipSlotModelsCb } from '@/data/items/item'
import { Arrow, ArrowsManager } from '@/babylon/world/arrowsManager'
import { BOW_LIGHTNING_RELEASE_PROGRESS } from '@/babylon/gfx/weaponLightningEffect'
import { ElementalWeaponImpactEffect } from '@/babylon/gfx/elementalWeaponEffect'
import { ELEMENT_REFERENCE } from '@/data/items/weaponEffect'
import { KOBOLD_HUNTER_ATTACK_MS, MONSTER_ATTACK_IMPACT_PROGRESS, PALE_GREATSWORD_ATTACK_MS,
    PALE_MELEE_ATTACK_MS, PALE_WATCHER_ATTACK_MS, type DamageElement, type WeaponElementalDamage } from '@game/game/mechanics/constants'
import type { RoofTileTone } from '@game/world/buildings/buildingAppearance'
import { enchantElements, type createWeaponEffectsPreview } from './weaponEffectsPreview'

const wightPreviewTemplate = new MonsterTemplate(-60, 'wights', 'wight-new', 'wight-new.jpg', 'wight-new-normal',
    2.28, null, 1, MonsterTemplate.DEFAULT_SELECTED_EMISSIVE_STRENGTH, null, 'wight-new-metallic')
const wightPreviewType = { ...MonsterTypes.WIGHT, id: -60, name: 'Wight (new)', templateId: wightPreviewTemplate.id }
const bloodLustSeconds = 15

function countStaticPlotTriangles(
    plots: readonly {x: number, z: number}[],
    batches: Iterable<{mesh: Mesh, matrices: readonly Matrix[]}>,
    foliage: readonly TreePlacement[],
) {
    const counts = plots.map(() => 0)
    const add = (x: number, z: number, triangles: number) => {
        let closest = 0, closestDistance = Infinity
        for (const [i, plot] of plots.entries()) {
            const distance = (x - plot.x) ** 2 + (z - plot.z) ** 2
            if (distance >= closestDistance) continue
            closestDistance = distance
            closest = i
        }
        counts[closest] += triangles
    }
    for (const {mesh, matrices} of batches) {
        if (!mesh.isEnabled() || !mesh.isVisible || mesh.visibility <= 0) continue
        const triangles = mesh.getTotalIndices() / 3
        for (const {m} of matrices) {
            // The plots are 35 tiles apart. A connected display belongs to the nearest plot.
            add(m[12], m[14], triangles)
        }
    }
    for (const {position, variant, detail, shadowOnly} of foliage) {
        if (!shadowOnly) add(position.x, position.z, variant.models[detail].triangles)
    }
    return counts
}

// This sandbox deliberately calls geometry factories, never the world/network loop.
export async function installAssetPreview(
    root: HTMLElement,
    scene: Scene,
    camera: ArcRotateCamera,
    ground: Mesh,
    getCharacter: () => CharacterModel,
    setTerrainLighting: (active: boolean) => void,
    setStaticLighting: (phase?: number) => void,
    setIndoorLighting: (active: boolean) => void,
    animateIndoorCharacter: (character: CharacterModel, mode: IndoorWalkAnimation) => void,
    weaponEffects: ReturnType<typeof createWeaponEffectsPreview>,
) {
    const panel = root.querySelector<HTMLElement>('.admin-utils__panel')!
    const hint = root.querySelector<HTMLElement>('.admin-utils__hint')!
    const assetHint = hint.textContent
    const characterControls = document.createElement('div')
    characterControls.className = 'admin-utils__character'
    while (panel.children.length > 1) characterControls.append(panel.children[1])
    const weaponBoundsControl = document.createElement('label')
    weaponBoundsControl.className = 'admin-utils__checkbox'
    weaponBoundsControl.innerHTML = '<input type="checkbox" id="adminUtilsWeaponBounds"> Zobrazit box zbraně'
    characterControls.querySelector('#adminUtilsEquipmentSection')!.append(weaponBoundsControl)
    const showWeaponBounds = weaponBoundsControl.querySelector('input')!
    panel.append(characterControls)
    panel.append(weaponEffects.controls)
    const tabs = document.createElement('nav')
    tabs.className = 'admin-utils__tabs'
    tabs.setAttribute('aria-label', 'Náhledy')
    panel.insertBefore(tabs, characterControls)
    const rotationControl = document.createElement('label')
    rotationControl.className = 'admin-utils__field'
    rotationControl.innerHTML = '<span>Otočení Y: <output>0°</output></span><input type="range" min="0" max="360" step="1" value="0" aria-label="Otočení kolem osy Y">'
    panel.insertBefore(rotationControl, characterControls)
    const rotationSlider = rotationControl.querySelector('input')!
    const rotationOutput = rotationControl.querySelector('output')!
    const controls = document.createElement('section')
    controls.hidden = true
    controls.innerHTML = `<label class="admin-utils__field">Hledat<input type="search" id="assetSearch"></label>
        <label class="admin-utils__field">Objekt<select id="assetChoice" size="10"></select></label>
        <section id="bloodLust" class="admin-utils__character" hidden>
            <div class="admin-utils__equipment-group">
                <label class="admin-utils__field">Znamení<select id="bloodLustMark">
                    <option value="paw">Krvavá tlapa</option><option value="fangs">Tesáky</option>
                </select></label>
                <label class="admin-utils__field">Po pulzech<select id="bloodLustAfter">
                    <option value="feet">U nohou</option><option value="mark">Malý znak</option>
                </select></label>
            </div>
            <label class="admin-utils__checkbox"><input type="checkbox" id="bloodLustPack" checked> Ukázat smečku</label>
            <button id="bloodLustCast">Vyčarovat Blood Lust · <output></output></button>
        </section>
        <label class="admin-utils__field">Parametry (JSON)<textarea id="assetParameters" rows="9" spellcheck="false"></textarea></label>
        <button id="assetApply">Použít parametry</button>
        <label><input id="assetRoof" type="checkbox" checked> Zobrazit střechu</label>
        <div id="assetMotion"><label class="admin-utils__field">Animace<select id="assetAnimation"></select></label>
        <label><input id="assetLoop" type="checkbox" checked> Loop</label><button id="assetPlay">Přehrát znovu</button>
        <label><input id="assetWeaponTrail" type="checkbox" checked> Trail zbraně</label>
        <label hidden><input id="assetSizeComparison" type="checkbox" checked> Postava pro porovnání velikosti</label>
        <label hidden><input id="assetShornSheep" type="checkbox"> Ostříhaná ovce</label>
        <label class="admin-utils__field">Zbraň<select id="assetWeapon"></select></label>
        <label class="admin-utils__field">Element zbraně<select id="assetWeaponElement">
            <option value="auto">Podle monstra</option><option value="">Bez efektu</option>
        </select></label>
        <label class="admin-utils__field">Štít<select id="assetShield"></select></label></div>
        <p id="assetError" role="status"></p>`
    panel.append(controls)
    const equipmentEditor = createMonsterEquipmentEditor(controls.querySelector<HTMLElement>('#assetMotion')!)
    const get = <T extends HTMLElement>(id: string) => controls.querySelector<T>('#' + id)!
    const choice = get<HTMLSelectElement>('assetChoice')
    const search = get<HTMLInputElement>('assetSearch')
    const parameters = get<HTMLTextAreaElement>('assetParameters')
    const roof = get<HTMLInputElement>('assetRoof')
    const animation = get<HTMLSelectElement>('assetAnimation')
    const loop = get<HTMLInputElement>('assetLoop')
    const weaponTrail = get<HTMLInputElement>('assetWeaponTrail')
    const sizeComparison = get<HTMLInputElement>('assetSizeComparison')
    const shornSheep = get<HTMLInputElement>('assetShornSheep')
    const weapon = get<HTMLSelectElement>('assetWeapon')
    const weaponElement = get<HTMLSelectElement>('assetWeaponElement')
    for (const [key, name] of Object.entries(enchantElements)) weaponElement.add(new Option(name, key))
    const shield = get<HTMLSelectElement>('assetShield')
    const error = get<HTMLParagraphElement>('assetError')
    const bloodLust = get('bloodLust')
    const mark = get<HTMLSelectElement>('bloodLustMark')
    const after = get<HTMLSelectElement>('bloodLustAfter')
    const pack = get<HTMLInputElement>('bloodLustPack')
    const cast = get<HTMLButtonElement>('bloodLustCast')
    const countdown = cast.querySelector('output')!
    let tab = 'Postava'
    const storageKey = 'darkenlight.adminUtils.preview'
    let saved: {tab?: string, choice?: string, weaponBounds?: boolean, rotation?: number} = {}
    try { saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') ?? {} } catch { /* Ignore old sandbox settings. */ }
    if (typeof saved.weaponBounds === 'boolean') showWeaponBounds.checked = saved.weaponBounds
    if (typeof saved.rotation === 'number' && Number.isFinite(saved.rotation)) rotationSlider.valueAsNumber = saved.rotation
    const savePreview = () => {
        try {
            localStorage.setItem(storageKey, JSON.stringify({
                tab, choice: controls.hidden ? undefined : choice.value,
                weaponBounds: showWeaponBounds.checked, rotation: rotationSlider.valueAsNumber,
            }))
        } catch { /* The preview also works without storage. */ }
    }
    showWeaponBounds.addEventListener('change', savePreview)
    if (typeof saved.choice === 'string' && saved.choice.startsWith('tree:')) {
        const species = TREE_SPECIES_BY_TYPE.get(Number(saved.choice.slice(5)))
        if (species) saved.choice = 'lowpoly:' + species
    }
    if (saved.tab === 'Monsters' && saved.choice === 'great-spider') {
        saved.choice = String(MonsterTypes.GREAT_SPIDER.id)
    }
    if (saved.tab === 'Monsters' && saved.choice === '-14') {
        saved.choice = String(MonsterTypes.ZOMBIE.id)
    }
    if (saved.tab === 'Monsters' && saved.choice === '-1003') {
        saved.choice = String(MonsterTypes.GIANT_RAT.id)
    }
    if (saved.tab === 'Monsters' && saved.choice === '-1004') {
        saved.choice = String(MonsterTypes.GREAT_BAT.id)
    }
    if (saved.tab === 'Monsters' && saved.choice === '-1054') {
        saved.choice = String(MonsterTypes.KOBOLD.id)
    }
    if (saved.tab === 'Monsters' && saved.choice === '-1101') {
        saved.choice = String(MonsterTypes.DEER.id)
    }
    let monster: MonsterModel | null = null
    const allies: MonsterModel[] = []
    let bloodLustEffect: ReturnType<typeof createBloodLustEffect> | undefined
    let castAt = 0
    const symbol = () => mark.value === 'fangs' ? 'fangs' : 'paw'
    const stopBloodLust = () => {
        bloodLustEffect?.dispose()
        bloodLustEffect = undefined
        countdown.value = bloodLustSeconds + ' s'
    }
    cast.onclick = () => {
        if (monster?.type !== MonsterTypes.KOBOLD_PACK_LEADER) return
        AudioManager.playBloodLustSound()
        bloodLustEffect ??= createBloodLustEffect(scene, [monster, ...allies].map(model => ({
            node: model.node, height: model.type.boxHeight,
        })), symbol())
        castAt = performance.now()
    }
    pack.onchange = () => void show(false)
    let clips: [string, MeshAnimation][] = []
    let trailClip: MeshAnimation | null = null
    let trailFrame = 0
    const attackPreviewDuration = 800
    const bowTargetX = 1.75
    let attackPreviewEffect: MonsterAttackEffectKind | undefined
    let attackPreviewFrame = -1
    let bowPreviewFrame = -1
    let bowArrow: Arrow | undefined
    let bowImpact: ElementalWeaponImpactEffect | undefined
    let previewElement: WeaponElementalDamage | undefined
    const clearBowPreview = () => {
        bowArrow?.dispose()
        bowArrow = undefined
        bowImpact?.onEnd()
        bowImpact = undefined
        bowPreviewFrame = -1
    }
    const updateWeaponElement = () => {
        weaponElement.disabled = !monster?.weaponEquipItem
        const selected = weaponElement.value
        previewElement = selected === 'auto' ? monster?.type.weapon?.elementalEffect
            : selected ? {element: selected as DamageElement, percent: ELEMENT_REFERENCE} : undefined
    }
    let generation = 0
    const parent = new TransformNode('assetPreview', scene)
    const createMonster = (type: MonsterModel['type'], id: number, weaponModelId?: number) => {
        const model = new MonsterModel(type, {
            id, weaponModelId, pos: Vector3.Zero(), getModelHeight: () => type.boxHeight,
        } as unknown as Monster)
        model.initializeModel()
        model.node.parent = parent
        model.node.setEnabled(true)
        return model
    }
    const releaseMonster = (model: MonsterModel) => {
        model.equipSet.forEach(item => EquipManager.removeEquippedItem(item))
        model.disposeWeaponTrail()
        MonsterLoader.monsterTemplates.get(model.type.templateId)?.freeClone(model.template)
        model.nameTextNode.dispose()
        model.lhandNode.dispose()
    }
    getCharacter().node.parent = parent
    const comparisonOffset = new Vector3(.65, 0, .41)
    let comparison: CharacterModel | undefined
    let comparisonLoad: Promise<CharacterModel> | undefined
    const loadComparison = async () => {
        const { CharacterModel } = await import('@/babylon/character/characterModel')
        const data = createPreviewCharacter('M')
        data.id = -1055
        data.insideView = false
        const model = await CharacterModel.create(data, true)
        if (!scene.isDisposed && model.model) {
            model.node.parent = parent
            model.assignArmor(EquipSlotModelsCb.CHAIN_MAIL.modelId, 0)
            model.assignLeftPauldron(EquipSlotModelsCb.CHAIN_PAULDRONS.modelId, 0)
            model.assignRightPauldron(EquipSlotModelsCb.CHAIN_PAULDRONS.modelId, 0)
            model.outfit!.apply('equipment', EquipSlotModelsCb.CHAIN_GREAVES.modelId)
            model.removeFromView()
        }
        return model
    }
    const updateSizeComparison = async () => {
        const selected = monster
        if (!selected) return
        const visible = sizeComparison.checked
        const type = selected.type
        if (allies.length) {
            camera.target.set(0, 1.16, 0)
            camera.radius = 5.9
            return
        }
        const isKobold = type === MonsterTypes.KOBOLD
        const isHunter = type === MonsterTypes.KOBOLD_HUNTER
        const isBat = type.group === MonsterGroups.BATS
        const isRat = type.group === MonsterGroups.GIANT_RATS
        const targetHeight = type === MonsterTypes.KOBOLD_PACK_LEADER ? 1.16 : isKobold ? .78 : isHunter ? .82 : isBat ? .87 : isRat ? .35 : 1
        const radius = isKobold ? 3.65 : isHunter ? 3.9 : isBat ? 3.45 : isRat ? 2.7 : 5
        if (!visible) {
            selected.node.position.x = 0
            selected.node.position.z = 0
            camera.target.set(isHunter ? .37 : 0, targetHeight, 0)
            camera.radius = radius
            comparison?.removeFromView()
            return
        }
        selected.mesh.computeWorldMatrix(true)
        const extent = selected.mesh.getBoundingInfo().boundingBox.extendSizeWorld
        const extraSpacing = Math.max(0, Math.hypot(extent.x, extent.z) - .65) * .5
        const position = comparisonOffset.scale(1 + extraSpacing)
        selected.node.position.x = -position.x
        selected.node.position.z = -position.z
        camera.target.set(0, Math.max(.92, targetHeight), 0)
        camera.radius = Math.max(radius, 4.65) + extraSpacing * 2.6
        try {
            comparison ??= await (comparisonLoad ??= loadComparison())
            if (!scene.isDisposed && comparison.model && monster === selected && sizeComparison.checked) {
                comparison.parent.pos.copyFrom(position)
                await comparison.addToView()
            }
        } catch (e) {
            comparisonLoad = undefined
            if (monster === selected) error.textContent = String(e)
            console.error(e)
        }
    }
    const rotatePreview = () => {
        parent.rotation.y = Number(rotationSlider.value) * Math.PI / 180
        rotationOutput.value = rotationSlider.value + '°'
    }
    rotationSlider.addEventListener('input', () => {
        rotatePreview()
        savePreview()
    })
    WorldRenderer.worldParentNode = parent
    const contactMaterial = WorldRenderer.createStaticBlockMaterial(scene, true)
    const staticContact = WorldRenderer.staticTerrainContact
    WorldRenderer.block1 = new SymmetricBlock(Builder.createWrappedBlock(scene, parent), contactMaterial)
    WorldRenderer.block1.mesh.receiveShadows = true
    Lights.addShadowCaster(WorldRenderer.block1.mesh, false)
    WorldRenderer.translucentPlane = new SymmetricBlock(Builder.createHorizontalPlane(scene, parent, 1, 0), Materials.blockMatTrans!)
    StoneBatch.initialize(scene, parent)
    const staticBatches = [...taperedBlockBatches, ...masonryBatches, ...staticShapeBatches].map(({batch}) => batch)
    for (const batch of staticBatches) batch.initialize(scene, parent, true)
    const staticBatchPrefabs = new Set(staticBatches.map(batch => batch.prefab!))
    // MyPlayer.worldId defaults to zero in the offline bootstrap.
    const { MyPlayer } = await import('@/data/myPlayer')
    WorldDataManager.replaceWorldData(MyPlayer.worldId, 64)
    const origin = new MapBlock(0, TerrainEnum1.TERRAIN_ROCK.index)
    origin.computeData()
    WorldDataManager.getBlockMap()[0][0] = origin
    StaticsManager.initialize(scene)
    BuildingManager.initialize(scene, parent, true)
    const buffers = () => [WorldRenderer.block1!, WorldRenderer.translucentPlane!,
        StoneBatch.prefab!, ...StaticEquipPartsRenderer.prefabs.values(), ...SpecimenPrefabs.all, ...StaticsManager.remains!.prefabs.values()]
    let shrubRenderer: TreeRenderer | undefined
    scene.onDisposeObservable.addOnce(() => shrubRenderer?.dispose())
    const terrain = createTerrainPreview(scene, parent, camera, setTerrainLighting)
    panel.append(terrain.controls)
    const indoor = createIndoorPreview(scene, camera, getCharacter, setIndoorLighting, animateIndoorCharacter)
    panel.append(indoor.controls)
    const camp = createPrimitiveCampPreview(scene, camera)
    panel.append(camp.controls)
    const biomes = createStaticBiomePreview(scene, camera, setStaticLighting, () => void show(false))
    scene.onBeforeCameraRenderObservable.add(view => {
        if (shrubRenderer && StaticsManager.shrubs.size && view instanceof ArcRotateCamera) {
            shrubRenderer.setWindCenter(view.target)
        }
    })
    controls.prepend(biomes.controls)
    const proceduralTrees = createProceduralTreePreview(scene, parent, parameters, () => void show(false))
    controls.insertBefore(proceduralTrees.controls, parameters.parentElement)
    let humanHouse: ReturnType<typeof createHumanHousePreview> | undefined
    let monsterGround: TransformNode | undefined
    biomes.setActive(false)
    for (const batch of [StoneBatch.prefab!, ...staticBatchPrefabs]) {
        Lights.addShadowCaster(batch.mesh, false)
    }
    const refreshBuildingBatches = () => {
        BuildingManager.renderBuildings()
        const floor = BuildingManager.floorBatch?.mesh
        if (floor) {
            // The asset viewer uses its own fill and back lights.
            Lights.unregisterSharedLightMesh(floor)
            floor._resyncLightSources()
        }
    }
    const clear = () => {
        generation++
        stopBloodLust()
        bloodLust.hidden = true
        allies.forEach(releaseMonster)
        allies.length = 0
        clearBowPreview()
        sizeComparison.parentElement!.hidden = true
        shornSheep.parentElement!.hidden = true
        comparison?.removeFromView()
        const showMonsterGround = tab === 'Monsters' || tab === 'Weapon Effects'
        if (showMonsterGround) monsterGround ??= createMonsterPreviewGround(scene, ground)
        monsterGround?.setEnabled(showMonsterGround)
        ground.setEnabled(tab === 'Postava')
        proceduralTrees.clear()
        if (humanHouse) {
            humanHouse.clear()
            humanHouse.controls.hidden = true
        }
        shrubRenderer?.rebuild([])
        proceduralTrees.controls.hidden = true
        parent.rotation.y = 0
        clips.forEach(([, clip]) => clip.stop())
        clearMonsterAttackEffects(scene)
        attackPreviewEffect = undefined
        attackPreviewFrame = -1
        if (monster) {
            releaseMonster(monster)
            monster = null
        }
        clips = []
        trailClip = null
        equipmentEditor.refresh(null)
        staticContact?.clear()
        StoneBatch.clear()
        StaticsManager.primitiveCamp?.clear()
        StaticsManager.primitiveCamp?.flush()
        StaticFireBatches.clear()
        StaticFireBatches.flush()
        for (const batch of staticBatches) {
            batch.clear()
            batch.flush()
        }
        WorldRenderer.snowCoverMask.clear()
        StaticsManager.allStatics.forEach(obj => { obj.onHidden(); obj.prefab?.clearMatrices(); obj.dispose() })
        StaticFireParticleManager.flush()
        StaticsManager.allStatics = []
        StaticsManager.staticsByTile.clear()
        StaticsManager.dirtyStaticTiles.clear()
        StaticsManager.staticsByType.clear()
        StaticsManager.fireplaces.clear()
        StaticsManager.visibleStatics = []
        StaticsManager.shrubs.clear()
        StaticsManager.collisionGrid.clear()
        StaticsManager.walkableObjectsByTile.clear()
        StaticsManager.benchesByTile.clear()
        StaticsManager.dungeonEntrances.clear()
        BuildingManager.buildings.forEach(b => b.dispose())
        BuildingManager.buildings.clear()
        BuildingManager.floorTiles.clear()
        BuildingManager.collisionTiles.clear()
        refreshBuildingBatches()
        buffers().forEach(b => { b.clearMatrices(); b.setThinInstanceBuffers(); b.mesh.setEnabled(false) })
    }
    const entries = () => tab === 'Statics'
        ? [...Object.entries(TREE_SPECIES).map(([kind, species]) => ({id: 'lowpoly:' + kind, name: species.name})),
            ...Array.from(StaticObjectsCodebook.values(), v => ({id: String(v.type), name: v.name}))]
        : tab === 'Buildings' ? ['Human House', 'Human Shelter', 'Mausoleum', 'Cabin'].map((name, i) => ({id: String(i + 1), name}))
        : [...Object.entries(MonsterTypes).map(([key, type]) => ({
            id: String(type.id),
            name: monsterNames[type.id] ?? key.toLowerCase().replace(/(^|_)([a-z])/g, (_, prefix, letter) => (prefix ? ' ' : '') + letter.toUpperCase()),
        })), {id: String(wightPreviewType.id), name: wightPreviewType.name}]
    const play = (blend = false) => {
        monster?.weaponEquipItem?.setWeaponTrailEnabled(false)
        clearBowPreview()
        trailClip = null
        clearMonsterAttackEffects(scene)
        attackPreviewFrame = -1
        const target = clips[Number(animation.value)]?.[1]
        attackPreviewEffect = target && monster
            ? target === monster.venomSpitAnim ? 'venomSpit' : monster.attackAnims.includes(target) ? monster.type.attackEffect : undefined
            : undefined
        const movementSpeed = monster?.getMovementAnimationSpeed(target) ?? 1
        let speed = movementSpeed
        if (target && monster?.type.bowTiming && target === monster.attackBowAnim) {
            const duration = monster.type === MonsterTypes.PALE_WATCHER ? PALE_WATCHER_ATTACK_MS : KOBOLD_HUNTER_ATTACK_MS
            const aim = duration * MONSTER_ATTACK_IMPACT_PROGRESS - 1000 * bowTargetX * monster.template.scale.x / Arrow.SPEED
            speed = getMonsterAttackAnimationSpeed(target, aim, monster.type.bowTiming.release)
        } else if (target && (attackPreviewEffect || target.meleeImpactOffset !== undefined)) {
            const duration = monster?.type.group === MonsterGroups.PALE
                ? (monster.weaponEquipItem?.type.id === EquipSlotModelsCb.PALE_GREATSWORD.modelId ? PALE_GREATSWORD_ATTACK_MS : PALE_MELEE_ATTACK_MS)
                : attackPreviewDuration
            speed = getMonsterAttackAnimationSpeed(target, duration)
        }
        if (attackPreviewEffect && monster && blend) {
            // A three-quarter view keeps both the fangs and the end of the short arc in frame.
            const profile = MonsterAttackEffects[attackPreviewEffect]
            const center = profile.previewTarget.scale(0.52)
            center.y = Math.max(0.37, profile.previewTarget.y)
            camera.alpha = profile.previewCameraAlpha
            camera.target.copyFrom(Vector3.TransformCoordinates(center, monster.node.computeWorldMatrix(true)))
            if (sizeComparison.checked) {
                camera.target.y = Math.max(.92, camera.target.y)
                camera.radius = Math.max(camera.radius, profile.previewCameraRadius)
            } else {
                camera.radius = profile.previewCameraRadius
            }
        }
        if (blend && target && clips.some(([, clip]) => clip.running)) {
            clips.forEach(([, clip]) => {
                if (clip !== target && clip.running) clip.fadeOut(target, speed)
            })
            if (target.running) target.fadeIn()
            else target.start(true, speed, loop.checked)
            return
        }
        clips.forEach(([, clip]) => clip.stop())
        target?.start(false, speed, loop.checked)
    }
    const refreshMonsterClips = (monster: MonsterModel) => {
        const type = monster.type
        const koboldRig = MonsterCodebook.usesKoboldRig(type.templateId)
        const isBat = type.group === MonsterGroups.BATS
        const isRat = type.group === MonsterGroups.GIANT_RATS
        const isDeer = type.group === MonsterGroups.DEERS
        const isWolf = type.group === MonsterGroups.WOLVES
        const skeletonRig = monster.template.assetFolder === 'skeletons'
        const availableClips: [string, MeshAnimation | undefined][] = [
            [isBat ? 'Hover' : 'Idle', monster.weaponIdleAnim ?? monster.idleAnim],
            ['Combat Idle', monster.combatIdleAnim],
            [isBat ? 'Flight' : isDeer && !monster.runAnim ? 'Run' : isWolf ? 'Trot' : 'Walk', monster.walkAnim],
            ['Run', monster.runAnim],
            ...(isDeer ? [] : monster.attackAnims).map((clip, i): [string, MeshAnimation] => [
                isRat || isBat || isWolf || koboldRig || skeletonRig
                    ? clip.animation.name.replace(/_\d+$/, '')
                    : 'Attack ' + (i + 1),
                clip,
            ]),
            ...monster.spearAttackAnims.map((clip): [string, MeshAnimation] => [clip.animation.name.replace(/_\d+$/, ''), clip]),
            ['Bow', monster.attackBowAnim],
            ['Venom Spit', monster.venomSpitAnim],
            [isRat ? 'Death Tuck' : isBat ? 'Fall' : koboldRig ? 'Fall Back' : 'Death', monster.deadAnim],
            [isRat ? 'Death Splay' : 'Death 2', monster.alternateDeadAnim],
        ]
        clips = availableClips.filter((entry): entry is [string, MeshAnimation] => entry[1] != null)
        animation.replaceChildren(...clips.map(([name], i) => new Option(name, String(i))))
    }

    let savedShield = ''
    const updateWeapon = () => {
        if (!monster?.rhandBone) return
        clearBowPreview()
        if (monster.weaponEquipItem) {
            EquipManager.removeEquippedItem(monster.weaponEquipItem)
            monster.disposeWeaponTrail()
            monster.equipSet.delete(monster.weaponEquipItem)
            monster.weaponEquipItem = null
        }
        trailClip = null
        if (weapon.value) {
            const id = Number(weapon.value)
            let grip = monster.type.group === MonsterGroups.PALE ? monster.type.weapon : null
            if (MonsterCodebook.usesKoboldRig(monster.type.templateId)) {
                grip = !monster.type.weapon?.ids.includes(id) && monster.getRhandBone(id) === monster.rhandBone
                    ? MonsterTypes.KOBOLD.weapon : monster.type.weapon
            }
            MonsterCodebook.equipWeapon(monster, id, grip)
        }
        updateWeaponElement()
        if (monster.type.templateId === MonsterTemplates.PALE_SOLDIER.id) {
            if (!weapon.value) MonsterBonesAnims.setPaleSoldierWeapon(monster)
            const twoHanded = Number(weapon.value) === EquipSlotModelsCb.PALE_GREATSWORD.modelId
            if (twoHanded !== shield.disabled) {
                if (twoHanded) savedShield = shield.value
                shield.value = twoHanded ? '' : savedShield
                shield.disabled = twoHanded
                updateShield()
            }
            clips.forEach(([, clip]) => clip.stop())
            refreshMonsterClips(monster)
            animation.value = String(clips.findIndex(([, clip]) => clip === monster?.attackAnims[0]))
            play()
        }
        equipmentEditor.refresh(monster)
    }
    const updateShield = () => {
        if (!monster?.lhandBone) return
        if (monster.shieldEquipItem) {
            EquipManager.removeEquippedItem(monster.shieldEquipItem)
            monster.equipSet.delete(monster.shieldEquipItem)
            monster.shieldEquipItem = null
        }
        if (shield.value) {
            const id = Number(shield.value)
            const grip = monster.type.shield?.ids.includes(id) ? monster.type.shield : null
            monster.assignShield(id, grip?.mat ?? 0, grip?.scale ?? Vector3.One(), grip?.rotation ?? null, grip?.position ?? null)
        }
        equipmentEditor.refresh(monster)
    }
    registerMonsterEquipmentModels(EquipManager.itemTypes, scene)
    weapon.add(new Option('Bez zbraně', ''))
    const paleOptions = document.createElement('optgroup')
    paleOptions.label = 'Pale'
    weapon.add(paleOptions)
    for (const model of [...Object.values(WeaponModelsCb), ...PrimitiveWeaponModels]) {
        weapon.add(new Option(model.model, String(model.id)))
    }
    shield.add(new Option('Bez štítu', ''))
    shield.add(new Option(PaleShieldModel.model, String(PaleShieldModel.id)))
    shield.add(new Option('shield', String(EquipSlotModelsCb.SHIELD.modelId)))
    shield.add(new Option(PrimitiveShieldModel.model, String(PrimitiveShieldModel.id)))
    const show = async (reset: boolean, roofTone?: RoofTileTone) => {
        clear()
        const current = generation
        savePreview()
        error.textContent = ''
        const species = tab === 'Statics' && choice.value.startsWith('lowpoly:') ? choice.value.slice(8) as TreeSpecies : undefined
        if (tab === 'Statics' || tab === 'Buildings') {
            biomes.pairRows(!!species && proceduralTrees.comparing(species))
            biomes.labelPlots()
        }
        if (!choice.value) return
        try {
            const id = Number(choice.value)
            const monsterType = tab === 'Monsters'
                ? (id === wightPreviewType.id ? wightPreviewType : MonsterCodebook.getMonsterTypeById(id)) : undefined
            const isKobold = id === MonsterTypes.KOBOLD.id
            const isStoneWall = tab === 'Statics' && id === 210
            const isHumanHouse = tab === 'Buildings' && id === 1
            const isHumanShelter = tab === 'Buildings' && id === 2
            proceduralTrees.controls.hidden = !species
            if (reset && species) proceduralTrees.restore(species)
            else if (reset && isStoneWall) parameters.value = JSON.stringify({type: id, name: StaticObjectsCodebook.get(id)!.name, meta: {}}, null, 2)
            else if (reset && tab === 'Statics' && id === 208) parameters.value = JSON.stringify({
                ...StaticObjectsCodebook.get(id), meta: {orientation: 'Z', length: 2},
            }, null, 2)
            else if (reset && isHumanHouse) parameters.value = JSON.stringify(humanHouseDefaults, null, 2)
            else if (reset && isHumanShelter) parameters.value = JSON.stringify(humanShelterDefaults, null, 2)
            else if (reset && tab === 'Statics') {
                const meta = id === 403 ? { bannerIndex: 0 } : id === 301 ? { facing: '+Z', fur: true } : { facing: '+Z' }
                parameters.value = JSON.stringify({ ...StaticObjectsCodebook.get(id), meta }, null, 2)
            } else if (reset) parameters.value = JSON.stringify(tab === 'Buildings' ? { facing: '+Z', doorOpen: false }
                : { ...monsterType }, null, 2)
            const data = JSON.parse(parameters.value)
            if (roofTone) {
                data.roofTone = roofTone
                parameters.value = JSON.stringify(data, null, 2)
            }
            if (tab === 'Statics') {
                if (humanRemains.has(id)) {
                    await StaticsManager.remains!.load()
                    if (current !== generation) return
                }
                const lantern = id === 263 ? EquipManager.getItemType(lanternTool.modelId) : undefined
                if (lantern && !lantern.mesh) {
                    await EquipManager.requestModel(lantern)
                    if (current !== generation) return
                }
                const useContact = !Settings.isDetalLevelLow()
                WorldRenderer.staticTerrainContact = useContact ? staticContact : null
                WorldRenderer.block1!.mesh.material = useContact ? contactMaterial : Materials.blockMat1!
                StoneBatch.setSnowContactEnabled(Settings.isDetalLevelHigh())
                StaticPrisms.refreshGeometry()
                for (const {batch} of [...taperedBlockBatches, ...staticShapeBatches]) {
                    if ('setTerrainContactEnabled' in batch) batch.setTerrainContactEnabled(useContact)
                }
                for (const {batch} of masonryBatches) batch.setTopWeatheringEnabled(Settings.isDetalLevelHigh())
                biomes.prepareTerrain()
                const wallAlongX = data.meta?.orientation === 'X'
                const specimen = species && proceduralTrees.render(species, data, biomes.slots)
                for (const {x, z} of species ? [] : biomes.slots) {
                    if (isStoneWall) {
                        // The last tile of the long arm becomes the corner through the normal wall resolver.
                        for (let offset = -2; offset <= 2; offset++) {
                            StaticsManager.addObject({tp: id, x: x + (wallAlongX ? offset : 0),
                                z: z + (wallAlongX ? 0 : offset), meta: data.meta, tmp: true}, false)
                        }
                        const corner = StaticsManager.allStatics.at(-1)
                        if (corner instanceof StoneWall) corner.previewHeightOffset = 0.5
                        for (let offset = 1; offset <= 2; offset++) {
                            StaticsManager.addObject({tp: id, x: x + (wallAlongX ? 2 : -offset),
                                z: z + (wallAlongX ? -offset : 2),
                                meta: {...data.meta, orientation: wallAlongX ? 'Z' : 'X'}, tmp: true}, false)
                        }
                        for (const [step, height] of [[3, 0.5], [4, 0.25]]) {
                            StaticsManager.addObject({tp: id, x: x - (wallAlongX ? step : 0),
                                z: z - (wallAlongX ? 0 : step), meta: {...data.meta, height}, tmp: true}, false)
                            StaticsManager.addObject({tp: id, x: x + (wallAlongX ? 2 : -step),
                                z: z + (wallAlongX ? -step : 2),
                                meta: {...data.meta, height, orientation: wallAlongX ? 'Z' : 'X'}, tmp: true}, false)
                        }
                    } else {
                        StaticsManager.addObject({tp: id, x, z, meta: data.meta, tmp: true}, false)
                    }
                }
                const map = WorldDataManager.getBlockMap()
                WorldRenderer.snowCoverMask = createEntranceSnowCoverMask(StaticsManager.dungeonEntrances, map.length)
                StaticsManager.resolveStackedStaticPositions()
                StaticsManager.visibleStatics = StaticsManager.allStatics
                StaticsManager.renderObjects(true)
                StaticsManager.primitiveCamp?.flush()
                const foliage: TreePlacement[] = []
                const shrubSnow: TreeSnowFootprint[] = []
                const detail = Settings.detailLevel.name as TreeSurfaceDetail
                const shadows = Settings.isShadowsEnabled()
                for (const shrub of StaticsManager.shrubs) {
                    shrub.appendPlacements(foliage, detail, shadows)
                    const foot = shrub.getSnowFootprint(map, WorldRenderer.snowCoverMask)
                    if (foot) shrubSnow.push(foot)
                }
                if (foliage.length) {
                    shrubRenderer ??= new TreeRenderer(scene, parent,
                        (mesh, _, shadowOnly) => { if (shadowOnly) Lights.shadow?.addShadowCaster(mesh, false) },
                        (mesh, _, shadowOnly) => { if (shadowOnly) Lights.shadow?.removeShadowCaster(mesh, false) })
                    shrubRenderer.setSurfaceDetail(detail, ALL_TREE_SHADER_FEATURES & ~TREE_SHADER.reveal)
                    shrubRenderer.rebuild(foliage)
                }
                const obj = StaticsManager.allStatics[0]
                if (reset && obj && 'status' in obj) {
                    data.meta = obj.status ?? data.meta
                    parameters.value = JSON.stringify(data, null, 2)
                }
                const batches = new Set(buffers())
                for (const staticObject of StaticsManager.allStatics) {
                    if (staticObject.prefab && !staticBatchPrefabs.has(staticObject.prefab)) batches.add(staticObject.prefab)
                }
                batches.forEach(batch => {
                    batch.setThinInstanceBuffers()
                    batch.mesh.setEnabled(batch.matrices.length > 0)
                })
                WorldRenderer.staticTerrainContact?.upload(WorldRenderer.block1!.mesh, WorldRenderer.block1!.matrices.length)
                StoneBatch.flush()
                for (const batch of staticBatches) batch.flush()
                biomes.renderTerrain(specimen?.footprints, specimen?.snowFootprints ?? shrubSnow)
                if (specimen) biomes.labelPlots(specimen.labels)
                else {
                    for (const prefab of staticBatchPrefabs) batches.add(prefab)
                    batches.add(StaticFireBatches.torchBodies!)
                    const counts = countStaticPlotTriangles(biomes.slots, batches, foliage)
                    // Each stand uses one equipment instance outside the static prefabs.
                    if (lantern?.mesh) {
                        const triangles = lantern.mesh.getTotalIndices() / 3
                        counts.forEach((_, i) => counts[i] += triangles)
                    }
                    biomes.labelPlots(counts.map(count => (isStoneWall ? 'Sestava · ' : '') + count.toLocaleString('cs-CZ') + ' △'))
                }
                if (specimen) {
                    biomes.frame(specimen.height * .46, Math.min(18, Math.max(8, specimen.height * 1.87, specimen.width * 4.15)),
                        reset || specimen.recenter)
                } else if (obj && StaticsManager.shrubs.size) {
                    biomes.frame(.65, 3.5 + 1.4 * obj.getSize(), reset, obj.renderPosition.x - obj.position.x, obj.renderPosition.z - obj.position.z)
                } else if (obj?.type === 338) {
                    biomes.frame(4.4, 18, reset)
                } else if (obj?.type === 281) {
                    biomes.frame(1.6, 9, reset, obj.renderPosition.x - obj.position.x, obj.renderPosition.z - obj.position.z)
                } else if (obj?.type === 301) {
                    biomes.frame(0.31, 3.2, reset, obj.renderPosition.x - obj.position.x, obj.renderPosition.z - obj.position.z)
                } else if (obj?.type === 307 || obj?.type === 311) {
                    biomes.frame(obj.type === 307 ? .47 : .24, obj.type === 307 ? 2.45 : 1.95, reset)
                } else if (isStoneWall) {
                    biomes.frame(0.65, 12, reset, wallAlongX ? -1 : -2, wallAlongX ? -2 : -1)
                } else {
                    biomes.frame(0.65, 7, reset)
                }
            } else if (tab === 'Buildings') {
                biomes.prepareTerrain()
                if (isHumanHouse || isHumanShelter) {
                    if (!humanHouse) {
                        humanHouse = createHumanHousePreview(scene, parent, tone => void show(false, tone))
                        controls.insertBefore(humanHouse.controls, parameters.parentElement)
                    }
                    humanHouse.controls.hidden = false
                    const house = humanHouse.render(data, biomes.slots, roof.checked, isHumanShelter)
                    biomes.renderTerrain(house.footprints)
                    biomes.labelPlots(house.triangles.map(count => count.toLocaleString('cs-CZ') + ' △'))
                    if (reset) {
                        camera.alpha = 2.22 - house.yaw
                        camera.beta = 0.94
                    }
                    biomes.frame(house.ridgeY * 0.49, Math.max(10.6, house.width * 1.95, house.depth * 1.95), reset)
                } else {
                    BuildingManager.syncPreviewDetail()
                    for (const [index, {x, z}] of biomes.slots.entries()) {
                        const turned = data.facing === '+X' || data.facing === '-X'
                        const width = 4
                        const depth = id === 3 ? 4 : 3
                        BuildingManager.addBuilding({...data, id: index + 1, tp: id,
                            x: x - Math.floor(((turned ? depth : width) - 1) / 2),
                            z: z - Math.floor(((turned ? width : depth) - 1) / 2)})
                    }
                    BuildingManager.houseVisibility!.view.x = roof.checked ? 0 : 1
                    refreshBuildingBatches()
                    const paving = (BuildingManager.floorBatch?.mesh.getTotalIndices() ?? 0) / 3
                    biomes.labelPlots(biomes.slots.map((_, index) => {
                        const building = BuildingManager.buildings.get(index + 1)
                        if (!(building instanceof HumanHouseView)) return ''
                        const count = buildingTriangles(building.layout, BuildingManager.humanHouses!)
                            + building.floor.paving.length * paving
                        return count.toLocaleString('cs-CZ') + ' △'
                    }))
                    biomes.renderTerrain()
                    biomes.frame(1.35, 10, reset)
                }
            } else {
                const type = monsterType!
                if (!MonsterLoader.monsterTemplates.has(type.templateId)) {
                    const template = type === wightPreviewType ? wightPreviewTemplate : Object.values(MonsterTemplates).find(v => v.id === type.templateId)!
                    await MonsterLoader.loadMonsterMesh(template)
                }
                const isLeader = type === MonsterTypes.KOBOLD_PACK_LEADER
                if (isLeader && pack.checked && !MonsterLoader.monsterTemplates.has(MonsterTemplates.KOBOLD.id)) {
                    await MonsterLoader.loadMonsterMesh(MonsterTemplates.KOBOLD)
                }
                if (current !== generation) return
                monster = createMonster(type, -1)
                if (isLeader && pack.checked) {
                    for (const side of [-1, 1]) {
                        const ally = createMonster(MonsterTypes.KOBOLD, -2 - allies.length,
                            side < 0 ? EquipSlotModelsCb.PRIMITIVE_MACE.modelId : EquipSlotModelsCb.PRIMITIVE_AXE.modelId)
                        allies.push(ally)
                        ally.node.position.set(side * 1.32 - .36, 0, side * 1.09 + .43)
                        ally.idleAnim?.start(false, 1 + side * .06, true)
                    }
                }
                bloodLust.hidden = !isLeader
                refreshMonsterClips(monster)
                if (type === MonsterTypes.SKELETON_FIGHTER) {
                    animation.value = String(clips.findIndex(([, clip]) => clip === monster?.attackAnims[0]))
                }
                weapon.disabled = !monster.rhandBone
                const paleVariants = MonsterGroups.PALE.getAllTypes().filter(pale => pale.templateId === type.templateId)
                const matching = PaleWeaponModels.filter(model => paleVariants.some(pale => pale.weapon?.ids.includes(model.id)))
                paleOptions.replaceChildren(...matching.map(model => new Option(model.model, String(model.id))))
                paleOptions.hidden = !matching.length
                weapon.value = String(monster.weaponEquipItem?.type.id ?? '')
                weaponElement.value = 'auto'
                updateWeaponElement()
                const twoHanded = monster.weaponEquipItem?.type.id === EquipSlotModelsCb.PALE_GREATSWORD.modelId
                shield.disabled = !monster.lhandBone || twoHanded
                savedShield = twoHanded ? String(PaleShieldModel.id) : ''
                shield.value = String(monster.shieldEquipItem?.type.id ?? '')
                equipmentEditor.refresh(monster)
                play()
                if (type === MonsterTypes.KOBOLD_HUNTER) camera.alpha = -Math.PI * .33
                // In the relaxed pose a frontal view lines up the bowstring with the limbs.
                else if (type === MonsterTypes.PALE_WATCHER) camera.alpha = -Math.PI * .45
                else if (isKobold || isLeader || sizeComparison.checked) camera.alpha = -Math.PI * .28
                sizeComparison.parentElement!.hidden = allies.length > 0
                shornSheep.checked = false
                shornSheep.parentElement!.hidden = !monster.template.shornAppearance
                void updateSizeComparison()
            }
            if (tab !== 'Statics' && tab !== 'Buildings') rotatePreview()
        } catch (e) { error.textContent = String(e); console.error(e) }
    }
    const list = (restore = false) => {
        choice.replaceChildren(...entries().filter(v => (v.name + ' ' + v.id).toLowerCase().includes(search.value.toLowerCase()))
            .map(v => new Option(v.id.startsWith('lowpoly:') ? v.name : v.id + ' · ' + v.name, v.id)))
        if (tab === 'Buildings' && choice.options.length) choice.selectedIndex = 0
        if (restore && saved.tab === tab && Array.from(choice.options).some(o => o.value === saved.choice)) choice.value = saved.choice!
        if (restore && tab === 'Monsters' && !(saved.tab === tab && choice.value === saved.choice)) {
            choice.value = String(MonsterTypes.SKELETON_FIGHTER.id)
        }
        void show(true)
    }
    for (const name of ['Postava', 'Weapon Effects', 'Statics', 'Buildings', 'Monsters', 'Terrain', 'Indoor', 'Primitive Camp']) {
        const button = document.createElement('button')
        button.textContent = name
        button.onclick = () => {
            const isIndoor = name === 'Indoor'
            const isCamp = name === 'Primitive Camp'
            const isWeaponEffects = name === 'Weapon Effects'
            if ((isIndoor || isCamp) && tab === name) return
            if (!isWeaponEffects) {
                weaponEffects.setActive(false)
                configureSpellGlowLayer(scene, name === 'Monsters')
            }
            indoor.setActive(false)
            camp.setActive(false)
            tab = name; clear()
            const character = getCharacter()
            const showsCharacter = name === 'Postava' || isIndoor || isWeaponEffects
            character.node.setEnabled(showsCharacter)
            character.equipSet.forEach(item => { if (showsCharacter) EquipManager.addEquippedItem(item); else EquipManager.removeEquippedItem(item) })
            characterControls.hidden = name !== 'Postava'; controls.hidden = name === 'Postava' || name === 'Terrain' || isIndoor || isCamp || isWeaponEffects
            tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === button)))
            roof.parentElement!.hidden = name !== 'Buildings'
            get('assetMotion').hidden = name !== 'Monsters'
            get('assetApply').hidden = name === 'Monsters'
            parameters.readOnly = name === 'Monsters'
            search.value = ''
            const usesBiomes = name === 'Statics' || name === 'Buildings'
            if (!usesBiomes) biomes.setActive(false)
            terrain.setActive(name === 'Terrain')
            if (usesBiomes) biomes.setActive(true)
            if (isWeaponEffects) weaponEffects.setActive(true)
            indoor.setActive(isIndoor)
            camp.setActive(isCamp)
            rotationControl.hidden = name === 'Terrain' || isIndoor || isCamp || usesBiomes || isWeaponEffects
            hint.textContent = name === 'Terrain' ? 'Pravým tlačítkem posouvej · kolečkem přibližuj' : assetHint
            if (isCamp) hint.textContent = `Frostmere Isle · ${FROSTMERE_CAMP.x} / ${FROSTMERE_CAMP.z}`
            if (isIndoor) hint.textContent = 'Levým kliknutím jdi · tažením otáčej · pravým posouvej · kolečkem přibližuj'
            if (controls.hidden) savePreview()
            else list(true)
            if (name === 'Postava') {camera.target.set(0, 1.05, 0); camera.radius = 3.45; rotatePreview()}
        }
        button.setAttribute('aria-pressed', String(name === tab))
        tabs.append(button)
    }
    clear()
    camera.upperRadiusLimit = 40
    search.oninput = () => list()
    choice.onchange = () => void show(true)
    get('assetApply').onclick = () => void show(false)
    roof.onchange = () => {
        if (tab === 'Buildings' && (choice.value === '1' || choice.value === '2')) humanHouse?.setView(roof.checked)
        else BuildingManager.houseVisibility!.view.x = roof.checked ? 0 : 1
    }
    animation.onchange = () => {
        Engine.audioEngine?.unlock()
        play(true)
    }
    loop.onchange = () => play()
    get('assetPlay').onclick = () => {
        Engine.audioEngine?.unlock()
        play()
    }
    weapon.onchange = updateWeapon
    weaponElement.onchange = () => {
        updateWeaponElement()
        play()
    }
    shield.onchange = updateShield
    sizeComparison.onchange = () => void updateSizeComparison()
    shornSheep.onchange = () => {
        if (!monster?.template.shornAppearance) return
        monster.parent.woolReadyAt = shornSheep.checked ? Infinity : 0
    }
    weaponTrail.onchange = () => {
        if (weaponTrail.checked) return
        monster?.weaponEquipItem?.stopWeaponTrailImmediately()
        trailClip = null
    }
    const savedTab = Array.from(tabs.querySelectorAll('button')).find(b => b.textContent === saved.tab)
    savedTab?.click()
    rotationOutput.value = rotationSlider.value + '°'
    let weaponBoundsMesh: LinesMesh | undefined
    const weaponBoundsPositions = new Float32Array(8 * 3)
    const weaponBoundsCorner = Vector3.Zero()
    scene.onBeforeActiveMeshesEvaluationObservable.add(() => {
        const item = tab === 'Postava' && showWeaponBounds.checked ? getCharacter().weaponEquipItem : null
        const mesh = item?.type.mesh
        const bounds = item?.type.weaponBoundsInMesh
        if (!item || !mesh?.isEnabled() || !bounds) {
            weaponBoundsMesh?.setEnabled(false)
            return
        }

        const meshWorld = mesh.getWorldMatrix()
        for (const [index, corner] of bounds.vectorsWorld.entries()) {
            item.transformMeshPointToRef(corner, weaponBoundsCorner)
            Vector3.TransformCoordinatesToRef(weaponBoundsCorner, meshWorld, weaponBoundsCorner)
            weaponBoundsCorner.toArray(weaponBoundsPositions, index * 3)
        }

        if (!weaponBoundsMesh) {
            weaponBoundsMesh = new LinesMesh('characterWeaponBounds', scene)
            weaponBoundsMesh.color = new Color3(0.25, 1, 0.8)
            weaponBoundsMesh.isPickable = false
            weaponBoundsMesh.alwaysSelectAsActiveMesh = true
            const data = new VertexData()
            data.positions = weaponBoundsPositions
            // Edges in Babylon's BoundingBox.vectorsWorld corner order.
            data.indices = [0, 2, 2, 5, 5, 3, 3, 0, 4, 7, 7, 1, 1, 6, 6, 4, 0, 4, 2, 7, 5, 1, 3, 6]
            data.applyToMesh(weaponBoundsMesh, true)
        } else {
            weaponBoundsMesh.updateVerticesData(VertexBuffer.PositionKind, weaponBoundsPositions)
            weaponBoundsMesh.setEnabled(true)
        }
    })
    const preparePose = (model: MonsterModel) => {
        model.worldMatrix.copyFrom(model.mesh.computeWorldMatrix(true))
        model.worldMatrix.decompose(undefined, model.rotationQuaternion, undefined)
        model.skeleton.prepare()
    }
    scene.onBeforeRenderObservable.add(() => {
        if (!monster) return
        if (monster.template.shornAppearance) monster.updateDistanceLod()
        Renderer.animationSpeedRatio = Math.min(scene.getEngine().getDeltaTime(), 100) / (1000 / 60)
        clips.forEach(([, clip]) => clip.onAnimFrame())
        const clip = clips[Number(animation.value)]?.[1]
        const item = monster.weaponEquipItem
        const melee = clip?.running && (monster.attackAnims.includes(clip) || monster.spearAttackAnims.includes(clip))
        const localFrame = clip?.running ? clip.actualFrame % (clip.toFrame - clip.fromFrame) : 0
        const element = clip && (clip === monster.deadAnim || clip === monster.alternateDeadAnim) ? undefined : previewElement
        let charge: number | undefined
        if (melee && element) {
            const duration = clip.meleeImpactOffset === undefined ? clip.toFrame - clip.fromFrame
                : clip.meleeImpactOffset / MONSTER_ATTACK_IMPACT_PROGRESS
            if (localFrame <= duration) charge = localFrame / duration
        }
        if (weaponTrail.checked && item?.type.cbData.weaponTipPosition && melee) {
            if (trailClip !== clip || localFrame < trailFrame) item.setWeaponTrailEnabled(true)
            trailClip = clip
            trailFrame = localFrame
        } else if (trailClip) {
            item?.setWeaponTrailEnabled(false)
            trailClip = null
        }
        for (const ally of allies) {
            ally.idleAnim?.onAnimFrame()
            preparePose(ally)
            ally.equipSet.forEach(item => item.onFrame())
        }
        preparePose(monster)
        if (bloodLustEffect) {
            const elapsed = (performance.now() - castAt) / 1000
            const remaining = bloodLustSeconds - elapsed
            if (remaining <= 0) stopBloodLust()
            else {
                const label = Math.ceil(remaining) + ' s'
                if (countdown.value !== label) countdown.value = label
                bloodLustEffect.update(elapsed, remaining, symbol(), after.value === 'feet')
            }
        }
        const bow = monster.type.bowTiming
        const now = Date.now()
        if (bow && clip?.running && clip === monster.attackBowAnim && item
            && (monster.type === MonsterTypes.PALE_WATCHER ? supportsPaleBow(item.type.id) : item.bone === monster.bowRhandBone)) {
            const frame = clip.fromFrame + localFrame
            if (frame < bowPreviewFrame) clearBowPreview()
            if (frame <= bow.release) charge = localFrame / (bow.release - clip.fromFrame) * BOW_LIGHTNING_RELEASE_PROGRESS
            // Keep the particle lead-in synchronized to the animation even when preview frames are slow.
            const releaseAt = now + Math.max(0, bow.release - frame) / (clip.speed * .06)
            if (bowPreviewFrame < bow.grab && frame >= bow.grab) {
                if (ArrowsManager.mesh?.getScene() !== scene) ArrowsManager.initialize()
                const target = element && comparison?.model?.isEnabled()
                    ? {pos: comparison.node.getAbsolutePosition().clone(), getModelHeight: () => 2}
                    : {pos: Vector3.TransformCoordinates(new Vector3(bowTargetX, .41, 0), monster.node.getWorldMatrix()), getModelHeight: () => 1.4}
                bowArrow = new Arrow(monster.parent, target, releaseAt, undefined, false, undefined, element)
                bowArrow.assignHandNode(monster.lhandNode, bow.arrowScale, 'world', bow.lengthScale)
            }
            if (bowArrow && !bowArrow.startedFlying) bowArrow.flyStartTime = releaseAt
            bowPreviewFrame = frame
        }
        const combatOnly = monster.type.weapon?.elementOnlyInCombat && weaponElement.value === 'auto'
        const combatPose = melee || (clip?.running && (clip === monster.combatIdleAnim || clip === monster.attackBowAnim))
        item?.setWeaponEffect(!combatOnly || combatPose ? element : undefined, charge)
        if (bowArrow) {
            bowArrow.onFrame(now, bowArrow.startedFlying ? Renderer.animationSpeedRatio / 60 : 0)
            if (bowArrow.disposed) {
                if (element && bowArrow.startedFlying) {
                    const pos = bowArrow.endPosFixed
                    const target = {id: -1, pos, insideView: true, getModelHeight: () => 0, getBoxSize: () => 0,
                        getEffectAnchorNode: () => null, isEffectVisible: () => true}
                    bowImpact = new ElementalWeaponImpactEffect(scene, target, bowArrow.startPosFixed, element,
                        bowArrow.getLightningOrigin(), () => monsterGround?.position.y)
                    bowImpact.onStart(now)
                }
                bowArrow = undefined
            }
        }
        if (bowImpact?.isFinished(now)) {
            bowImpact.onEnd()
            bowImpact = undefined
        }
        bowImpact?.onUpdate(now)
        if (clip?.running && attackPreviewEffect) {
            const length = clip.toFrame - clip.fromFrame
            const frame = clip.actualFrame % length
            if (attackPreviewFrame < 0 || frame < attackPreviewFrame) {
                const model = monster
                const kind = attackPreviewEffect
                const isLightning = kind === 'batLightning'
                const {previewTarget} = MonsterAttackEffects[kind]
                new MonsterAttackEffect(scene, kind, attackPreviewDuration, {
                    target: position => {
                        if (isLightning && comparison?.model?.isEnabled()) {
                            position.copyFrom(comparison.node.getAbsolutePosition())
                                .addInPlaceFromFloats(0, comparison.parent.getModelHeight() * 0.48, 0)
                        } else {
                            Vector3.TransformCoordinatesToRef(previewTarget, model.node.getWorldMatrix(), position)
                        }
                    },
                    mouth: (target, position, direction) => model.readAttackEffectMouth(kind, target, position, direction),
                    onLaunch: isLightning ? () => AudioManager.playMonsterAttack(MonsterAttackSoundTypes.LIGHTNING)
                        : kind === 'frostBite' ? () => AudioManager.playMonsterAttack(MonsterAttackSoundTypes.ICE) : undefined,
                    onImpact: isLightning ? () => {
                        if (comparison?.model?.isEnabled()) AudioManager.playWeaponHit(model.type.weaponSoundType, BodySoundTypes.HARD)
                    } : undefined,
                    groundHeight: () => monsterGround?.position.y,
                }, frame / length * attackPreviewDuration)
            }
            attackPreviewFrame = frame
        }
        monster.equipSet.forEach(item => item.onFrame())
        if (comparison?.model?.isEnabled()) {
            comparison.worldMatrix.copyFrom(comparison.model.computeWorldMatrix(true))
            comparison.skeleton?.prepare()
        }
    })
    return indoor.refreshCharacter
}
