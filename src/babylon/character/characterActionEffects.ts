import { Vector3 } from '@babylonjs/core'
import { AudioManager } from '@/babylon/audio/audioManager'
import { Utils } from '@/utils/utils'
import { MyPlayer } from '@/data/myPlayer'
import { Item } from '@/data/items/item'
import { AutoAttackMessage, AutoAttackResultMessage, CharacterCraftingMessage, CharacterCraftingResultMessage, CharacterGatheringMessage, CharacterGatheringResultMessage } from '@/network/messageIfs'
import { TargetingManager } from '@/gui/targettingManager'
import { InventoryManager } from '@/data/inventoryManager'
import { OverlayManager } from '@/gui/overlay/overlayManager'
import { GfxManager } from '@/babylon/gfx/gfxManager'
import { HitSparkEffect, PreciseShotSparkFountainEffect } from '@/babylon/gfx/hitSparkEffect'
import { WeaponAuraImpact, showsAuraImpact } from '@/babylon/gfx/weaponAuraImpact'
import { ElementalWeaponImpactEffect } from '@/babylon/gfx/elementalWeaponEffect'
import { CharacterActions } from '@/data/actions/characterActions'
import { Monster } from '@/babylon/monsters/monster'
import { Settings } from '@/settings/settings'
import { CraftingManager, CraftingTypes } from '@/data/crafting/craftingManager'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import Character from './character'
import { bowAimDuration } from './humanModelRig'

export function startAutoAttack(this: Character, data: AutoAttackMessage, finalTarget?: Vector3) {
    this.autoAttackMessage = data
    this.attackEffect = data.el ?? this.getWeapon()?.weaponEffect
    this.autoAttackTarget = Utils.getAttackTargetByTypeAndId(data.tp, data.tgt)
    if (!this.autoAttackTarget) {
        return
    }
    if (finalTarget) {
        this.pos.x = finalTarget.x
        this.pos.z = finalTarget.z
        this.logicYpos = Utils.calculateCharacterYPos(this.pos.x, this.pos.z, this.getBoxSize())
        this.stopMovementLocally()
    }
    this.markCombatActivity()
    if (this.autoAttackTarget instanceof Character) {
        this.autoAttackTarget.markCombatActivity()
    }

    if (TargetingManager.selectedTarget === null && !TargetingManager.selectionClearedByClick && this === MyPlayer.myChar) {
        TargetingManager.setSelectedTarget(this.autoAttackTarget)
    }

    // Ranged weapon attack animation is shorter to account for arrow travel time
    this.attackAnimationTime = data.dur
    const ranged = this.isWeaponRanged()
    if (ranged) {
        const dist = Vector3.Distance(this.pos, this.autoAttackTarget.pos)
        this.attackAnimationTime = bowAimDuration(data.dur, dist)
        this.arrowCreateTime = Date.now() + data.dur * 0.3
        this.arrowShotTime = Date.now() + this.attackAnimationTime
    }

    this.autoAttackStart = Date.now()
    this.autoAttackEnd = this.autoAttackStart + this.attackAnimationTime
    if (!data.ps && !data.prs) {
        this.autoAttackCooldownStart = this.autoAttackStart
        this.autoAttackCooldownEnd = this.autoAttackStart + data.cd
    }

    const angle = Utils.getAngleBetweenPoints(this.pos, this.autoAttackTarget.pos)
    this.setLookAngle(angle - Math.PI / 4)
    this.model?.doAttackAnimation()
    this.model?.setWeaponTrailEnabled(true, data.ps === true)
}

export function breakAutoAttack(this: Character) {
    this.model?.cancelFollowUp()
    this.attackEffect = undefined
    this.autoAttackStart = 0
    this.autoAttackEnd = 0
    this.autoAttackCooldownStart = 0
    this.autoAttackCooldownEnd = 0
    this.model?.setWeaponTrailEnabled(false)
    this.model?.stopAnimation()
    this.arrowCreateTime = 0
    this.arrowShotTime = 0
    this.arrow?.dispose()
}

