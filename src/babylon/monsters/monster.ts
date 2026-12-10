import { MonsterModel } from '@/babylon/monsters/monsterModel'
import { KOBOLD_BOW, MonsterAATypes, MonsterGroups, MonsterType, MonsterTypes } from '@/babylon/monsters/codebook/monsterCodebook'
import { Utils } from '@/utils/utils'
import { TransformNode, Vector3 } from '@babylonjs/core'
import { ViewportManager } from '@/utils/viewport'
import { AudioManager, MonsterAttackSoundTypes } from '@/babylon/audio/audioManager'
import { Attackable } from '@/GameManager'
import { StepMarksRenderer } from '@/babylon/world/stepMarksRenderer'
import { MyPlayer } from '@/data/myPlayer'
import { Arrow, ArrowsManager } from '@/babylon/world/arrowsManager'
import { AttackableBasicTO, AutoAttackResultMessage } from '@/network/messageIfs'
import { PubliclyVisibleAffect } from '@/data/affects'
import { EffectTarget } from '@/babylon/gfx/characterEffect'
import { Settings } from '@/settings/settings'
import { MonsterAttackEffect } from '@/babylon/gfx/monsterAttackEffect'
import { WorldDataManager } from '@/data/worldDataManager'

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
    killedTime: number = 0
    runSpeed: number = 0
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
    arrow: Arrow | null = null
    private attackEffect?: MonsterAttackEffect

    nameDisplayTime: number = 0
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
        if (this.autoAttackEnd > actualTime) {

            if (this.arrowCreateTime > 0 && actualTime >= this.arrowCreateTime && this.autoAttackTarget && (this.insideView || this.autoAttackTarget!.insideView)) {
                this.arrow = ArrowsManager.addArrow(this, this.autoAttackTarget, this.arrowShotTime, '')
                const handVisible = this.model.initialized && this.insideView
                if (this.mobType.id === MonsterTypes.SKELETON_ARCHER.id) {
                    this.arrow.assignHandNode(handVisible ? this.model.lhandNode : this.model.nameTextNode, 0.25, 'world')
                } else if (this.mobType.id === MonsterTypes.KOBOLD_HUNTER.id) {
                    this.arrow.assignHandNode(handVisible ? this.model.lhandNode : this.model.nameTextNode, KOBOLD_BOW.arrowScale, 'world')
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
            if (this.arrowShotTime > 0 && Date.now() >= this.arrowShotTime) {
                if (this == MyPlayer.myChar || this.insideView) AudioManager.playWeaponSwing(this.getWeaponSoundType(), this.pos)
                this.arrowShotTime = 0
            }

            this.resolveMovement(timeRate, actualTime)
        }

        this.model.updateFootsteps(this.moveAngle !== null && this.autoAttackEnd <= actualTime && !this.killedTime)
        if (this.insideView) {
            this.model.onFrame(timeRate)
        }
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
        // Ranged weapon attack animation is shorter to account for arrow travel time
        this.autoAttackTarget = target
        this.attackAnimationTime = dur
        const now = Date.now()
        const effect = venom ? 'venomSpit' : this.mobType.attackEffect
        const releaseSound = effect === 'fireBreath' ? MonsterAttackSoundTypes.FLAME
            : effect === 'batLightning' ? MonsterAttackSoundTypes.LIGHTNING : undefined
        if (!effect && this.isWeaponRanged()) {
            const dist = Vector3.Distance(this.pos, target.pos)
            this.attackAnimationTime = dur - (100 * dist / 5)
            const drawLead = this.mobType.id === MonsterTypes.KOBOLD_HUNTER.id
                ? this.attackAnimationTime * (KOBOLD_BOW.grab - KOBOLD_BOW.start) / (KOBOLD_BOW.release - KOBOLD_BOW.start)
                : dur * 0.3
            this.arrowCreateTime = now + drawLead
            this.arrowShotTime = now + this.attackAnimationTime
        }
        this.autoAttackEnd = now + this.attackAnimationTime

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
            groundHeight: effect === 'batLightning' && Settings.isDetalLevelHigh()
                ? (x, z) => WorldDataManager.getBlockMap()[Math.round(x)]?.[Math.round(z)]
                    ? Utils.calculateWalkYPos(x, z, 1, 0, false, true)
                    : undefined
                : undefined,
        }) : undefined
    }

    autoAttackFinished(data: AutoAttackResultMessage) {
        if (!this.attackEffect) AudioManager.playWeaponSwing(this.getWeaponSoundType(), this.pos)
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
            AudioManager.playWeaponHit(this.getWeaponSoundType(), target.getBodySoundType(), target.pos)
        } else if (data.res.h === 'b' && target.getParrySoundType()) {
            AudioManager.playWeaponBlocked(target.getParrySoundType()!, target.pos)
        }
    }

    resolveMovement(timeRate: number, actualTime: number) {
        const stepSize = this.runSpeed * timeRate
        let reachedTarget = false
        if (this.targetPoint != null) {
            this.model.setWeaponTrailEnabled(false)
            const dx = Math.abs(this.targetPoint.x - this.pos.x)
            const dz = Math.abs(this.targetPoint.z - this.pos.z)

            if (dx <= stepSize && dz <= stepSize) {
                reachedTarget = true
                this.pos.x = this.targetPoint.x
                this.pos.z = this.targetPoint.z
                if (this.nextTargetPoint) {
                    const nextTargetPoint = this.nextTargetPoint
                    this.nextTargetPoint = null
                    this.setMoveTargetAngle(nextTargetPoint)
                    this.targetPoint = nextTargetPoint
                } else {
                    this.targetPoint = null
                    this.moveAngle = null
                }
            }

            this.resolveStepMark(actualTime, false)
        }

        if (this.moveAngle != null) {
            this.lookAngle = this.moveAngle
            if (!reachedTarget) {
                this.pos.x += (Math.cos(this.moveAngle + Math.PI / 4) * stepSize)
                this.pos.z -= (Math.sin(this.moveAngle + Math.PI / 4) * stepSize)
            }
            if (this.model.initialized) this.model.doWalk()
        } else {
            if (this.model.initialized) {
                const idleDistance = Settings.getIdleAnimationDistance()
                const dx = this.pos.x - MyPlayer.myChar.pos.x
                const dz = this.pos.z - MyPlayer.myChar.pos.z
                const animateIdle = !Settings.isDetalLevelLow() && (this.mobType.group === MonsterGroups.BATS
                    ? this.insideView
                    : dx * dx + dz * dz <= idleDistance * idleDistance)
                this.model.doIdle(animateIdle)
            }
        }

        this.logicYpos = Utils.calculateCharacterYPos(this.pos.x, this.pos.z, 0.4)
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
        this.targetPoint = null
        this.nextTargetPoint = null
        this.moveAngle = null
    }

    setVisible(visible: boolean) {
        if (visible && !this.insideView) {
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
        affects.forEach(aff => {
            if (aff.p > 0) {
                this.publiclyVisibleAffects.set(aff.tp, new PubliclyVisibleAffect(aff.tp, aff.p))
            }
        })
    }

    removeModel() {
        this.attackEffect?.interrupt()
        this.model.removeFromScene()
    }

    getPositionOnScreen(): Vector3 | null {
        return ViewportManager.getPositionOnScreen(this.pos)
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
