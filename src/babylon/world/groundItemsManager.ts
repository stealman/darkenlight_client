import {
    Color3,
    Color4,
    Constants,
    Matrix,
    Mesh,
    MeshBuilder,
    PBRMaterial,
    Quaternion,
    Scene,
    Sprite,
    SpriteManager,
    Texture,
    Vector2,
    Vector3,
    VertexData
} from '@babylonjs/core'
import { ViewportManager } from '@/utils/viewport'
import { Item } from '@/data/items/item'
import { Utils } from '@/utils/utils'
import { EquipBatchMesh, EquipManager, type EquipItemType } from '@/babylon/item/equipManager'
import { Lights } from '@/babylon/scene/lights'
import { Renderer } from '@/babylon/scene/renderer'
import { inNameRange, NAME_FADE_GRACE_MS, NAME_PROBE_MS } from '@/babylon/scene/nameOcclusion'
import { AudioManager } from '@/babylon/audio/audioManager'
import { InventoryManager } from '@/data/inventoryManager'
import { MyPlayer } from '@/data/myPlayer'
import { StoryManager } from '@/data/storyManager'
import { GroundItemTO } from '@/network/messageIfs'
import { UiIconManager } from '@/gui/uiIconManager'
import { TEXTURED_ARMOR_MODEL_IDS } from '@/babylon/item/codebook/armorsModelsCb'
import { getArmorEquipScale } from '@/babylon/item/codebook/armorEquipScales'
import { Connector } from '@/network/connector'
import { PickItemMsg } from '@/network/messages'
import { PartyManager } from '@/data/partyManager'
import { CharacterActions } from '@/data/actions/characterActions'
import { CharacterManager } from '@/babylon/character/characterManager'
import { MonsterManager } from '@/babylon/monsters/monsterManager'
import { TerrainManager } from './terrainManager'
import type { CavernWorldRenderer } from './cavernWorldRenderer'
import { createGoldDropMeshes, GOLD_COINS_PER_DROP, GOLD_GLINT_START_ATTRIBUTE, GoldDropAnimation } from './goldDropMeshes'
import { warmUpWorldInstanceMaterials } from './worldInstanceBuffers'
import { groundPotion, loadPotionMeshes } from './groundPotions'
import {createJewelMeshes, jewelOffset} from './groundJewels'
import { trackSpellGlowMesh, untrackSpellGlowMesh } from '@/babylon/gfx/spellGlowLayer'
import {
    CHARACTER_COLLISION_WIDTH, GOLD_DROP_DURATION_MS, GOLD_PICKUP_DELAY_MS, GOLD_PICKUP_RANGE, GOLD_PILE_FOOTPRINT,
    ITEM_DROP_FOOTPRINT, ITEM_PICKUP_RANGE, PICKUP_MAX_HEIGHT_DIFFERENCE,
} from '@game/game/mechanics/constants'

const groundItemSurface = {min: 0, max: 0}
const MAX_OUTDOOR_CLEARANCE = .1
const GROUND_CLEARANCE = .006
const PICKUP_REQUEST_TIMEOUT_MS = 1000

function itemSurfaceY(x: number, z: number) {
    // Sample a point, including exact tile seams where the walk test uses a strict inequality.
    return Utils.calculateWalkYPos(x, z, 1, 1e-6, true, true)
}

const goldGlowColor = new Color3(.085, .052, .021)
const normalSpark = new Color3(.8, .6, .3)
const raritySparks = {
    green: new Color3(.24, 1, .42),
    blue: new Color3(.24, .64, 1),
}

function shouldAutoPickup(item: GroundItem) {
    if (item.gold) return true
    if (item.item?.cbType !== 'R') return false
    const id = item.item.cbId
    return (id >= 401 && id <= 410) || (id >= 51 && id <= 53)
}

function pickupRange(item: GroundItem) {
    return item.gold ? GOLD_PICKUP_RANGE : ITEM_PICKUP_RANGE
}

function withinPickupHeight(item: GroundItem, height: number) {
    return !!item.gold || Math.abs(height - item.pickupY) <= PICKUP_MAX_HEIGHT_DIFFERENCE
}

function pickupDistanceSquared(item: GroundItem, pos: Vector3, height = pos.y) {
    const dist = (pos.x - item.pos.x) ** 2 + (pos.z - item.pos.z) ** 2
    if (dist > pickupRange(item) ** 2 || !withinPickupHeight(item, height)) return Infinity
    return dist
}

