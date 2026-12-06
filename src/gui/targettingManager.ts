import { MonsterManager } from '@/babylon/monsters/monsterManager'
import { Ray, Vector3 } from '@babylonjs/core'
import { OverlayManager } from '@/gui/overlay/overlayManager'
import { Connector } from '@/network/connector'
import { CombatApproachRequest, SelectAutoAttackTarget } from '@/network/messages'
import { OnScreenMessageManager } from '@/gui/onScreenMessageManager'
import { Settings } from '@/settings/settings'
import { AudioManager } from '@/babylon/audio/audioManager'
import { MyPlayer } from '@/data/myPlayer'
import { CharacterManager } from '@/babylon/character/characterManager'
import { NpcManager } from '@/babylon/npc/npcManager'
import { ActionButtonsManager } from '@/gui/actionButtonsManager'
import { CharacterActions } from '@/data/actions/characterActions'
import { t } from '@/i18n'
import {ref} from 'vue'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { WoodenSignpost } from '@/babylon/world/statics/objects/woodenSignpost'
import { SignpostReader } from '@/gui/signpostReader'

export const TargetingManager = {
    selectedTarget: null as Targetable | null,
    selectedCharacterId: ref<number | null>(null),
    selectionClearedByClick: false,

    targetCycleIndex: -1,
    lastCycleTime: 0 as number,

    pointerDownTime: -1 as number,
    autoTargetingEnabled: false as boolean,
    lastAutoTargetTime: 0 as number,

    async initialize() {
        this.selectedTarget = null
        this.selectedCharacterId.value = null
        this.selectionClearedByClick = false
        this.autoTargetingEnabled = Settings.autoTarget
    },

    onFrame(timeRate: number, actualTime: number) {
        if (actualTime - this.lastCycleTime > 1250) this.resetCycleIndex()

        if (this.selectedTarget && !this.isTargetVisible(this.selectedTarget)) {
            this.unselectTarget()
        }

        if (this.pointerDownTime > -1 && Date.now() - this.pointerDownTime > 1000) {
            this.autoTargetingEnabled = !this.autoTargetingEnabled
            this.selectionClearedByClick = false
            AudioManager.playGuiButtonToggle(this.autoTargetingEnabled)
            this.pointerDownTime = -1
            Settings.autoTarget = this.autoTargetingEnabled
            Settings.storeSettings()
            OnScreenMessageManager.addMessage(
                t('messages.autoTarget', {
                    state: this.autoTargetingEnabled ? t('messages.enabled') : t('messages.disabled'),
                }),
            )
        }

        if (this.autoTargetingEnabled && !this.selectionClearedByClick && this.lastAutoTargetTime + 1000 < actualTime) {
            if (this.selectedTarget == null) {
                this.cycleThroughClosestTargets()
                this.lastAutoTargetTime = actualTime
            }
        }
    },

    isTargetVisible(target: Targetable): boolean {
        // Use the same visibility sets as names; their display timers do not
        // determine whether a target can remain selected.
        switch (target.getObjectType()) {
            case 'M':
                return MonsterManager.visibleMonsters.has(target.id) || NpcManager.visibleGuards.has(target.id)
            case 'C':
                return target === MyPlayer.myChar || CharacterManager.visibleCharacters.has(target.id)
            case 'N':
                return NpcManager.visibleNpcs.has(target.id)
            default:
                return target.getDistanceFromMyPlayer() <= MyPlayer.visibilityRadius
        }
    },

    cycleThroughClosestTargets(enemiesOnly: boolean = false) {
        const sortedMobs = MonsterManager.getVisibleMonstersSortedByDistance()
        const eligibleMobs = enemiesOnly || this.autoTargetingEnabled
            ? sortedMobs.filter(mob => mob.getObjectType() === 'M' && mob.getRelationToMyPlayer() === 'ENEMY')
            : sortedMobs

        const maxTargetsToCycle = 6
        const targetsToConsider = eligibleMobs.slice(0, maxTargetsToCycle)
        if (targetsToConsider.length === 0) return

        this.targetCycleIndex = (this.targetCycleIndex + 1) % targetsToConsider.length
        let target = targetsToConsider[this.targetCycleIndex]

        if (target === this.selectedTarget) {
            this.targetCycleIndex = (this.targetCycleIndex + 1) % targetsToConsider.length
            target = targetsToConsider[this.targetCycleIndex]
        }

        if (target) {
            this.setSelectedTarget(target)
        }
        this.lastCycleTime = Date.now()
    },

    onPointerDown() {
        AudioManager.playGuiButtonClick()
        this.pointerDownTime = Date.now()
        this.cycleThroughClosestTargets(true)
    },

    onPointerUp() {
        this.pointerDownTime = -1
    },

    resolvePickRay(ray: Ray, useSphere: boolean = false) {
        let target: Targetable | null = null
        MonsterManager.monsters.forEach((monster) => {
            if (MonsterManager.visibleMonsters.has(monster.id)) {
                if (!monster.model?.mesh) return

                if (!useSphere) {
                    const bbox = monster.model.mesh.getBoundingInfo().boundingBox
                    const min = bbox.minimumWorld
                    const max = bbox.maximumWorld

                    if (ray.intersectsBoxMinMax(min, max)) {
                        target = monster
                    }
                } else {
                    const sphere = monster.model.mesh.getBoundingInfo().boundingSphere
                    if (ray.intersectsSphere({ center: sphere.centerWorld, radius: sphere.radiusWorld * 2 } as any)) {
                        target = monster
                    }
                }
            }
        })

        CharacterManager.characters.forEach((char) => {
            if (char == MyPlayer.myChar || !char.model?.model) return

            if (!useSphere) {
                const bbox = char.model.model.getChildMeshes()[0].getBoundingInfo().boundingBox
                const min = bbox.minimumWorld
                const max = bbox.maximumWorld
                if (ray.intersectsBoxMinMax(min, max)) {
                    target = char
                }
            } else {
                const sphere = char.model.model.getBoundingInfo().boundingSphere
                if (ray.intersectsSphere({ center: sphere.centerWorld, radius: sphere.radiusWorld * 2 } as any)) {
                    target = char
                }
            }
        })

        NpcManager.npcs.forEach((npc) => {
            if (!NpcManager.visibleNpcs.has(npc.id) || !npc.model?.model) return

            if (!useSphere) {
                const bbox = npc.model.model.getChildMeshes()[0].getBoundingInfo().boundingBox
                const min = bbox.minimumWorld
                const max = bbox.maximumWorld
                if (ray.intersectsBoxMinMax(min, max)) {
                    target = npc
                }
            } else {
                const sphere = npc.model.model.getBoundingInfo().boundingSphere
                if (ray.intersectsSphere({ center: sphere.centerWorld, radius: sphere.radiusWorld * 2 } as any)) {
                    target = npc
                }
            }
        })

        NpcManager.guards.forEach((guard) => {
            if (!NpcManager.visibleGuards.has(guard.id) || !guard.model?.model) return
            const mesh = guard.model.model.getChildMeshes()[0]
            if (!mesh) return
            if (!useSphere) {
                const bbox = mesh.getBoundingInfo().boundingBox
                if (ray.intersectsBoxMinMax(bbox.minimumWorld, bbox.maximumWorld)) target = guard
            } else {
                const sphere = guard.model.model.getBoundingInfo().boundingSphere
                if (ray.intersectsSphere({center: sphere.centerWorld, radius: sphere.radiusWorld * 2} as any)) target = guard
            }
        })

        if (target == null && !useSphere) {
            const myChar = MyPlayer.myChar
            if (myChar?.model?.initialized) {
                const {x, y, z} = myChar.model.node.position
                const halfSize = Math.max(0.35, myChar.getBoxSize() / 2)
                const min = new Vector3(x - halfSize, y, z - halfSize)
                const max = new Vector3(x + halfSize, y + myChar.getModelHeight(), z + halfSize)
                if (ray.intersectsBoxMinMax(min, max)) {
                    this.clearSelectionOnClick()
                    return
                }
            }

            let closestDistance = Infinity
            let signpost: WoodenSignpost | null = null
            for (const object of StaticsManager.visibleStatics) {
                if (!(object instanceof WoodenSignpost) || !object.intersectsRay(ray)) continue
                const distance = Vector3.DistanceSquared(ray.origin, object.renderPosition)
                if (distance < closestDistance) { signpost = object; closestDistance = distance }
            }
            if (signpost && !MyPlayer.isDead.value) {
                SignpostReader.open(signpost)
                return
            }
        }
        if (target != null) {
            if (target === this.selectedTarget) {
                this.clearSelectionOnClick()
                return
            }
            this.setSelectedTarget(target)
            AudioManager.playGuiButtonClick()
        } else if (!useSphere) {
            this.resolvePickRay(ray, true)
        }
    },

    setSelectedTarget(target: Targetable) {
        if (MyPlayer.isDead.value) {
            return
        }
        if (this.selectedTarget !== target) {
            this.selectedTarget?.setSelectedVisual?.(false)
        }
        this.selectionClearedByClick = false
        this.selectedTarget = target
        this.selectedCharacterId.value = target.getObjectType() === 'C' ? target.id : null
        target.setSelectedVisual?.(true)
        OverlayManager.targetSelected(target!)
        target.nameDisplayTime = Date.now() + 1000

        this.checkAutoAttackOnSelectedTarget()
    },

    checkAutoAttackOnSelectedTarget(overrideToggle: boolean = false, requestCombatApproach: boolean = false) {
        const targetIsDeadCharacter = this.selectedTarget?.getObjectType() === 'C' && (this.selectedTarget as any).dead === true
        if (
            !MyPlayer.isDead.value &&
            !targetIsDeadCharacter &&
            this.selectedTarget &&
            this.isAttackableTarget(this.selectedTarget) &&
            (overrideToggle || ActionButtonsManager.isButtonToggled(CharacterActions.AUTO_ATTACK))
        ) {
            MyPlayer.myChar.autoAttackTarget = this.selectedTarget
            Connector.sendMessage(new SelectAutoAttackTarget(this.selectedTarget!.id, this.selectedTarget!.getObjectType()))
            if (requestCombatApproach) {
                this.requestCombatApproach()
            }
        }
    },

    isAttackableTarget(target: Targetable): boolean {
        return target.getRelationToMyPlayer() === 'ENEMY'
            || (target.getObjectType() === 'M' && target.getRelationToMyPlayer() === 'NEUTRAL' && target.huntable === true)
    },

    requestCombatApproach() {
        const target = this.selectedTarget
        const myChar = MyPlayer.myChar
        const weapon = myChar?.getWeapon()
        const weaponRange = Number((weapon?.atts as any)?.range ?? weapon?.atts?.get?.('range'))
        if (!target || !this.isAttackableTarget(target) || !weapon || myChar.isWeaponRanged() || myChar.getMoveAngle() !== null || !Number.isFinite(weaponRange)) {
            return
        }

        const distanceOutsideRange = Vector3.Distance(myChar.pos, target.pos) - weaponRange
        if (distanceOutsideRange <= 0 || distanceOutsideRange >= 0.75) {
            return
        }

        Connector.sendMessage(new CombatApproachRequest(target.id, target.getObjectType()))
    },

    requestCombatApproachOnMonsterAttack(monsterId: number, targetId: number, targetType: string) {
        const target = this.selectedTarget
        if (targetType !== 'C' || targetId !== MyPlayer.myChar.id || target?.getObjectType() !== 'M' || target.id !== monsterId || MyPlayer.myChar.autoAttackTarget !== target) {
            return
        }

        this.requestCombatApproach()
    },

    clearSelectionOnClick() {
        const target = this.selectedTarget
        if (!target || MyPlayer.isDead.value) return

        this.selectionClearedByClick = true
        const repeat = MyPlayer.repeatingSpell
        if (target === MyPlayer.myChar?.autoAttackTarget || target === MyPlayer.magicArrowTarget
            || (repeat?.action === CharacterActions.MAGIC_ARROW && repeat.target === target)) {
            MyPlayer.stopActions(true)
        } else {
            this.unselectTarget()
        }
        AudioManager.playGuiButtonClick()
    },

    unselectTarget() {
        this.selectedTarget?.setSelectedVisual?.(false)
        this.selectedTarget = null
        this.selectedCharacterId.value = null
        OverlayManager.unselectTarget()
    },

    resetCycleIndex() {
        this.targetCycleIndex = -1
    },
}

export interface Targetable {
    huntable?: boolean
    pos: Vector3
    id: number
    nameDisplayTime: number
    getPositionOnScreen(): { x: number; y: number } | null
    getBoxSize(): number
    getName(): string
    getModelHeight(): number
    getNameTextNodeScreenPosition(): { x: number; y: number } | null
    getObjectType(): string
    getRelationToMyPlayer(): 'ALLY' | 'ENEMY' | 'NEUTRAL'
    getDistanceFromMyPlayer(): number
    setSelectedVisual?(selected: boolean): void
}
