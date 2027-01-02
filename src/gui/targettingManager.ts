import { MonsterManager } from '@/babylon/monsters/monsterManager'
import { Matrix, Ray, Vector2, Vector3, Vector4, type AbstractMesh, type Mesh, type Scene, type Viewport } from '@babylonjs/core'
import { OverlayManager } from '@/gui/overlay/overlayManager'
import { Connector } from '@/network/connector'
import { SelectAutoAttackTarget } from '@/network/messages'
import { OnScreenMessageManager } from '@/gui/onScreenMessageManager'
import { Settings } from '@/settings/settings'
import { AudioManager } from '@/babylon/audio/audioManager'
import { MyPlayer } from '@/data/myPlayer'
import { CharacterManager } from '@/babylon/character/characterManager'
import { NpcManager } from '@/babylon/npc/npcManager'
import { ActionButtonsManager } from '@/gui/actionButtonsManager'
import { CharacterActions } from '@/data/actions/characterActions'
import { t } from '@/i18n'
import {ref} from 'vue'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { WoodenSignpost } from '@/babylon/world/statics/objects/woodenSignpost'
import { TerrainManager } from '@/babylon/world/terrainManager'
import { GroundItemsManager } from '@/babylon/world/groundItemsManager'

const pickInverseWorld = Matrix.Identity()
const pickLocalRay = Ray.Zero()
const pickInstanceWorld = Matrix.Identity()
const pickVertexA = Vector3.Zero(), pickVertexB = Vector3.Zero(), pickVertexC = Vector3.Zero()
const actorPickMargin = 26 // CSS pixels
const offsetPickRay = Ray.Zero()
const pickWorld = Matrix.Identity()
const pickViewProjection = Matrix.Identity()
const pickInverseViewProjection = Matrix.Identity()
const pickMeshProjection = Matrix.Identity()
const pickPointer = Vector2.Zero()
const pickProjectedBounds = Vector4.Zero()
const pickProjectedVertices: Vector4[] = []
const pickOutside: number[] = []
const pickEdgeStart = Vector3.Zero(), pickEdgeEnd = Vector3.Zero()
const pickScreenPoint = Vector3.Zero()
const pickWorldPoint = Vector3.Zero()

type PickPositions = Map<AbstractMesh, ReturnType<AbstractMesh['getPositionData']>>

function hitMesh(ray: Ray, mesh: AbstractMesh, maxDistance: number, poses: PickPositions): number {
    if (!mesh.isEnabled() || !mesh.isVisible || mesh.visibility <= 0) return Infinity
    const world = mesh.computeWorldMatrix()
    const {boundingBox, boundingSphere} = mesh.getBoundingInfo()
    // The bind-pose bounds only prune candidates. The hit uses the deformed body vertices.
    if (!ray.intersectsBoxMinMax(boundingBox.minimumWorld, boundingBox.maximumWorld, boundingSphere.radiusWorld)) return Infinity

    const indices = mesh.getIndices()
    const positions = mesh.getPositionData(true, true)
    if (!indices?.length || !positions) return Infinity
    poses.set(mesh, positions)
    world.invertToRef(pickInverseWorld)
    Vector3.TransformCoordinatesToRef(ray.origin, pickInverseWorld, pickLocalRay.origin)
    // Keep the ray parameter in world units even for scaled or mirrored models.
    Vector3.TransformNormalToRef(ray.direction, pickInverseWorld, pickLocalRay.direction)
    pickLocalRay.length = maxDistance
    let distance = Infinity
    for (const part of mesh.subMeshes) {
        const end = part.indexStart + part.indexCount
        for (let i = part.indexStart; i < end; i += 3) {
            Vector3.FromArrayToRef(positions, indices[i] * 3, pickVertexA)
            Vector3.FromArrayToRef(positions, indices[i + 1] * 3, pickVertexB)
            Vector3.FromArrayToRef(positions, indices[i + 2] * 3, pickVertexC)
            const hit = pickLocalRay.intersectsTriangle(pickVertexA, pickVertexB, pickVertexC)
            if (hit && hit.distance >= 0) distance = pickLocalRay.length = hit.distance
        }
    }
    return distance
}

