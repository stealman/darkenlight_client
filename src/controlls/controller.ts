import { Scene, PointerEventTypes, Vector3, Matrix, Ray, type PointerInfo} from '@babylonjs/core'
import {MyPlayer} from "@/data/myPlayer";
import { ViewportManager } from '@/utils/viewport'
import { WorldAreaPreview } from '@/gm/worldAreaPreview'
import { GMSceneManager } from '@/babylon/gm/GmSceneManager'
import { GMManager, GmTabs } from '@/gm/GM'
import { TerrainManager } from '@/babylon/world/terrainManager'
import { TargetingManager } from '@/gui/targettingManager'
import { AudioManager } from '@/babylon/audio/audioManager'
import { ActionButtonsManager } from '@/gui/actionButtonsManager'
import { GuiButtonsManager } from '@/gui/guiButtonsManager'
import { GroundItemsManager } from '@/babylon/world/groundItemsManager'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { TreeManager } from '@/babylon/world/treeManager'
import { StaticContainer, PlankPile } from '@/babylon/world/statics/objects/campObjects'
import { CharacterManager } from '@/babylon/character/characterManager'
import { MonsterManager } from '@/babylon/monsters/monsterManager'
import { NpcManager } from '@/babylon/npc/npcManager'
import type { Targetable } from '@/gui/targettingManager'
import { StoryManager } from '@/data/storyManager'
import type { MineNestTarget } from '@game/game/story/mineCleanupNests'

const HOVER_AXES = ['x', 'y', 'z'] as const
const GM_TILE_HOVER_INTERVAL_MS = 50