export const GroundItemsManager = {
    scene: null as Scene | null,
    itemTypes: new Map<EquipItemType, GroundItemType>(),
    potionTypes: new Map<number, GroundItemType>(),
    jewelTypes: new Map<string, GroundItemType>(),
    activeTypes: new Set<GroundItemType>(),
    pendingTypes: new Set<EquipItemType>(),
    flatItemTypes: new Map<string, GroundFlatItemType>(),
    goldTypes: null as {pile: GroundItemType, coin: GroundItemType, shadow: GroundItemType, glint: Mesh} | null,
    goldGlintStarts: new Float32Array(0),
    items: new Array<GroundItem>(),
    visibleItems: new Array<GroundItem>(),
    occludedNames: new Map<GroundItem, number>(),
    nextNameProbe: 0,
    visibleItemsDirty: true,
    itemBuffersDirty: true,
    surfaceRevision: undefined as number | undefined,
    lastVisiblePlayerX: Number.NaN,
    lastVisiblePlayerZ: Number.NaN,
    viewportWasInitialized: false,
    animatingItems: new Set<GroundItem>(),

    tmpPos: new Matrix(),
    tmpRot: new Matrix(),
    tmpScale: new Matrix(),
    tmpWorld: new Matrix(),
    tmpFootprintTransform: new Matrix(),
    tmpFootprintCorner: new Vector3(),
    tmpQuat: Quaternion.Identity(),
    visibleFxItemsById: new Map<number, GroundItem>(),
    activeFxCountByItemId: new Map<number, number>(),

    spriteManager: null as SpriteManager | null,
    fxParticles: new Array<GroundItemFxParticle>(),
    lastFxUpdateTime: 0,

    ITEM_Y_OFFSET: 0.15,
    ITEM_ROTATION_X: -Math.PI / 2,
    ITEM_FLAT_SIZE: 0.65,
    ITEM_FLAT_ROTATION_X: Math.PI * 1 / 6,
    ITEM_FLAT_Y_LIFT: 0.1,

    FX_POOL_LIMIT: 250,
    FX_LIFE_MIN: 1.05,
    FX_LIFE_MAX: 1.65,
    FX_PARTICLE_SIZE: 0.4,
    nearbyItem: null as GroundItem | null,
    selectedItem: null as GroundItem | null,
    hoveredItem: null as GroundItem | null,
    hoverNameDisplayTime: 0,
    pendingAutoPickup: null as GroundItem | null,
    ignoredAutoPickupItemIds: new Set<number>(),

    async initialize(scene: Scene) {
        this.potionTypes.forEach(type => type.mesh?.dispose(false, true))
        this.potionTypes.clear()
        this.jewelTypes.forEach(type => type.mesh?.dispose(false, true))
        this.jewelTypes.clear()
        this.goldTypes?.pile.mesh?.dispose(false, true)
        this.goldTypes?.coin.mesh?.dispose(false, true)
        this.goldTypes?.shadow.mesh?.dispose(false, true)
        this.goldTypes?.glint.dispose(false, true)
        this.scene = scene
        this.flatItemTypes.forEach(type => type.dispose())
        this.itemTypes.clear()
        this.activeTypes.clear()
        this.pendingTypes.clear()
        this.flatItemTypes.clear()
        this.fxParticles = []
        this.lastFxUpdateTime = 0
        this.visibleItems.length = 0
        this.selectedItem = null
        this.occludedNames.clear()
        this.nextNameProbe = 0
        this.visibleItemsDirty = true
        this.itemBuffersDirty = true
        this.surfaceRevision = undefined
        this.lastVisiblePlayerX = Number.NaN
        this.lastVisiblePlayerZ = Number.NaN
        this.viewportWasInitialized = false
        this.animatingItems.clear()
        this.visibleFxItemsById.clear()
        this.activeFxCountByItemId.clear()

        this.initializeItemFx(scene)
        const {pile, coin, shadow, glint} = createGoldDropMeshes(scene)
        this.goldGlintStarts = new Float32Array(1)
        glint.thinInstanceSetBuffer(GOLD_GLINT_START_ATTRIBUTE, this.goldGlintStarts, 1, false)
        for (const mesh of [pile, coin]) {
            Lights.registerSharedLightMesh(mesh)
            mesh.onEnabledStateChangedObservable.add(enabled => {
                if (enabled) trackSpellGlowMesh(mesh, goldGlowColor)
                else untrackSpellGlowMesh(mesh)
            })
            mesh.onDisposeObservable.addOnce(() => untrackSpellGlowMesh(mesh))
        }
        this.goldTypes = {
            pile: new GroundItemType(pile, Vector3.One(), false),
            coin: new GroundItemType(coin, Vector3.One(), false),
            shadow: new GroundItemType(shadow, Vector3.One(), false),
            glint,
        }
        await Promise.all([warmUpWorldInstanceMaterials([coin, pile, glint]), this.initializePotions(scene),
            this.initializeJewels(scene)])
    },

    async initializeJewels(scene: Scene) {
        const jewelry = createJewelMeshes(scene)
        for (const [slot, mesh] of jewelry) {
            Lights.addShadowCaster(mesh)
            Lights.registerSharedLightMesh(mesh)
            this.jewelTypes.set(slot, new GroundItemType(mesh, Vector3.One(), true))
        }
        await warmUpWorldInstanceMaterials(jewelry.map(([, mesh]) => mesh))
    },

    async initializePotions(scene: Scene) {
        const meshes = await loadPotionMeshes(scene).catch(error => {
            console.warn('Potion models unavailable, using item icons', error)
        })
        if (!meshes || this.scene !== scene || scene.isDisposed) return
        for (const [size, mesh] of meshes) {
            Lights.addShadowCaster(mesh)
            Lights.registerSharedLightMesh(mesh)
            this.potionTypes.set(size, new GroundItemType(mesh, Vector3.One(), true))
        }
        await warmUpWorldInstanceMaterials([...meshes.values()])
    },

    getOrCreate3DType(equipType: EquipItemType): GroundItemType | undefined {
        const existing = this.itemTypes.get(equipType)
        if (existing) return existing
        const scene = this.scene!
        if (!equipType.mesh) {
            if (!this.pendingTypes.has(equipType)) {
                const pending = EquipManager.requestModel(equipType)
                if (pending) {
                    this.pendingTypes.add(equipType)
                    void pending.then(() => {
                        if (this.scene !== scene || scene.isDisposed) return
                        this.pendingTypes.delete(equipType)
                        if (equipType.mesh) this.itemBuffersDirty = true
                    })
                }
            }
            return
        }

        const modelId = equipType.id
        const sourceMesh = equipType.mesh
        const name = equipType.usesInstanceUvs ? `ground-item-${modelId}` : `ground-item-${modelId}-${sourceMesh.name}`
        const groundMesh = new EquipBatchMesh(name, scene)
        // The ground batch supplies its own thin-instance buffers.
        if (sourceMesh.geometry) VertexData.ExtractFromMesh(sourceMesh, false, true).applyToMesh(groundMesh)
        groundMesh.material = sourceMesh.material
        groundMesh.position.copyFrom(sourceMesh.position)
        groundMesh.rotation.copyFrom(sourceMesh.rotation)
        groundMesh.scaling.copyFrom(sourceMesh.scaling)
        if (sourceMesh.rotationQuaternion) {
            groundMesh.rotationQuaternion = sourceMesh.rotationQuaternion.clone()
        }

        groundMesh.setEnabled(false)
        groundMesh.alwaysSelectAsActiveMesh = true
        groundMesh.isPickable = false
        groundMesh.receiveShadows = true
        groundMesh.thinInstanceCount = 0

        if (!TEXTURED_ARMOR_MODEL_IDS.has(modelId)) {
            Lights.addShadowCaster(groundMesh)
        }
        Lights.registerDynamicLightMesh(groundMesh, () => MyPlayer.myChar?.pos || null)
        const type = new GroundItemType(groundMesh, getArmorEquipScale(modelId) ?? Vector3.One(), equipType.usesInstanceUvs)
        this.itemTypes.set(equipType, type)
        return type
    },

    addItems(data: GroundItemTO[]) {
        let changed = false
        for (const gitem of data) {
            const gold = 'gold' in gitem
            const id = gold ? gitem.id : gitem.item.id
            if (this.isVisiblePartyDrop(gitem)) this.ignoredAutoPickupItemIds.add(id)

            const boxSize = gold ? GOLD_PILE_FOOTPRINT : ITEM_DROP_FOOTPRINT
            const lift = gold ? GROUND_CLEARANCE : this.ITEM_Y_OFFSET
            const y = Utils.calculateWalkYPos(gitem.pos.x, gitem.pos.z, boxSize, 0, true, gold) + lift
            const item = new GroundItem(gitem, new Vector3(gitem.pos.x, y, gitem.pos.z))
            if (gitem.dropFrom) {
                const {x, y, z} = gitem.dropFrom
                if (gold || (ViewportManager.viewPortInitialized &&
                    ViewportManager.isPointInVisibleMatrix(Math.floor(x), Math.floor(z), 0, y))) {
                    item.startDrop(gitem.dropFrom, this.scene?.activeCamera?.globalPosition)
                    this.animatingItems.add(item)
                    if (item.item?.isEquippable()) {
                        AudioManager.playDropFullItemSound(new Vector3(x, y, z))
                    }
                } else if (item.item?.isEquippable()) {
                    // Offscreen drops are placed directly at the landing point.
                    AudioManager.playItemLandingSound(item.pos, item.item)
                }
                if (item.item?.isStackable()) {
                    AudioManager.playDropSmallItemSound(new Vector3(x, y, z))
                }
            }
            this.items.push(item)
            changed = true
        }
        if (changed) {
            this.visibleItemsDirty = true
        }
    },

    removeItems(data: number[]) {
        let changed = false
        for (const id of data) {
            this.ignoredAutoPickupItemIds.delete(id)
            const index = this.items.findIndex(i => i.id === id)
            if (index !== -1) {
                const item = this.items[index]
                this.items.splice(index, 1)
                this.occludedNames.delete(item)
                this.animatingItems.delete(item)
                if (this.pendingAutoPickup === item) this.pendingAutoPickup = null
                if (this.nearbyItem === item) {
                    this.nearbyItem = null
                }
                if (this.hoveredItem === item) this.hoveredItem = null
                if (this.selectedItem === item) this.selectedItem = null
                changed = true
            }
        }
        if (changed) {
            this.visibleItemsDirty = true
        }
    },

    clearWorld() {
        this.pendingAutoPickup = null
        this.ignoredAutoPickupItemIds.clear()
        this.items.length = 0
        this.visibleItems.length = 0
        this.occludedNames.clear()
        this.nextNameProbe = 0
        this.nearbyItem = null
        this.selectedItem = null
        this.hoveredItem = null
        this.hoverNameDisplayTime = 0
        this.animatingItems.clear()
        this.visibleItemsDirty = false
        this.itemBuffersDirty = true
        this.lastVisiblePlayerX = Number.NaN
        this.lastVisiblePlayerZ = Number.NaN
        this.fxParticles.forEach((particle) => particle.deactivate())
        this.renderItems()
    },

    onFrame(timeRate: number, time: number) {
        this.updateVisibleItems()
        const revision = TerrainManager.currentCavern?.surfaceRevision ?? TerrainManager.outdoorTerrain?.surfaceRevision
        if (this.surfaceRevision !== revision) this.itemBuffersDirty = true
        if (time >= this.hoverNameDisplayTime) this.hoveredItem = null
        this.detectNearestItemProximity(time)
        for (const item of this.animatingItems) {
            const goldDrop = item.goldDrop
            if (item.onFrame(timeRate, time)) {
                this.itemBuffersDirty = true
            }
            if (goldDrop && !item.goldDrop) this.visibleItemsDirty = true
            if (!item.dropping && !item.bounce && item.yOffset <= 0) {
                this.animatingItems.delete(item)
            }
        }
        if (this.itemBuffersDirty) {
            this.renderItems(time)
        }
        this.updateItemFx(time)
    },

    updateVisibleItems() {
        if (!ViewportManager.viewPortInitialized) {
            this.viewportWasInitialized = false
            return
        }

        const playerPosition = MyPlayer.myChar?.pos
        if (!playerPosition) {
            return
        }
        const playerX = Math.round(playerPosition.x)
        const playerZ = Math.round(playerPosition.z)
        if (!this.visibleItemsDirty && this.viewportWasInitialized && playerX === this.lastVisiblePlayerX && playerZ === this.lastVisiblePlayerZ) {
            return
        }

        let visibleCount = 0
        for (const item of this.items) {
            const source = item.goldDrop?.source
            if (ViewportManager.isPointInVisibleMatrix(Math.floor(item.pos.x), Math.floor(item.pos.z), 2, item.pos.y)
                || (source && ViewportManager.isPointInVisibleMatrix(Math.floor(source.x), Math.floor(source.z), 2, source.y))) {
                if (this.visibleItems[visibleCount] !== item) {
                    this.itemBuffersDirty = true
                }
                this.visibleItems[visibleCount] = item
                visibleCount++
            } else {
                this.occludedNames.delete(item)
            }
        }
        if (this.visibleItems.length !== visibleCount) {
            this.visibleItems.length = visibleCount
            this.itemBuffersDirty = true
        }
        this.lastVisiblePlayerX = playerX
        this.lastVisiblePlayerZ = playerZ
        this.viewportWasInitialized = true
        this.visibleItemsDirty = false
        if (this.hoveredItem && !this.visibleItems.includes(this.hoveredItem)) this.hoveredItem = null
        if (this.selectedItem && !this.visibleItems.includes(this.selectedItem)) this.selectedItem = null
    },

    updateOccludedNames(time: number) {
        const player = MyPlayer.myChar
        if (!player || MyPlayer.worldTransitionPending) {
            this.occludedNames.clear()
            return
        }
        if (time >= this.nextNameProbe && this.visibleItems.length && !this.visibleItemsDirty) {
            this.nextNameProbe = time + NAME_PROBE_MS
            for (const item of this.visibleItems) {
                if (item.dropping || !inNameRange(player.pos, item.pos)) continue
                // Long weapons can lie off-centre relative to their pickup position.
                const center = this.tmpFootprintCorner
                if (item.fxModel) {
                    Vector3.TransformCoordinatesToRef(item.fxModel.center, item.fxWorld, center)
                } else {
                    const lift = item.gold ? this.goldTypes?.pile.center.y ?? 0 : this.ITEM_FLAT_Y_LIFT
                    center.set(item.pos.x, item.animatedY + lift, item.pos.z)
                }
                if (Renderer.isPointOccluded(center)) {
                    this.occludedNames.set(item, this.nextNameProbe + NAME_FADE_GRACE_MS)
                }
            }
        }
        // Between probes only revisit active labels, including those fading out.
        for (const [item, until] of this.occludedNames) {
            if (until <= time || !inNameRange(player.pos, item.pos)) this.occludedNames.delete(item)
        }
    },

    renderItems(time = Date.now()) {
        const cavern = TerrainManager.currentCavern
        this.surfaceRevision = cavern?.surfaceRevision ?? TerrainManager.outdoorTerrain?.surfaceRevision
        const itemsByType = new Map<GroundItemType, Array<GroundItem>>()
        const flatItemsByType = new Map<GroundFlatItemType, Array<GroundItem>>()

        for (const item of this.visibleItems) {
            if (!item.item) continue
            const model = item.potionSize ? this.potionTypes.get(item.potionSize)
                : item.jewelSlot ? this.jewelTypes.get(item.jewelSlot) : undefined
            if (!model && !item.item.is3DModel()) {
                const flatType = this.getOrCreateFlatType(item)
                if (!flatType) {
                    continue
                }

                if (!flatItemsByType.has(flatType)) {
                    flatItemsByType.set(flatType, [])
                }
                flatItemsByType.get(flatType)!.push(item)
                continue
            }

            const type = model ?? (item.equipmentType && this.getOrCreate3DType(item.equipmentType))
            if (!type) {
                continue
            }

            if (!itemsByType.has(type)) {
                itemsByType.set(type, [])
            }
            itemsByType.get(type)!.push(item)
        }

        for (const type of this.activeTypes) {
            if (itemsByType.has(type)) continue
            type.updateCount(0)
            this.activeTypes.delete(type)
        }
        itemsByType.forEach((typeItems, type) => {
            this.activeTypes.add(type)
            type.updateCount(typeItems.length)
            if (!type.mesh) {
                return
            }

            type.ensureThinBuffers(type)
            Matrix.ScalingToRef(type.scale.x, type.scale.y, type.scale.z, this.tmpScale)
            let i = 0
            for (const item of typeItems) {
                // Bottles and jewelry have their origin at the ground contact point.
                const grounded = item.potionSize || item.jewelSlot
                const lift = grounded ? GROUND_CLEARANCE - this.ITEM_Y_OFFSET : 0
                Matrix.TranslationToRef(item.pos.x, item.pos.y + lift, item.pos.z, this.tmpPos)
                Quaternion.FromEulerAnglesToRef(grounded ? 0 : this.ITEM_ROTATION_X, item.rotationY, 0, this.tmpQuat)
                Matrix.FromQuaternionToRef(this.tmpQuat, this.tmpRot)
                this.tmpRot.multiplyToRef(this.tmpPos, this.tmpWorld)
                this.tmpScale.multiplyToRef(this.tmpWorld, this.tmpWorld)
                this.updateItemHeight(item, type.mesh, type.corners, cavern)
                item.fxModel = type
                this.applyItemAnimation(item, type.mesh, lift)

                this.tmpWorld.copyToArray(type.instanceBuffer, i * 16)
                if (type.usesInstanceUvs) {
                    type.uvBuffer[i * 2] = item.matVector.x
                    type.uvBuffer[i * 2 + 1] = item.matVector.y
                }
                i++
            }

            type.mesh.thinInstanceCount = i
            type.mesh.thinInstanceBufferUpdated('matrix')
            if (type.usesInstanceUvs) type.mesh.thinInstanceBufferUpdated('uvc')
            type.mesh.thinInstanceRefreshBoundingInfo()
        })

        this.flatItemTypes.forEach((type) => {
            const typeItems = flatItemsByType.get(type) || []
            type.updateCount(typeItems.length)
            if (!type.mesh || typeItems.length === 0) {
                return
            }

            type.ensureThinBuffers(type)
            let i = 0
            for (const item of typeItems) {
                Matrix.TranslationToRef(item.pos.x, item.pos.y + this.ITEM_FLAT_Y_LIFT, item.pos.z, this.tmpPos)
                Quaternion.FromEulerAnglesToRef(this.ITEM_FLAT_ROTATION_X, item.rotationY, 0, this.tmpQuat)
                Matrix.FromQuaternionToRef(this.tmpQuat, this.tmpRot)
                this.tmpRot.multiplyToRef(this.tmpPos, this.tmpWorld)
                this.updateItemHeight(item, type.mesh, type.corners, cavern)
                this.applyItemAnimation(item, type.mesh, this.ITEM_FLAT_Y_LIFT)
                this.tmpWorld.copyToArray(type.instanceBuffer, i * 16)
                i++
            }

            type.mesh.thinInstanceCount = i
            type.mesh.thinInstanceBufferUpdated('matrix')
            type.mesh.thinInstanceRefreshBoundingInfo()
        })

        this.renderGold(cavern, time)
        this.itemBuffersDirty = false
    },

    applyItemAnimation(item: GroundItem, mesh: Mesh, visualLift = 0) {
        const spin = item.dropSpinAngle
        if (spin !== 0) {
            Matrix.RotationYToRef(spin, this.tmpRot)
            this.tmpWorld.setTranslationFromFloats(0, 0, 0)
            this.tmpWorld.multiplyToRef(this.tmpRot, this.tmpWorld)
        }
        this.tmpWorld.setTranslationFromFloats(item.pos.x + item.dropOffsetX, item.animatedY + visualLift, item.pos.z + item.dropOffsetZ)
        this.tmpWorld.multiplyToRef(mesh.getWorldMatrix(), item.fxWorld)
    },

    renderGold(cavern: CavernWorldRenderer | undefined, time: number) {
        if (!this.goldTypes) return
        let piles = 0, flights = 0
        for (const item of this.visibleItems) {
            if (!item.gold) continue
            if (item.goldDrop) flights++
            else piles++
        }

        const {pile, coin, shadow, glint} = this.goldTypes
        const pileCountChanged = piles !== pile.count
        pile.updateCount(piles)
        shadow.updateCount(piles)
        coin.updateCount(flights * GOLD_COINS_PER_DROP)
        glint.setEnabled(piles > 0)
        if (piles === 0) glint.thinInstanceCount = 0
        if (piles + flights === 0) return

        if (piles > 0 && pileCountChanged) {
            glint.thinInstanceSetBuffer('matrix', pile.instanceBuffer, 16, false)
        }
        if (piles > this.goldGlintStarts.length) {
            this.goldGlintStarts = new Float32Array(Math.max(piles, this.goldGlintStarts.length * 2))
            glint.thinInstanceSetBuffer(GOLD_GLINT_START_ATTRIBUTE, this.goldGlintStarts, 1, false)
        }
        let pileIndex = 0, coinIndex = 0
        for (const item of this.visibleItems) {
            if (!item.gold) continue
            Matrix.RotationYToRef(item.rotationY, this.tmpWorld)
            this.tmpWorld.addTranslationFromFloats(item.pos.x, item.pos.y, item.pos.z)
            this.updateItemHeight(item, pile.mesh!, pile.corners, cavern)
            if (item.goldDrop) {
                coinIndex = item.goldDrop.writeCoins(item.pos, item.renderY, item.rotationY, time,
                    this.tmpWorld, coin.instanceBuffer, coinIndex)
            } else {
                this.tmpWorld.addTranslationFromFloats(0, item.terrainLift, 0)
                this.tmpWorld.copyToArray(pile.instanceBuffer, pileIndex * 16)
                this.tmpWorld.copyToArray(shadow.instanceBuffer, pileIndex * 16)
                this.goldGlintStarts[pileIndex] = item.goldGlintStart
                pileIndex++
            }
        }

        if (pileIndex > 0) {
            glint.thinInstanceBufferUpdated('matrix')
            glint.thinInstanceBufferUpdated(GOLD_GLINT_START_ATTRIBUTE)
        }
        for (const [type, count] of [[pile, pileIndex], [shadow, pileIndex], [coin, coinIndex]] as const) {
            const mesh = type.mesh!
            mesh.setEnabled(count > 0)
            if (count === 0) continue
            mesh.thinInstanceCount = count
            mesh.thinInstanceBufferUpdated('matrix')
            mesh.thinInstanceRefreshBoundingInfo()
        }
    },

    updateItemHeight(item: GroundItem, mesh: Mesh, corners: readonly Vector3[], cavern?: CavernWorldRenderer) {
        if (item.surfaceRevision === this.surfaceRevision) return
        item.surfaceRevision = this.surfaceRevision
        item.terrainLift = 0
        if (this.surfaceRevision === undefined || !corners.length) return

        // Use the resting pose, including the model's rotation and scale, before adding the drop or bounce animation.
        this.tmpWorld.multiplyToRef(mesh.getWorldMatrix(), this.tmpFootprintTransform)
        if (!cavern) {
            const floor = itemSurfaceY(item.pos.x, item.pos.z)
            if (item.gold) {
                // The pile shares its transform with the contact shadow.
                item.terrainLift = floor + GROUND_CLEARANCE - item.pos.y
                return
            }
            let bottom = Infinity, requiredLift = -Infinity
            for (const corner of corners) {
                const {x, y, z} = Vector3.TransformCoordinatesToRef(corner, this.tmpFootprintTransform, this.tmpFootprintCorner)
                bottom = Math.min(bottom, y)
                requiredLift = Math.max(requiredLift, itemSurfaceY(x, z) - y)
            }
            // A nearby ledge must never pull the whole item up to the next tile.
            const baseLift = floor - bottom
            item.terrainLift = Math.min(baseLift + MAX_OUTDOOR_CLEARANCE, Math.max(baseLift, requiredLift) + GROUND_CLEARANCE)
            return
        }
        let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity
        for (const corner of corners) {
            const {x, y, z} = Vector3.TransformCoordinatesToRef(corner, this.tmpFootprintTransform, this.tmpFootprintCorner)
            minX = Math.min(minX, x)
            minY = Math.min(minY, y)
            minZ = Math.min(minZ, z)
            maxX = Math.max(maxX, x)
            maxZ = Math.max(maxZ, z)
        }
        if (cavern.sampleSurfaceRange(minX, minZ, maxX, maxZ, groundItemSurface)) {
            item.terrainLift = Math.max(0, groundItemSurface.max + 0.02 - minY)
        }
    },

    getOrCreateFlatType(item: GroundItem): GroundFlatItemType | null {
        if (!this.scene || !item.item) {
            return null
        }
        const scene = this.scene

        const texturePath = item.item.imgUrl || ''
        const existingType = this.flatItemTypes.get(texturePath)
        if (existingType) {
            return existingType
        }

        const mesh = MeshBuilder.CreatePlane(`ground-item-flat-${this.flatItemTypes.size}`, {
            size: this.ITEM_FLAT_SIZE,
            sideOrientation: Mesh.DOUBLESIDE,
        }, scene)
        const material = this.createFlatItemMaterial(`ground-item-flat-mat-${this.flatItemTypes.size}`, texturePath)

        mesh.material = material
        mesh.isPickable = false
        mesh.alwaysSelectAsActiveMesh = true
        mesh.thinInstanceCount = 0
        mesh.setEnabled(false)

        Lights.registerDynamicLightMesh(mesh, () => MyPlayer.myChar?.pos || null)
        const type = new GroundFlatItemType(texturePath, mesh, material)
        this.flatItemTypes.set(texturePath, type)
        return type
    },

    createFlatItemMaterial(name: string, texturePath: string): PBRMaterial {
        const scene = this.scene!
        const texture = this.createFlatItemTexture(texturePath)

        const material = new PBRMaterial(name, scene)
        material.albedoTexture = texture
        material.emissiveTexture = texture
        material.emissiveColor = new Color3(0.25, 0.25, 0.25)
        material.metallic = 0
        material.roughness = 1
        material.directIntensity = 1.5
        material.environmentIntensity = 1.5
        // Discard the transparent parts of gem sprites before lighting.
        const cutout = texturePath.includes('/items/resources/essences/')
        material.transparencyMode = cutout ? PBRMaterial.PBRMATERIAL_ALPHATEST : PBRMaterial.PBRMATERIAL_ALPHABLEND
        material.useAlphaFromAlbedoTexture = true
        material.forceAlphaTest = cutout
        material.backFaceCulling = false
        material.twoSidedLighting = true
        material.usePhysicalLightFalloff = false
        return material
    },

    createFlatItemTexture(texturePath: string): Texture {
        const texture = new Texture(UiIconManager.getUrl(texturePath), this.scene!)
        texture.hasAlpha = true
        texture.getAlphaFromRGB = false
        texture.updateSamplingMode(Texture.NEAREST_NEAREST)
        return texture
    },

    initializeItemFx(scene: Scene) {
        this.spriteManager = new SpriteManager(
            'ground-item-fx-sprites',
            'images/gfx/flare-star.png',
            this.FX_POOL_LIMIT,
            36,
            scene
        )
        this.spriteManager.blendMode = Constants.ALPHA_ADD
        this.spriteManager.disableDepthWrite = true

        for (let i = 0; i < this.FX_POOL_LIMIT; i++) {
            const sprite = new Sprite(`ground-item-fx-${i}`, this.spriteManager)
            sprite.isVisible = false
            sprite.color = new Color4()
            this.fxParticles.push(new GroundItemFxParticle(sprite))
        }
    },

    updateItemFx(time: number) {
        if (!this.spriteManager || this.fxParticles.length === 0) {
            return
        }

        if (this.lastFxUpdateTime === 0) {
            this.lastFxUpdateTime = time
            return
        }

        const dt = Math.min((time - this.lastFxUpdateTime) / 1000, 0.2)
        this.lastFxUpdateTime = time

        this.visibleFxItemsById.clear()
        this.activeFxCountByItemId.clear()
        let requestedParticles = 0
        for (const item of this.visibleItems) {
            if (item.dropping || !item.fxParticleCount || (item.equipmentType && !item.fxModel)) continue
            this.visibleFxItemsById.set(item.id, item)
            requestedParticles += item.fxParticleCount
        }

        for (const particle of this.fxParticles) {
            if (!particle.active) {
                continue
            }

            const item = this.visibleFxItemsById.get(particle.ownerItemId)
            particle.age += dt
            if (!item || particle.age >= particle.duration) {
                particle.deactivate()
                continue
            }

            particle.update(item)
            this.activeFxCountByItemId.set(particle.ownerItemId, (this.activeFxCountByItemId.get(particle.ownerItemId) || 0) + 1)
        }
        const poolRatio = requestedParticles > 0 ? Math.min(1, this.FX_POOL_LIMIT / requestedParticles) : 0

        if (poolRatio > 0) {
            for (const item of this.visibleItems) {
                if (!this.visibleFxItemsById.has(item.id)) continue
                const requestedCount = item.fxParticleCount
                let targetPerItem = Math.floor(requestedCount * poolRatio)
                if (requestedCount > 0 && targetPerItem === 0) {
                    targetPerItem = 1
                }

                let toSpawn = targetPerItem - (this.activeFxCountByItemId.get(item.id) || 0)
                while (toSpawn > 0) {
                    if (!this.spawnFxParticle(item, (toSpawn - 1) * .14)) {
                        break
                    }
                    toSpawn--
                }
            }
        }
    },

    spawnFxParticle(item: GroundItem, delay: number): boolean {
        for (const particle of this.fxParticles) {
            if (particle.active) {
                continue
            }

            particle.active = true
            particle.ownerItemId = item.id
            particle.duration = this.FX_LIFE_MIN + Math.random() * (this.FX_LIFE_MAX - this.FX_LIFE_MIN)
            particle.age = -delay
            // Sample the model in local space so off-centre weapons still sparkle along their length.
            const model = item.fxModel
            if (model?.vertices?.length) {
                const vertices = model.vertices
                const i = Math.floor(Math.random() * (vertices.length / 3)) * 3
                particle.localPoint.set(vertices[i], vertices[i + 1], vertices[i + 2])
                Vector3.LerpToRef(particle.localPoint, model.center, .08 + Math.random() * .24, particle.localPoint)
            } else {
                const span = this.ITEM_FLAT_SIZE * .46
                particle.localPoint.set((Math.random() - .5) * span, (Math.random() - .5) * span, 0)
            }
            const rarity = item.item?.rarity
            const tint = rarity ? raritySparks[rarity] : normalSpark
            particle.rise = .25 + Math.random() * .2
            particle.peakSize = this.FX_PARTICLE_SIZE * (rarity ? 1.3 : 1) * (.8 + Math.random() * .2)
            particle.angle = Math.random() * Math.PI * 2
            particle.sprite.color.set(tint.r, tint.g, tint.b, 0)
            particle.update(item)
            return true
        }
        return false
    },

    canPickUpItem(): boolean {
        const character = MyPlayer.myChar
        return !MyPlayer.isDead.value && character != null
            && (character.getMoveAngle() == null || character.getActualSpeed() <= 0)
    },

    canAnimateAutoPickup(time: number): boolean {
        const character = MyPlayer.myChar
        if ((character.autoAttackTarget && MyPlayer.activeAction === CharacterActions.AUTO_ATTACK)
            || character.autoAttackEnd > time || MyPlayer.offensiveSpellTarget
            || MyPlayer.activeAction === CharacterActions.HEALING_SPELL || character.healingActive) {
            return false
        }
        for (const monster of MonsterManager.monsters.values()) {
            if (monster.autoAttackTarget === character && monster.autoAttackEnd > time) return false
        }
        return true
    },

    pickItem(item: GroundItem, playAnimation = true): boolean {
        if (!this.canPickUpItem()) return false
        Connector.sendMessage(new PickItemMsg(item.id))
        if (playAnimation) MyPlayer.myChar.model?.playPickupAnimation()
        return true
    },

    pickClickedItem(item: GroundItem) {
        if (!MyPlayer.canMove() || item.dropping || !this.items.includes(item)) return
        const character = MyPlayer.myChar
        const worldId = MyPlayer.worldId
        this.selectItem(item)
        const collect = () => {
            if (MyPlayer.worldId !== worldId || !MyPlayer.canMove() || StoryManager.blocked.value || StoryManager.interactionBlocked.value
                || !this.items.includes(item) || pickupDistanceSquared(item, character.pos, character.logicYpos) === Infinity) return
            const now = Date.now()
            if (now < item.autoPickupAvailableAt
                || (this.pendingAutoPickup === item && now - item.lastAutoPickupAttemptAt < PICKUP_REQUEST_TIMEOUT_MS)) return
            // Don't let automatic collection request the same drop while the click is in flight.
            if (this.pickItem(item)) item.autoPickupAvailableAt = now + PICKUP_REQUEST_TIMEOUT_MS
        }
        if (pickupDistanceSquared(item, character.pos, character.logicYpos) !== Infinity) {
            if (!this.canPickUpItem()) character.stopAndSyncMovement(true)
            collect()
            return
        }
        // A drop on another level can already be within horizontal reach.
        const range = withinPickupHeight(item, character.logicYpos) ? pickupRange(item) : 0
        MyPlayer.moveToPoint(item.pos.x, item.pos.z, {range, onArrival: collect})
    },

    selectItem(item: GroundItem | null) {
        if (this.selectedItem === item) return
        this.selectedItem = item
        // Space can be pressed before the next frame. Refresh the manual pickup target immediately.
        this.detectNearestItemProximity(Date.now(), false)
    },

    detectNearestItemProximity(time: number, allowAutoPickup = true) {
        const character = MyPlayer.myChar
        if (!character || this.items.length === 0) {
            this.setNearbyItem(null, time)
            return
        }
        const myPos = character.pos

        let nearest: GroundItem | null = null
        let selectedInRange: GroundItem | null = null
        let nearestDist = Infinity
        let autoPickup: GroundItem | null = null
        let autoPickupDist = Infinity
        // Continue as soon as the previous drop disappears, even when several land together.
        const autoPickupReady = allowAutoPickup && (!this.pendingAutoPickup || time - this.pendingAutoPickup.lastAutoPickupAttemptAt >= PICKUP_REQUEST_TIMEOUT_MS)
            && !MyPlayer.worldTransitionPending && this.canPickUpItem()
        for (const item of this.items) {
            if (item.dropping) continue
            const dist = pickupDistanceSquared(item, myPos)
            if (dist === Infinity) continue
            if (!item.gold && item === this.selectedItem) selectedInRange = item
            if (!item.gold && dist < nearestDist) {
                nearestDist = dist
                nearest = item
            }
            if (autoPickupReady && time >= item.autoPickupAvailableAt && time - item.lastAutoPickupAttemptAt >= 2000
                && !this.ignoredAutoPickupItemIds.has(item.id) && shouldAutoPickup(item)
                && (!autoPickup || item.lastAutoPickupAttemptAt < autoPickup.lastAutoPickupAttemptAt
                    || (item.lastAutoPickupAttemptAt === autoPickup.lastAutoPickupAttemptAt && dist < autoPickupDist))) {
                autoPickup = item
                autoPickupDist = dist
            }
        }

        if (autoPickup) {
            autoPickup.lastAutoPickupAttemptAt = time
            if ((!autoPickup.item || InventoryManager.canAutoPickUpResource(autoPickup.item))
                && this.pickItem(autoPickup, this.canAnimateAutoPickup(time))) {
                this.pendingAutoPickup = autoPickup
            }
        }

        this.setNearbyItem(selectedInRange ?? nearest, time)
    },

    isVisiblePartyDrop(data: GroundItemTO): boolean {
        // Monster loot has temporary negative IDs. Existing items arriving with no
        // drop animation carry no local exclusion when we return to the area.
        if (!('item' in data) || !data.dropFrom || data.item.id <= 0) return false
        for (const member of PartyManager.state.value?.members ?? []) {
            const character = CharacterManager.characters.get(member.id)
            if (!character?.insideView) continue
            // The protocol contains the source position, not the dropper ID.
            // Allow a small movement/interpolation difference for visible members.
            const dx = character.pos.x - data.dropFrom.x
            const dz = character.pos.z - data.dropFrom.z
            if (dx * dx + dz * dz <= 0.75 * 0.75) return true
        }
        return false
    },

    setNearbyItem(item: GroundItem | null, time: number = Date.now()) {
        if (this.nearbyItem === item) {
            return
        }

        if (this.nearbyItem) {
            this.nearbyItem.bounce = false
            this.nearbyItem.nameDisplayTime = 0
            this.animatingItems.add(this.nearbyItem)
        }

        this.nearbyItem = item
        if (this.nearbyItem) {
            this.nearbyItem.nameDisplayTime = time + 2000
            this.nearbyItem.bounce = true
            this.animatingItems.add(this.nearbyItem)
        }
    },
}
class GroundItem {
    static readonly DROP_DURATION = 650
    static readonly DROP_HEIGHT = 0.9
    dropping = false
    dropOffsetX = 0
    dropOffsetZ = 0
    private dropSpinDirection = 0
    private dropStartTime = 0
    private dropStart: Vector3 | null = null
    private dropRemaining = 0