function terrainDistance(scene: Scene, ray: Ray, limit = ray.length): number {
    const cavern = TerrainManager.currentCavern
    const rock = cavern?.pickSurfaceDistance(ray, limit)
    if (rock !== undefined) return rock
    const terrain = cavern ?? TerrainManager.outdoorTerrain
    if (!terrain) return limit
    const hits = scene.multiPickWithRay(ray, (mesh, index) => {
        if (index < 0) return terrain.isSurfaceMesh(mesh) && mesh.isEnabled() && mesh.isVisible && !!mesh.subMeshes?.length
        // Babylon checks the whole batch's bounds, then skips bounds checks for individual tiles.
        const bounds = mesh.rawBoundingInfo
        if (!bounds) return true
        const instance = (mesh as Mesh).thinInstanceGetWorldMatrices()[index]
        instance.multiplyToRef(mesh.getWorldMatrix(), pickInstanceWorld)
        pickInstanceWorld.invertToRef(pickInverseWorld)
        Ray.TransformToRef(ray, pickInverseWorld, pickLocalRay)
        return pickLocalRay.intersectsBoxMinMax(bounds.minimum, bounds.maximum, 0.0001)
    })
    for (const hit of hits ?? []) {
        if (hit.pickedMesh && hit.subMeshId >= 0 && hit.distance < limit) limit = hit.distance
    }
    return limit
}

function pointerNearMeshBounds(mesh: AbstractMesh, viewport: Viewport): boolean {
    const {boundingBox: {minimumWorld: min, maximumWorld: max}, boundingSphere: {radiusWorld: padding}} = mesh.getBoundingInfo()
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
    // Pad the bind-pose bounds as in the direct pick. These bounds only prune candidates.
    for (let corner = 0; corner < 8; corner++) {
        Vector4.TransformCoordinatesFromFloatsToRef(
            corner & 1 ? max.x + padding : min.x - padding,
            corner & 2 ? max.y + padding : min.y - padding,
            corner & 4 ? max.z + padding : min.z - padding, pickViewProjection, pickProjectedBounds)
        const {x, y, w} = pickProjectedBounds
        if (w <= 0) return true
        const screenX = (x / w + 1) * viewport.width / 2
        const screenY = (1 - y / w) * viewport.height / 2
        left = Math.min(left, screenX)
        right = Math.max(right, screenX)
        top = Math.min(top, screenY)
        bottom = Math.max(bottom, screenY)
    }
    return pickPointer.x >= left - actorPickMargin && pickPointer.x <= right + actorPickMargin
        && pickPointer.y >= top - actorPickMargin && pickPointer.y <= bottom + actorPickMargin
}

function projectClippedEdge(a: Vector4, b: Vector4, viewport: Viewport, minDepth: number): boolean {
    const aNear = a.z - minDepth * a.w, bNear = b.z - minDepth * b.w
    const aFar = a.w - a.z, bFar = b.w - b.z
    if ((aNear < 0 && bNear < 0) || (aFar < 0 && bFar < 0)) return false

    // Clip to the camera's depth range before dividing by w.
    const start = Math.max(aNear < 0 ? aNear / (aNear - bNear) : 0, aFar < 0 ? aFar / (aFar - bFar) : 0)
    const end = Math.min(bNear < 0 ? aNear / (aNear - bNear) : 1, bFar < 0 ? aFar / (aFar - bFar) : 1)
    const w0 = a.w + (b.w - a.w) * start, w1 = a.w + (b.w - a.w) * end
    if (start > end || w0 <= 0 || w1 <= 0) return false

    pickEdgeStart.set((1 + (a.x + (b.x - a.x) * start) / w0) * viewport.width / 2,
        (1 - (a.y + (b.y - a.y) * start) / w0) * viewport.height / 2, (a.z + (b.z - a.z) * start) / w0)
    pickEdgeEnd.set((1 + (a.x + (b.x - a.x) * end) / w1) * viewport.width / 2,
        (1 - (a.y + (b.y - a.y) * end) / w1) * viewport.height / 2, (a.z + (b.z - a.z) * end) / w1)
    return true
}

