import {CONTAINER_USE_RANGE, staticContainers} from '@game/world/statics/staticContainers'
import { GroundItemsManager } from '@/babylon/world/groundItemsManager'
import { TreeManager } from '@/babylon/world/treeManager'
import { InventoryManager } from '@/data/inventoryManager'
import { AudioManager } from '@/babylon/audio/audioManager'
import { MyPlayer } from '@/data/myPlayer'
import { WorldDataManager } from '@/data/worldDataManager'
import { WeaponCategories } from '@/data/items/item'
import { Connector } from '@/network/connector'
import { CollectPlankPileMsg, DestroyMineNestMsg, ExamineQuestRemainsMsg, FireArrowsActionMsg, GatheringActionMsg, PushStoneObstacleMsg, RequestCookingMsg, RestingActionMsg, UseBuildingDoorMsg } from '@/network/messages'
import { CharacterAction, CharacterActions } from '@/data/actions/characterActions'
import { TargetingManager } from '@/gui/targettingManager'
import { GMManager } from '@/gm/GM'
import {NpcInteractionManager} from '@/data/npcInteractionManager'
import {NpcManager} from '@/babylon/npc/npcManager'
import { BuildingManager } from '@/babylon/world/buildings/buildingManager'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { ContainerManager } from '@/data/containerManager'
import { Vector3 } from '@babylonjs/core'
import { Utils } from '@/utils/utils'
import {PartyManager} from '@/data/partyManager'
import {t} from '@/i18n'
import {MonsterManager} from '@/babylon/monsters/monsterManager'
import {Monster} from '@/babylon/monsters/monster'
import {MonsterTypes} from '@/babylon/monsters/codebook/monsterCodebook'
import {ShearSheepMsg} from '@/network/messages'
import { SignpostReader } from '@/gui/signpostReader'
import { Settings } from '@/settings/settings'
import type { WoodenSignpost } from '@/babylon/world/statics/objects/woodenSignpost'
import type { StoneObstacle } from '@/babylon/world/statics/objects/stoneObstacle'
import type { StaticContainer } from '@/babylon/world/statics/objects/campObjects'
import type { StaticObject } from '@/babylon/world/statics/objects/baseStaticObject'
import { PLANK_PILE_PICKUP_RANGE, PLANK_PILE_STATIC_ID, plankPileKey } from '@game/world/statics/plankPile'
import { STONE_OBSTACLE_PUSH_RANGE, stoneObstacleOffset } from '@game/world/statics/stoneObstacle'
import type Character from '@/babylon/character/character'
import { StoryManager } from '@/data/storyManager'
import { WOOD_BY_TREE_LEVEL } from '@game/game/mechanics/gathering'
import { MISSING_PRISONER_NECKLACE_ID, ResourcesCodebookData } from '@game/character/items/codebook/resourcesCodebook'
import { MINE_NEST_REACH, type MineNestTarget } from '@game/game/story/mineCleanupNests'
import { showQuestObjectHighlight } from '@/babylon/world/statics/questObjectHighlight'

const SIGNPOST_STATIC_TYPE = 404
const SIGNPOST_REACH = 2
const OPPORTUNITY_UPDATE_INTERVAL = 100
const woodKeys = WOOD_BY_TREE_LEVEL.map(id => ResourcesCodebookData.find(resource => resource.id === id)!.name)

function approachObject(x: number, z: number, range: number, use: () => void) {
    const worldId = MyPlayer.worldId
    MyPlayer.moveToPoint(x, z, {range, onArrival() {
        if (MyPlayer.worldId !== worldId || !MyPlayer.canMove() || StoryManager.blocked.value || StoryManager.interactionBlocked.value) return
        use()
    }})
}

class GuiOpportunityButtonAction {
    constructor(
        readonly name: string,
        readonly icon: string,
        readonly captionKey: string,
        readonly labelKey = captionKey,
        readonly abbreviation?: string,
    ) {}
}

class GuiOpportunityButton {
    readonly htmlEl = document.createElement('div')
    readonly caption = document.createElement('span')
    visible = false
    forSelectedTarget = false
    private resourceKey?: string

    constructor(readonly action: GuiOpportunityButtonAction) {
        this.htmlEl.id = `btn-opportunity-${action.name.toLowerCase()}`
        this.htmlEl.className = 'gui-action-button'
        this.htmlEl.setAttribute('role', 'button')
        if (action.abbreviation) {
            this.htmlEl.classList.add('gui-opportunity-text-button')
            this.htmlEl.textContent = action.abbreviation
        } else {
            this.htmlEl.innerHTML = `<img class="action-icon" src="/images/icons/buttons/${action.icon}.png" alt="">`
        }
        this.caption.className = 'opportunity-caption ui-text-gradient ui-text-gradient--no-shadow'
        this.htmlEl.append(this.caption)
        this.updateLabel()
        this.htmlEl.style.display = 'none'
    }