    static readonly BOUNCE_HEIGHT = 0.175
    static readonly BOUNCE_SPEED = 0.008
    static readonly RETURN_TO_GROUND_SPEED = 0.8

    readonly item?: Item
    readonly id: number
    readonly gold: number
    readonly pickupY: number
    goldDrop: GoldDropAnimation | null = null
    goldGlintStart = 0
    pos: Vector3
    matVector: Vector2
    readonly equipmentType: EquipItemType | undefined
    readonly potionSize?: number
    readonly jewelSlot?: string
    rotationY: number = 0
    bounce: boolean = false
    yOffset: number = 0
    terrainLift = 0
    surfaceRevision?: number
    nameDisplayTime: number = 0
    autoPickupAvailableAt = 0
    lastAutoPickupAttemptAt = -Infinity
    fxParticleCount: number
    readonly fxWorld = Matrix.Identity()
    fxModel?: GroundItemType
    private wasBouncing: boolean = false
    private bounceStartTime: number = 0

    constructor(data: GroundItemTO, pos: Vector3) {
        this.pos = pos
        // The rendered mesh can rest on a neighboring wall. Match the simulation's character footprint.
        this.pickupY = 'gold' in data ? pos.y : Utils.calculateWalkYPos(pos.x, pos.z, CHARACTER_COLLISION_WIDTH)
        if ('gold' in data) {
            this.gold = data.gold
            this.id = data.id
            this.goldGlintStart = performance.now() * .001
            if (data.pickupDelayMs) this.autoPickupAvailableAt = Date.now() + data.pickupDelayMs
            this.rotationY = Math.random() * Math.PI * 2
            this.matVector = Vector2.Zero()
            this.fxParticleCount = 0
            return
        }

        const item = this.item = Item.fromData(data.item)
        this.gold = 0
        this.id = item.id
        this.fxParticleCount = item.rarity ? 6 : item.isEquippable() ? 4 : 2
        if (item.cbType === 'J' && data.item.slot) {
            this.jewelSlot = data.item.slot
            this.matVector = jewelOffset(data.item.matId, item.atts)
            this.rotationY = Math.random() * Math.PI * 2
            return
        }
        const potion = item.cbType === 'R' && groundPotion(item.cbId)
        if (potion) {
            this.potionSize = potion.size
            this.matVector = potion.offset
            this.rotationY = Math.random() * Math.PI * 2
            return
        }
        const matIndex = Math.max((item.materialId || 1) - 1, 0)
        const type = this.equipmentType = EquipManager.getItemType(item.modelId, matIndex)
        const atlasMatIndex = type?.cbData.resolveMaterialAtlasIndex(matIndex) ?? matIndex
        this.matVector = type?.usesInstanceUvs === false
            ? Vector2.Zero()
            : this.getAtlasUvcOffsets(type?.cbData.matCols || 1, type?.cbData.matRows || 1, atlasMatIndex)
        this.rotationY = item.is3DModel() ? Math.random() * Math.PI * 2 : Math.PI / 4
    }