function closestProjectedEdge(mesh: AbstractMesh, poses: PickPositions, viewport: Viewport, minDepth: number, reverseDepth: boolean,
    maxDistanceSquared: number): number {
    if (!mesh.isEnabled() || !mesh.isVisible || mesh.visibility <= 0) return Infinity
    const world = mesh.computeWorldMatrix()
    if (!pointerNearMeshBounds(mesh, viewport)) return Infinity
    const indices = mesh.getIndices()
    const positions = poses.get(mesh) ?? mesh.getPositionData(true, true)
    if (!indices?.length || !positions) return Infinity

    world.multiplyToRef(pickViewProjection, pickMeshProjection)
    // Clip-space half planes allow rejecting a whole pose or triangle before edge projection.
    const left = (pickPointer.x - actorPickMargin) * 2 / viewport.width - 1
    const right = (pickPointer.x + actorPickMargin) * 2 / viewport.width - 1
    const bottom = 1 - (pickPointer.y + actorPickMargin) * 2 / viewport.height
    const top = 1 - (pickPointer.y - actorPickMargin) * 2 / viewport.height
    let outside = 15
    for (let vertex = 0; vertex < positions.length / 3; vertex++) {
        const i = vertex * 3
        const projected = pickProjectedVertices[vertex] ?? (pickProjectedVertices[vertex] = Vector4.Zero())
        Vector4.TransformCoordinatesFromFloatsToRef(positions[i], positions[i + 1], positions[i + 2], pickMeshProjection, projected)
        const {x, y, w} = projected
        pickOutside[vertex] = (x < left * w ? 1 : 0) | (x > right * w ? 2 : 0)
            | (y < bottom * w ? 4 : 0) | (y > top * w ? 8 : 0)
        outside &= pickOutside[vertex]
    }
    if (outside) return Infinity

    let closest = Infinity
    let closestDepth = Infinity
    // The pointer missed the triangles, so the closest point on their projection lies on an edge.
    for (const part of mesh.subMeshes) {
        const end = part.indexStart + part.indexCount
        for (let i = part.indexStart; i < end; i += 3) {
            if (pickOutside[indices[i]] & pickOutside[indices[i + 1]] & pickOutside[indices[i + 2]]) continue
            for (let edge = 0; edge < 3; edge++) {
                const a = pickProjectedVertices[indices[i + edge]]
                const b = pickProjectedVertices[indices[i + (edge + 1) % 3]]
                if (!projectClippedEdge(a, b, viewport, minDepth)) continue
                const {x: x0, y: y0, z: z0} = pickEdgeStart
                const dx = pickEdgeEnd.x - x0, dy = pickEdgeEnd.y - y0, dz = pickEdgeEnd.z - z0
                const lengthSquared = dx * dx + dy * dy
                const fraction = lengthSquared > 0
                    ? Math.max(0, Math.min(1, ((pickPointer.x - x0) * dx + (pickPointer.y - y0) * dy) / lengthSquared))
                    : Number(reverseDepth ? dz > 0 : dz < 0)
                const x = x0 + dx * fraction, y = y0 + dy * fraction
                const distanceSquared = (x - pickPointer.x) ** 2 + (y - pickPointer.y) ** 2
                if (distanceSquared > maxDistanceSquared || distanceSquared > closest) continue
                const z = z0 + dz * fraction
                const depth = reverseDepth ? -z : z
                if (distanceSquared === closest && depth >= closestDepth) continue
                closest = distanceSquared
                closestDepth = depth
                pickScreenPoint.set(x, y, z)
            }
        }
    }
    return closest
}

