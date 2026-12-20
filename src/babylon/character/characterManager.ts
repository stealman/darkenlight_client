import type { IdlePreparation } from '@/babylon/scene/idlePreparation'
import { MyPlayer } from '@/data/myPlayer'
import Character from '@/babylon/character/character'
import { CharacterModel } from '@/babylon/character/characterModel'
import { type Scene } from '@babylonjs/core'
import { ViewportManager } from '@/utils/viewport'
import { Utils } from '@/utils/utils'
import {
    AttackableBasicTO,
    AutoAttackMessage,
    AutoAttackResultMessage, CharacterCampingMessage,
    CharacterCraftingMessage,
    CharacterCraftingResultMessage,
    EffectDamageMessage,
    CharacterGatheringMessage,
    CharacterGatheringResultMessage,
    CharacterPickupData,
    CharacterRestingMessage,
    HealingMessage, StoryActorPoseData,
    HealingResultMessage, PotionUsedMessage, PubliclyVisibleAffectData, PushThroughMessage,
} from '@/network/messageIfs'
import { OverlayManager } from '@/gui/overlay/overlayManager'
import { TargetingManager } from '@/gui/targettingManager'
import { PubliclyVisibleAffect } from '@/data/affects'
import {InventoryManager} from '@/data/inventoryManager'
import {ActionButtonsManager} from '@/gui/actionButtonsManager'
import {TeleportEffect} from '@/babylon/gfx/teleportEffect'
import {AudioManager} from '@/babylon/audio/audioManager'
import {CharacterActions} from '@/data/actions/characterActions'
import {MonsterManager} from '@/babylon/monsters/monsterManager'
import {NpcManager} from '@/babylon/npc/npcManager'
import {ActivityLogManager} from '@/data/activityLogManager'
import {Item} from '@/data/items/item'
import {t} from '@/i18n'