    get renderY() {
        return this.pos.y + this.terrainLift
    }

    get animatedY() {
        return this.renderY + this.yOffset - this.terrainLift * this.dropRemaining
    }

    get dropSpinAngle() {
        if (this.dropSpinDirection === 0) return 0
        const progress = 1 - this.dropRemaining
        // Ease the full turn to zero angular speed at release and landing.
        return this.dropSpinDirection * 2 * Math.PI * progress * progress * (3 - 2 * progress)
    }

    startDrop(source: { x: number, y: number, z: number }, cameraPosition?: Vector3) {
        this.dropping = true
        if (this.gold) {
            this.goldDrop = new GoldDropAnimation(source, cameraPosition)
            return
        }
        this.dropStart = new Vector3(source.x, source.y + 0.45, source.z)
        this.dropStartTime = Date.now()
        this.dropRemaining = 1
        this.dropOffsetX = source.x - this.pos.x
        this.dropOffsetZ = source.z - this.pos.z
        this.yOffset = this.dropStart.y - this.pos.y
        if (this.item?.isEquippable()) {
            this.dropSpinDirection = Math.random() < 0.5 ? -1 : 1
        }
    }

    getAtlasUvcOffsets(matCols: number, matRows: number, matIndex: number, pad = 0) {
        const tileX = matIndex % matCols
        const tileY = Math.floor(matIndex / matCols)

        const matCol = tileX + pad
        const matRow = matRows - (tileY + (1 - pad))
        return new Vector2(matCol, matRow)
    }