function pickActorNearPointer(scene: Scene, clickRay: Ray, groundDistance: number, poses: PickPositions): Targetable | null {
    const camera = scene.activeCamera
    if (!camera) return null
    const engine = scene.getEngine()
    const scale = engine.getHardwareScalingLevel()
    const height = engine.getRenderHeight() * scale
    const viewport = camera.viewport.toGlobal(engine.getRenderWidth() * scale, height)
    const top = height - viewport.y - viewport.height
    pickPointer.set(scene.pointerX - viewport.x, scene.pointerY - top)
    camera.getViewMatrix().multiplyToRef(camera.getProjectionMatrix(), pickViewProjection)
    pickViewProjection.invertToRef(pickInverseViewProjection)
    const minDepth = engine.isNDCHalfZRange ? 0 : -1

    let target: Targetable | null = null
    let closest = actorPickMargin ** 2
    let closestDepth = clickRay.length
    const checkMesh = (actor: Targetable, mesh: AbstractMesh) => {
        const distanceSquared = closestProjectedEdge(mesh, poses, viewport, minDepth, engine.useReverseDepthBuffer, closest)
        if (distanceSquared > closest) return

        // Unproject the nearest edge point for the same terrain checks as a direct hit.
        const {x, y, z} = pickScreenPoint
        Vector3.TransformCoordinatesFromFloatsToRef(x / viewport.width * 2 - 1, 1 - y / viewport.height * 2, z,
            pickInverseViewProjection, pickWorldPoint)
        scene.createPickingRayToRef(viewport.x + x, top + y, pickWorld, offsetPickRay, camera)
        const depth = Vector3.Distance(offsetPickRay.origin, pickWorldPoint)
        if (depth >= clickRay.length || (distanceSquared === closest && depth >= closestDepth)
            || depth > groundDistance || terrainDistance(scene, offsetPickRay, depth) < depth) return

        target = actor
        closest = distanceSquared
        closestDepth = depth
    }
    const checkHumanoid = (actor: Targetable, model?: AbstractMesh) => {
        if (!model?.isEnabled()) return
        for (const mesh of model.getChildMeshes()) checkMesh(actor, mesh)
    }
    for (const id of MonsterManager.visibleMonsters) {
        const monster = MonsterManager.monsters.get(id)
        if (monster?.model?.mesh) checkMesh(monster, monster.model.mesh)
    }
    for (const id of NpcManager.visibleNpcs) {
        const npc = NpcManager.npcs.get(id)
        if (npc) checkHumanoid(npc, npc.model?.model)
    }
    for (const id of NpcManager.visibleGuards) {
        const guard = NpcManager.guards.get(id)
        if (guard) checkHumanoid(guard, guard.model?.model)
    }
    return target
}

