import { Vector3 } from '@babylonjs/core'
import { EquipItem, EquipManager } from '@/babylon/item/equipManager'
import { EquipItemSlots, EquipSlotModelsCb } from '@/data/items/item'
import { getCharacterModelEquipModifier } from '@/babylon/character/characterModelEquipModifiers'
import type { CharacterModel } from './characterModel'

export function assignEquippedItems(this: CharacterModel, renderHelmet: boolean) {
    if (this.parent.equipSet.get(EquipItemSlots.R_HAND) && !this.equipSet.get('WEAPON')) {
        const weapon = this.parent.equipSet.get(EquipItemSlots.R_HAND)!
        this.assignWeapon(weapon.modelId, weapon.materialId - 1)
    }

    if (this.parent.equipSet.get(EquipItemSlots.L_HAND) && !this.equipSet.get('SHIELD')) {
        const shield = this.parent.equipSet.get(EquipItemSlots.L_HAND)!
        this.assignShield(shield.modelId, shield.materialId - 1)
    }

    if (this.parent.equipSet.get(EquipItemSlots.BODY) && !this.equipSet.get('BODY')) {
        const armor = this.parent.equipSet.get(EquipItemSlots.BODY)!
        this.assignArmor(armor.modelId, armor.materialId - 1)
    }

    if (renderHelmet && this.parent.equipSet.get(EquipItemSlots.HEAD) && !this.equipSet.get('HEAD')) {
        const helmet = this.parent.equipSet.get(EquipItemSlots.HEAD)!
        this.assignHelmet(helmet.modelId, helmet.materialId - 1)
    }

    if (this.parent.equipSet.get(EquipItemSlots.PAULDRONS) && !this.equipSet.get('LEFT_PAULDRON') && !this.equipSet.get('RIGHT_PAULDRON')) {
        const pauldrons = this.parent.equipSet.get(EquipItemSlots.PAULDRONS)!
        this.assignLeftPauldron(pauldrons.modelId, pauldrons.materialId - 1)
        this.assignRightPauldron(pauldrons.modelId, pauldrons.materialId - 1)
    }

    const legs = this.parent.equipSet.get(EquipItemSlots.LEGS)
    const material = (legs?.materialId ?? 1) - 1
    const dressed = this.outfit?.apply(this.parent.outfit, legs?.modelId, material)
    if (legs && !dressed && !this.equipSet.has('LEFT_LEG') && !this.equipSet.has('RIGHT_LEG')) {
        this.assignLeftLeg(legs.modelId, material)
        this.assignRightLeg(legs.modelId, material)
    }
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

export function assignArmor(this: CharacterModel, type: number, matIndex: number) {
    this.outfit?.setBreastplate(true)
    this.addEquippedItem('BODY', new EquipItem(EquipManager.getItemType(type)!, matIndex, this, this.skeleton!.bones.find((b) => b.id === 'Bone.001')!, null, null, null, getCharacterModelEquipModifier(type)))
}

export function assignLeftPauldron(this: CharacterModel, type: number, matIndex: number) {
    this.addEquippedItem(
        'LEFT_PAULDRON',
        new EquipItem(EquipManager.itemTypes.get(type)!, matIndex, this, this.skeleton!.bones.find((b) => b.id === 'Bone.010')!, null, new Vector3(0, -Math.PI / 2, 0), null, getCharacterModelEquipModifier(type, 'left')),
    )
}

export function assignRightPauldron(this: CharacterModel, type: number, matIndex: number) {
    const mirrorScale = type === EquipSlotModelsCb.PAULDRONS_PLATE.modelId || type === EquipSlotModelsCb.CHAIN_PAULDRONS.modelId
        ? new Vector3(1, 1, -1)
        : null
    this.addEquippedItem(
        'RIGHT_PAULDRON',
        new EquipItem(EquipManager.itemTypes.get(type)!, matIndex, this, this.skeleton!.bones.find((b) => b.id === 'Bone.003')!, mirrorScale, new Vector3(0, Math.PI / 2, 0), new Vector3(0.02, 0, 0.02), getCharacterModelEquipModifier(type, 'right')),
    )
}

export function assignLeftLeg(this: CharacterModel, type: number, matIndex: number) {
    const mirrorScale = type === EquipSlotModelsCb.LEGS_PLATE.modelId || type === EquipSlotModelsCb.CHAIN_GREAVES.modelId
        ? new Vector3(1, 1, -1)
        : null
    this.addEquippedItem('LEFT_LEG', new EquipItem(EquipManager.getItemType(type)!, matIndex, this, this.skeleton!.bones.find((b) => b.id === 'Bone.008')!, mirrorScale, null, null, getCharacterModelEquipModifier(type)))
}

export function assignRightLeg(this: CharacterModel, type: number, matIndex: number) {
    this.addEquippedItem('RIGHT_LEG', new EquipItem(EquipManager.getItemType(type)!, matIndex, this, this.skeleton!.bones.find((b) => b.id === 'Bone.006')!, null, null, null, getCharacterModelEquipModifier(type)))
}

export function assignWeapon(this: CharacterModel, type: number, matIndex: number) {
    this.weaponEquipItem = new EquipItem(EquipManager.itemTypes.get(type)!, matIndex, this, this.skeleton!.bones.find((b) => b.id === 'Bone.009')!, null, null, null, getCharacterModelEquipModifier(type))
    this.addEquippedItem('WEAPON', this.weaponEquipItem)
}

export function assignShield(this: CharacterModel, type: number, matIndex: number) {
    this.addEquippedItem('SHIELD', new EquipItem(EquipManager.itemTypes.get(type)!, matIndex, this, this.skeleton!.bones.find((b) => b.id === 'Bone.012')!, null, null, null, getCharacterModelEquipModifier(type)))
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
            removeModelSlot('LEFT_LEG')
            removeModelSlot('RIGHT_LEG')
            break
        }
        case 'NECKLACE':
        case 'L_RING':
        case 'R_RING': {
            break
        }
    }
}
