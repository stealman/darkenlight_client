import {bagCapacity} from '@game/character/items/bag'
import {MAX_RESOURCE_STACK_SIZE} from '@game/character/items/itemContainer'
import {dimensions} from '@/gui/bagLayout'
import { MyPlayer } from '@/data/myPlayer'
import { EquipItemSlots, Item } from '@/data/items/item'
import { Connector } from '@/network/connector'
import { DropItemMsg, EquipItemMsg, MergeItemMsg, SplitItemMsg, UnequipItemMsg } from '@/network/messages'
import { AudioManager } from '@/babylon/audio/audioManager'
import { GroundItemsManager } from '@/babylon/world/groundItemsManager'
import { ItemTO } from '@/network/messageIfs'
import { ActionButtonsManager } from '@/gui/actionButtonsManager'
import { ConsumableHelper } from '@/data/items/consumableHelper'
import { ConsumablesCodebook } from '@/data/items/consumablesCodebook'
import {OnScreenMessageManager, OnScreenMessageSeverities} from '@/gui/onScreenMessageManager'
import {t} from '@/i18n'
import {WeaponSkillRequirements} from '@/data/items/weaponSkillRequirements'
import {ArmorSkillRequirements} from '@/data/items/armorSkillRequirements'

type WeaponSetup = {
    rhand: number | null
    lhand: number | null
}

type StoredWeaponSetups = {
    primary: WeaponSetup
    secondary: WeaponSetup
}

const EMPTY_WEAPON_SETUP: WeaponSetup = { rhand: null, lhand: null }
const createEmptyStoredWeaponSetups = (): StoredWeaponSetups => ({
    primary: { ...EMPTY_WEAPON_SETUP },
    secondary: { ...EMPTY_WEAPON_SETUP },
})

