import { MonsterModel } from '@/babylon/monsters/monsterModel'
import { MonsterAATypes, MonsterGroups, MonsterType } from '@/babylon/monsters/codebook/monsterCodebook'
import { Utils } from '@/utils/utils'
import { TransformNode, Vector3 } from '@babylonjs/core'
import { ViewportManager } from '@/utils/viewport'
import { AudioManager } from '@/babylon/audio/audioManager'
import { MonsterAttackSoundTypes } from '@/babylon/audio/combatSoundTypes'
import { Attackable } from '@/GameManager'
import { StepMarksRenderer } from '@/babylon/world/stepMarksRenderer'
import { MyPlayer } from '@/data/myPlayer'
import { Arrow, ArrowsManager } from '@/babylon/world/arrowsManager'
import { AttackableBasicTO, AutoAttackResultMessage } from '@/network/messageIfs'
import { AffectGroups, PubliclyVisibleAffect } from '@/data/affects'
import { EffectTarget } from '@/babylon/gfx/characterEffect'
import { GfxManager } from '@/babylon/gfx/gfxManager'
import { HitSparkEffect } from '@/babylon/gfx/hitSparkEffect'
import { MonsterAttackEffect } from '@/babylon/gfx/monsterAttackEffect'
import { ElementalWeaponImpactEffect } from '@/babylon/gfx/elementalWeaponEffect'
import { BOW_LIGHTNING_RELEASE_PROGRESS } from '@/babylon/gfx/weaponLightningEffect'
import { Settings } from '@/settings/settings'
import { MONSTER_ATTACK_IMPACT_PROGRESS } from '@game/game/mechanics/constants'

export class Monster implements Attackable, EffectTarget {
    woolReadyAt: number = 0
    id: number
    mobType: MonsterType
    model: MonsterModel
    targetPoint: Vector3 | null = null
    nextTargetPoint: Vector3 | null = null
    alignment: 'evil' | 'neutral' | 'friendly'
    huntable: boolean = false

    hp: number
    hpPercent: number = 100
    skulls: number = 0
    dangerColor?: string
    aggroOnYou = false
    aggroCharacterId?: number
    killedTime: number = 0
    moveSpeed: number = 0
    isRunning = false
    rotationSpeed: number = 8
    pos: Vector3
    logicYpos: number = 0

    private moveAngle: number | null = null
    lookAngle: number | null = null
    insideView: boolean = true
    lastStepMarkTime: number = 0
    stepMarkSide: 'L' | 'R' = 'R'

    autoAttackTarget: Attackable | null = null
    attackAnimationTime: number = 1000 // Updated before each attack from server
    autoAttackEnd: number = 0
    autoAttackSoundPlayed: boolean = false

    arrowCreateTime: number = 0
    arrowShotTime: number = 0
    private arrowImpactTime?: number
    arrow: Arrow | null = null
    private attackEffect?: MonsterAttackEffect

    nameDisplayTime: number = 0
    occludedNameUntil = 0
    nextNameProbe = 0
    bloodLustStartedAt = 0
    nextIdleSoundAt: number = 0
    publiclyVisibleAffects: Map<number, PubliclyVisibleAffect> = new Map<number, PubliclyVisibleAffect>()

    constructor(id: number, mobType: MonsterType, xPos: number, zPos: number, hpp: number,
                alignment: 'evil' | 'neutral' | 'friendly' = 'evil', readonly weaponModelId?: number) {
        this.id = id
        this.mobType = mobType
        this.hpPercent = hpp
        this.alignment = alignment
        this.pos = new Vector3(xPos, 0, zPos)
        this.logicYpos = Utils.calculateCharacterYPos(this.pos.x, this.pos.z, 0.4)
        this.pos.y = this.logicYpos
    }

