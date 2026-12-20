import { GroundItemsManager } from '@/babylon/world/groundItemsManager'
import { TreeManager } from '@/babylon/world/treeManager'
import { InventoryManager } from '@/data/inventoryManager'
import { AudioManager } from '@/babylon/audio/audioManager'
import { MyPlayer } from '@/data/myPlayer'
import { WorldDataManager } from '@/data/worldDataManager'
import { WeaponCategories, WeaponTags } from '@/data/items/item'
import { Connector } from '@/network/connector'
import { CollectPlankPileMsg, DestroyMineNestMsg, FireArrowsActionMsg, GatheringActionMsg, PushStoneObstacleMsg, RequestCookingMsg, RestingActionMsg, UseBuildingDoorMsg } from '@/network/messages'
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
import type { WoodenSignpost } from '@/babylon/world/statics/objects/woodenSignpost'
import type { StoneObstacle } from '@/babylon/world/statics/objects/stoneObstacle'
import type { CampBarrel } from '@/babylon/world/statics/objects/campObjects'
import { PLANK_PILE_PICKUP_RANGE, PLANK_PILE_STATIC_ID, plankPileKey } from '@game/world/statics/plankPile'
import { STONE_OBSTACLE_PUSH_RANGE, stoneObstacleOffset } from '@game/world/statics/stoneObstacle'
import type Character from '@/babylon/character/character'
import { StoryManager } from '@/data/storyManager'
import { MINE_NEST_REACH, type MineNestTarget } from '@game/game/story/mineCleanupNests'
import { showMineNestHighlight } from '@/babylon/world/statics/mineNestHighlight'

const CAMP_BARREL_STATIC_TYPE = 305
const BARREL_USE_RANGE = 2
const SIGNPOST_STATIC_TYPE = 404
const OPPORTUNITY_UPDATE_INTERVAL = 100

class GuiOpportunityButtonAction {
    name: string
    icon: string
    label: string | null

    constructor(name: string, icon: string, label: string | null = null) {
        this.name = name
        this.icon = icon
        this.label = label
    }
}

class GuiOpportunityButton {
    action: GuiOpportunityButtonAction
    htmlEl: HTMLDivElement
    visible: boolean = false

    constructor(action: GuiOpportunityButtonAction) {
        this.action = action
        this.htmlEl = document.createElement("div")
        this.htmlEl.id = `btn-opportunity-${action.name.toLowerCase()}`
        this.htmlEl.className = action.label ? "gui-action-button gui-opportunity-text-button" : "gui-action-button"
        if (action.label) {
            this.htmlEl.textContent = action.label
        } else {
            this.htmlEl.innerHTML = `
                <img class="action-icon" src="/images/icons/buttons/${action.icon}.png" />
            `
        }
        this.htmlEl.style.display = "none"
    }

    setVisible(visible: boolean) {
        if (this.visible === visible) {
            return
        }
        this.visible = visible
        this.htmlEl.style.display = visible ? (this.action.label ? "flex" : "block") : "none"
    }

    setSize(size: number) {
        this.htmlEl.style.width = `${size}px`
        this.htmlEl.style.height = `${size}px`
    }
}

export const GuiOpportunityActions = {
    SHEAR_SHEEP: new GuiOpportunityButtonAction('SHEAR_SHEEP', 'btn_shear'),
    PARTY_INVITE: new GuiOpportunityButtonAction('PARTY_INVITE', 'btn_party_invite'),
    PICKUP_ITEM: new GuiOpportunityButtonAction("PICKUP_ITEM", "btn_pick"),
    MINING: new GuiOpportunityButtonAction("MINING", "btn_pickaxe"),
    LUMBERJACKING: new GuiOpportunityButtonAction("LUMBERJACKING", "btn_lumber"),
    RESTING: new GuiOpportunityButtonAction("RESTING", "btn_rest"),
    COOKING: new GuiOpportunityButtonAction("COOKING", "btn_cooking"),
    USE_DOOR: new GuiOpportunityButtonAction("USE_DOOR", "btn_use_door"),
    USE_CHEST: new GuiOpportunityButtonAction("USE_CHEST", "btn_use_chest"),
    PUSH_STONE: new GuiOpportunityButtonAction('PUSH_STONE', 'btn_push'),
    DESTROY_NEST: new GuiOpportunityButtonAction('DESTROY_NEST', 'btn_destroy_nest'),
    READ_SIGNPOST: new GuiOpportunityButtonAction('READ_SIGNPOST', 'btn_lupa'),
    NPC_USE: new GuiOpportunityButtonAction("NPC_USE", "btn_chat"),
    NPC_EDIT: new GuiOpportunityButtonAction("NPC_EDIT", "", "NPC"),
    BOT_EDIT: new GuiOpportunityButtonAction("BOT_EDIT", "", "BOT"),
}