    getNameTextNodeWorldPosition(): Vector3 {
        return new Vector3(this.pos.x, this.animatedY + 0.5, this.pos.z)
    }

    getNameTextNodeScreenPosition(): Vector3 | null {
        return ViewportManager.getPositionOnScreen(this.getNameTextNodeWorldPosition())
    }

    onFrame(timeRate: number, time: number): boolean {
        if (this.goldDrop) {
            if (this.goldDrop.startTime === undefined) {
                this.goldDrop.startTime = time
                const {x, y, z} = this.goldDrop.source
                AudioManager.playDropGoldSound(new Vector3(x, y, z))
            }
            if (time - this.goldDrop.startTime >= GOLD_DROP_DURATION_MS) {
                this.dropping = false
                this.goldDrop = null
                this.goldGlintStart = performance.now() * .001
                this.autoPickupAvailableAt = time + GOLD_PICKUP_DELAY_MS
            }
            return true
        }
        if (this.dropping && this.dropStart) {
            const progress = Math.min(1, Math.max(0, (time - this.dropStartTime) / GroundItem.DROP_DURATION))
            const remaining = 1 - progress
            this.dropRemaining = remaining
            this.dropOffsetX = (this.dropStart.x - this.pos.x) * remaining
            this.dropOffsetZ = (this.dropStart.z - this.pos.z) * remaining
            this.yOffset = (this.dropStart.y - this.pos.y) * remaining + 4 * GroundItem.DROP_HEIGHT * progress * remaining
            if (progress === 1) {
                this.dropping = false
                this.dropStart = null
                this.dropSpinDirection = 0
                if (this.item) AudioManager.playItemLandingSound(this.pos, this.item)
            }
            return true
        }
        const previousYOffset = this.yOffset
        if (this.bounce) {
            if (!this.wasBouncing) {
                this.wasBouncing = true
                this.bounceStartTime = time
                this.yOffset = 0
            }

            const elapsed = time - this.bounceStartTime
            this.yOffset = ((Math.sin((elapsed * GroundItem.BOUNCE_SPEED) - (Math.PI / 2)) + 1) * 0.5) * GroundItem.BOUNCE_HEIGHT
            return previousYOffset !== this.yOffset
        }

        this.wasBouncing = false

        if (this.yOffset <= 0) {
            this.yOffset = 0
            return false
        }

        this.yOffset = Math.max(0, this.yOffset - (GroundItem.RETURN_TO_GROUND_SPEED * timeRate))
        return previousYOffset !== this.yOffset
    }
}