export const Controller = {
    rightMousePressedTime: 0,

    lastDragMove: { x: 0, y: 0 },
    lastRightPointerPosition: null as { x: number, y: number } | null,
    lastJoystickVector: { dx: 0, dy: 0 },
    movementInputCancelled: false,
    hoverPointer: null as { x: number, y: number } | null,
    nextHoverCheckTime: 0,
    hoverRay: new Ray(Vector3.Zero(), Vector3.Zero()),
    hoverWorld: Matrix.Identity(),
    hoverMin: Vector3.Zero(),
    hoverMax: Vector3.Zero(),

    initializeController(scene: Scene) {
        this.hoverPointer = null
        this.nextHoverCheckTime = 0
        const canvas = scene.getEngine().getRenderingCanvas()
        let lastGmHoverTime = -Infinity
        let gmHoverTimer: ReturnType<typeof setTimeout> | undefined
        const cancelGmHover = () => {
            if (gmHoverTimer === undefined) return
            clearTimeout(gmHoverTimer)
            gmHoverTimer = undefined
        }
        const updateGmHover = () => {
            lastGmHoverTime = performance.now()
            this.pickGmTile(scene)
        }
        const queueGmHover = () => {
            if (gmHoverTimer !== undefined) return
            const delay = GM_TILE_HOVER_INTERVAL_MS - (performance.now() - lastGmHoverTime)
            if (delay <= 0) {
                updateGmHover()
                return
            }

            // Babylon tracks the latest pointer position while one hover update is pending.
            const tab = GMManager.tab
            const worldId = MyPlayer.worldId
            gmHoverTimer = setTimeout(() => {
                gmHoverTimer = undefined
                if (GMManager.gmPanelVisible.value && GMManager.consumePointerMoveEvents && GMManager.tab === tab
                    && MyPlayer.worldId === worldId && !MyPlayer.isDead.value) updateGmHover()
            }, Math.ceil(delay))
        }
        const onPointerLeave = () => {
            cancelGmHover()
            this.hoverPointer = null
            GuiButtonsManager.setPointedStone(null)
            GuiButtonsManager.pointedMineNest = null
            GuiButtonsManager.pointedQuestRemains = false
            if (!GMManager.staticHoverActive && GMManager.tab !== GmTabs.BIOME_EDIT) return
            GMManager.staticHoverActive = false
            GMSceneManager.hoverBlockMarker?.setEnabled(false)
        }
        canvas?.addEventListener('pointerleave', onPointerLeave)
        scene.onDisposeObservable.addOnce(() => {
            cancelGmHover()
            canvas?.removeEventListener('pointerleave', onPointerLeave)
        })
        scene.onPointerObservable.add((pointerInfo) => {
            if (StoryManager.blocked.value || StoryManager.interactionBlocked.value) return
            if (pointerInfo.type === PointerEventTypes.POINTERDOWN) cancelGmHover()
            if (WorldAreaPreview.handlePointer(pointerInfo, scene)) return
            const event = pointerInfo.event as PointerEvent
            if (event.pointerType === 'mouse' &&
                (pointerInfo.type === PointerEventTypes.POINTERMOVE || pointerInfo.type === PointerEventTypes.POINTERDOWN)) {
                this.hoverPointer = { x: event.clientX, y: event.clientY }
            }
            if (MyPlayer.isDead.value) {
                return
            }

            const touch = event.pointerType === 'touch'
            if (pointerInfo.type === PointerEventTypes.POINTERDOWN && (touch || event.buttons === 1)) {
                if (GMManager.pictureMode.value) return
                if (touch) this.hoverPointer = null
                if (GMManager.gmPanelVisible.value && GMManager.consumeLeftClickEvents) {
                    const foundTile = this.pickGmTile(scene, true)
                    if (GMManager.tab === GmTabs.BUILDINGS_EDIT) {
                        scene.createPickingRayToRef(scene.pointerX, scene.pointerY, this.hoverWorld, this.hoverRay, scene.activeCamera)
                        GMManager.onBuildingClick(this.hoverRay, foundTile)
                    } else if (foundTile) {
                        GMManager.onLeftClickEvent(event.shiftKey)
                    }
                } else {
                    this.resolveLeftPressed(scene)
                }
            }
            if (touch) return

            if (pointerInfo.type === PointerEventTypes.POINTERDOWN && event.button === 1) {
                event.preventDefault()
                GuiButtonsManager.clickFirstAvailableOpportunityButton()
                return
            }

            if (pointerInfo.type === PointerEventTypes.POINTERMOVE && event.buttons === 0
                && GMManager.gmPanelVisible.value && GMManager.consumePointerMoveEvents) {
                queueGmHover()
            }

            if (pointerInfo.type === PointerEventTypes.POINTERDOWN && event.button === 2) {
                this.movementInputCancelled = false
                this.rightMousePressedTime = Date.now()
                this.resolveRightPresssed(pointerInfo)
            }
            if (pointerInfo.type === PointerEventTypes.POINTERUP && event.button === 2) {
                MyPlayer.stopMove()
                this.rightMousePressedTime = 0
                this.lastRightPointerPosition = null
                this.movementInputCancelled = false
            }
            if (!this.movementInputCancelled && pointerInfo.type === PointerEventTypes.POINTERMOVE && event.buttons === 2) {
                this.resolveRightDrag(pointerInfo)
            }
        })
    },

    updateHoverNames(scene: Scene, time: number) {
        if (time < this.nextHoverCheckTime) return
        this.nextHoverCheckTime = time + 200
        const pointer = this.hoverPointer
        const canvas = scene.getEngine().getRenderingCanvas()
        if (!pointer || !canvas || !document.hasFocus() || MyPlayer.isDead.value ||
            GMManager.consumePointerMoveEvents || document.elementFromPoint(pointer.x, pointer.y) !== canvas) {
            GuiButtonsManager.setPointedStone(null)
            GuiButtonsManager.pointedMineNest = null
            GuiButtonsManager.pointedQuestRemains = false
            return
        }

        const rect = canvas.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return
        // Babylon's picking coordinates are CSS pixels relative to the canvas.
        scene.createPickingRayToRef(pointer.x - rect.left, pointer.y - rect.top,
            this.hoverWorld, this.hoverRay, scene.activeCamera)

        const hit = this.pickGroundItem(true)
        let nearestDistance = hit?.distance ?? Infinity
        let target: Targetable | null = null
        let groundItem = hit?.item

        const checkActor = (actor: Targetable, position: Vector3) => {
            if (actor === MyPlayer.myChar) return
            const halfSize = Math.max(0.35, actor.getBoxSize() / 2)
            this.hoverMin.set(position.x - halfSize, position.y, position.z - halfSize)
            this.hoverMax.set(position.x + halfSize, position.y + actor.getModelHeight(), position.z + halfSize)
            const distance = this.getHoverBoxDistance()
            if (distance < nearestDistance) {
                nearestDistance = distance
                target = actor
                groundItem = undefined
            }
        }
        for (const id of MonsterManager.visibleMonsters) {
            const monster = MonsterManager.monsters.get(id)
            if (monster?.model?.initialized) checkActor(monster, monster.model.node.position)
        }
        for (const id of CharacterManager.visibleCharacters) {
            const char = CharacterManager.characters.get(id)
            if (char?.model?.initialized) checkActor(char, char.model.node.position)
        }
        for (const id of NpcManager.visibleNpcs) {
            const npc = NpcManager.npcs.get(id)
            if (npc?.model?.initialized) checkActor(npc, npc.model.node.position)
        }
        for (const id of NpcManager.visibleGuards) {
            const guard = NpcManager.guards.get(id)
            if (guard?.model?.initialized) checkActor(guard, guard.model.node.position)
        }
        const nest = this.pickMineNest(nearestDistance)
        const remainsDistance = this.pickQuestRemains(nest?.distance ?? nearestDistance)
        const stone = StaticsManager.stoneObstacles?.pick(this.hoverRay, remainsDistance ?? nest?.distance ?? nearestDistance) ?? null
        GuiButtonsManager.setPointedStone(stone)
        GuiButtonsManager.pointedMineNest = stone || remainsDistance !== undefined ? null : nest?.target ?? null
        GuiButtonsManager.pointedQuestRemains = !stone && remainsDistance !== undefined
        if (stone || nest || remainsDistance !== undefined) return
        if (target) {
            const actor = target as Targetable
            actor.nameDisplayTime = Math.max(actor.nameDisplayTime, time + 600)
        }
        if (groundItem) {
            GroundItemsManager.hoveredItem = groundItem
            GroundItemsManager.hoverNameDisplayTime = time + 600
        }
    },

    pickGroundItem(includeGold: boolean) {
        let closest: typeof GroundItemsManager.nearbyItem = null
        let distance = Infinity
        for (const item of GroundItemsManager.visibleItems) {
            if (item.dropping || (!includeGold && item.gold)) continue
            const x = item.pos.x + item.dropOffsetX
            const y = item.animatedY
            const z = item.pos.z + item.dropOffsetZ
            // Thin instances stay unpickable; give small loot a forgiving hit area.
            this.hoverMin.set(x - 0.35, y - 0.15, z - 0.35)
            this.hoverMax.set(x + 0.35, y + 0.4, z + 0.35)
            const hit = this.getHoverBoxDistance()
            if (hit < distance) {
                distance = hit
                closest = item
            }
        }
        return closest ? {item: closest, distance} : null
    },

    getHoverBoxDistance(): number {
        // Slab intersection returns the front face, so overlapping objects choose
        // the closest hit rather than whichever collection was visited last.
        let near = 0
        let far = this.hoverRay.length
        for (const axis of HOVER_AXES) {
            const origin = this.hoverRay.origin[axis]
            const direction = this.hoverRay.direction[axis]
            const min = this.hoverMin[axis]
            const max = this.hoverMax[axis]
            if (Math.abs(direction) < 1e-8) {
                if (origin < min || origin > max) return Infinity
            } else {
                const a = (min - origin) / direction
                const b = (max - origin) / direction
                near = Math.max(near, Math.min(a, b))
                far = Math.min(far, Math.max(a, b))
                if (near > far) return Infinity
            }
        }
        return near
    },

    pickMineNest(maxDistance: number) {
        const terrain = TerrainManager.currentCavern
        if (!terrain) return null
        let closest: MineNestTarget | null = null
        for (const nest of StoryManager.mineNestTargets) {
            const {centerX: x, centerZ: z, offsetY} = nest
            const floor = terrain.sampleWalkSurface(x, z) ?? terrain.sampleSurface(x, z)
            if (floor === undefined) continue
            this.hoverMin.set(x - 0.85, floor + Math.min(0, offsetY) - .1, z - .85)
            this.hoverMax.set(x + 0.85, floor + Math.max(0, offsetY) + .75, z + .85)
            const distance = this.getHoverBoxDistance()
            if (distance >= maxDistance) continue
            maxDistance = distance
            closest = nest
        }
        return closest ? {target: closest, distance: maxDistance} : null
    },

    pickQuestRemains(maxDistance: number) {
        if (!StoryManager.missingPrisonerTarget) return
        const remains = GuiButtonsManager.getInspectableQuestRemains()
        if (!remains) return
        const {x, z} = remains
        const y = TerrainManager.sampleIndoorSurface(x, z)
        if (y === undefined) return
        this.hoverMin.set(x - .42, y - .12, z - .48)
        this.hoverMax.set(x + .42, y + .85, z + .48)
        const distance = this.getHoverBoxDistance()
        if (distance < maxDistance) return distance
    },

    processKeydown(e: KeyboardEvent) {
        if (StoryManager.interactionBlocked.value) return
        if (MyPlayer.isDead.value) {
            return
        }
        // Track the elevation modifier even if a GM checkbox still has focus.
        if (e.keyCode == 16) {
            GMManager.shiftPressed(true)
            return
        }
        const target = e.target as HTMLElement | null
        const togglePanel = e.key?.toLowerCase() === 'g' || e.code === 'KeyG'
        const panelControl = togglePanel && target instanceof HTMLInputElement
            && (target.type === 'checkbox' || target.type === 'time') && target.closest('#gmPanel')
        if (!panelControl && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
            || target instanceof HTMLSelectElement || target?.isContentEditable)) {
            return
        }

        if (e.key === 'Delete' || e.code === 'Delete') {
            if (e.repeat || e.isComposing || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
            if (MyPlayer.myChar?.className === 'GM'
                && (GMManager.deleteSelectedStaticFromKeyboard() || GMManager.deleteSelectedBuilding())) e.preventDefault()
            return
        }

        if (e.key?.toLowerCase() === 'm' || e.code === 'KeyM') {
            if (e.repeat || e.isComposing || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
            if (MyPlayer.myChar?.className !== 'GM' || !GMManager.gmPanelVisible.value) return
            const dialogOpen = Array.from(document.querySelectorAll('.dialog-backdrop'))
                .some(dialog => dialog.getClientRects().length > 0)
            if (!dialogOpen && GMManager.toggleSelectionMove()) e.preventDefault()
            return
        }

        // G - toggle the character's test panel.
        if (togglePanel) {
            if (e.repeat || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return
            if (GMManager.canUseTestControls()) {
                e.preventDefault()
                GMManager.toggleGmPanel()
            }
            return
        }

        // I - open inventory
        if ((e.key && e.key.toLowerCase() === 'i') || e.code === 'KeyI') {
            if (e.repeat) return
            window.dispatchEvent(new CustomEvent('ui:open-inventory'))
            return
        }

        // C toggles the character dialog, J toggles the journal.
        const journal = e.key?.toLowerCase() === 'j' || e.code === 'KeyJ'
        if (journal || e.key?.toLowerCase() === 'c' || e.code === 'KeyC') {
            if (e.repeat) return
            if (journal && (e.isComposing || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey)) return
            window.dispatchEvent(new CustomEvent('ui:open-character', {detail: {journal}}))
            return
        }

        // Space - click first available opportunity action
        if (e.code === 'Space' || e.keyCode === 32) {
            e.preventDefault()
            if (e.repeat) return
            GuiButtonsManager.clickFirstAvailableOpportunityButton()
            return
        }

        // TAB
        if (e.keyCode == 9) {
            AudioManager.playGuiButtonClick()
            e.preventDefault()
            TargetingManager.cycleThroughClosestTargets('tab')
        }

        // F1 to F10
        if (e.keyCode >= 112 && e.keyCode <= 121) {
            e.preventDefault()
            if (e.repeat) return

            const index = e.keyCode - 111
            ActionButtonsManager.externalPressActionButton(index)
        }

        // ESCAPE
        if (e.keyCode == 27) {
            MyPlayer.onClickEscape()
        }
    },

    processKeyup(e) {
        if (MyPlayer.isDead.value) {
            return
        }
        // Shift
        if (e.keyCode == 16) {GMManager.shiftPressed(false)}

        // F1 to F10
        if (e.keyCode >= 112 && e.keyCode <= 121) {
            const index = e.keyCode - 111
            ActionButtonsManager.externalReleaseActionButton(index)
        }
    },

    resolveLeftPressed(scene: Scene) {
        scene.createPickingRayToRef(scene.pointerX, scene.pointerY, this.hoverWorld, this.hoverRay, scene.activeCamera)

        let prop: StaticContainer | PlankPile | null = null
        let nearestDistance = Infinity
        for (const object of StaticsManager.visibleStatics) {
            if (!(object instanceof StaticContainer)
                && !(object instanceof PlankPile && GuiButtonsManager.isPlankPileAvailable(object.position))) continue
            object.setPickBounds(this.hoverMin, this.hoverMax)
            const distance = this.getHoverBoxDistance()
            if (distance < nearestDistance) {
                prop = object
                nearestDistance = distance
            }
        }
        const nest = this.pickMineNest(nearestDistance)
        const remainsDistance = this.pickQuestRemains(nest?.distance ?? nearestDistance)
        const stone = StaticsManager.stoneObstacles?.pick(this.hoverRay, remainsDistance ?? nest?.distance ?? nearestDistance)
        GuiButtonsManager.selectedQuestRemains = !stone && remainsDistance !== undefined
        if (stone) {
            GuiButtonsManager.pushStone(stone)
        } else if (remainsDistance !== undefined) {
            GuiButtonsManager.examineQuestRemains()
        } else if (nest) {
            GuiButtonsManager.destroyMineNest(nest.target)
        } else if (prop instanceof StaticContainer) {
            GuiButtonsManager.openContainer(prop)
        } else if (prop) {
            GuiButtonsManager.collectPlankPile(prop)
        } else {
            TargetingManager.resolvePickRay(this.hoverRay, scene, this.pickGroundItem(false))
        }
    },

    resolveRightPresssed(pointerInfo) {
        this.resolveRightMovement(pointerInfo.event.clientX, pointerInfo.event.clientY)
    },

    resolveRightMovement(clientX: number, clientY: number) {
        this.lastRightPointerPosition = { x: clientX, y: clientY }

        const myCharPosition = ViewportManager.getScreenPosition(MyPlayer.myModel!.model)
        const dx = clientX - myCharPosition.x
        const dy = clientY - myCharPosition.y
        const distance = Math.sqrt(dx * dx + dy * dy)

        const angleRadians = Math.atan2(dy, dx)
        MyPlayer.startMove(distance > 150 ? 'R' : 'W', angleRadians)
    },

    resolveRightDrag(pointerInfo: PointerInfo) {
        this.resolveRightPresssed(pointerInfo)
    },

    pickGmTile(scene: Scene, pickClick = false) {
        const staticEditor = GMManager.activeStaticTypes !== null
        const biomeEditor = GMManager.tab === GmTabs.BIOME_EDIT
        const pickGround = GMManager.groundCoverTool.value || (biomeEditor && GMManager.movingTree.value)
        const cavern = GMManager.tab === GmTabs.TERRAIN_EDIT && !TerrainManager.usesOutdoorTerrain()
            ? TerrainManager.cavernTerrain : null
        const pickResult = scene.pick(scene.pointerX, scene.pointerY, pickGround
            ? mesh => mesh.isEnabled() && mesh.isPickable && mesh.isVisible
                && TerrainManager.outdoorTerrain?.isSurfaceMesh(mesh) === true
            : cavern ? mesh => mesh.isEnabled() && cavern.isSurfaceMesh(mesh) : undefined)
        const tree = biomeEditor && !pickGround && !GMManager.indoorTerrain.value && pickResult?.ray
            ? TreeManager.pickTree(pickResult.ray, pickResult.hit ? pickResult.distance : Infinity) : undefined
        let foundTile = false
        if (tree) {
            foundTile = GMSceneManager.updateHoverBlockMarker(tree.position.x, tree.position.z) === true
        } else if (pickResult?.hit && pickResult.pickedPoint) {
            const tile = cavern?.getEditTileAtPick(pickResult.pickedMesh, pickResult.thinInstanceIndex) ?? pickResult.pickedPoint
            foundTile = GMSceneManager.updateHoverBlockMarker(tile.x, tile.z) === true
        } else if (pickResult?.ray && (!pickClick || !pickGround)) {
            foundTile = GMSceneManager.updateHoverBlockMarkerFromRay(pickResult.ray) === true
        }
        if (staticEditor && GMManager.staticHoverActive !== foundTile) {
            GMManager.staticHoverActive = foundTile
            GMSceneManager.hoverBlockMarker?.setEnabled(foundTile)
        }
        if (biomeEditor) GMSceneManager.hoverBlockMarker?.setEnabled(foundTile)
        return foundTile
    },

    processJoystick(dx: number, dy: number) {
        if (StoryManager.interactionBlocked.value) return
        this.lastJoystickVector = { dx, dy }

        if (dx === 0 && dy === 0) {
            MyPlayer.stopMove()
            this.movementInputCancelled = false
            return
        }

        // A fresh joystick movement is explicit player input, so it must always
        // re-enable movement after a teleport/login cancelled the previous input.
        this.movementInputCancelled = false

        // Translate joystick input to screen position
        const screenX = ViewportManager.viewportWidth / 2 + dx * (ViewportManager.viewportWidth / 2)
        const screenY = ViewportManager.viewportHeight / 2 + dy * (ViewportManager.viewportHeight / 2)

        const myCharPosition = ViewportManager.getScreenPosition(MyPlayer.myModel!.model)
        const deltaX = screenX - myCharPosition.x
        const deltaY = screenY - myCharPosition.y
        const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY)

        // If delta is too small, do not move
        if (distance < 10) {
            MyPlayer.stopMove()
            return
        }

        const angleRadians = Math.atan2(-deltaY, deltaX)
        MyPlayer.startMove(distance > 100 ? 'R' : 'W', angleRadians)
    },

    refreshMovementFromHeldInput() {
        if (StoryManager.interactionBlocked.value) {
            this.cancelHeldMovement()
            return
        }
        if (this.movementInputCancelled) {
            return
        }
        if (this.rightMousePressedTime > 0 && this.lastRightPointerPosition) {
            this.resolveRightMovement(this.lastRightPointerPosition.x, this.lastRightPointerPosition.y)
            return
        }

        if (this.lastJoystickVector.dx !== 0 || this.lastJoystickVector.dy !== 0) {
            this.processJoystick(this.lastJoystickVector.dx, this.lastJoystickVector.dy)
        }
    },

    cancelHeldMovement() {
        this.rightMousePressedTime = 0
        this.lastRightPointerPosition = null
        this.lastJoystickVector = { dx: 0, dy: 0 }
        this.movementInputCancelled = true
    },
}