    onFrame(timeRate: number, actualTime: number) {
        this.updateIdleSound(actualTime)
        const attacking = this.autoAttackEnd > actualTime
        const weapon = this.mobType.weapon
        const element = weapon?.elementalEffect
        const effect = element && Settings.isCombatEffectEnabled(attacking && this.autoAttackTarget === MyPlayer.myChar, attacking)
            ? element : undefined
        if (element && this.insideView && this.model.weaponEquipItem) {
            let progress: number | undefined
            if (effect && attacking) {
                if (!this.isWeaponRanged()) {
                    progress = 1 - (this.autoAttackEnd - actualTime) / this.attackAnimationTime
                } else if (this.arrowShotTime > 0) {
                    // The drawing hand releases before the server's impact time.
                    progress = Math.min(1, 1 - (this.arrowShotTime - actualTime) / this.attackAnimationTime) * BOW_LIGHTNING_RELEASE_PROGRESS
                }
            }
            const guard = this.model.combatIdleAnim
            const show = !weapon.elementOnlyInCombat || attacking || (guard?.running && guard.weightChange >= 0)
            this.model.weaponEquipItem.setWeaponEffect(show ? effect : undefined, progress)
        }
        if (attacking) {

            if (this.arrowCreateTime > 0 && actualTime >= this.arrowCreateTime && this.autoAttackTarget && (this.insideView || this.autoAttackTarget!.insideView)) {
                this.arrow = ArrowsManager.addArrow(this, this.autoAttackTarget, this.arrowShotTime, '', false, this.arrowImpactTime, effect)
                const handVisible = this.model.initialized && this.insideView
                const bow = this.mobType.bowTiming
                if (bow || this.mobType.group === MonsterGroups.SKELETON_RANGED) {
                    this.arrow.assignHandNode(handVisible ? this.model.lhandNode : this.model.nameTextNode,
                        bow?.arrowScale ?? 0.25, 'world', bow?.lengthScale)
                } else if (handVisible) {
                    this.arrow.assignHandNode(this.model.lhandNode, 0.25 / this.model.template.scale.y)
                } else {
                    this.arrow.assignHandNode(this.model.nameTextNode, 1)
                }
                this.arrowCreateTime = 0
            }
        } else {
            if (this.autoAttackEnd > 0) {
                this.autoAttackEnd = 0
                this.model.setWeaponTrailEnabled(false)
            }
            this.resolveMovement(timeRate, actualTime)
        }

        if (this.arrowShotTime > 0 && actualTime >= this.arrowShotTime) {
            if (this.insideView) AudioManager.playWeaponSwing(this.getWeaponSoundType(), this.pos)
            this.arrowShotTime = 0
            this.arrowCreateTime = 0
        }

        const walking = !attacking && this.moveAngle !== null
        const catchingUp = this.insideView && this.model.onFrame(timeRate, attacking ? undefined : walking)
        this.model.updateFootsteps((walking || catchingUp) && !this.killedTime)
    }

    onAnimFrame() {
        if (this.insideView) {
            this.model.onAnimFrame()
        }
    }

    private updateIdleSound(actualTime: number) {
        if (!AudioManager.monsterIdleSounds.has(this.mobType.id) || this.killedTime || this.hpPercent <= 0) return
        if (this.nextIdleSoundAt === 0 || actualTime >= this.nextIdleSoundAt) {
            const firstInterval = this.nextIdleSoundAt === 0
            this.nextIdleSoundAt = actualTime + 20000 + Math.random() * 40000
            if (!firstInterval && this.insideView && this.autoAttackEnd <= actualTime) {
                AudioManager.playMonsterIdle(this.mobType.id, this.pos)
            }
        }
    }

    doAutoAttack(target: Attackable, dur: number, venom = false) {
        this.resetTargetPoint()
        this.autoAttackTarget = target
        this.attackAnimationTime = dur
        const now = Date.now()
        const impactDuration = dur * MONSTER_ATTACK_IMPACT_PROGRESS
        const effect = venom ? 'venomSpit' : this.mobType.attackEffect
        const releaseSound = effect === 'fireBreath' ? MonsterAttackSoundTypes.FLAME
            : effect === 'frostBite' ? MonsterAttackSoundTypes.ICE
            : effect === 'batLightning' ? MonsterAttackSoundTypes.LIGHTNING : undefined
        if (!effect && this.isWeaponRanged()) {
            const dist = Vector3.Distance(this.pos, target.pos)
            // Draw and launch early enough for the projectile to reach the target at impact.
            this.attackAnimationTime = Math.max(1, impactDuration - 1000 * dist / Arrow.SPEED)
            const bow = this.mobType.bowTiming
            const grabProgress = bow ? (bow.grab - bow.start) / (bow.release - bow.start) : 0.3
            this.arrowCreateTime = now + this.attackAnimationTime * grabProgress
            this.arrowShotTime = now + this.attackAnimationTime
            this.arrowImpactTime = now + impactDuration
        }
        this.autoAttackEnd = now + dur

        this.autoAttackSoundPlayed = false
        const angle = Utils.getAngleBetweenPoints(this.pos, target.pos)
        this.lookAngle = (angle - Math.PI / 4)
        this.model.doAttackAnimation(effect, releaseSound === undefined)
        this.attackEffect?.interrupt()
        this.attackEffect = effect ? new MonsterAttackEffect(this.model.nameTextNode.getScene(), effect, dur, {
            target: position => position.copyFrom(target.pos).addInPlaceFromFloats(0, target.getModelHeight() * 0.48, 0),
            mouth: (target, position, direction) => this.model.readAttackEffectMouth(effect, target, position, direction),
            onLaunch: releaseSound !== undefined
                ? origin => AudioManager.playMonsterAttack(releaseSound, origin)
                : undefined,
            visible: () => this.insideView || target.insideView,
            groundHeight: Utils.sampleLoadedGroundY,
        }) : undefined
    }

