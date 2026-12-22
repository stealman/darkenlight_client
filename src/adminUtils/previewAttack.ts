import type { AnimationGroup } from '@babylonjs/core'
import type { CharacterModel } from '@/babylon/character/characterModel'
import { bowAimDuration, bowAimSpeed } from '@/babylon/character/humanModelRig'
import { characterAttackDuration, characterAutoAttackCooldown } from '@game/game/mechanics/constants'
import type { CbWeapon } from '@game/character/items/codebook/weaponsCodebook'

// Drive the same two events as the simulation, without starting a game or network connection.
export function startPreviewAttack(model: CharacterModel, clip: AnimationGroup, weapon?: CbWeapon) {
    const interval = characterAutoAttackCooldown(weapon?.speed)
    const bow = clip === model.bowAimAnim
    const lead = bow ? 0 : model.windupLead(interval)
    const start = () => {
        if (bow) {
            // The preview target is at maximum range.
            const duration = bowAimDuration(characterAttackDuration(interval), weapon?.range ?? 0)
            clip.stop(true)
            clip.start(false, bowAimSpeed(duration))
        } else model.startMeleeSwing(clip, interval)
    }
    start()
    let elapsed = 0
    let preparing = false
    return (dt: number, loop: boolean) => {
        elapsed += dt * 1000
        model.advanceAnimationBlend(dt)
        if (!loop) {
            if (preparing) {
                model.resetAnimationBlend()
                clip.stop(true)
                preparing = false
            }
            return false
        }
        if (!bow && !preparing && elapsed >= interval - lead && elapsed < interval) {
            model.beginWindup(clip, interval)
            preparing = true
        }
        if (elapsed < interval) return false
        if (preparing) model.confirmWindup(interval)
        else start()
        preparing = false
        elapsed %= interval
        return true
    }
}