class GroundItemType {
    mesh: Mesh | null = null
    count: number = -1

    instanceBuffer: Float32Array = new Float32Array(0)
    uvBuffer: Float32Array = new Float32Array(0)
    scale: Vector3
    readonly vertices: ArrayLike<number> | null
    readonly center: Vector3
    readonly corners: readonly Vector3[]
    thinReady: boolean = false

    constructor(mesh: Mesh, scale: Vector3, readonly usesInstanceUvs: boolean) {
        this.mesh = mesh
        this.scale = scale
        this.vertices = mesh.getVerticesData('position')
        this.center = mesh.getBoundingInfo().boundingBox.center.clone()
        this.corners = mesh.getBoundingInfo()?.boundingBox.vectors.map(corner => corner.clone()) ?? []
    }

    ensureThinBuffers(type: GroundItemType) {
        if (!type.mesh) return
        if (type.thinReady) return

        type.mesh.thinInstanceSetBuffer('matrix', type.instanceBuffer, 16, false)
        if (type.usesInstanceUvs) {
            type.mesh.thinInstanceRegisterAttribute('uvc', 2)
            type.mesh.thinInstanceSetBuffer('uvc', type.uvBuffer, 2, false)
        }
        type.thinReady = true
    }

    updateCount(count: number) {
        if (count === this.count) {
            return
        }

        this.count = count
        this.instanceBuffer = new Float32Array(16 * count)
        if (this.usesInstanceUvs) this.uvBuffer = new Float32Array(2 * count)

        if (!this.mesh) return
        if (count === 0) {
            this.mesh.setEnabled(false)
            this.mesh.thinInstanceCount = 0
            return
        }

        this.mesh.setEnabled(true)
        this.mesh.alwaysSelectAsActiveMesh = true
        this.thinReady = false
        this.ensureThinBuffers(this)
    }
}

