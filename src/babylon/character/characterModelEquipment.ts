import { EquipManager } from '@/babylon/item/equipManager'
import { EquipItemSlots, EquipSlotModelsCb } from '@/data/items/item'
import type { CharacterModel } from './characterModel'

export function assignHands(this: CharacterModel) {
    const held = this.parent.displayedWeapon
    if (held && !this.equipSet.has('WEAPON')) {
        this.assignWeapon(held.modelId, (held.materialId ?? 1) - 1)
    }

    const shield = this.parent.equipSet.get(EquipItemSlots.L_HAND)
    if (!this.parent.gatheringTool && shield && !this.equipSet.has('SHIELD')) {
        this.assignShield(shield.modelId, (shield.materialId ?? 1) - 1)
    }
}

export function assignEquippedItems(this: CharacterModel, renderHelmet: boolean) {
    const equipment = this.parent.equipSet
    assignHands.call(this)
    const outfit = this.parent.outfit
    if (typeof outfit === 'object') {
        // Guards share the player batches and animated legs. Only the weapon
        // belongs to their equipment, the uniform has one material throughout.
        const plate = outfit.kind === 'fighter'
        const index = outfit.materialId - 1
        const models = EquipSlotModelsCb
        const shoulders = plate ? models.PAULDRONS_PLATE : models.CHAIN_PAULDRONS
        if (!this.equipSet.has('BODY')) this.assignArmor((plate ? models.ARMOR_PLATE : models.CHAIN_MAIL).modelId, index)
        if (!this.equipSet.has('HEAD')) this.assignHelmet((plate ? models.HELM : models.CHAIN_COIF).modelId, index)
        if (!this.equipSet.has('LEFT_PAULDRON')) this.assignLeftPauldron(shoulders.modelId, index)
        if (!this.equipSet.has('RIGHT_PAULDRON')) this.assignRightPauldron(shoulders.modelId, index)
        this.outfit?.apply('equipment', (plate ? models.LEGS_PLATE : models.CHAIN_GREAVES).modelId, index)
        return
    }

    const armor = equipment.get(EquipItemSlots.BODY)
    if (armor && !this.equipSet.has('BODY')) {
        this.assignArmor(armor.modelId, (armor.materialId ?? 1) - 1)
    }

    const helmet = equipment.get(EquipItemSlots.HEAD)
    if (renderHelmet && helmet && !this.equipSet.has('HEAD')) {
        this.assignHelmet(helmet.modelId, (helmet.materialId ?? 1) - 1)
    }

    const pauldrons = equipment.get(EquipItemSlots.PAULDRONS)
    if (pauldrons && !this.equipSet.has('LEFT_PAULDRON') && !this.equipSet.has('RIGHT_PAULDRON')) {
        const index = (pauldrons.materialId ?? 1) - 1
        this.assignLeftPauldron(pauldrons.modelId, index)
        this.assignRightPauldron(pauldrons.modelId, index)
    }

    const legs = equipment.get(EquipItemSlots.LEGS)
    const material = (legs?.materialId ?? 1) - 1
    this.outfit?.apply(outfit, legs?.modelId, material)
}

export function clearAllEquippedItems(this: CharacterModel) {
    this.equipSet.forEach((item, slot) => {
        if (slot === 'FACE') return
        EquipManager.removeEquippedItem(item)
        item.disposeWeaponTrail()
        this.equipSet.delete(slot)
    })
    this.weaponEquipItem = null
    this.outfit?.clear()
    this.refreshHairAppearance()
}

export function removeEquippedItem(this: CharacterModel, slot: string) {
    const removeModelSlot = (modelSlot: string) => {
        const item = this.equipSet.get(modelSlot)
        if (!item) {
            return
        }
        EquipManager.removeEquippedItem(item)
        this.equipSet.delete(modelSlot)
    }

    switch (slot) {
        case 'HEAD': {
            removeModelSlot('HEAD')
            this.refreshHairAppearance()
            break
        }
        case 'BODY': {
            removeModelSlot('BODY')
            this.outfit?.setBreastplate(false)
            break
        }
        case 'R_HAND': {
            this.setWeaponTrailEnabled(false)
            this.disposeWeaponTrail()
            this.weaponEquipItem = null
            removeModelSlot('WEAPON')
            break
        }
        case 'L_HAND': {
            removeModelSlot('SHIELD')
            break
        }
        case 'PAULDRONS': {
            removeModelSlot('LEFT_PAULDRON')
            removeModelSlot('RIGHT_PAULDRON')
            break
        }
        case 'LEGS': {
            this.outfit?.reset()
            break
        }
    }
}
