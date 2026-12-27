import type { Scene } from '@babylonjs/core'
import { CharacterEffect, EffectTarget, MonsterEffect } from '@/babylon/gfx/characterEffect'
import { CharacterManager } from '@/babylon/character/characterManager'
import { MonsterManager } from '@/babylon/monsters/monsterManager'
import type { Monster } from '@/babylon/monsters/monster'
import { BloodLustEffect } from '@/babylon/gfx/bloodLustEffect'
import { BurningEffect } from '@/babylon/gfx/burningEffect'
import { PoisonEffect } from '@/babylon/gfx/poisonEffect'
import { SlowEffect } from '@/babylon/gfx/slowEffect'
import { FrostbiteStatusEffect } from '@/babylon/gfx/frostbiteStatusEffect'
import { Utils } from '@/utils/utils'
import { MyPlayer } from '@/data/myPlayer'
import { MonsterPersistentEffect } from '@/babylon/gfx/monsterPersistentEffect'

export const GfxManager = {
    BURNING_AFFECT_ID: 6,
    POISON_AFFECT_ID: 9,
    SLOWING_AFFECT_ID: 5,
    BLOOD_LUST_AFFECT_ID: 12,
    FROSTBITE_AFFECT_ID: 13,

    scene: null as Scene | null,
    activeCharacterEffects: [] as CharacterEffect[],
    activeMonsterEffects: [] as MonsterEffect[],
    activeCharacterAffects: new Map<string, CharacterEffect>(),
    activeMonsterAffects: new Map<string, MonsterEffect>(),
    burningMonsters: [] as BurningEffect[],
    activeMonsterPersistentEffects: new Map<number, MonsterEffect>(),
    characterAffectKeys: new Set<string>(),
    monsterAffectKeys: new Set<string>(),

    initialize(scene: Scene) {
        this.clear()
        this.scene = scene
    },

    addEffect(effect: CharacterEffect, actualTime: number = Date.now()) {
        this.addCharacterEffect(effect, actualTime)
    },

    addCharacterEffect(effect: CharacterEffect, actualTime: number = Date.now()) {
        if (!this.scene) {
            return
        }

        this.activeCharacterEffects.push(effect)
        effect.onStart(actualTime)
    },

    onFrame(actualTime: number) {
        this.updateTimedCharacterEffects(actualTime)
        this.updateTimedMonsterEffects(actualTime)
        this.syncCharacterAffects(actualTime)
        this.syncMonsterAffects(actualTime)
        this.syncMonsterPersistentEffects(actualTime)
    },

    clear() {
        this.activeCharacterEffects.forEach(effect => effect.onEnd())
        this.activeMonsterEffects.forEach(effect => effect.onEnd())
        this.activeCharacterAffects.forEach(effect => effect.onEnd())
        this.activeMonsterAffects.forEach(effect => effect.onEnd())
        this.activeMonsterPersistentEffects.forEach(effect => effect.onEnd())

        this.activeCharacterEffects = []
        this.activeMonsterEffects = []
        this.activeCharacterAffects.clear()
        this.activeMonsterAffects.clear()
        this.burningMonsters.length = 0
        this.activeMonsterPersistentEffects.clear()
        this.characterAffectKeys.clear()
        this.monsterAffectKeys.clear()
    },

    updateTimedCharacterEffects(actualTime: number) {
        for (let i = this.activeCharacterEffects.length - 1; i >= 0; i--) {
            const effect = this.activeCharacterEffects[i]
            effect.onUpdate(actualTime)

            if (!effect.isFinished(actualTime)) {
                continue
            }

            effect.onEnd()
            this.activeCharacterEffects.splice(i, 1)
        }
    },

    updateTimedMonsterEffects(actualTime: number) {
        for (let i = this.activeMonsterEffects.length - 1; i >= 0; i--) {
            const effect = this.activeMonsterEffects[i]
            effect.onUpdate(actualTime)

            if (!effect.isFinished(actualTime)) {
                continue
            }

            effect.onEnd()
            this.activeMonsterEffects.splice(i, 1)
        }
    },

    syncCharacterAffects(actualTime: number) {
        const activeKeys = this.characterAffectKeys
        activeKeys.clear()

        const myChar = MyPlayer.myChar
        if (myChar) {
            this.syncCharacterAffect(myChar, this.FROSTBITE_AFFECT_ID, MyPlayer.affectGroups.some(group => group.id === this.FROSTBITE_AFFECT_ID), activeKeys, actualTime)
            this.syncCharacterAffect(myChar, this.BURNING_AFFECT_ID, MyPlayer.affectGroups.some(group => group.id === this.BURNING_AFFECT_ID), activeKeys, actualTime)
            this.syncCharacterAffect(myChar, this.POISON_AFFECT_ID, MyPlayer.affectGroups.some(group => group.id === this.POISON_AFFECT_ID), activeKeys, actualTime)
            this.syncCharacterAffect(myChar, this.SLOWING_AFFECT_ID, MyPlayer.affectGroups.some(group => group.id === this.SLOWING_AFFECT_ID
                && group.af.some(affect => typeof affect.data[1] === 'number' && Number.isFinite(affect.data[1]) && affect.data[1] > 0)), activeKeys, actualTime)
        }

        CharacterManager.visibleCharacters.forEach(id => {
            const character = CharacterManager.characters.get(id)
            if (!character) return
            this.syncCharacterAffect(character, this.FROSTBITE_AFFECT_ID, character.publiclyVisibleAffects.has(this.FROSTBITE_AFFECT_ID), activeKeys, actualTime)
            this.syncCharacterAffect(character, this.BURNING_AFFECT_ID, character.publiclyVisibleAffects.has(this.BURNING_AFFECT_ID), activeKeys, actualTime)
            this.syncCharacterAffect(character, this.POISON_AFFECT_ID, character.publiclyVisibleAffects.has(this.POISON_AFFECT_ID), activeKeys, actualTime)
            this.syncCharacterAffect(character, this.SLOWING_AFFECT_ID, character.publiclyVisibleAffects.get(this.SLOWING_AFFECT_ID)?.timed === true, activeKeys, actualTime)
        })

        this.cleanupInactiveCharacterAffects(activeKeys, actualTime)
    },

    syncMonsterAffects(actualTime: number) {
        const activeKeys = this.monsterAffectKeys
        activeKeys.clear()
        this.burningMonsters.length = 0

        MonsterManager.visibleMonsters.forEach(id => {
            const monster = MonsterManager.monsters.get(id)
            if (!monster) return
            const burn = this.syncMonsterAffect(monster, this.BURNING_AFFECT_ID, monster.publiclyVisibleAffects.has(this.BURNING_AFFECT_ID), activeKeys, actualTime)
            if (burn && burn instanceof BurningEffect) this.burningMonsters.push(burn)
            this.syncMonsterAffect(monster, this.POISON_AFFECT_ID, monster.publiclyVisibleAffects.has(this.POISON_AFFECT_ID), activeKeys, actualTime)
            this.syncMonsterAffect(monster, this.SLOWING_AFFECT_ID, monster.publiclyVisibleAffects.has(this.SLOWING_AFFECT_ID), activeKeys, actualTime)
            this.syncMonsterAffect(monster, this.BLOOD_LUST_AFFECT_ID, monster.publiclyVisibleAffects.has(this.BLOOD_LUST_AFFECT_ID), activeKeys, actualTime)
        })

        this.cleanupInactiveMonsterAffects(activeKeys, actualTime)
    },

    syncMonsterPersistentEffects(actualTime: number) {
        MonsterManager.visibleMonsters.forEach(id => {
            const monster = MonsterManager.monsters.get(id)
            if (!monster) return
            const effectType = monster.model?.template?.persistentEffectType
            if (!effectType || monster.killedTime > 0 || !monster.isEffectVisible()) {
                return
            }

            let effect = this.activeMonsterPersistentEffects.get(monster.id)
            if (!effect) {
                effect = new MonsterPersistentEffect(monster, effectType)
                this.activeMonsterPersistentEffects.set(monster.id, effect)
                effect.onStart(actualTime)
            }

            effect.onUpdate(actualTime)
        })

        this.activeMonsterPersistentEffects.forEach((effect, monsterId) => {
            const monster = MonsterManager.monsters.get(monsterId)
            if (monster?.model?.template?.persistentEffectType && monster.killedTime === 0 && monster.isEffectVisible()) {
                return
            }

            if (!effect.target.isEffectVisible()) {
                effect.onUpdate(actualTime)
            }
            effect.onEnd()
            this.activeMonsterPersistentEffects.delete(monsterId)
        })
    },

    syncCharacterAffect(target: EffectTarget, affectId: number, isActive: boolean, activeKeys: Set<string>, actualTime: number) {
        if (!isActive || !target.isEffectVisible()) {
            return
        }

        const key = this.getAffectKey(target.id, affectId)
        activeKeys.add(key)

        let effect = this.activeCharacterAffects.get(key)
        if (!effect) {
            effect = this.createAffectEffect(target, affectId)
            if (!effect) {
                return
            }

            this.activeCharacterAffects.set(key, effect)
            effect.onStart(actualTime)
        }

        effect.onUpdate(actualTime)
    },

    syncMonsterAffect(target: Monster, affectId: number, isActive: boolean, activeKeys: Set<string>, actualTime: number) {
        if (target.killedTime > 0 || !isActive || !target.isEffectVisible()) {
            return
        }

        const key = this.getAffectKey(target.id, affectId)
        activeKeys.add(key)

        let effect = this.activeMonsterAffects.get(key)
        if (effect && effect.target !== target) {
            effect.onEnd()
            this.activeMonsterAffects.delete(key)
            effect = undefined
        }
        if (!effect) {
            effect = affectId === this.BLOOD_LUST_AFFECT_ID
                ? new BloodLustEffect(target) : this.createAffectEffect(target, affectId)
            if (!effect) {
                return
            }

            this.activeMonsterAffects.set(key, effect)
            effect.onStart(actualTime)
        }

        effect.onUpdate(actualTime)
        return effect
    },

    cleanupInactiveCharacterAffects(activeKeys: Set<string>, actualTime: number) {
        this.activeCharacterAffects.forEach((effect, key) => {
            if (activeKeys.has(key)) {
                return
            }

            if (!effect.target.isEffectVisible()) {
                effect.onUpdate(actualTime)
            }
            // Extinguish the existing particles immediately when ice replaces fire.
            if (activeKeys.has(this.getAffectKey(effect.target.id, this.FROSTBITE_AFFECT_ID)) && effect instanceof BurningEffect) {
                effect.dispose()
            } else {
                effect.onEnd()
            }
            this.activeCharacterAffects.delete(key)
        })
    },

    cleanupInactiveMonsterAffects(activeKeys: Set<string>, actualTime: number) {
        this.activeMonsterAffects.forEach((effect, key) => {
            if (activeKeys.has(key)) {
                return
            }

            if (!effect.target.isEffectVisible()) {
                effect.onUpdate(actualTime)
            }
            effect.onEnd()
            this.activeMonsterAffects.delete(key)
        })
    },

    getAffectKey(targetId: number, affectId: number) {
        return `${targetId}_${affectId}`
    },

    createAffectEffect(target: EffectTarget, affectId: number): CharacterEffect | undefined {
        switch (affectId) {
        case this.POISON_AFFECT_ID:
            return new PoisonEffect(target)
        case this.BURNING_AFFECT_ID:
            return new BurningEffect(target)
        case this.SLOWING_AFFECT_ID:
            return new SlowEffect(target)
        case this.FROSTBITE_AFFECT_ID:
            return new FrostbiteStatusEffect(target, Utils.sampleLoadedGroundY)
        }
    },
}