export function finishAutoAttack(this: Character, data: AutoAttackResultMessage) {
    if (!data.sec) {
        this.model?.setWeaponTrailEnabled(false)

        // Swing sound for melee weapons - ranged weapons have it when arrow is fired
        if (!this.isWeaponRanged()) AudioManager.playWeaponSwing(this.weaponSoundType, this.pos, this.autoAttackMessage?.ps === true)
    }

    const target = Utils.getAttackTargetByTypeAndId(data.tp, data.tgt, true)
    if (!target) {
        return
    }
    if (target instanceof Character) {
        target.markCombatActivity()
    }
    target.hpPercent = data.res.tgt.hpp
    if (data.windup && !data.sec && target === this.autoAttackTarget && target.hpPercent > 0) {
        this.model?.prepareFollowUp()
    }
    if (target === MyPlayer.myChar) {
        MyPlayer.setMyCharHp(data.res.tgt.hp)
    }
    if (data.res.h === 'h') {
        target.onDirectHit?.(data.res, this.pos)
        const element = data.res.el
        const effect = this.attackEffect
        const powerStrike = this.autoAttackMessage?.ps === true
        const preciseShot = this.autoAttackMessage?.prs === true
        AudioManager.playWeaponHit(this.weaponSoundType, target.getBodySoundType(), target.pos, powerStrike || preciseShot,
            data.sec ? undefined : element?.element)
        const playerInvolved = this === MyPlayer.myChar || target === MyPlayer.myChar
        if ((element || effect) && Settings.isCombatEffectEnabled(playerInvolved, true)
            && GfxManager.scene && (target instanceof Character || target instanceof Monster)) {
            if (element) {
                const lightningOrigin = element.element === 'air' && !data.sec
                    ? (this.isWeaponRanged() ? this.arrow?.getLightningOrigin() : this.model?.weaponEquipItem?.getLightningOrigin())
                    : undefined
                GfxManager.addEffect(new ElementalWeaponImpactEffect(GfxManager.scene, target, this.pos, element,
                    lightningOrigin, Utils.sampleLoadedGroundY))
            } else if (!data.sec && effect && 'kind' in effect && showsAuraImpact(effect.kind, data.res)) {
                GfxManager.addEffect(new WeaponAuraImpact(GfxManager.scene, target, this.pos, effect, this.model?.weaponEquipItem))
            }
        }
        if (target instanceof Monster && Settings.isCombatEffectEnabled(playerInvolved)) {
            const silverUndead = data.res.fx === 'silverUndead'
            GfxManager.addEffect(new HitSparkEffect(target, this.pos, silverUndead ? 'silverSmoke' : 'sparks', powerStrike))
            if (!silverUndead && preciseShot) {
                GfxManager.addEffect(new PreciseShotSparkFountainEffect(target))
            }
        }
    } else if (data.res.h === 'b' && target.getParrySoundType()) {
        if (target instanceof Character) target.model?.weaponEquipItem?.onWeaponParry()
        AudioManager.playWeaponBlocked(target.getParrySoundType()!, target.pos)
    }
}

export function startGathering(this: Character, data: CharacterGatheringMessage) {
    this.attackAnimationTime = data.dur

    const angle = Utils.getAngleBetweenPoints(this.pos, new Vector3(data.x, this.pos.y, data.z))
    this.setLookAngle(angle - Math.PI / 4)

    if (data.gt === 'M' || data.gt === 'L') {
        this.model?.playGatheringAnimation()
    }
    this.model?.setWeaponTrailEnabled(true)
    this.autoAttackEnd = Date.now() + this.attackAnimationTime
}

export function finishGathering(this: Character, data: CharacterGatheringResultMessage | null) {
    this.model?.setWeaponTrailEnabled(false)
    if (data) {
        if (data.gt === 'M') {
            AudioManager.playMiningSound(this.pos)
        }
        if (data.gt === 'L') {
            AudioManager.playLumberJackingSound(this.pos)
        }

        if (this === MyPlayer.myChar && data.g > 0) {
            if (data.gt === 'S' && data.q > 0) AudioManager.playShearingSound()
            const items = InventoryManager.getResourceItemsByType(data.g)
            if (items.length > 0) {
                OverlayManager.addCharacterItemGainNumber(this, data.q, items[0])
            }
        }
    }
}

export function startCrafting(this: Character, data: CharacterCraftingMessage) {
    if (data.type === CraftingTypes.COOKING) {
        const context = this === MyPlayer.myChar ? CraftingManager.activeCraftingContext : null
        let fire: { x: number, z: number } | null = context?.type === CraftingTypes.COOKING ? context : null
        if (!fire) {
            // Other characters' crafting messages contain no fire coordinates.
            let distance = 3
            for (const type of [241, 242]) {
                const candidate = StaticsManager.getClosestStaticInDistance(type, this.pos, distance)
                if (candidate) {
                    fire = candidate.position
                    distance = StaticsManager.getDistanceToStaticFootprint(this.pos, candidate.position, candidate.getSize())
                }
            }
        }
        if (fire) {
            this.startTimedAction(CharacterActions.CRAFTING.name, { ...data, x: fire.x, z: fire.z })
            return
        }
    }
    this.startTimedAction(CharacterActions.CRAFTING.name, data)
}

export function finishCrafting(this: Character, data: CharacterCraftingResultMessage) {
    if (this !== MyPlayer.myChar || data.g <= 0 || data.q <= 0) {
        return
    }

    OverlayManager.addCharacterItemGainNumber(this, data.q, Item.fromData(data.item))
}