class GroundFlatItemType {
    id: string
    mesh: Mesh | null = null
    material: PBRMaterial | null = null
    readonly corners: readonly Vector3[]
    count: number = -1
    instanceBuffer: Float32Array = new Float32Array(0)
    thinReady: boolean = false

    constructor(id: string, mesh: Mesh, material: PBRMaterial) {
        this.id = id
        this.mesh = mesh
        this.material = material
        this.corners = mesh.getBoundingInfo()?.boundingBox.vectors.map(corner => corner.clone()) ?? []
    }

    ensureThinBuffers(type: GroundFlatItemType) {
        if (!type.mesh) return
        if (type.thinReady) return
        type.mesh.thinInstanceSetBuffer('matrix', type.instanceBuffer, 16, false)
        type.thinReady = true
    }

    updateCount(count: number) {
        if (count === this.count) {
            return
        }

        this.count = count
        this.instanceBuffer = new Float32Array(16 * count)

        if (!this.mesh) return
        if (count === 0) {
            this.mesh.setEnabled(false)
            this.mesh.thinInstanceCount = 0
            return
        }

        this.mesh.setEnabled(true)
        this.mesh.alwaysSelectAsActiveMesh = true
        this.thinReady = false
        this.ensureThinBuffers(this)
    }

    dispose() {
        this.material?.dispose()
        this.mesh?.dispose()
        this.material = null
        this.mesh = null
    }
}

class GroundItemFxParticle {
    sprite: Sprite
    active: boolean = false
    ownerItemId: number = -1
    readonly localPoint = Vector3.Zero()
    age = 0
    duration = 0
    rise = 0
    peakSize = 0
    angle = 0

    constructor(sprite: Sprite) {
        this.sprite = sprite
    }

    update(item: GroundItem) {
        const sprite = this.sprite
        sprite.isVisible = this.age >= 0
        if (!sprite.isVisible) return

        // Rise in world space from the same point on the moving model.
        const t = this.age / this.duration
        Vector3.TransformCoordinatesToRef(this.localPoint, item.fxWorld, sprite.position)
        sprite.position.y += .035 + this.rise * t
        sprite.angle = this.angle + .7 * t

        // Brief glint near the surface, then a longer, smooth fade as the star shrinks.
        const envelope = Math.min(t / .23, (1 - t) / .77)
        const glow = envelope * envelope * (3 - 2 * envelope)
        sprite.size = this.peakSize * (.38 + .62 * glow)
        sprite.color.a = glow
    }

    deactivate() {
        this.active = false
        this.ownerItemId = -1
        this.sprite.isVisible = false
    }
}