    autoAttackFinished(data: AutoAttackResultMessage) {
        if (!this.attackEffect && !this.isWeaponRanged()) AudioManager.playWeaponSwing(this.getWeaponSoundType(), this.pos)
        this.model.setWeaponTrailEnabled(false)

        const target = Utils.getAttackTargetByTypeAndId(data.tp, data.tgt)
        if (!target) {
            return
        }
        target.hpPercent = data.res.tgt.hpp
        if (target === MyPlayer.myChar) {
            MyPlayer.setMyCharHp(data.res.tgt.hp)
        }

        if (data.res.h === 'h') {
            target.onDirectHit?.(data.res, this.pos)
            AudioManager.playWeaponHit(this.getWeaponSoundType(), target.getBodySoundType(), target.pos)
            const element = this.mobType.weapon?.elementalEffect
            if (element && Settings.isCombatEffectEnabled(target === MyPlayer.myChar, true) && GfxManager.scene) {
                const origin = element.element === 'air'
                    ? (this.isWeaponRanged() ? this.arrow?.getLightningOrigin() : this.model.weaponEquipItem?.getLightningOrigin())
                    : undefined
                GfxManager.addEffect(new ElementalWeaponImpactEffect(GfxManager.scene, target, this.pos, element, origin, Utils.sampleLoadedGroundY))
            }
            if (target === MyPlayer.myChar && Settings.isCombatEffectEnabled(true)) {
                GfxManager.addEffect(new HitSparkEffect(MyPlayer.myChar, this.pos))
            }
        } else if (data.res.h === 'b' && target.getParrySoundType()) {
            if (target === MyPlayer.myChar) MyPlayer.myChar.model?.weaponEquipItem?.onWeaponParry()
            AudioManager.playWeaponBlocked(target.getParrySoundType()!, target.pos)
        }
    }

    resolveMovement(timeRate: number, actualTime: number) {
        const target = this.targetPoint
        if (target != null) {
            this.model.setWeaponTrailEnabled(false)
            const stepSize = this.moveSpeed * timeRate
            const dx = target.x - this.pos.x
            const dz = target.z - this.pos.z
            const distanceSquared = dx * dx + dz * dz

            if (distanceSquared <= stepSize * stepSize) {
                this.pos.x = target.x
                this.pos.z = target.z
                if (this.nextTargetPoint) {
                    const nextTargetPoint = this.nextTargetPoint
                    this.nextTargetPoint = null
                    this.setMoveTargetAngle(nextTargetPoint)
                    this.targetPoint = nextTargetPoint
                } else {
                    this.targetPoint = null
                    this.moveAngle = null
                }
            } else {
                const step = stepSize / Math.sqrt(distanceSquared)
                this.pos.x += dx * step
                this.pos.z += dz * step
            }
        }

        if (this.moveAngle != null) {
            this.lookAngle = this.moveAngle
        }

        if (target != null || this.insideView) {
            this.logicYpos = Utils.calculateCharacterYPos(this.pos.x, this.pos.z, 0.4)
        }
        if (target != null) this.resolveStepMark(actualTime, false)
    }

    resolveStepMark(time: number, inCombat: boolean = false) {
        if (this.lastStepMarkTime >= time - 400) return
        const visible = this.insideView && this.model.initialized
        this.lastStepMarkTime = time
        const side = this.stepMarkSide === 'L' ? 'R' : 'L'
        if (StepMarksRenderer.addStepMark(side, this, this.logicYpos, this.model.modelRotation, time, inCombat, visible)) {
            this.stepMarkSide = side
        }
    }

    basicDataChange(data: AttackableBasicTO) {
        this.hpPercent = data.hpp
    }