    updateLabel() {
        const suffix = this.resourceKey ? ` – ${t(`items.resources.${this.resourceKey}`)}` : ''
        this.caption.textContent = t(this.action.captionKey) + suffix
        this.htmlEl.setAttribute('aria-label', t(this.action.labelKey) + suffix)
    }

    setResource(key: string | undefined) {
        this.setVisible(!!key)
        if (this.resourceKey === key) return
        this.resourceKey = key
        this.updateLabel()
    }

    setVisible(visible: boolean, forSelectedTarget = false) {
        this.forSelectedTarget = visible && forSelectedTarget
        if (this.visible === visible) return
        this.visible = visible
        this.htmlEl.style.display = visible ? 'flex' : 'none'
    }
}

// Order breaks ties when two actions are equally close.
export const GuiOpportunityActions = {
    SHEAR_SHEEP: new GuiOpportunityButtonAction('SHEAR_SHEEP', 'btn_shear', 'opportunities.shear', 'items.resources.shear-sheep'),
    PICKUP_ITEM: new GuiOpportunityButtonAction('PICKUP_ITEM', 'btn_pick', 'opportunities.pickup'),
    RESTING: new GuiOpportunityButtonAction('RESTING', 'btn_rest', 'opportunities.rest'),
    MINING: new GuiOpportunityButtonAction('MINING', 'btn_pickaxe', 'opportunities.mine'),
    LUMBERJACKING: new GuiOpportunityButtonAction('LUMBERJACKING', 'btn_lumber', 'opportunities.chop'),
    COOKING: new GuiOpportunityButtonAction('COOKING', 'btn_cooking', 'opportunities.cook'),
    WAIT: new GuiOpportunityButtonAction('WAIT', 'btn_wait', 'opportunities.wait'),
    USE_DOOR: new GuiOpportunityButtonAction('USE_DOOR', 'btn_use_door', 'opportunities.door'),
    USE_CHEST: new GuiOpportunityButtonAction('USE_CHEST', 'btn_use_chest', 'opportunities.container'),
    PUSH_STONE: new GuiOpportunityButtonAction('PUSH_STONE', 'btn_push', 'stoneObstacle.push'),
    DESTROY_NEST: new GuiOpportunityButtonAction('DESTROY_NEST', 'btn_destroy_nest', 'opportunities.destroy', 'story.actOne.mineCleanup.destroyNest'),
    EXAMINE_REMAINS: new GuiOpportunityButtonAction('EXAMINE_REMAINS', 'btn_lupa', 'story.actOne.missingPrisoner.examine', 'story.actOne.missingPrisoner.examineRemains'),
    NPC_USE: new GuiOpportunityButtonAction('NPC_USE', 'btn_chat', 'opportunities.talk'),
    NPC_EDIT: new GuiOpportunityButtonAction('NPC_EDIT', '', 'opportunities.edit', 'opportunities.editNpc', 'NPC'),
    BOT_EDIT: new GuiOpportunityButtonAction('BOT_EDIT', '', 'opportunities.edit', 'opportunities.editBot', 'BOT'),
    READ_SIGNPOST: new GuiOpportunityButtonAction('READ_SIGNPOST', 'btn_lupa', 'opportunities.read', 'signpost.read'),
    PARTY_INVITE: new GuiOpportunityButtonAction('PARTY_INVITE', 'btn_party_invite', 'opportunities.invite', 'party.invite'),
}