export const GuiButtonsManager = {
    size: 32 as number,
    fireArrowsMessageCooldown: 5000 as number,
    lastFireArrowsMessageTime: 0 as number,
    btnBackpack: null as HTMLDivElement,
    btnCharacter: null as HTMLDivElement,
    opportunityButtonsPanel: null as HTMLElement,
    opportunityButtons: new Map<string, GuiOpportunityButton>(),
    primaryOpportunityButton: null as GuiOpportunityButton | null,
    nextOpportunityUpdateAt: 0,
    opportunityDistances: new Map<string, number>(),
    pushableStone: null as StoneObstacle | null,
    pointedStone: null as StoneObstacle | null,
    pointedMineNest: null as MineNestTarget | null,

    initialize() {
        this.nextOpportunityUpdateAt = 0
        this.pushableStone = this.pointedStone = null
        this.pointedMineNest = null
        showMineNestHighlight(null)
        this.btnBackpack = document.getElementById("btn-backpack") as HTMLDivElement
        this.btnCharacter = document.getElementById("btn-character") as HTMLDivElement
        this.opportunityButtonsPanel = document.getElementById("opportunity-action-buttons") as HTMLElement
        this.createOpportunityButtons()
        this.renderOpportunityButtons()
        this.setSize(this.size)
    },

    createOpportunityButtons() {
        this.opportunityButtons.clear()
        const shear = new GuiOpportunityButton(GuiOpportunityActions.SHEAR_SHEEP)
        shear.htmlEl.setAttribute('aria-label', t('items.resources.shear-sheep'))
        shear.htmlEl.setAttribute('role', 'button')
        this.opportunityButtons.set(GuiOpportunityActions.SHEAR_SHEEP.name, shear)
        this.primaryOpportunityButton = null
        this.opportunityButtons.set(GuiOpportunityActions.PICKUP_ITEM.name, new GuiOpportunityButton(GuiOpportunityActions.PICKUP_ITEM))
        this.opportunityButtons.set(GuiOpportunityActions.RESTING.name, new GuiOpportunityButton(GuiOpportunityActions.RESTING))

        this.opportunityButtons.set(GuiOpportunityActions.MINING.name, new GuiOpportunityButton(GuiOpportunityActions.MINING))
        this.opportunityButtons.set(GuiOpportunityActions.LUMBERJACKING.name, new GuiOpportunityButton(GuiOpportunityActions.LUMBERJACKING))
        this.opportunityButtons.set(GuiOpportunityActions.COOKING.name, new GuiOpportunityButton(GuiOpportunityActions.COOKING))
        this.opportunityButtons.set(GuiOpportunityActions.USE_DOOR.name, new GuiOpportunityButton(GuiOpportunityActions.USE_DOOR))
        this.opportunityButtons.set(GuiOpportunityActions.USE_CHEST.name, new GuiOpportunityButton(GuiOpportunityActions.USE_CHEST))
        const pushStone = new GuiOpportunityButton(GuiOpportunityActions.PUSH_STONE)
        pushStone.htmlEl.setAttribute('role', 'button')
        this.opportunityButtons.set(GuiOpportunityActions.PUSH_STONE.name, pushStone)
        const destroyNest = new GuiOpportunityButton(GuiOpportunityActions.DESTROY_NEST)
        destroyNest.htmlEl.setAttribute('role', 'button')
        this.opportunityButtons.set(GuiOpportunityActions.DESTROY_NEST.name, destroyNest)
        this.opportunityButtons.set(GuiOpportunityActions.NPC_USE.name, new GuiOpportunityButton(GuiOpportunityActions.NPC_USE))
        this.opportunityButtons.set(GuiOpportunityActions.NPC_EDIT.name, new GuiOpportunityButton(GuiOpportunityActions.NPC_EDIT))
        this.opportunityButtons.set(GuiOpportunityActions.BOT_EDIT.name, new GuiOpportunityButton(GuiOpportunityActions.BOT_EDIT))
        const readSignpost = new GuiOpportunityButton(GuiOpportunityActions.READ_SIGNPOST)
        readSignpost.htmlEl.setAttribute('role', 'button')
        readSignpost.htmlEl.setAttribute('aria-label', t('signpost.read'))
        readSignpost.htmlEl.title = t('signpost.read')
        this.opportunityButtons.set(GuiOpportunityActions.READ_SIGNPOST.name, readSignpost)
        const invite = new GuiOpportunityButton(GuiOpportunityActions.PARTY_INVITE)
        invite.htmlEl.setAttribute('role', 'button')
        invite.htmlEl.title = t('party.invite')
        invite.htmlEl.setAttribute('aria-label', t('party.invite'))
        this.opportunityButtons.set(GuiOpportunityActions.PARTY_INVITE.name, invite)
    },

    renderOpportunityButtons() {
        if (!this.opportunityButtonsPanel) {
            return
        }

        this.opportunityButtonsPanel.innerHTML = ""
        this.opportunityButtons.forEach((button) => {
            button.htmlEl.onpointerdown = (e) => {
                e.preventDefault()
                this.onclickOpportunityButton(button.action.name)
            }
            button.htmlEl.onpointerup = (e) => {
                e.preventDefault()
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
            showMineNestHighlight(null)
            this.nextOpportunityUpdateAt = 0
            return
        }
        this.trySendFireArrowsAction()
        // Space explicitly refreshes these actions even when their buttons are hidden.
        if (!showOpportunities) {
            if (this.nextOpportunityUpdateAt !== 0) {
                this.setPrimaryOpportunityButton(null)
                this.updateStoneHighlights()
                showMineNestHighlight(null)
                this.nextOpportunityUpdateAt = 0
            }
            return
        }
        if (actualTime < this.nextOpportunityUpdateAt) return
        this.nextOpportunityUpdateAt = actualTime + OPPORTUNITY_UPDATE_INTERVAL
        this.opportunityDistances.clear()
        this.opportunityButtons.get(GuiOpportunityActions.PICKUP_ITEM.name)!.setVisible(
            GroundItemsManager.canPickUpItem() && (GroundItemsManager.nearbyItem !== null || this.getClosestPlankPile() !== null))

        const coveredBlocks = MyPlayer.myChar ? WorldDataManager.getCoveredBlocks(MyPlayer.myChar.pos, MyPlayer.myChar.getBoxSize()) : []

        // Show mining button if any covered block is mineable and the player has a mining tool available
        const hasMineableCoveredBlock = coveredBlocks.some(block => block.minableCoal || block.minableOreAvailable)
        this.opportunityButtons.get(GuiOpportunityActions.MINING.name)!.setVisible(
            hasMineableCoveredBlock && MyPlayer.hasWeaponTagInHandOrInventory(WeaponTags.MINING_TOOL)
        )

        this.opportunityButtons.get(GuiOpportunityActions.LUMBERJACKING.name)!.setVisible(
            TreeManager.isAnyTreeInDistance(MyPlayer.myChar.pos, 1.5) && MyPlayer.hasWeaponTagInHandOrInventory(WeaponTags.WOODCUTTING_TOOL)
        )

        this.opportunityButtons.get(GuiOpportunityActions.RESTING.name)!.setVisible(MyPlayer.nearFireplace !== null)
        this.opportunityButtons.get(GuiOpportunityActions.COOKING.name)!.setVisible(MyPlayer.nearFireplace !== null)
        const doorId = BuildingManager.getClosestDoorIdInDistance(MyPlayer.myChar.pos, 1.5)
        this.opportunityButtons.get(GuiOpportunityActions.USE_DOOR.name)!.setVisible(doorId !== null)
        this.cacheOpportunityDistance(GuiOpportunityActions.USE_DOOR.name,
            doorId === null ? null : BuildingManager.buildings.get(doorId)?.getDoorPosition())
        const barrel = this.getClosestUsableBarrel()
        this.opportunityButtons.get(GuiOpportunityActions.USE_CHEST.name)!.setVisible(
            typeof barrel?.status?.containerId === 'string'
        )
        const barrelDistance = barrel
            ? StaticsManager.getDistanceToStaticFootprint(MyPlayer.myChar.pos, barrel.position, barrel.getSize()) : Infinity
        this.opportunityDistances.set(GuiOpportunityActions.USE_CHEST.name, barrelDistance * barrelDistance)
        if (this.pointedStone && !StaticsManager.stoneObstacles?.visible.has(this.pointedStone)) this.setPointedStone(null)
        this.pushableStone = this.getPushableStone()
        const pushStone = this.opportunityButtons.get(GuiOpportunityActions.PUSH_STONE.name)!
        pushStone.setVisible(this.pushableStone !== null)
        if (this.pushableStone) {
            const label = t('stoneObstacle.push')
            if (pushStone.htmlEl.title !== label) {
                pushStone.htmlEl.title = label
                pushStone.htmlEl.setAttribute('aria-label', label)
            }
        }
        this.opportunityDistances.set(GuiOpportunityActions.PUSH_STONE.name,
            this.pushableStone ? this.getStoneDistanceSquared(this.pushableStone) : Infinity)
        const nest = this.getReachableMineNest()
        const destroyNest = this.opportunityButtons.get(GuiOpportunityActions.DESTROY_NEST.name)!
        destroyNest.setVisible(nest !== null)
        if (nest) {
            const label = t('story.actOne.mineCleanup.destroyNest')
            if (destroyNest.htmlEl.title !== label) {
                destroyNest.htmlEl.title = label
                destroyNest.htmlEl.setAttribute('aria-label', label)
            }
        }
        this.opportunityDistances.set(GuiOpportunityActions.DESTROY_NEST.name, nest ? this.getNestDistanceSquared(nest) : Infinity)
        const pointed = this.pointedMineNest
        showMineNestHighlight(pointed && StoryManager.mineNestTargets.includes(pointed) ? pointed : nest)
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
            && !party?.members.some(member => member.id === selectedCharacter.id)
        )
        const closestNpc = NpcManager.getClosestNpcInDistance(3)
        const sheep = this.getClosestShearableSheep()
        this.opportunityButtons.get(GuiOpportunityActions.SHEAR_SHEEP.name)!.setVisible(sheep !== null)
        this.cacheOpportunityDistance(GuiOpportunityActions.SHEAR_SHEEP.name, sheep?.pos)
        this.cacheOpportunityDistance(GuiOpportunityActions.NPC_USE.name, closestNpc?.pos)
        this.opportunityButtons.get(GuiOpportunityActions.NPC_USE.name)!.setVisible(
            closestNpc !== null
        )
        this.opportunityButtons.get(GuiOpportunityActions.NPC_EDIT.name)!.setVisible(
            MyPlayer.myChar?.className === 'GM' && (
                selectedTarget?.getObjectType() === 'N'
                || (selectedTarget?.getObjectType() === 'M' && NpcManager.guards.has(selectedTarget.id))
            )
        )
        this.opportunityButtons.get(GuiOpportunityActions.BOT_EDIT.name)!.setVisible(
            MyPlayer.myChar?.className === 'GM'
            && selectedTarget?.getObjectType() === 'C'
            && (selectedTarget as any).isBot === true
        )

        this.updateOpportunityPriority()
        this.updateStoneHighlights()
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
            case GuiOpportunityActions.SHEAR_SHEEP.name:
                target = this.getClosestShearableSheep()?.pos
                break
            case GuiOpportunityActions.PARTY_INVITE.name:
                target = TargetingManager.selectedTarget?.pos
                break
            case GuiOpportunityActions.PICKUP_ITEM.name:
                target = GroundItemsManager.nearbyItem?.pos ?? this.getClosestPlankPile()?.position
                break
            case GuiOpportunityActions.RESTING.name:
            case GuiOpportunityActions.COOKING.name:
                target = MyPlayer.nearFireplace
                break
            case GuiOpportunityActions.MINING.name: {
                let closest = Infinity
                const map = WorldDataManager.getBlockMap()
                for (const coords of Utils.getCoveredBlocks(playerPos.x, playerPos.z, MyPlayer.myChar.getBoxSize())) {
                    const block = map[coords.x]?.[coords.z]
                    if (!block || (!block.minableCoal && !block.minableOreAvailable)) continue
                    const dx = playerPos.x - coords.x
                    const dz = playerPos.z - coords.z
                    closest = Math.min(closest, dx * dx + dz * dz)
                }
                return closest
            }
            case GuiOpportunityActions.LUMBERJACKING.name: {
                let closest = Infinity
                for (const tree of TreeManager.visibleTrees) {
                    if (Vector3.DistanceSquared(tree.position, playerPos) > 1.5 * 1.5) continue
                    const dx = playerPos.x - tree.position.x
                    const dz = playerPos.z - tree.position.z
                    closest = Math.min(closest, dx * dx + dz * dz)
                }
                return closest
            }
            case GuiOpportunityActions.USE_DOOR.name: {
                const doorId = BuildingManager.getClosestDoorIdInDistance(playerPos, 1.5)
                target = doorId === null ? null : BuildingManager.buildings.get(doorId)?.getDoorPosition()
                break
            }
            case GuiOpportunityActions.USE_CHEST.name: {
                const barrel = this.getClosestUsableBarrel()
                if (!barrel) return Infinity
                const distance = StaticsManager.getDistanceToStaticFootprint(playerPos, barrel.position, barrel.getSize())
                return distance * distance
            }
            case GuiOpportunityActions.READ_SIGNPOST.name: {
                const signpost = this.getClosestReadableSignpost()
                if (!signpost) return Infinity
                const distance = StaticsManager.getDistanceToStaticFootprint(playerPos, signpost.position, signpost.getSize())
                return distance * distance
            }
            case GuiOpportunityActions.NPC_USE.name:
                target = NpcManager.getClosestNpcInDistance(3)?.pos
                break
            case GuiOpportunityActions.NPC_EDIT.name:
            case GuiOpportunityActions.BOT_EDIT.name:
                target = TargetingManager.selectedTarget?.pos
                break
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
            const barrel = this.getClosestUsableBarrel()
            if (barrel) this.openBarrel(barrel)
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
        // The reader owns its opening/closing click sound.
        if (actionName === GuiOpportunityActions.READ_SIGNPOST.name) {
            const signpost = this.getClosestReadableSignpost()
            if (signpost) SignpostReader.open(signpost)
            return
        }
        AudioManager.playGuiButtonClick()
        switch (actionName) {
            case GuiOpportunityActions.SHEAR_SHEEP.name: {
                const sheep = this.getClosestShearableSheep()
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
                this.clickOnMiningButton()
                break
            case GuiOpportunityActions.LUMBERJACKING.name:
                this.clickOnLumberjackingButton()
                break
            case GuiOpportunityActions.RESTING.name:
                this.clickOnRestingButton()
                break
            case GuiOpportunityActions.COOKING.name:
                this.clickOnCookingButton()
                break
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

    getClosestShearableSheep(): Monster | null {
        if (!MyPlayer.myChar) return null
        let closest: Monster | null = null
        let distanceSquared = 3 * 3
        const now = Date.now()
        for (const sheep of MonsterManager.monsters.values()) {
            if (sheep.mobType !== MonsterTypes.SHEEP || sheep.killedTime || sheep.hpPercent <= 0 || sheep.woolReadyAt > now) continue
            const currentDistanceSquared = Vector3.DistanceSquared(MyPlayer.myChar.pos, sheep.pos)
            if (currentDistanceSquared <= distanceSquared) {
                closest = sheep
                distanceSquared = currentDistanceSquared
            }
        }
        return closest
    },

    clickOnMiningButton() {
        const hasMiningToolInHand = MyPlayer.myChar.getWeapon()?.hasWeaponTag(WeaponTags.MINING_TOOL)
        if (!hasMiningToolInHand) {
            const firstMiningToolInInventory = InventoryManager.inventory.find(
                item => item?.hasWeaponTag(WeaponTags.MINING_TOOL)
            )
            if (!firstMiningToolInInventory) {
                return
            }

            InventoryManager.equipItem(firstMiningToolInInventory)
        }

        Connector.sendMessage(new GatheringActionMsg(CharacterActions.MINING.name))
    },

    clickOnLumberjackingButton() {
        const hasWoodcuttingToolInHand = MyPlayer.myChar.getWeapon()?.hasWeaponTag(WeaponTags.WOODCUTTING_TOOL)
        if (!hasWoodcuttingToolInHand) {
            const firstWoodcuttingToolInInventory = InventoryManager.inventory.find(
                item => item?.hasWeaponTag(WeaponTags.WOODCUTTING_TOOL)
            )
            if (!firstWoodcuttingToolInInventory) {
                return
            }

            InventoryManager.equipItem(firstWoodcuttingToolInInventory)
        }

        Connector.sendMessage(new GatheringActionMsg(CharacterActions.LUMBERJACKING.name))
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

    openBarrel(barrel: CampBarrel) {
        const containerId = barrel.status?.containerId
        if (MyPlayer.isDead.value || !MyPlayer.myChar || typeof containerId !== 'string'
            || StaticsManager.getDistanceToStaticFootprint(MyPlayer.myChar.pos, barrel.position, barrel.getSize()) > BARREL_USE_RANGE) return
        AudioManager.playGuiButtonClick()
        ContainerManager.open(containerId)
    },

    isPlankPileAvailable({x, z}: {x: number, z: number}) {
        return !MyPlayer.claimedPlankPiles.has(plankPileKey(MyPlayer.worldId, x, z))
    },

    getClosestPlankPile() {
        if (!MyPlayer.myChar) return null
        return StaticsManager.getClosestStaticInDistance(PLANK_PILE_STATIC_ID, MyPlayer.myChar.pos, PLANK_PILE_PICKUP_RANGE,
            object => this.isPlankPileAvailable(object.position))
    },

    collectPlankPile(pile: {position: {x: number, z: number}}) {
        if (!GroundItemsManager.canPickUpItem() || MyPlayer.worldTransitionPending || !this.isPlankPileAvailable(pile.position)) return
        const {x, z} = pile.position
        const pos = MyPlayer.myChar.pos
        if (Math.hypot(pos.x - x, pos.z - z) > PLANK_PILE_PICKUP_RANGE) return
        Connector.sendMessage(new CollectPlankPileMsg({worldId: MyPlayer.worldId, x, z}))
    },

    pushStone(stone: StoneObstacle) {
        if (MyPlayer.isDead.value || !MyPlayer.myChar || !StaticsManager.stoneObstacles?.visible.has(stone)) return
        const distance = this.getStoneDistanceSquared(stone)
        if (distance <= 0 || distance > STONE_OBSTACLE_PUSH_RANGE ** 2) return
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

    destroyMineNest(nest: MineNestTarget) {
        if (!MyPlayer.myChar || MyPlayer.isDead.value || MyPlayer.worldTransitionPending || StoryManager.interactionBlocked.value
            || !StoryManager.mineNestTargets.includes(nest) || this.getNestDistanceSquared(nest) > MINE_NEST_REACH ** 2) return
        AudioManager.playGuiButtonClick()
        const {type, x, z} = nest
        Connector.sendMessage(new DestroyMineNestMsg({worldId: MyPlayer.worldId, type, x, z}))
    },

    getClosestReadableSignpost(): WoodenSignpost | null {
        if (!MyPlayer.myChar) return null
        return StaticsManager.getClosestStaticInDistance(SIGNPOST_STATIC_TYPE, MyPlayer.myChar.pos, 2) as WoodenSignpost | null
    },

    getClosestUsableBarrel(): CampBarrel | null {
        if (!MyPlayer.myChar) return null
        return StaticsManager.getClosestStaticInDistance(
            CAMP_BARREL_STATIC_TYPE, MyPlayer.myChar.pos, BARREL_USE_RANGE) as CampBarrel | null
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
        const closestNpc = NpcManager.getClosestNpcInDistance(3)
        if (closestNpc) {
            NpcInteractionManager.useNpc(closestNpc.id)
        }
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
    },

    setSize(size: number) {
        this.size = size

        if (this.btnBackpack != null) {
            this.btnBackpack.style.width = `${size}px`
            this.btnBackpack.style.height = `${size}px`
        }

        if (this.btnCharacter != null) {
            this.btnCharacter.style.width = `${size}px`
            this.btnCharacter.style.height = `${size}px`
        }

        this.opportunityButtons.forEach((button) => button.setSize(size))
    }
}