    setTargetPoint(x: number, z: number, nextX?: number, nextZ?: number) {
        if (this.targetPoint) this.targetPoint.set(x, 0, z)
        else this.targetPoint = new Vector3(x, 0, z)
        this.setMoveTargetAngle(this.targetPoint)
        if (nextX !== undefined && nextZ !== undefined) {
            if (this.nextTargetPoint) this.nextTargetPoint.set(nextX, 0, nextZ)
            else this.nextTargetPoint = new Vector3(nextX, 0, nextZ)
        } else {
            this.nextTargetPoint = null
        }
    }

    private setMoveTargetAngle(point: Vector3) {
        const angle = Math.atan2(-(point.z - this.pos.z), point.x - this.pos.x)
        this.moveAngle = angle - Math.PI / 4
    }

    resetTargetPoint() {
        this.isRunning = false
        this.targetPoint = null
        this.nextTargetPoint = null
        this.moveAngle = null
    }

    setVisible(visible: boolean) {
        if (visible && !this.insideView) {
            // Off-screen movement updates the monster but skips the model's frame updates.
            this.logicYpos = Utils.calculateCharacterYPos(this.pos.x, this.pos.z, 0.4)
            this.pos.y = this.logicYpos
            if (this.model.initialized) this.model.snapToPosition()
            this.model.addToView()
        } else if (!visible && this.insideView) {
            this.model.removeFromView()
        }
        this.insideView = visible
    }

    setSelectedVisual(selected: boolean) {
        this.model?.setSelectedVisual(selected)
    }

    killed() {
        this.resetTargetPoint()
        this.killedTime = Date.now()
        this.model?.weaponEquipItem?.setWeaponEffect()
        this.arrowCreateTime = 0
        this.arrowShotTime = 0
        this.attackEffect?.interrupt()
        if (this.arrow && !this.arrow.startedFlying) {
            this.arrow.dispose()
            this.arrow = null
        }
    }

    consumePubliclyVisibleAffects(affects: [{tp: number, p: number}]) {
        this.publiclyVisibleAffects.clear()
        this.bloodLustStartedAt = 0
        for (const aff of affects) this.setPubliclyVisibleAffect(aff.tp, aff.p, false)
    }

    setPubliclyVisibleAffect(id: number, power: number, live = true) {
        if (power > 0) this.publiclyVisibleAffects.set(id, new PubliclyVisibleAffect(id, power))
        else this.publiclyVisibleAffects.delete(id)

        // A visibility snapshot restores the aura without announcing a new cast.
        if (id === AffectGroups[12].id && live) this.bloodLustStartedAt = power > 0 ? Date.now() : 0
    }

    removeModel() {
        this.attackEffect?.interrupt()
        this.model.removeFromScene()
    }

    getPositionOnScreen(): Vector3 | null {
        return ViewportManager.getPositionOnScreen(this.pos)
    }

    get targetMarkerScale(): number {
        return this.model.template?.targetMarkerScale ?? 1
    }

    getTargetMarkerPosition(): Vector3 | undefined {
        const node = this.model.getMasterNode()
        return node?.isEnabled() ? node.getAbsolutePosition() : undefined
    }

    getDistanceFromMyPlayer(): number {
        return Vector3.Distance(this.pos, MyPlayer.myChar.pos)
    }

    getBoxSize(): number {
        return this.mobType.boxSize
    }

    getName(): string {
        return this.mobType.name
    }

    getModelHeight(): number {
        return this.mobType.boxHeight
    }

    getNameTextNodeScreenPosition(): Vector3 | null {
        return ViewportManager.getPositionOnScreen(this.model.getNameTextNodeWorldPosition())
    }

    getObjectType(): string {
        return "M"
    }

    getRelationToMyPlayer(): 'ALLY' | 'ENEMY' | 'NEUTRAL' {
        return this.alignment === 'evil' ? 'ENEMY' : this.alignment === 'friendly' ? 'ALLY' : 'NEUTRAL'
    }

    getWeaponSoundType(): string {
        return this.mobType.weaponSoundType
    }

    getBodySoundType(): string {
        return this.mobType.bodySoundType
    }

    getParrySoundType(): string | null {
        return this.mobType.parrySoundType
    }

    isWeaponRanged(): boolean {
        return this.mobType.aaType === MonsterAATypes.RANGED_ARROW
    }

    getEffectAnchorNode(): TransformNode | null {
        if (!this.model?.initialized) {
            return null
        }

        return this.model.node
    }

    isEffectVisible(includeDying: boolean = false): boolean {
        return this.insideView && !!this.model?.initialized && (includeDying || !this.killedTime)
    }
}