export const GuiButtonsManager = {
    fireArrowsMessageCooldown: 5000 as number,
    lastFireArrowsMessageTime: 0 as number,
    opportunityButtonsPanel: null as HTMLElement,
    opportunityButtons: new Map<string, GuiOpportunityButton>(),
    primaryOpportunityButton: null as GuiOpportunityButton | null,
    nextOpportunityUpdateAt: 0,
    opportunityDistances: new Map<string, number>(),
    pushableStone: null as StoneObstacle | null,
    pointedStone: null as StoneObstacle | null,
    pointedMineNest: null as MineNestTarget | null,
    pointedQuestRemains: false,
    selectedQuestRemains: false,

    initialize() {
        this.nextOpportunityUpdateAt = 0
        this.pushableStone = this.pointedStone = null
        this.pointedMineNest = null
        this.pointedQuestRemains = false
        this.selectedQuestRemains = false
        showQuestObjectHighlight()
        this.opportunityButtonsPanel = document.getElementById("opportunity-action-buttons") as HTMLElement
        this.createOpportunityButtons()
        this.renderOpportunityButtons()
    },

    createOpportunityButtons() {
        this.opportunityButtons.clear()
        this.primaryOpportunityButton = null
        for (const action of Object.values(GuiOpportunityActions)) {
            this.opportunityButtons.set(action.name, new GuiOpportunityButton(action))
        }
    },

    refreshOpportunityLabels() {
        this.opportunityButtons.forEach(button => button.updateLabel())
    },

    renderOpportunityButtons() {
        if (!this.opportunityButtonsPanel) {
            return
        }

        this.opportunityButtonsPanel.innerHTML = ""
        this.opportunityButtons.forEach((button) => {
            // Finish the phone tap before replacing the HUD under the finger with a dialog.
            const opensDialog = button.action === GuiOpportunityActions.NPC_USE || button.action === GuiOpportunityActions.WAIT ||
                button.action === GuiOpportunityActions.USE_CHEST || button.action === GuiOpportunityActions.COOKING ||
                button.action === GuiOpportunityActions.EXAMINE_REMAINS
            button.htmlEl.onpointerdown = (e) => {
                if (opensDialog && Settings.deviceType === 'PHONE') return
                e.preventDefault()
                this.onclickOpportunityButton(button.action.name)
            }
            button.htmlEl.onpointerup = (e) => {
                if (opensDialog && Settings.deviceType === 'PHONE') return
                e.preventDefault()
            }
            if (opensDialog) button.htmlEl.onclick = () => {
                if (Settings.deviceType === 'PHONE') this.onclickOpportunityButton(button.action.name)
            }
            this.opportunityButtonsPanel.appendChild(button.htmlEl)
        })
    },

    onFrame(actualTime: number = Date.now(), showOpportunities = true) {
        if (MyPlayer.isDead.value) {
            this.opportunityButtons.forEach((button) => button.setVisible(false))
            this.setPrimaryOpportunityButton(null)
            this.setPointedStone(null)
            this.pointedMineNest = null
            this.pointedQuestRemains = false
            this.selectedQuestRemains = false
            showQuestObjectHighlight()
            this.nextOpportunityUpdateAt = 0
            return
        }
        this.trySendFireArrowsAction()
        // Space explicitly refreshes these actions even when their buttons are hidden.
        if (!showOpportunities) {
            if (this.nextOpportunityUpdateAt !== 0) {
                this.setPrimaryOpportunityButton(null)
                this.updateStoneHighlights()
                showQuestObjectHighlight()
                this.nextOpportunityUpdateAt = 0
            }
            return
        }
        if (actualTime < this.nextOpportunityUpdateAt) return
        this.nextOpportunityUpdateAt = actualTime + OPPORTUNITY_UPDATE_INTERVAL
        this.opportunityDistances.clear()
        const pickup = GroundItemsManager.nearbyItem
        this.opportunityButtons.get(GuiOpportunityActions.PICKUP_ITEM.name)!.setVisible(
            GroundItemsManager.canPickUpItem() && (pickup !== null || this.getClosestPlankPile() !== null),
            pickup !== null && pickup === GroundItemsManager.selectedItem)

        this.updateGatheringButtons()

        this.opportunityButtons.get(GuiOpportunityActions.RESTING.name)!.setVisible(MyPlayer.nearFireplace !== null)
        this.opportunityButtons.get(GuiOpportunityActions.COOKING.name)!.setVisible(MyPlayer.nearFireplace !== null)
        this.opportunityButtons.get(GuiOpportunityActions.WAIT.name)!.setVisible(MyPlayer.nearFireplace?.allowWaiting === true)
        const doorId = BuildingManager.getClosestDoorIdInDistance(MyPlayer.myChar.pos, 1.5)
        this.opportunityButtons.get(GuiOpportunityActions.USE_DOOR.name)!.setVisible(doorId !== null)
        this.cacheOpportunityDistance(GuiOpportunityActions.USE_DOOR.name,
            doorId === null ? null : BuildingManager.buildings.get(doorId)?.getDoorPosition())
        const container = this.getClosestUsableContainer()
        this.opportunityButtons.get(GuiOpportunityActions.USE_CHEST.name)!.setVisible(
            typeof container?.status?.containerId === 'string'
        )
        const containerDistance = container
            ? StaticsManager.getDistanceToStaticFootprint(MyPlayer.myChar.pos, container.position, container.getSize()) : Infinity
        this.opportunityDistances.set(GuiOpportunityActions.USE_CHEST.name, containerDistance * containerDistance)
        if (this.pointedStone && !StaticsManager.stoneObstacles?.visible.has(this.pointedStone)) this.setPointedStone(null)
        this.pushableStone = this.getPushableStone()
        this.opportunityButtons.get(GuiOpportunityActions.PUSH_STONE.name)!.setVisible(this.pushableStone !== null)
        this.opportunityDistances.set(GuiOpportunityActions.PUSH_STONE.name,
            this.pushableStone ? this.getStoneDistanceSquared(this.pushableStone) : Infinity)
        const nest = this.getReachableMineNest()
        this.opportunityButtons.get(GuiOpportunityActions.DESTROY_NEST.name)!.setVisible(nest !== null)
        this.opportunityDistances.set(GuiOpportunityActions.DESTROY_NEST.name, nest ? this.getNestDistanceSquared(nest) : Infinity)
        const pointed = this.pointedMineNest
        const highlightNest = pointed && StoryManager.mineNestTargets.includes(pointed) ? pointed : nest
        const remainsTarget = this.getInspectableQuestRemains()
        if (!remainsTarget) this.selectedQuestRemains = false
        const remains = this.getReachableQuestRemains(remainsTarget)
        if (remainsTarget && (this.pointedQuestRemains || this.selectedQuestRemains)) {
            showQuestObjectHighlight(remainsTarget.x, remainsTarget.z, .63)
        } else {
            showQuestObjectHighlight(highlightNest?.centerX, highlightNest?.centerZ)
        }
        this.opportunityButtons.get(GuiOpportunityActions.EXAMINE_REMAINS.name)!.setVisible(remains != null)
        this.cacheOpportunityDistance(GuiOpportunityActions.EXAMINE_REMAINS.name, remains)
        const signpost = this.getClosestReadableSignpost()
        this.opportunityButtons.get(GuiOpportunityActions.READ_SIGNPOST.name)!.setVisible(signpost !== null)
        const signpostDistance = signpost
            ? StaticsManager.getDistanceToStaticFootprint(MyPlayer.myChar.pos, signpost.position, signpost.getSize()) : Infinity
        this.opportunityDistances.set(GuiOpportunityActions.READ_SIGNPOST.name, signpostDistance * signpostDistance)
        const selectedTarget = TargetingManager.selectedTarget
        const selectedCharacter = selectedTarget?.getObjectType() === 'C' ? selectedTarget as Character : null
        const party = PartyManager.state.value
        this.opportunityButtons.get(GuiOpportunityActions.PARTY_INVITE.name)!.setVisible(
            selectedCharacter !== null && selectedCharacter.id !== MyPlayer.myChar.id
            && !selectedCharacter.dead && !selectedCharacter.partyInviteBlocked
            && (!party || party.leaderId === MyPlayer.myChar.id)
            && !party?.members.some(member => member.id === selectedCharacter.id),
            true
        )
        const npc = NpcManager.getInteractionNpc(3)
        const sheep = this.getShearableSheep()
        this.opportunityButtons.get(GuiOpportunityActions.SHEAR_SHEEP.name)!.setVisible(sheep !== null, sheep === selectedTarget)
        this.cacheOpportunityDistance(GuiOpportunityActions.SHEAR_SHEEP.name, sheep?.pos)
        this.cacheOpportunityDistance(GuiOpportunityActions.NPC_USE.name, npc?.pos)
        this.opportunityButtons.get(GuiOpportunityActions.NPC_USE.name)!.setVisible(npc !== null, npc === selectedTarget)
        this.opportunityButtons.get(GuiOpportunityActions.NPC_EDIT.name)!.setVisible(
            MyPlayer.myChar?.className === 'GM' && (
                selectedTarget?.getObjectType() === 'N'
                || (selectedTarget?.getObjectType() === 'M' && NpcManager.guards.has(selectedTarget.id))
            ),
            true
        )
        this.opportunityButtons.get(GuiOpportunityActions.BOT_EDIT.name)!.setVisible(
            MyPlayer.myChar?.className === 'GM'
            && selectedTarget?.getObjectType() === 'C'
            && (selectedTarget as any).isBot === true,
            true
        )

        this.updateOpportunityPriority()
        this.updateStoneHighlights()
    },

    updateGatheringButtons() {
        const char = MyPlayer.myChar
        const mining = GuiOpportunityActions.MINING.name
        const map = WorldDataManager.worldDataMap.get(MyPlayer.worldId)?.blockMap
        let closest = Infinity
        let oreKey: string | undefined
        if (char && map && StoryManager.oreMiningAvailable) {
            for (const {x, z} of Utils.getCoveredBlocks(char.pos.x, char.pos.z, char.getBoxSize())) {
                const deposit = map[x]?.[z]?.deposit
                if (!deposit) continue
                const distance = (char.pos.x - x) ** 2 + (char.pos.z - z) ** 2
                if (distance < closest) {
                    closest = distance
                    oreKey = deposit.key
                }
            }
        }
        this.opportunityDistances.set(mining, closest)
        this.opportunityButtons.get(mining)!.setResource(oreKey)

        const chopping = GuiOpportunityActions.LUMBERJACKING.name
        const target = char && TreeManager.getWoodcuttingTarget(char.pos, 1.5)
        this.opportunityDistances.set(chopping, target?.closestDistanceSquared ?? Infinity)
        this.opportunityButtons.get(chopping)!.setResource(target ? woodKeys[target.level - 1] : undefined)
    },

    setPointedStone(stone: StoneObstacle | null) {
        if (this.pointedStone === stone) return
        this.pointedStone = stone
        this.updateStoneHighlights()
    },

    updateStoneHighlights() {
        const primary = this.primaryOpportunityButton?.action === GuiOpportunityActions.PUSH_STONE ? this.pushableStone : null
        StaticsManager.stoneObstacles?.setHighlights(this.pointedStone, primary)
    },

    getStoneDistanceSquared(stone: StoneObstacle) {
        const {x, z} = MyPlayer.myChar.pos
        const {dx, dz} = stoneObstacleOffset(x, z, stone.position.x, stone.position.z, stone.getSizeX(), stone.getSizeZ())
        return dx * dx + dz * dz
    },

    getPushableStone() {
        const visible = StaticsManager.stoneObstacles?.visible
        if (!visible?.size) return null
        let closest: StoneObstacle | null = null
        let bestDistance = STONE_OBSTACLE_PUSH_RANGE ** 2
        for (const stone of visible) {
            const distance = this.getStoneDistanceSquared(stone)
            if (distance > 0 && distance <= bestDistance) {
                bestDistance = distance
                closest = stone
            }
        }
        return closest
    },

    cacheOpportunityDistance(actionName: string, target: {x: number, z: number} | null | undefined) {
        const position = MyPlayer.myChar.pos
        this.opportunityDistances.set(actionName, target
            ? (position.x - target.x) ** 2 + (position.z - target.z) ** 2 : Infinity)
    },

    updateOpportunityPriority() {
        let closestButton: GuiOpportunityButton | null = null
        let closestDistanceSquared = Infinity
        for (const button of this.opportunityButtons.values()) {
            if (!button.visible) continue
            if (button.forSelectedTarget) {
                this.setPrimaryOpportunityButton(button)
                return
            }
            const distanceSquared = this.getOpportunityDistanceSquared(button.action.name)
            // Strict comparison preserves the original order when targets are equally close.
            if (closestButton === null || distanceSquared < closestDistanceSquared) {
                closestButton = button
                closestDistanceSquared = distanceSquared
            }
        }
        this.setPrimaryOpportunityButton(closestButton)
    },

    setPrimaryOpportunityButton(button: GuiOpportunityButton | null) {
        if (button === this.primaryOpportunityButton) return
        this.primaryOpportunityButton?.htmlEl.setAttribute('data-primary', 'false')
        this.primaryOpportunityButton = button
        button?.htmlEl.setAttribute('data-primary', 'true')
    },

    getOpportunityDistanceSquared(actionName: string): number {
        const cached = this.opportunityDistances.get(actionName)
        if (cached !== undefined) return cached
        const playerPos = MyPlayer.myChar.pos
        let target: { x: number, z: number } | null | undefined = null
        switch (actionName) {
            case GuiOpportunityActions.PICKUP_ITEM.name:
                target = GroundItemsManager.nearbyItem?.pos ?? this.getClosestPlankPile()?.position
                break
            case GuiOpportunityActions.RESTING.name:
            case GuiOpportunityActions.WAIT.name:
            case GuiOpportunityActions.COOKING.name:
                target = MyPlayer.nearFireplace
                break
            case GuiOpportunityActions.USE_DOOR.name: {
                const doorId = BuildingManager.getClosestDoorIdInDistance(playerPos, 1.5)
                target = doorId === null ? null : BuildingManager.buildings.get(doorId)?.getDoorPosition()
                break
            }
            case GuiOpportunityActions.USE_CHEST.name: {
                const container = this.getClosestUsableContainer()
                if (!container) return Infinity
                const distance = StaticsManager.getDistanceToStaticFootprint(playerPos, container.position, container.getSize())
                return distance * distance
            }
            case GuiOpportunityActions.READ_SIGNPOST.name: {
                const signpost = this.getClosestReadableSignpost()
                if (!signpost) return Infinity
                const distance = StaticsManager.getDistanceToStaticFootprint(playerPos, signpost.position, signpost.getSize())
                return distance * distance
            }
        }
        if (!target) return Infinity
        const dx = playerPos.x - target.x
        const dz = playerPos.z - target.z
        return dx * dx + dz * dz
    },

    onclickOpportunityButton(actionName: string) {
        if (MyPlayer.isDead.value) {
            return
        }
        if (actionName === GuiOpportunityActions.USE_CHEST.name) {
            const container = this.getClosestUsableContainer()
            if (container) this.openContainer(container)
            return
        }
        if (actionName === GuiOpportunityActions.PUSH_STONE.name) {
            const stone = this.getPushableStone()
            if (stone) this.pushStone(stone)
            return
        }
        if (actionName === GuiOpportunityActions.DESTROY_NEST.name) {
            const nest = this.getReachableMineNest()
            if (nest) this.destroyMineNest(nest)
            return
        }
        if (actionName === GuiOpportunityActions.EXAMINE_REMAINS.name) {
            this.examineQuestRemains()
            return
        }
        // The reader owns its opening/closing click sound.
        if (actionName === GuiOpportunityActions.READ_SIGNPOST.name) {
            const signpost = this.getClosestReadableSignpost()
            if (signpost) this.readSignpost(signpost)
            return
        }
        AudioManager.playGuiButtonClick()
        switch (actionName) {
            case GuiOpportunityActions.SHEAR_SHEEP.name: {
                const sheep = this.getShearableSheep()
                if (sheep) Connector.sendMessage(new ShearSheepMsg(sheep.id))
                break
            }
            case GuiOpportunityActions.PARTY_INVITE.name:
                if (TargetingManager.selectedTarget?.getObjectType() === 'C') PartyManager.invite(TargetingManager.selectedTarget.id)
                break
            case GuiOpportunityActions.PICKUP_ITEM.name:
                this.clickOnPickupItemButton()
                break
            case GuiOpportunityActions.MINING.name:
                if (StoryManager.oreMiningAvailable) Connector.sendMessage(new GatheringActionMsg(CharacterActions.MINING.name))
                break
            case GuiOpportunityActions.LUMBERJACKING.name:
                Connector.sendMessage(new GatheringActionMsg(CharacterActions.LUMBERJACKING.name))
                break
            case GuiOpportunityActions.RESTING.name:
                this.clickOnRestingButton()
                break
            case GuiOpportunityActions.COOKING.name:
                this.clickOnCookingButton()
                break
            case GuiOpportunityActions.WAIT.name: {
                const fire = MyPlayer.nearFireplace
                if (!fire?.allowWaiting || MyPlayer.campfireWait.value) break
                if (!MyPlayer.activeAction) MyPlayer.stopMove()
                MyPlayer.campfireWait.value = {worldId: MyPlayer.worldId, x: fire.x, z: fire.z}
                break
            }
            case GuiOpportunityActions.USE_DOOR.name:
                this.clickOnUseDoorButton()
                break
            case GuiOpportunityActions.NPC_USE.name:
                this.clickOnNpcUseButton()
                break
            case GuiOpportunityActions.NPC_EDIT.name:
                this.clickOnNpcEditButton()
                break
            case GuiOpportunityActions.BOT_EDIT.name:
                this.clickOnBotEditButton()
                break
        }
    },

    clickFirstAvailableOpportunityButton() {
        if (MyPlayer.isDead.value) {
            return false
        }
        this.nextOpportunityUpdateAt = 0
        this.onFrame()
        const button = this.primaryOpportunityButton
        if (button?.visible) {
            this.onclickOpportunityButton(button.action.name)
            return true
        }
        return false
    },

    clickOnPickupItemButton() {
        if (GroundItemsManager.nearbyItem) InventoryManager.pickItem()
        else {
            const pile = this.getClosestPlankPile()
            if (pile) this.collectPlankPile(pile)
        }
    },

    getShearableSheep(): Monster | null {
        if (!MyPlayer.myChar) return null
        let closest: Monster | null = null
        const rangeSquared = 3 * 3
        let distanceSquared = rangeSquared
        const now = Date.now()
        for (const sheep of MonsterManager.monsters.values()) {
            if (sheep.mobType !== MonsterTypes.SHEEP || sheep.killedTime || sheep.hpPercent <= 0 || sheep.woolReadyAt > now) continue
            const currentDistanceSquared = Vector3.DistanceSquared(MyPlayer.myChar.pos, sheep.pos)
            if (sheep === TargetingManager.selectedTarget && currentDistanceSquared <= rangeSquared) return sheep
            if (currentDistanceSquared <= distanceSquared) {
                closest = sheep
                distanceSquared = currentDistanceSquared
            }
        }
        return closest
    },

    clickOnRestingButton() {
        if (MyPlayer.nearFireplace == null) {
            return
        }

        if (MyPlayer.activeAction?.name === CharacterActions.RESTING.name) {
            MyPlayer.stopActions()
            return
        }
        Connector.sendMessage(new RestingActionMsg(MyPlayer.nearFireplace.x, MyPlayer.nearFireplace.z))
    },

    clickOnCookingButton() {
        if (MyPlayer.nearFireplace) {
            Connector.sendMessage(new RequestCookingMsg(MyPlayer.nearFireplace.x, MyPlayer.nearFireplace.z))
        }
    },

    clickOnUseDoorButton() {
        const buildingId = BuildingManager.getClosestDoorIdInDistance(MyPlayer.myChar.pos, 1.5)
        if (buildingId !== null) {
            Connector.sendMessage(new UseBuildingDoorMsg(buildingId))
        }
    },

    openContainer(container: StaticContainer, approach = false) {
        const containerId = container.status?.containerId
        if (MyPlayer.isDead.value || !MyPlayer.myChar || typeof containerId !== 'string') return
        if (StaticsManager.getDistanceToStaticFootprint(MyPlayer.myChar.pos, container.position, container.getSize()) > CONTAINER_USE_RANGE) {
            if (approach) approachObject(container.renderPosition.x, container.renderPosition.z, CONTAINER_USE_RANGE, () => {
                if (StaticsManager.containers.has(container) && container.status?.containerId === containerId) this.openContainer(container)
            })
            return
        }
        AudioManager.playGuiButtonClick()
        ContainerManager.open(containerId, staticContainers.get(container.type)!.style)
    },

    isPlankPileAvailable({x, z}: {x: number, z: number}) {
        return !MyPlayer.claimedPlankPiles.has(plankPileKey(MyPlayer.worldId, x, z))
    },

    getClosestPlankPile() {
        if (!MyPlayer.myChar) return null
        return StaticsManager.getClosestStaticInDistance(PLANK_PILE_STATIC_ID, MyPlayer.myChar.pos, PLANK_PILE_PICKUP_RANGE,
            object => this.isPlankPileAvailable(object.position))
    },

    collectPlankPile(pile: StaticObject, approach = false) {
        if (MyPlayer.worldTransitionPending || !this.isPlankPileAvailable(pile.position)) return
        const {x, z} = pile.position
        const pos = MyPlayer.myChar.pos
        if (Math.hypot(pos.x - x, pos.z - z) > PLANK_PILE_PICKUP_RANGE) {
            if (approach) approachObject(x, z, PLANK_PILE_PICKUP_RANGE, () => {
                if (StaticsManager.staticsByType.get(PLANK_PILE_STATIC_ID)?.has(pile)) this.collectPlankPile(pile)
            })
            return
        }
        if (!GroundItemsManager.canPickUpItem()) return
        Connector.sendMessage(new CollectPlankPileMsg({worldId: MyPlayer.worldId, x, z}))
    },

    pushStone(stone: StoneObstacle, approach = false) {
        if (MyPlayer.isDead.value || !MyPlayer.myChar || !StaticsManager.stoneObstacles?.visible.has(stone)) return
        const distance = this.getStoneDistanceSquared(stone)
        if (distance <= 0) return
        if (distance > STONE_OBSTACLE_PUSH_RANGE ** 2) {
            if (approach) {
                const {x, z} = stone.position
                const pos = MyPlayer.myChar.pos
                const {dx, dz} = stoneObstacleOffset(pos.x, pos.z, x, z, stone.getSizeX(), stone.getSizeZ())
                approachObject(pos.x + dx, pos.z + dz, STONE_OBSTACLE_PUSH_RANGE, () => {
                    if (stone.position.x === x && stone.position.z === z) this.pushStone(stone)
                })
            }
            return
        }
        AudioManager.playGuiButtonClick()
        Connector.sendMessage(new PushStoneObstacleMsg(MyPlayer.worldId, stone.position.x, stone.position.z))
    },

    getNestDistanceSquared(nest: MineNestTarget) {
        const {x, z} = MyPlayer.myChar.pos
        return (x - nest.centerX) ** 2 + (z - nest.centerZ) ** 2
    },

    getReachableMineNest() {
        if (!MyPlayer.myChar || MyPlayer.worldTransitionPending || StoryManager.interactionBlocked.value) return null
        let closest: MineNestTarget | null = null
        let bestDistance = MINE_NEST_REACH ** 2
        for (const nest of StoryManager.mineNestTargets) {
            const distance = this.getNestDistanceSquared(nest)
            if (distance > bestDistance) continue
            closest = nest
            bestDistance = distance
        }
        return closest
    },

    destroyMineNest(nest: MineNestTarget, approach = false) {
        if (!MyPlayer.myChar || MyPlayer.isDead.value || MyPlayer.worldTransitionPending || StoryManager.interactionBlocked.value
            || !StoryManager.mineNestTargets.includes(nest)) return
        if (this.getNestDistanceSquared(nest) > MINE_NEST_REACH ** 2) {
            if (approach) approachObject(nest.centerX, nest.centerZ, MINE_NEST_REACH, () => {
                const current = StoryManager.mineNestTargets.find(n => n.type === nest.type && n.x === nest.x && n.z === nest.z)
                if (current) this.destroyMineNest(current)
            })
            return
        }
        AudioManager.playGuiButtonClick()
        const {type, x, z} = nest
        Connector.sendMessage(new DestroyMineNestMsg({worldId: MyPlayer.worldId, type, x, z}))
    },

    getInspectableQuestRemains() {
        const target = StoryManager.missingPrisonerTarget
        if (!target || MyPlayer.isDead.value || MyPlayer.worldTransitionPending || StoryManager.interactionBlocked.value
            || InventoryManager.getResourceItemsByType(MISSING_PRISONER_NECKLACE_ID).length > 0) return null
        for (const object of StaticsManager.staticsByType.get(target.type) ?? []) {
            if (object.position.x === target.x && object.position.z === target.z) return target
        }
        return null
    },

    getReachableQuestRemains(target: typeof StoryManager.missingPrisonerTarget | null) {
        const pos = MyPlayer.myChar?.pos
        if (target && pos && (pos.x - target.x) ** 2 + (pos.z - target.z) ** 2 <= target.reach ** 2) return target
    },

    examineQuestRemains(approach = false) {
        const remains = this.getInspectableQuestRemains()
        if (!remains) return
        if (!this.getReachableQuestRemains(remains)) {
            if (approach) approachObject(remains.x, remains.z, remains.reach, () => {
                const target = StoryManager.missingPrisonerTarget
                if (target?.x === remains.x && target.z === remains.z) this.examineQuestRemains()
            })
            return
        }
        AudioManager.playGuiButtonClick()
        const {worldId, x, z} = remains
        Connector.sendMessage(new ExamineQuestRemainsMsg({worldId, x, z}))
    },

    getClosestReadableSignpost(): WoodenSignpost | null {
        if (!MyPlayer.myChar) return null
        return StaticsManager.getClosestStaticInDistance(SIGNPOST_STATIC_TYPE, MyPlayer.myChar.pos, SIGNPOST_REACH) as WoodenSignpost | null
    },

    readSignpost(signpost: WoodenSignpost, approach = false) {
        if (StaticsManager.getDistanceToStaticFootprint(MyPlayer.myChar.pos, signpost.position, signpost.getSize()) > SIGNPOST_REACH) {
            if (approach) approachObject(signpost.renderPosition.x, signpost.renderPosition.z, SIGNPOST_REACH, () => {
                if (StaticsManager.staticsByType.get(signpost.type)?.has(signpost)) this.readSignpost(signpost)
            })
            return
        }
        SignpostReader.open(signpost)
    },

    getClosestUsableContainer(): StaticContainer | null {
        if (!MyPlayer.myChar) return null
        return StaticsManager.closestContainer(MyPlayer.myChar.pos)
    },

    clickOnNpcEditButton() {
        const target = TargetingManager.selectedTarget
        const isNpc = target?.getObjectType() === 'N'
        const isGuard = target?.getObjectType() === 'M' && NpcManager.guards.has(target.id)
        if (MyPlayer.myChar?.className === 'GM' && (isNpc || isGuard)) {
            GMManager.openNpcDetails(target)
        }
    },

    clickOnBotEditButton() {
        const target = TargetingManager.selectedTarget as any
        if (MyPlayer.myChar?.className === 'GM' && target?.getObjectType() === 'C' && target.isBot === true) {
            GMManager.openBotDetails(target)
        }
    },

    clickOnNpcUseButton() {
        const npc = NpcManager.getInteractionNpc(3)
        if (npc) NpcInteractionManager.useNpc(npc.id)
    },

    trySendFireArrowsAction() {
        const nearbyFireplace = MyPlayer.nearFireplace
        const time = Date.now()
        if (nearbyFireplace == null || MyPlayer.myChar.getWeapon()?.weaponCategory !== WeaponCategories.BOW || time < this.lastFireArrowsMessageTime + this.fireArrowsMessageCooldown) {
            return
        }

        Connector.sendMessage(new FireArrowsActionMsg(nearbyFireplace.x, nearbyFireplace.z))
        this.lastFireArrowsMessageTime = time
    },

    setActiveAction(action: CharacterAction | null) {
        const miningButton = this.opportunityButtons.get(GuiOpportunityActions.MINING.name)
        const lumberjackingButton = this.opportunityButtons.get(GuiOpportunityActions.LUMBERJACKING.name)
        const restingButton = this.opportunityButtons.get(GuiOpportunityActions.RESTING.name)

        if (action?.name === GuiOpportunityActions.MINING.name) {
            miningButton.htmlEl.classList.add("active")
            lumberjackingButton.htmlEl.classList.remove("active")
            restingButton.htmlEl.classList.remove("active")
            return
        }

        miningButton.htmlEl.classList.remove("active")

        if (action?.name === GuiOpportunityActions.LUMBERJACKING.name) {
            lumberjackingButton.htmlEl.classList.add("active")
            restingButton.htmlEl.classList.remove("active")
            return
        }

        lumberjackingButton.htmlEl.classList.remove("active")

        if (action?.name === GuiOpportunityActions.RESTING.name) {
            restingButton.htmlEl.classList.add("active")
            return
        }

        restingButton.htmlEl.classList.remove("active")
    }
}