export const CharacterManager = {
    characters: new Map<number, Character>(),
    visibleCharacters: new Set<number>(),

    receivePickup(data: CharacterPickupData) {
        const player = MyPlayer.myChar
        if (player && data.id === player.id) {
            if (!data.plankPile || MyPlayer.claimedPlankPiles.has(data.plankPile)) return
            MyPlayer.claimedPlankPiles.add(data.plankPile)
            if (data.worldId === MyPlayer.worldId) {
                if (player.getMoveAngle() == null) player.model?.playPickupAnimation()
                OverlayManager.addCharacterItemGainNumber(player, data.quantity, Item.fromData(data.item), data.time)
            }
            return
        }
        if (data.worldId !== MyPlayer.worldId || !this.visibleCharacters.has(data.id)) return
        const character = this.characters.get(data.id)
        if (!character) return

        if (character.getMoveAngle() == null || character.getActualSpeed() <= 0) {
            character.model?.playPickupAnimation()
        }
        const name = Item.fromData(data.item).name || '?'
        const text = t('activityLog.otherPickup', {name: character.getName(), item: name, quantity: data.quantity})
        const offset = text.lastIndexOf(name)
        ActivityLogManager.add(text, undefined, data.time, {
            item: offset >= 0 ? {before: text.slice(0, offset), name, after: text.slice(offset + name.length)} : undefined,
        })
    },

    initialize () {
        this.characters = new Map<number, Character>()
        this.visibleCharacters = new Set<number>()
    },

    receiveStoryPose(data: StoryActorPoseData) {
        if (data.worldId !== MyPlayer.worldId) return
        const char = this.characters.get(data.id)
        if (!char) return
        const previousPose = char.storyPose?.kind
        char.storyPose = data.pose ?? undefined
        if (data.pose?.kind === 'standing') {
            if (previousPose === 'groundSeated') char.model?.playGroundStandUpAnimation()
            if (previousPose === 'campSeated') char.model?.stopAnimation()
        }
    },

    async addCharacter(data) {
        if (this.characters.has(data.id)) {
            const char = this.characters.get(data.id)!
            char!.pos.x = data.x
            char!.pos.z = data.z
            char!.hp = data.hp
            char.name = data.name
            char.isBot = data.bot === true
            char.storyPose = data.storyPose
            char.partyInviteBlocked = data.partyInviteBlocked === true
            await char.changeCharacterAppearance(data)
            char.pos.y = Utils.calculateCharacterYPos(char.pos.x, char.pos.z, char.getBoxSize())
            char.logicYpos = char.pos.y
            if (data.dead === true) {
                char.die()
            }

            if (data.paf) char.consumePubliclyVisibleAffects(data.paf)
        } else {
            const newChar = new Character(data)
            this.characters.set(data.id, newChar)

            await newChar.createModel(false)
            if (this.characters.get(data.id) !== newChar) {
                newChar.model?.removeFromScene()
                return
            }
            newChar.insideView = this.isCharInViewport(newChar)

            // If char is in view, initialize model immediately
            if (newChar.insideView) {
                await newChar.model!.initAsync();
                if (!newChar.insideView) newChar.model!.removeFromView()
            }
            if (newChar.dead) {
                newChar.die()
            }

            if (data.paf) newChar.consumePubliclyVisibleAffects(data.paf)
        }
    },

    removeCharacter(id: number) {
        if (this.characters.has(id)) {
            const char = this.characters.get(id)!
            const wasAutoAttackTarget = MyPlayer.myChar.autoAttackTarget === char
            char.clearTimedAction()
            char.model?.removeFromScene()
            this.visibleCharacters.delete(id)
            this.characters.delete(id)

            if (TargetingManager.selectedTarget?.id === id) {
                TargetingManager.unselectTarget()
            }
            if (wasAutoAttackTarget) {
                MyPlayer.myChar.breakAutoAttack()
                MyPlayer.myChar.autoAttackTarget = null
                MyPlayer.setAction(null)
            }
        }
    },

    onFrame(timeRate: number, actualTime: number, frame: number) {
        if (frame % 10 === 0) {
            this.updateVisibleChars()
            this.characters.forEach(char => {
                char.setVisible(this.visibleCharacters.has(char.id))
            })
        }

        this.characters.forEach(char => {
            char.onFrame(timeRate, actualTime, false)
        })
    },

    charMove(data) {
        const id = data[0]
        if (id === MyPlayer.myChar.id) {
            const dx = MyPlayer.myChar.pos.x - data[1]
            const dz = MyPlayer.myChar.pos.z - data[2]
            const serverStopped = data[3] === null || data[4] <= 0
            if (dx * dx + dz * dz > 1 || serverStopped) {
                MyPlayer.myChar.pos.x = data[1]
                MyPlayer.myChar.pos.z = data[2]
                MyPlayer.myChar.logicYpos = Utils.calculateCharacterYPos(data[1], data[2], MyPlayer.myChar.getBoxSize())
                if (serverStopped) {
                    MyPlayer.myChar.stopMovementLocally()
                } else {
                    MyPlayer.myChar.setMoveAngle(data[3])
                    MyPlayer.myChar.setActualSpeed(data[4])
                    MyPlayer.myChar.setMoveType(data[5])
                }
            }
        } else {
            const char = this.characters.get(id)
            if (char) {
                if (data.length >= 8) {
                    char.syncServerMovement(
                        data[1],
                        data[2],
                        data[6], data[7],
                        data.length >= 10 ? data[8] : undefined,
                        data.length >= 10 ? data[9] : undefined,
                    )
                    char.pos.y = Utils.calculateCharacterYPos(char.pos.x, char.pos.z, char.getBoxSize())
                    char.logicYpos = char.pos.y
                    char.setActualSpeed(data[4])
                    char.setMoveType(data[5])
                    return
                }
                if (data[3] === null && char.finishServerMovement(data[1], data[2])) {
                    return
                }
                char.clearServerMovementTargets()
                char.pos.x = data[1]
                char.pos.z = data[2]
                char.pos.y = Utils.calculateCharacterYPos(char.pos.x, char.pos.z, char.getBoxSize())
                char.logicYpos = char.pos.y
                char.setMoveAngle(data[3])
                char.setActualSpeed(data[4])
                char.setMoveType(data[5])
            }
        }
    },

    pushThrough(data: PushThroughMessage) {
        const char = data.id === MyPlayer.myChar.id ? MyPlayer.myChar : this.characters.get(data.id)
        char?.pushThrough(data)
    },

    startAutoAttack(data: AutoAttackMessage) {
        if (data.id === MyPlayer.myChar.id) {
            MyPlayer.startAutoAttack(data)
        } else {
            const char = this.characters.get(data.id)
            if (char) {
                char.startAutoAttack(data)
            }
        }
    },

    finishAutoAttack(data: AutoAttackResultMessage) {
        if (data.id === MyPlayer.myChar.id) {
            MyPlayer.finishAutoAttack(data)
            if (data.tp === 'M') {
                OverlayManager.addMonsterDamageNumber(data.tgt, data.res.d, data.res.h, data.res.q, undefined, data.res.a)
            }
            if (data.tp === 'C') {
                OverlayManager.addCharacterDamageNumber(data.tgt, data.res.d, data.res.h, data.res.q, undefined, data.res.a)
            }
        } else {
            const char = this.characters.get(data.id)
            if (char) {
                char.finishAutoAttack(data)
                if (data.tp === 'C' && data.tgt === MyPlayer.myChar.id) {
                    OverlayManager.addMyCharDamageNumber(char, data.res.d, data.res.h, data.res.q, undefined, data.res.a)
                }
            }
        }

    },

    startGathering(data: CharacterGatheringMessage) {
        if (data.id === MyPlayer.myChar.id) {
            MyPlayer.myChar.startGathering(data)
        } else {
            const char = this.characters.get(data.id)
            if (char) {
                char.startGathering(data)
            }
        }
    },

    finishGathering(data: CharacterGatheringResultMessage) {
        if (data.id === MyPlayer.myChar.id) {
            MyPlayer.myChar.finishGathering(data)
        } else {
            const char = this.characters.get(data.id)
            if (char) {
                char.finishGathering(data)
            }
        }
    },

    autoAttackBroken(data) {
        if (data === MyPlayer.myChar.id) {
            MyPlayer.myChar.breakAutoAttack()
        } else {
            const char = this.characters.get(data)
            if (char) {
                char.breakAutoAttack()
            }
        }
    },

    startHealing(data: HealingMessage) {
        if (data.id === MyPlayer.myChar.id) {
            MyPlayer.startHealing(data)
        } else {
            const char = this.characters.get(data.id)
            if (char) {
                char.startHealing(data)
            }
        }
    },

    finishHealing(data: HealingResultMessage) {
        if (data.id === MyPlayer.myChar.id) {
            MyPlayer.finishHealing(data)
        } else {
            const char = this.characters.get(data.id)
            if (char) {
                char.finishHealing(data)
            }
        }

        if (data.tp === 'M') {
            MonsterManager.basicDataChange(data.res.dt)
        } else if (data.tp === 'C') {
            this.basicDataChange(data.res.dt)
        }

        if (data.tgt === MyPlayer.myChar.id) {
            OverlayManager.addMyCharDamageNumber(MyPlayer.myChar, -data.res.hp, 'h')
        } else {
            // If I am healing someone else, show heal numbers above their head
            if (data.id === MyPlayer.myChar.id && data.tp === 'C') {
                OverlayManager.addCharacterDamageNumber(data.tgt, -data.res.hp, 'h')
            } else if (data.id === MyPlayer.myChar.id && data.tp === 'M') {
                const guard = NpcManager.guards.get(data.tgt)
                if (guard) {
                    OverlayManager.addCharacterTargetDamageNumber(guard, -data.res.hp, 'h')
                } else {
                    OverlayManager.addMonsterDamageNumber(data.tgt, -data.res.hp, 'h')
                }
            }
        }
    },

    startCamping(data: CharacterCampingMessage) {
        if (data.id === MyPlayer.myChar.id) {
            MyPlayer.myChar.startCamping(data)
        } else {
            const char = this.characters.get(data.id)
            if (char) {
                char.startCamping(data)
            }
        }
    },

    async changeCharacterName(id: number, name: string, gender?: 'M' | 'F') {
        const char = this.characters.get(id)
        if (char) {
            char.name = name
            await char.changeCharacterAppearance({gender, hairTypeId: char.hairTypeId, hairColorId: char.hairColorId})
        }
    },

    async preloadModels(scene: Scene) {
        await CharacterModel.preload(scene)
    },

    queueAppearance(scene: Scene, queue: IdlePreparation) {
        CharacterModel.queueAppearance(scene, queue)
    },

    clearWorld() {
        Array.from(this.characters.keys()).forEach((id) => this.removeCharacter(id))
    },

    startCrafting(data: CharacterCraftingMessage) {
        if (data.id === MyPlayer.myChar.id) {
            MyPlayer.myChar.startCrafting(data)
        } else {
            const char = this.characters.get(data.id)
            if (char) {
                char.startCrafting(data)
            }
        }
    },

    finishCrafting(data: CharacterCraftingResultMessage) {
        if (data.id === MyPlayer.myChar.id) {
            MyPlayer.myChar.finishCrafting(data)
            return
        }

        this.characters.get(data.id)?.finishCrafting(data)
    },

    startResting(data: CharacterRestingMessage) {
        if (data.id === MyPlayer.myChar.id) {
            MyPlayer.myChar.startResting(data)
        } else {
            const char = this.characters.get(data.id)
            console.log('start resting', char)
            if (char) {
                char.startResting(data)
            }
        }
    },

    stopAction(id) {
        if (id === MyPlayer.myChar.id) {
            MyPlayer.myChar.clearTimedAction()
        } else {
            const char = this.characters.get(id)
            if (char) {
                char.clearTimedAction()
            }
        }
    },

    basicDataChange(data: AttackableBasicTO) {
        if (!data) {
            return
        }

        const myChar = MyPlayer.myChar
        if (myChar && data.id === myChar.id) {
            MyPlayer.basicDataChange(data)
        } else {
            const char = this.characters.get(data.id)
            if (char) {
               char.basicDataChange(data)
            }
        }
    },

    characterDied(id: number, restartStarterMine?: true) {
        if (id === MyPlayer.myChar.id) {
            MyPlayer.die(restartStarterMine)
            return
        }
        const char = this.characters.get(id)
        char?.die()
        if (char && MyPlayer.myChar.autoAttackTarget === char) {
            MyPlayer.myChar.breakAutoAttack()
            MyPlayer.myChar.autoAttackTarget = null
            MyPlayer.setAction(null)
        }
    },

    characterTeleported(data: {id: number, x: number, y: number, z: number, fx: number, fy: number, fz: number, departure: boolean}) {
        // Teleport broadcasts can arrive before login has created our character.
        if (!MyPlayer.myChar) return
        if (data.departure) {
            if (data.id === MyPlayer.myChar.id) {
                MyPlayer.myChar.breakAutoAttack()
                MyPlayer.myChar.autoAttackTarget = null
                MyPlayer.setAction(null)
            } else {
                const char = this.characters.get(data.id)
                if (char && MyPlayer.myChar.autoAttackTarget === char) {
                    MyPlayer.myChar.breakAutoAttack()
                    MyPlayer.myChar.autoAttackTarget = null
                    MyPlayer.setAction(null)
                }
            }
            TeleportEffect.create(data.fx, data.fy, data.fz)
            return
        }
        if (data.id === MyPlayer.myChar.id) {
            MyPlayer.stopMovementForTeleport()
            MyPlayer.myChar.breakAutoAttack()
            MyPlayer.myChar.autoAttackTarget = null
            if (MyPlayer.activeAction?.name !== CharacterActions.HEAL.name) {
                MyPlayer.setAction(null)
            }
            MyPlayer.myChar.teleportTo(data.x, data.y, data.z)
            if (!MyPlayer.isDead.value) {
                AudioManager.playTeleport()
            }
        } else {
            const char = this.characters.get(data.id)
            char?.teleportTo(data.x, data.y, data.z)
            if (char && MyPlayer.myChar.autoAttackTarget === char) {
                MyPlayer.myChar.breakAutoAttack()
                MyPlayer.myChar.autoAttackTarget = null
                MyPlayer.setAction(null)
            }
        }
        TeleportEffect.create(data.x, data.y, data.z)
    },

    characterRespawned(id: number) {
        if (id === MyPlayer.myChar.id) {
            MyPlayer.respawn()
            return
        }
        this.characters.get(id)?.revive()
    },

    equipSetChange(data) {
        if (data.id === MyPlayer.myChar.id) {
            MyPlayer.myChar.changeEquipSet(data.equipSet)
            ActionButtonsManager.charEquipChanged()
            InventoryManager.emitInventoryUpdated('equip-server', [])
        } else {
            const char = this.characters.get(data.id)
            if (char) {
               char.changeEquipSet(data.equipSet)
            }
        }
    },

    potionUsed(data: PotionUsedMessage) {
        if (data.id === MyPlayer.myChar.id) {
            MyPlayer.potionUsed(data)
        } else {
            const char = this.characters.get(data.id)
            if (char) {
                char.potionUsed(data.add)
            }
        }
    },

    publiclyVisibleAffectChange(data: PubliclyVisibleAffectData) {
        const char = data.tgt === MyPlayer.myChar?.id ? MyPlayer.myChar : this.characters.get(data.tgt)
        if (!char) {
            return
        }
        if (data.p > 0) {
            char.publiclyVisibleAffects.set(data.id, new PubliclyVisibleAffect(data.id, data.p, data.timed))
        } else {
            char.publiclyVisibleAffects.delete(data.id)
        }
    },

    processEffectDamage(data: EffectDamageMessage) {
        if (data.d === 0 || (data.id !== MyPlayer.myChar.id && (!data.ids.includes(MyPlayer.myChar.id) || !this.characters.has(data.id)) && (data.id != TargetingManager.selectedTarget?.id) ) ) {
            return
        }

        if (data.id === MyPlayer.myChar.id) {
            OverlayManager.addMyCharDamageNumber(MyPlayer.myChar, data.d, 'h')
            return
        }
        OverlayManager.addCharacterDamageNumber(data.id, data.d, 'h')
    },

    updateVisibleChars() {
        this.visibleCharacters.clear()
        this.characters.forEach((char, id) => {
            if (this.isCharInViewport(char)) {
                const distanceToPlayer = char.getDistanceFromMyPlayer()
                if (distanceToPlayer <= MyPlayer.visibilityRadius) {
                    this.visibleCharacters.add(id)
                }
            }
        })
    },

    isCharInViewport(char: Character) {
        return ViewportManager.isPointInVisibleMatrix(Math.floor(char.pos.x), Math.floor(char.pos.z), 1, char.pos.y)
    },

    isPointInCharacter(x: number, z: number, size: number, ignoredId?: number): Character | null {
        const halfSize = size / 2
        const myCharId = MyPlayer.myChar?.id

        if (myCharId !== ignoredId && !MyPlayer.myChar.dead && Math.abs(MyPlayer.myChar.pos.x - x) < size && Math.abs(MyPlayer.myChar.pos.z - z) < halfSize + MyPlayer.myChar.getBoxSize() / 2) {
            return MyPlayer.myChar
        }

        for (const character of this.characters.values()) {
            if (character.id === ignoredId || character.dead) {
                continue
            }

            if (Math.abs(character.pos.x - x) < size && Math.abs(character.pos.z - z) < halfSize + character.getBoxSize() / 2) {
                return character
            }
        }

        return null
    },
}