export const TargetingManager = {
    pickSignpost(ray: Ray) {
        let closestDistance = Infinity
        let signpost: WoodenSignpost | null = null
        for (const object of StaticsManager.visibleStatics) {
            if (!(object instanceof WoodenSignpost) || !object.intersectsRay(ray)) continue
            const distance = Vector3.DistanceSquared(ray.origin, object.renderPosition)
            if (distance < closestDistance) { signpost = object; closestDistance = distance }
        }
        return signpost
    },

    selectedTarget: null as Targetable | null,
    selectedCharacterId: ref<number | null>(null),
    selectionClearedByClick: false,

    targetCycleIndex: -1,
    lastCycleTime: 0 as number,

    pointerDownTime: -1 as number,
    autoTargetingEnabled: false as boolean,
    lastAutoTargetTime: 0 as number,

    async initialize() {
        this.selectedTarget = null
        this.selectedCharacterId.value = null
        this.selectionClearedByClick = false
        this.autoTargetingEnabled = Settings.autoTarget
    },

    onFrame(timeRate: number, actualTime: number) {
        if (actualTime - this.lastCycleTime > 1250) this.resetCycleIndex()

        if (this.selectedTarget && !this.isTargetVisible(this.selectedTarget)) {
            this.unselectTarget()
        }

        if (this.pointerDownTime > -1 && Date.now() - this.pointerDownTime > 1000) {
            this.autoTargetingEnabled = !this.autoTargetingEnabled
            this.selectionClearedByClick = false
            AudioManager.playGuiButtonToggle(this.autoTargetingEnabled)
            this.pointerDownTime = -1
            Settings.autoTarget = this.autoTargetingEnabled
            Settings.storeSettings()
            OnScreenMessageManager.addMessage(
                t('messages.autoTarget', {
                    state: this.autoTargetingEnabled ? t('messages.enabled') : t('messages.disabled'),
                }),
            )
        }

        if (this.autoTargetingEnabled && !this.selectionClearedByClick && this.lastAutoTargetTime + 1000 < actualTime) {
            if (this.selectedTarget == null && !GroundItemsManager.selectedItem) {
                this.cycleThroughClosestTargets()
                this.lastAutoTargetTime = actualTime
            }
        }
    },

    isTargetVisible(target: Targetable): boolean {
        // Use the same visibility sets as names; their display timers do not
        // determine whether a target can remain selected.
        switch (target.getObjectType()) {
            case 'M':
                return MonsterManager.visibleMonsters.has(target.id) || NpcManager.visibleGuards.has(target.id)
            case 'C':
                return target === MyPlayer.myChar || CharacterManager.visibleCharacters.has(target.id)
            case 'N':
                return NpcManager.visibleNpcs.has(target.id)
            default:
                return target.getDistanceFromMyPlayer() <= MyPlayer.visibilityRadius
        }
    },

    cycleThroughClosestTargets(manualInput?: 'tab' | 'touch') {
        const sortedMobs = MonsterManager.getVisibleMonstersSortedByDistance()
        let eligibleMobs = manualInput === 'touch' || this.autoTargetingEnabled
            ? sortedMobs.filter(mob => mob.getObjectType() === 'M' && mob.getRelationToMyPlayer() === 'ENEMY')
            : sortedMobs

        if (manualInput) {
            const attackers = eligibleMobs.filter(mob => MonsterManager.hasPartyAggro(mob))
            if (attackers.length > 1) eligibleMobs = attackers
        }

        const maxTargetsToCycle = 6
        const targetsToConsider = eligibleMobs.slice(0, maxTargetsToCycle)
        if (targetsToConsider.length === 0) return

        this.targetCycleIndex = (this.targetCycleIndex + 1) % targetsToConsider.length
        let target = targetsToConsider[this.targetCycleIndex]

        if (target === this.selectedTarget) {
            this.targetCycleIndex = (this.targetCycleIndex + 1) % targetsToConsider.length
            target = targetsToConsider[this.targetCycleIndex]
        }

        if (target) {
            this.setSelectedTarget(target)
        }
        this.lastCycleTime = Date.now()
    },

    onPointerDown() {
        AudioManager.playGuiButtonClick()
        this.pointerDownTime = Date.now()
        this.cycleThroughClosestTargets('touch')
    },

    onPointerUp() {
        this.pointerDownTime = -1
    },

    resolvePickRay(ray: Ray, scene?: Scene, loot?: {item: NonNullable<typeof GroundItemsManager.nearbyItem>, distance: number} | null) {
        const poses: PickPositions = new Map()
        let target: Targetable | null = null
        let closestDistance = ray.length
        let humanoidFallback: Targetable | null = null
        let fallbackDistance = ray.length
        const checkMesh = (actor: Targetable, mesh: AbstractMesh) => {
            const distance = hitMesh(ray, mesh, closestDistance, poses)
            if (distance < closestDistance) {
                target = actor
                closestDistance = distance
            }
        }
        const checkHumanoid = (actor: Targetable, model?: AbstractMesh) => {
            if (!model?.isEnabled()) return
            const meshes = model.getChildMeshes()
            for (const mesh of meshes) checkMesh(actor, mesh)
            // Heads and armor can be rendered as separate equipment instances.
            const body = meshes[0]
            if (!body || actor === MyPlayer.myChar) return
            const hit = ray.intersectsMesh(body, false, undefined, true)
            if (hit.hit && hit.distance < fallbackDistance) {
                humanoidFallback = actor
                fallbackDistance = hit.distance
            }
        }
        for (const id of MonsterManager.visibleMonsters) {
            const monster = MonsterManager.monsters.get(id)
            if (monster?.model?.mesh) checkMesh(monster, monster.model.mesh)
        }
        for (const id of CharacterManager.visibleCharacters) {
            const char = CharacterManager.characters.get(id)
            if (char && char !== MyPlayer.myChar) checkHumanoid(char, char.model?.model)
        }
        for (const id of NpcManager.visibleNpcs) {
            const npc = NpcManager.npcs.get(id)
            if (npc) checkHumanoid(npc, npc.model?.model)
        }
        for (const id of NpcManager.visibleGuards) {
            const guard = NpcManager.guards.get(id)
            if (guard) checkHumanoid(guard, guard.model?.model)
        }
        const myChar = MyPlayer.myChar
        if (myChar) checkHumanoid(myChar, myChar.model?.model)
        if (target == null && humanoidFallback) {
            target = humanoidFallback
            closestDistance = fallbackDistance
        }

        const groundDistance = scene ? terrainDistance(scene, ray) : ray.length
        if (loot && loot.distance < closestDistance && !MyPlayer.isDead.value && loot.distance <= groundDistance) {
            if (this.selectedTarget) this.unselectTarget()
            AudioManager.playGuiButtonClick()
            return {kind: 'loot', item: loot.item} as const
        }
        if (closestDistance > groundDistance) target = null

        if (target == null) {
            if (myChar?.model?.initialized) {
                const {x, y, z} = myChar.model.node.position
                const halfSize = Math.max(0.35, myChar.getBoxSize() / 2)
                const min = new Vector3(x - halfSize, y, z - halfSize)
                const max = new Vector3(x + halfSize, y + myChar.getModelHeight(), z + halfSize)
                if (ray.intersectsBoxMinMax(min, max)) {
                    this.clearSelectionOnClick()
                    return
                }
            }

            const signpost = this.pickSignpost(ray)
            if (signpost && !MyPlayer.isDead.value) return {kind: 'signpost', signpost} as const

            if (scene && (MonsterManager.visibleMonsters.size || NpcManager.visibleNpcs.size || NpcManager.visibleGuards.size)) {
                target = pickActorNearPointer(scene, ray, groundDistance, poses)
            }
        }
        if (!target) {
            if (myChar && groundDistance < ray.length) {
                const x = ray.origin.x + groundDistance * ray.direction.x
                const z = ray.origin.z + groundDistance * ray.direction.z
                MyPlayer.moveToPoint(x, z)
                return {kind: 'ground', x, z} as const
            }
            return
        }
        if (target === this.selectedTarget && MonsterManager.monsters.get(target.id) === target) {
            myChar.cancelPointMove()
            ActionButtonsManager.onclickActionButton(1)
            return
        }
        if (target === myChar || target === this.selectedTarget) {
            this.clearSelectionOnClick()
            return
        }
        this.setSelectedTarget(target)
        AudioManager.playGuiButtonClick()
    },

    setSelectedTarget(target: Targetable, allowAutoAttack: boolean = true) {
        if (MyPlayer.isDead.value) {
            return
        }
        if (this.selectedTarget !== target) {
            this.selectedTarget?.setSelectedVisual?.(false)
        }
        this.selectionClearedByClick = false
        GroundItemsManager.selectItem(null)
        this.selectedTarget = target
        this.selectedCharacterId.value = target.getObjectType() === 'C' ? target.id : null
        target.setSelectedVisual?.(true)
        OverlayManager.targetSelected(target!)
        target.nameDisplayTime = Date.now() + 1000

        if (allowAutoAttack) this.checkAutoAttackOnSelectedTarget()
    },

    checkAutoAttackOnSelectedTarget(overrideToggle: boolean = false) {
        const targetIsDeadCharacter = this.selectedTarget?.getObjectType() === 'C' && (this.selectedTarget as any).dead === true
        if (
            !MyPlayer.isDead.value &&
            !targetIsDeadCharacter &&
            this.selectedTarget &&
            this.isAttackableTarget(this.selectedTarget) &&
            (overrideToggle || ActionButtonsManager.isButtonToggled(CharacterActions.AUTO_ATTACK))
        ) {
            MyPlayer.myChar.autoAttackTarget = this.selectedTarget
            Connector.sendMessage(new SelectAutoAttackTarget(this.selectedTarget!.id, this.selectedTarget!.getObjectType()))
        }
    },

    isAttackableTarget(target: Targetable): boolean {
        return target.getRelationToMyPlayer() === 'ENEMY'
            || (target.getObjectType() === 'M' && target.getRelationToMyPlayer() === 'NEUTRAL' && target.huntable === true)
    },

    clearSelectionOnClick() {
        const target = this.selectedTarget
        if (MyPlayer.isDead.value) return
        if (!target) {
            GroundItemsManager.selectItem(null)
            return
        }

        this.selectionClearedByClick = true
        if (target === MyPlayer.myChar?.autoAttackTarget || target === MyPlayer.actionTarget) {
            MyPlayer.stopActions(true)
        } else {
            this.unselectTarget()
        }
        AudioManager.playGuiButtonClick()
    },

    unselectTarget() {
        GroundItemsManager.selectItem(null)
        this.selectedTarget?.setSelectedVisual?.(false)
        this.selectedTarget = null
        this.selectedCharacterId.value = null
        OverlayManager.unselectTarget()
    },

    resetCycleIndex() {
        this.targetCycleIndex = -1
    },
}

export interface Targetable {
    huntable?: boolean
    pos: Vector3
    id: number
    nameDisplayTime: number
    getPositionOnScreen(): { x: number; y: number } | null
    readonly targetMarkerScale?: number
    getTargetMarkerPosition?(): Vector3 | undefined
    getBoxSize(): number
    getName(): string
    getModelHeight(): number
    getNameTextNodeScreenPosition(): { x: number; y: number } | null
    getObjectType(): string
    getRelationToMyPlayer(): 'ALLY' | 'ENEMY' | 'NEUTRAL'
    getDistanceFromMyPlayer(): number
    setSelectedVisual?(selected: boolean): void
}