export const InventoryManager = {
    inventory: [] as Item[],
    itemTypeSortOrder: ['W', 'A', 'J', 'T', 'R'],

    emitInventoryUpdated(reason: string, changedItemIds: number[] = []) {
        if (typeof window === 'undefined') {
            return
        }

        window.dispatchEvent(new CustomEvent('ui:inventory-updated', {
            detail: { reason, changedItemIds }
        }))
    },

    getItemTypeSortRank(cbType: string | null | undefined): number {
        if (!cbType) {
            return Number.MAX_SAFE_INTEGER
        }

        const normalizedType = String(cbType).toUpperCase()
        const cbTypeAliasMap = {
            WEAPON: 'W',
            ARMOR: 'A',
            JEWEL: 'J',
            TRINKET: 'T',
            RESOURCE: 'R',
        }

        const normalizedShortType = (cbTypeAliasMap as any)[normalizedType] ?? normalizedType
        const rank = this.itemTypeSortOrder.indexOf(normalizedShortType)
        return rank >= 0 ? rank : Number.MAX_SAFE_INTEGER
    },

    sortInventory() {
        this.inventory.sort((a, b) => this.compareItemsForDisplay(a, b))
    },

    getResourceSortPriority(cbId: number): number {
        return ConsumablesCodebook.isItemPotion(cbId) || (cbId >= 1031 && cbId <= 1033) ? 0 : 1
    },

    compareItemsForDisplay(a: Item, b: Item): number {
        const typeRankDiff = this.getItemTypeSortRank(a.cbType) - this.getItemTypeSortRank(b.cbType)
        if (typeRankDiff !== 0) {
            return typeRankDiff
        }

        const cbIdA = Number(a.cbId)
        const cbIdB = Number(b.cbId)
        const resourceTypeRank = this.getItemTypeSortRank('R')
        const isResourcePair =
            this.getItemTypeSortRank(a.cbType) === resourceTypeRank
            && this.getItemTypeSortRank(b.cbType) === resourceTypeRank
        if (isResourcePair) {
            const priorityDiff = this.getResourceSortPriority(cbIdA) - this.getResourceSortPriority(cbIdB)
            if (priorityDiff !== 0) return priorityDiff
        }
        if (cbIdA !== cbIdB) {
            return cbIdA - cbIdB
        }

        // Show stronger rolls first, then bigger stacks of identical resources.
        if (isResourcePair) {
            const strengthDiff = b.essenceValue - a.essenceValue
            if (strengthDiff) return strengthDiff
            const qtyDiff = this.getItemQuantity(b) - this.getItemQuantity(a)
            if (qtyDiff !== 0) {
                return qtyDiff
            }
        }

        return a.id - b.id
    },

    getItemQuantity(item: Item): number {
        const qtyFromObject = Number((item.atts as any)?.qty)
        if (Number.isFinite(qtyFromObject)) {
            return qtyFromObject
        }

        const qtyFromMap = Number(item.atts?.get?.('qty'))
        if (Number.isFinite(qtyFromMap)) {
            return qtyFromMap
        }

        return 0
    },

    getResourceItemsByType(cbId: number): Item[] {
        return this.inventory.filter(item => item.cbType === 'R' && item.cbId === cbId)
    },

    getTotalResourceItemCountByType(cbId: number): number {
        let totalCount = 0
        for (const item of this.getResourceItemsByType(cbId)) {
            totalCount += this.getItemQuantity(item)
        }
        return totalCount
    },

    canAutoPickUpResource(item: Item): boolean {
        let remaining = this.getItemQuantity(item)
        let free = bagCapacity
        for (const held of this.inventory) {
            if (held.cbType === 'R' && held.cbId === item.cbId && held.essenceValue === item.essenceValue) {
                remaining -= MAX_RESOURCE_STACK_SIZE - this.getItemQuantity(held)
                if (remaining <= 0) return true
            }
            const {w, h} = dimensions(held)
            free -= w * h
        }
        return remaining <= free * MAX_RESOURCE_STACK_SIZE
    },

    canMergeResourceItem(item: Item | null | undefined, items?: Item[]): boolean {
        if (!item || item.cbType !== 'R') {
            return false
        }

        const nonFullStacks = (items ?? this.inventory).filter(candidate => candidate.cbType === 'R' && candidate.cbId === item.cbId
            && candidate.essenceValue === item.essenceValue && this.getItemQuantity(candidate) < MAX_RESOURCE_STACK_SIZE)
        return nonFullStacks.length >= 2
    },

    addItemToInventory(item: Item) {
        this.inventory.push(item)
    },

    addItemsToInventory(items: ItemTO[]) {
        AudioManager.playBackpackHandle2()
        for (const item of items) {
            this.addItemToInventory(Item.fromData(item))
        }
        this.sortInventory()
        ActionButtonsManager.refreshItemsAvailability()
    },

    removeItemsFromInventory(items: number[]) {
        for (const id of items) {
            this.inventory = this.inventory.filter(i => i.id !== id)
        }
        this.sortInventory()
        ActionButtonsManager.refreshItemsAvailability()
    },

    changeItemsInInventory(items: ItemTO[]) {
        let quantityIncreased = false

        for (const changedItem of items) {
            let existingItem = this.inventory.find(item => item.id === changedItem.id)

            if (!existingItem) {
                for (const equippedItem of MyPlayer.myChar.equipSet.values()) {
                    if (equippedItem.id === changedItem.id) {
                        existingItem = equippedItem
                        break
                    }
                }
            }

            if (!existingItem) {
                console.warn(`Inventory/equip item not found for change update: ${changedItem.id}`)
                continue
            }

            const nextItem = Item.fromData(changedItem)
            const previousQuantity = this.getItemQuantity(existingItem)
            const nextQuantity = this.getItemQuantity(nextItem)
            if (Number.isFinite(previousQuantity) && Number.isFinite(nextQuantity) && nextQuantity > previousQuantity) {
                quantityIncreased = true
            }

            Object.assign(existingItem, nextItem)
        }

        if (quantityIncreased) {
            AudioManager.playBackpackHandle2()
        }
        this.sortInventory()
        ActionButtonsManager.refreshItemsAvailability()
    },

    handleInventoryDoubleClick(index: number) {
        if (MyPlayer.isDead.value) {
            return
        }
        const item = this.inventory[index]
        if (!item) {
            return
        }

        if (item.isEquippable()) {
            this.equipItem(item)
            return
        }

        if (item.isConsumable()) {
            this.useConsumableItem(item)
        }
    },

    equipItem(item: Item, requestedSlot?: string) {
        if (MyPlayer.isDead.value) {
            return
        }
        if (!item.isEquippable()) {
            return
        }
        const durability = Number((item.atts as any).get?.('dur') ?? (item.atts as any).dur)
        if (durability === 0) {
            OnScreenMessageManager.addMessage(t('messages.itemBrokenCannotEquip'), OnScreenMessageSeverities.ERROR)
            return
        }
        const missingWeaponSkill = WeaponSkillRequirements.getMissingSkill(item, MyPlayer.myChar.skillSet)
        if (missingWeaponSkill) {
            OnScreenMessageManager.addMessage(t(`messages.weaponSkillRequired.${missingWeaponSkill}`), OnScreenMessageSeverities.ERROR)
            return
        }
        const missingArmorSkill = ArmorSkillRequirements.getMissingSkill(item, MyPlayer.myChar.skillSet)
        if (missingArmorSkill) {
            OnScreenMessageManager.addMessage(t(`messages.armorSkillRequired.${missingArmorSkill}`), OnScreenMessageSeverities.ERROR)
            return
        }

        // Send one equip operation so the simulation can reuse the incoming item's space.
        this.inventory = this.inventory.filter(i => i !== item)
        const equippedWeapon = MyPlayer.myChar.equipSet.get(EquipItemSlots.R_HAND)
        if (item.slotInfo.slot === EquipItemSlots.L_HAND && equippedWeapon?.isTwoHanded()) {
            this.unequipSlot(EquipItemSlots.R_HAND, true)
        }
        if (item.isTwoHanded() && MyPlayer.myChar.equipSet.get(EquipItemSlots.L_HAND)) {
            this.unequipSlot(EquipItemSlots.L_HAND, true)
        }

        const equipment = MyPlayer.myChar.equipSet
        let slot = item.slotInfo.slot
        if (slot === 'L_RING' && (requestedSlot === 'R_RING'
            || (!requestedSlot && equipment.has('L_RING') && !equipment.has('R_RING')))) slot = 'R_RING'
        if (equipment.has(slot)) this.unequipSlot(slot, true)

        equipment.set(slot, item)
        MyPlayer.myChar.model!.assignEquippedItems()
        this.sortInventory()
        ActionButtonsManager.refreshItemsAvailability()

        Connector.sendMessage(new EquipItemMsg(slot, item.id))
        AudioManager.playBackpackHandle2()
        ActionButtonsManager.charEquipChanged()
        this.emitInventoryUpdated('equip-local', [item.id])
    },

    unequipSlot(slot: string, fromEquipAction: boolean = false) {
        if (MyPlayer.isDead.value) {
            return
        }
        const item = MyPlayer.myChar.equipSet.get(slot)
        if (!item) {
            return
        }

        MyPlayer.myChar.equipSet.delete(slot)
        MyPlayer.myChar.model?.removeEquippedItem(slot)

        this.addItemToInventory(item)
        if (fromEquipAction) return
        this.sortInventory()
        ActionButtonsManager.refreshItemsAvailability()
        Connector.sendMessage(new UnequipItemMsg(item.id))

        AudioManager.playBackpackHandle2()
        ActionButtonsManager.charEquipChanged()

        this.emitInventoryUpdated('unequip-local', [item.id])
    },

    useConsumableItem(item: Item) {
        if (MyPlayer.isDead.value) {
            return
        }
        ConsumableHelper.clickOnConsumeItem(item.cbId)
    },

    dropItem(item: Item) {
        if (MyPlayer.isDead.value) {
            return
        }
        AudioManager.playBackpackHandle2()
        GroundItemsManager.ignoredAutoPickupItemIds.add(item.id)
        Connector.sendMessage(new DropItemMsg(item.id))
        this.inventory = this.inventory.filter(i => i !== item)
        this.sortInventory()
        ActionButtonsManager.refreshItemsAvailability()
    },

    splitInventoryItem(itemId: number, splitCount: number) {
        if (MyPlayer.isDead.value) {
            return
        }
        Connector.sendMessage(new SplitItemMsg(itemId, splitCount))
    },

    mergeInventoryItem(itemId: number) {
        if (MyPlayer.isDead.value) {
            return
        }
        Connector.sendMessage(new MergeItemMsg(itemId))
    },

    pickItem() {
        if (MyPlayer.isDead.value) {
            return
        }
        const item = GroundItemsManager.nearbyItem
        if (!item) return
        GroundItemsManager.pickItem(item)
    },

    getCurrentWeaponSetup(): WeaponSetup {
        return {
            rhand: MyPlayer.myChar?.equipSet?.get('R_HAND')?.id ?? null,
            lhand: MyPlayer.myChar?.equipSet?.get('L_HAND')?.id ?? null,
        }
    },

    hasAnyWeaponSetupItem(setup: WeaponSetup) {
        return setup.rhand !== null || setup.lhand !== null
    },

    isSameWeaponSetup(a: WeaponSetup, b: WeaponSetup) {
        return a.rhand === b.rhand && a.lhand === b.lhand
    },

    equipWeaponSetup(targetSetup: WeaponSetup) {
        if (MyPlayer.isDead.value) {
            return
        }
        if (!this.hasAnyWeaponSetupItem(targetSetup)) {
            return
        }

        for (const itemId of [targetSetup.rhand, targetSetup.lhand]) {
            if (itemId === null) {
                continue
            }

            const item = this.inventory.find(inventoryItem => inventoryItem.id === itemId)
            if (item) {
                this.equipItem(item)
            }
        }
        if (targetSetup.lhand === null && MyPlayer.myChar.equipSet.has('L_HAND')) this.unequipSlot('L_HAND')
        if (targetSetup.rhand === null && MyPlayer.myChar.equipSet.has('R_HAND')) this.unequipSlot('R_HAND')
    },

    clickOnEquipStoredWeaponsButton() {
        this.equipStoredWeaponSetups(this.getStoredWeaponSetups())
    },

    /**
     * Equips the primary or secondary weapon setup based on the currently equipped items.
    * If the currently equipped items match the primary setup, it will switch to the secondary setup, and vice versa.
     * If the target setup has no items, it will do nothing.
     */
    equipStoredWeaponSetups(storedSetups: StoredWeaponSetups) {
        const currentSetup = this.getCurrentWeaponSetup()
        this.equipWeaponSetup(
            this.isSameWeaponSetup(currentSetup, storedSetups.primary)
                ? storedSetups.secondary
                : storedSetups.primary
        )
    },

    equipStoredWeaponSetup(setupType: 'primary' | 'secondary') {
        this.equipWeaponSetup(this.getStoredWeaponSetups()[setupType])
    },

    hasStoredWeaponSetupEquipped() {
        const storedSetups = this.getStoredWeaponSetups()
        const currentSetup = this.getCurrentWeaponSetup()

        return this.isSameWeaponSetup(currentSetup, storedSetups.primary)
            || this.isSameWeaponSetup(currentSetup, storedSetups.secondary)
    },

    getStoredWeaponSetups(keepMissing = false): StoredWeaponSetups {
        const weaponSetupKey = this.getWeaponSetupKey()
        if (!weaponSetupKey) {
            return createEmptyStoredWeaponSetups()
        }

        const storedValue = localStorage.getItem(weaponSetupKey)
        if (!storedValue) {
            return createEmptyStoredWeaponSetups()
        }

        let parsed: StoredWeaponSetups | null
        try {
            parsed = JSON.parse(storedValue)
        } catch {
            return createEmptyStoredWeaponSetups()
        }

        const equipped = [...MyPlayer.myChar.equipSet.values()]
        const handItemId = (id: number | undefined | null, slot: 'R_HAND' | 'L_HAND') => {
            if (id == null || !Number.isInteger(id)) return null
            const item = equipped.find(item => item.id === id) ?? this.inventory.find(item => item.id === id)
            // An item in the bank can return later. Don't erase it when saving the other set.
            if (!item) return keepMissing ? id : null
            const type = slot === 'R_HAND' ? 'W' : 'A'
            return item.cbType === type && item.slotInfo?.slot === slot ? id : null
        }
        const normalize = (setup?: WeaponSetup): WeaponSetup => ({
            rhand: handItemId(setup?.rhand, 'R_HAND'),
            lhand: handItemId(setup?.lhand, 'L_HAND'),
        })
        return {
            primary: normalize(parsed?.primary),
            secondary: normalize(parsed?.secondary),
        }
    },

    initializeWeaponSetupsForCharacter(startFresh = false) {
        const weaponSetupKey = this.getWeaponSetupKey()
        if (!weaponSetupKey) return
        // Numeric character and item IDs are reused across independent local saves.
        const stored = !startFresh && localStorage.getItem(weaponSetupKey)
        if (stored) {
            const repaired = JSON.stringify(this.getStoredWeaponSetups(true))
            if (stored !== repaired) localStorage.setItem(weaponSetupKey, repaired)
            return
        }

        const equippedStarterSword = MyPlayer.myChar?.equipSet?.get(EquipItemSlots.R_HAND)
        const starterGreatAxe = this.inventory.find(item => item.cbType === 'W' && item.cbId === 220)
        const hasStarterFighterWeapons = MyPlayer.myChar?.gameClass?.key === 'FIGHTER'
            && equippedStarterSword?.cbType === 'W'
            && equippedStarterSword.cbId === 100
            && starterGreatAxe

        const initialSetups = hasStarterFighterWeapons
            ? {
                primary: {rhand: equippedStarterSword.id, lhand: null},
                secondary: {rhand: starterGreatAxe.id, lhand: null},
            }
            : createEmptyStoredWeaponSetups()

        localStorage.setItem(weaponSetupKey, JSON.stringify(initialSetups))
    },

    initializeFighterMineExitWeapons() {
        const key = this.getWeaponSetupKey()
        if (!key) return false

        const items = [...MyPlayer.myChar.equipSet.values(), ...this.inventory]
        const axe = items.find(item => item.cbType === 'W' && item.nameKey === 'steel-hand-axe')
        const bow = items.find(item => item.cbType === 'W' && item.nameKey === 'wooden-hunting-bow')
        if (!axe || !bow) return false

        localStorage.setItem(key, JSON.stringify({
            primary: {rhand: axe.id, lhand: null},
            secondary: {rhand: bow.id, lhand: null},
        } satisfies StoredWeaponSetups))
        return true
    },

    updateWeaponSetup(setupType: 'primary' | 'secondary') {
        const weaponSetupKey = this.getWeaponSetupKey()
        if (!weaponSetupKey) {
            return
        }

        const storedSetups = this.getStoredWeaponSetups(true)
        storedSetups[setupType] = this.getCurrentWeaponSetup()
        localStorage.setItem(weaponSetupKey, JSON.stringify(storedSetups))
    },

    getWeaponSetupKey(): string | null {
        return this.getCharacterStorageKey('WEAPON_SETUP')
    },

    getCharacterStorageKey(setting: 'WEAPON_SETUP' | 'BAG'): string | null {
        const char = MyPlayer.myChar
        if (!char || !Number.isInteger(char.id)) {
            return null
        }
        const saveSlot = Connector.localSaveSlot
        return saveSlot === undefined
            ? `DARKENLIGHT_CHARACTER_${char.id}_${setting}`
            : `DARKENLIGHT_LOCAL_CHARACTER:${saveSlot}:${encodeURIComponent(char.name)}:${setting}`
    },
}
