import Character from '@/babylon/character/character'
import type { Outfit } from '@/babylon/character/characterOutfit'
import { Item, EquipSlotModelsCb, WeaponCategories, WeaponTypes } from '@/data/items/item'
import { getLocale, t } from '@/i18n'
import { Vector3 } from '@babylonjs/core'
import { Utils } from '@/utils/utils'
import { CHARACTER_COLLISION_WIDTH } from '@game/game/mechanics/constants'
import { resolveGuardUniform, type GuardUniform } from '@game/npc/guardUniform'
import type { GuardMetadata } from '@game/npc/npc'
import { isNpcRobeBodyType } from '@game/npc/npcRobe'
import { handToolById } from '@game/world/handTools'

type NpcEquipmentItem = {
    modelId: number
    materialId: number
}

type NpcEquipment = Partial<Record<'head' | 'arms' | 'legs' | 'body' | 'weapon' | 'shield', NpcEquipmentItem>>

export class Npc extends Character {
    override get outfit(): Outfit {
        return this.bodyType === 'tunic' || isNpcRobeBodyType(this.bodyType) ? this.bodyType : 'equipment'
    }

    override get rendersHelmet(): boolean {
        return true
    }

    type: string
    titleCZ: string
    titleEN: string
    bodyType: string
    equipment: NpcEquipment
    wanderingRange: number
    nameKey?: string
    canInteract = true

    constructor(data: any) {
        super({
            ...data,
            cls: 'FIGHTER',
            bsz: data.bsz ?? CHARACTER_COLLISION_WIDTH,
            equipSet: {}
        })
        this.type = data.type
        const legacyTitle = data.title ?? ''
        this.titleCZ = data.titleCZ ?? legacyTitle
        this.titleEN = data.titleEN ?? legacyTitle
        this.bodyType = data.bodyType ?? 'steve'
        this.equipment = {}
        this.wanderingRange = data.wr ?? 0
        this.changeAppearance(this.bodyType, data.equipment)
        this.nameDisplayTime = Number.MAX_SAFE_INTEGER
    }

    changeAppearance(bodyType: string, equipment: NpcEquipment | undefined) {
        this.bodyType = bodyType || 'steve'
        this.equipment = equipment || {}
        this.equipSet.clear()
        this.handTool = undefined

        const slots: Array<[keyof NpcEquipment, number]> = [
            ['weapon', 1],
            ['shield', 6],
            ['body', 2],
            ['head', 3],
            ['arms', 4],
            ['legs', 5],
        ]
        for (const [slot, itemId] of slots) {
            if (this.type === 'guard' && slot !== 'weapon') continue
            if (this.outfit !== 'equipment' && (slot === 'body' || slot === 'legs' || slot === 'arms')) continue
            const itemData = this.equipment[slot]
            if (!itemData || !Number.isInteger(itemData.modelId) || !Number.isInteger(itemData.materialId)) {
                continue
            }
            if (slot === 'weapon' && this.type !== 'guard' && handToolById.has(itemData.modelId)) {
                this.handTool = itemData
                continue
            }
            const slotInfo = EquipSlotModelsCb.getById(itemData.modelId)
            if (!slotInfo) {
                continue
            }
            const weaponCategory = slotInfo.weaponType === WeaponTypes.BOW ? WeaponCategories.BOW : null
            this.equipSet.set(slotInfo.slot, new Item(-(this.id * 10 + itemId), itemData.modelId, slot === 'weapon' ? 'W' : 'A', itemData.modelId, itemData.materialId, null, '', new Map(), weaponCategory))
        }

        if (this.model?.initialized) {
            this.model.clearAllEquippedItems()
            this.model.assignEquippedItems()
        }
    }

    onFrame(timeRate: number, actualTime: number, myChar: boolean) {
        super.onFrame(timeRate, actualTime, myChar)
        this.nameDisplayTime = Number.MAX_SAFE_INTEGER
    }

    getObjectType(): string {
        return 'N'
    }

    override getName(): string {
        return this.nameKey ? t(this.nameKey) : super.getName()
    }

    getTitle(): string {
        return getLocale() === 'cs' ? this.titleCZ : this.titleEN
    }

    getRelationToMyPlayer(): 'ALLY' | 'ENEMY' | 'NEUTRAL' {
        return 'ALLY'
    }
}

export class Guard extends Npc {
    override get outfit(): GuardUniform {
        return this.guardMetadata
    }

    definitionId: number
    alignment: 'neutral' | 'friendly'
    guardMetadata: GuardMetadata
    killedTime: number = 0
    private movementTarget: Vector3 | null = null

    constructor(data: any) {
        super({
            ...data.guard,
            type: 'guard',
            id: data.id,
            x: data.x,
            z: data.z,
            hpp: data.hpp,
            wr: data.guard?.wanderingRange ?? 0,
        })
        this.definitionId = data.guard.definitionId
        this.alignment = data.alignment === 'friendly' ? 'friendly' : 'neutral'
        this.guardMetadata = {...data.guard.metadata, ...resolveGuardUniform(data.guard.metadata, this.equipment)}
        this.hpPercent = Number(data.hpp ?? 100)
    }

    override onFrame(timeRate: number, actualTime: number, myChar: boolean) {
        if (!this.dead && this.movementTarget && this.getMoveAngle() !== null) {
            const remainingDistance = Math.hypot(
                this.pos.x - this.movementTarget.x,
                this.pos.z - this.movementTarget.z,
            )
            if (remainingDistance <= this.getActualSpeed() * timeRate) {
                this.pos.x = this.movementTarget.x
                this.pos.z = this.movementTarget.z
                this.logicYpos = Utils.calculateCharacterYPos(this.pos.x, this.pos.z, this.getBoxSize())
                this.pos.y = this.logicYpos
                this.clearMovementTarget()
                this.stopMovementLocally()
            }
        }
        super.onFrame(timeRate, actualTime, myChar)
    }

    setMovementTarget(x: number, z: number) {
        if (this.movementTarget) this.movementTarget.set(x, this.pos.y, z)
        else this.movementTarget = new Vector3(x, this.pos.y, z)
    }

    clearMovementTarget() {
        this.movementTarget = null
    }

    async updateAppearance(data: any) {
        const uniform = resolveGuardUniform(data.metadata, data.equipment ?? {})
        const weapon = data.equipment?.weapon
        const changed = this.guardMetadata.kind !== uniform.kind || this.guardMetadata.materialId !== uniform.materialId
            || this.equipment.weapon?.modelId !== weapon?.modelId || this.equipment.weapon?.materialId !== weapon?.materialId
        this.guardMetadata = {...data.metadata, ...uniform}
        if (changed) this.changeAppearance(data.bodyType, data.equipment)
        await this.changeCharacterAppearance(data)
    }

    getObjectType(): string {
        return 'M'
    }

    getName(): string {
        return this.name === 'Guard' ? t('npcs.defaultGuardName') : this.name
    }

    getRelationToMyPlayer(): 'ALLY' | 'ENEMY' | 'NEUTRAL' {
        return this.alignment === 'friendly' ? 'ALLY' : 'NEUTRAL'
    }

    isMyChar(): boolean {
        return false
    }
}
