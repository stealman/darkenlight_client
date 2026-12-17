import { Engine, Vector3, type AnimationGroup, type ArcRotateCamera, type Scene } from '@babylonjs/core'
import { WeaponsCodebookData, WeaponCategories, type CbWeapon } from '@game/character/items/codebook/weaponsCodebook'
import { POWER_STRIKE_SPEED_MULTIPLIER, type DamageElement, type WeaponElementalDamage } from '@game/game/mechanics/constants'
import type { CharacterModel } from '@/babylon/character/characterModel'
import { AudioManager } from '@/babylon/audio/audioManager'
import { WeaponSoundTypes } from '@/babylon/audio/combatSoundTypes'
import type { EquipItem } from '@/babylon/item/equipManager'
import type { CharacterEffect, EffectTarget } from '@/babylon/gfx/characterEffect'
import { ElementalWeaponImpactEffect } from '@/babylon/gfx/elementalWeaponEffect'
import { elementalEffectStrength, MAX_ELEMENTAL_ENCHANT_PERCENT, MIN_ELEMENTAL_ENCHANT_PERCENT } from '@/babylon/gfx/enchantmentEffectStrength'
import { HitSparkEffect, PreciseShotSparkFountainEffect } from '@/babylon/gfx/hitSparkEffect'
import { configureSpellGlowLayer } from '@/babylon/gfx/spellGlowLayer'
import { BOW_LIGHTNING_NOCK_PROGRESS, weaponAttackPhase } from '@/babylon/gfx/weaponLightningEffect'
import { Arrow, ArrowsManager } from '@/babylon/world/arrowsManager'
import { EquipSlotModelsCb } from '@/data/items/item'
import { slotOptions } from './previewEquipmentOptions'
import { createSkeletonPreviewTarget } from './previewSkeleton'

const enchantElements: Record<DamageElement, string> = {
    fire: 'Oheň', water: 'Voda', air: 'Vzduch', nature: 'Příroda',
}
const STORAGE_KEY = 'darkenlight.adminUtils.weaponEffects'
const MELEE_SWING_SOUND_PHASE = 0.4
const ATTACK_RELEASE_PHASE = 0.62

type SkeletonTarget = Awaited<ReturnType<typeof createSkeletonPreviewTarget>> & EffectTarget
type AttackMode = 'normal' | 'powerStrike' | 'preciseShot'
type WeaponEffectsSettings = {
    element?: string
    strength?: number
    loop?: boolean
    attacks?: Record<number, { animation: string, mode: string }>
}
type Swing = { clip: AnimationGroup, item: EquipItem, enchant?: WeaponElementalDamage, mode: AttackMode, released: boolean, swingSoundPlayed: boolean }

function formatEnchantStrength(percent: number) {
    return `+${percent.toLocaleString('cs')} % · efekt ${Math.round(elementalEffectStrength(percent) * 100)} %`
}

export function createWeaponEffectsPreview(scene: Scene, camera: ArcRotateCamera, getCharacter: () => CharacterModel,
                                           restoreCharacter: () => void, changeWeapon: (modelId: number | null) => void) {
    const defaultStrength = 15
    const controls = document.createElement('section')
    controls.className = 'admin-utils__controls'
    controls.hidden = true
    controls.innerHTML = `
        <h2>Weapon Effects</h2>
        <label class="admin-utils__field">
            <span>Zbraň</span>
            <select id="weaponEffectsWeaponSelect"></select>
        </label>
        <output id="weaponEffectsWeapon" for="weaponEffectsWeaponSelect" aria-label="Dosah zbraně" hidden></output>
        <label class="admin-utils__field">
            <span>Efekt zbraně</span>
            <select id="weaponEffectsElement" disabled>
                <option value="">Bez enchantu</option>
                ${Object.entries(enchantElements).map(([element, name]) => `<option value="${element}">${name}</option>`).join('')}
            </select>
        </label>
        <label class="admin-utils__field">
            <span>Síla enchantu · <output id="weaponEffectsStrengthValue" for="weaponEffectsStrength">${formatEnchantStrength(defaultStrength)}</output></span>
            <input id="weaponEffectsStrength" type="range" min="${MIN_ELEMENTAL_ENCHANT_PERCENT}" max="${MAX_ELEMENTAL_ENCHANT_PERCENT}" step="0.5" value="${defaultStrength}" disabled>
        </label>
        <label class="admin-utils__field">
            <span>Animace útoku</span>
            <select id="weaponEffectsAnimation" disabled></select>
        </label>
        <label class="admin-utils__field">
            <span>Typ útoku</span>
            <select id="weaponEffectsAttackMode" disabled></select>
        </label>
        <label class="admin-utils__checkbox"><input id="weaponEffectsLoop" type="checkbox"> Opakovat útok</label>
        <button id="weaponEffectsAttack" type="button" disabled>Přehrát útok</button>
        <p id="weaponEffectsStatus" role="status" hidden></p>
    `
    const weaponSelect = controls.querySelector<HTMLSelectElement>('#weaponEffectsWeaponSelect')!
    const weaponRange = controls.querySelector<HTMLOutputElement>('#weaponEffectsWeapon')!
    const element = controls.querySelector<HTMLSelectElement>('#weaponEffectsElement')!
    const strength = controls.querySelector<HTMLInputElement>('#weaponEffectsStrength')!
    const strengthValue = controls.querySelector<HTMLOutputElement>('#weaponEffectsStrengthValue')!
    const animation = controls.querySelector<HTMLSelectElement>('#weaponEffectsAnimation')!
    const attackMode = controls.querySelector<HTMLSelectElement>('#weaponEffectsAttackMode')!
    const loop = controls.querySelector<HTMLInputElement>('#weaponEffectsLoop')!
    const replay = controls.querySelector<HTMLButtonElement>('#weaponEffectsAttack')!
    const status = controls.querySelector<HTMLElement>('#weaponEffectsStatus')!
    weaponSelect.replaceChildren(...slotOptions.weapon.map(option => new Option(option.label, option.value?.toString() ?? '')))
    let saved: WeaponEffectsSettings = {}
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') ?? {} } catch { /* Use defaults. */ }
    const savedAttacks = saved.attacks && typeof saved.attacks === 'object' && !Array.isArray(saved.attacks) ? saved.attacks : {}
    const savedElement = saved.element
    if (typeof savedElement === 'string' && Array.from(element.options).some(option => option.value === savedElement)) {
        element.value = savedElement
    }
    if (typeof saved.strength === 'number' && Number.isFinite(saved.strength)) strength.valueAsNumber = saved.strength
    if (typeof saved.loop === 'boolean') loop.checked = saved.loop
    strengthValue.value = formatEnchantStrength(strength.valueAsNumber)
    const readEnchant = (): WeaponElementalDamage | undefined => element.value
        ? { element: element.value as DamageElement, percent: strength.valueAsNumber }
        : undefined
    let selectedEnchant = readEnchant()
    const attacker = { pos: Vector3.Zero() }
    const targetPos = Vector3.Zero()
    let active = false
    let characterView: { alpha: number, beta: number } | undefined
    let skeleton: SkeletonTarget | undefined
    let loadingSkeleton: Promise<void> | undefined
    let weapon: CbWeapon | undefined
    let clips: AnimationGroup[] = []
    let swing: Swing | undefined
    let arrow: Arrow | undefined
    const impacts: CharacterEffect[] = []
    let hitTime: number | undefined
    let repeatAt = 0

    const showStatus = (message: string) => {
        status.textContent = message
        status.hidden = !message
    }
    const refreshControls = () => {
        element.disabled = !weapon
        strength.disabled = !weapon || !element.value
        animation.disabled = !clips.length
        attackMode.disabled = !clips.length
        replay.disabled = loop.disabled = !clips.length || !skeleton
    }
    const stopSwing = () => {
        swing?.item.stopWeaponTrailImmediately()
        swing?.clip.stop(true)
        swing = undefined
        arrow?.dispose()
        arrow = undefined
        repeatAt = 0
    }
    const resetAttack = () => {
        stopSwing()
        impacts.forEach(effect => effect.onEnd())
        impacts.length = 0
        hitTime = undefined
        if (skeleton) skeleton.node.rotation.z = 0
    }
    const idle = (model: CharacterModel) => {
        model.actualAnim?.stop(true)
        model.actualAnim = (weapon?.handsRequired === 2 ? model.combatIdleTwoHandedAnim : model.combatIdleAnim) ?? model.idleAnim
        model.actualAnim?.start(true)
    }
    const setTargetPosition = () => {
        const model = getCharacter()
        const world = model.node.computeWorldMatrix(true)
        attacker.pos.copyFrom(model.node.getAbsolutePosition())
        Vector3.TransformCoordinatesFromFloatsToRef(weapon?.range ?? 0, 0, 0, world, targetPos)
        if (skeleton) {
            skeleton.node.position.copyFrom(targetPos)
            skeleton.node.rotation.y = Math.atan2(targetPos.z - attacker.pos.z, attacker.pos.x - targetPos.x)
        }
    }
    const frameCamera = () => {
        setTargetPosition()
        const ranged = weapon?.category === WeaponCategories.BOW
        camera.setTarget(Vector3.Lerp(attacker.pos, targetPos, ranged ? 0.5 : 0.33).addInPlaceFromFloats(0, 1, 0))
        if (weapon) camera.alpha = Math.atan2(targetPos.z - attacker.pos.z, targetPos.x - attacker.pos.x) + Math.PI / 2
        camera.beta = 1.24
        const aspect = Math.max(0.35, scene.getEngine().getAspectRatio(camera))
        const halfWidth = Math.tan(camera.fov / 2) * aspect
        camera.radius = Math.max(4, ((weapon?.range ?? 0) + (ranged ? 2.2 : 2.65)) / (2 * halfWidth) + 1)
    }
    const refreshCharacter = () => {
        if (!active) return
        resetAttack()
        const model = getCharacter()
        const modelId = model.weaponEquipItem?.type.id
        weaponSelect.value = modelId?.toString() ?? ''
        const equipped = WeaponsCodebookData.find(entry => entry.modelId === modelId)
        weapon = equipped
        clips = equipped ? model.getWeaponAttackAnimations({
            modelId: equipped.modelId,
            slotInfo: EquipSlotModelsCb.getById(equipped.modelId),
            weaponCategory: equipped.category,
            isTwoHanded: () => equipped.handsRequired === 2,
        }).filter(clip => clip !== undefined) : []
        const savedAttack = equipped ? savedAttacks[equipped.modelId] : undefined
        const selected = savedAttack?.animation ?? animation.value
        animation.replaceChildren(...clips.map(clip => new Option(clip.name.replace(/([a-z])([A-Z])/g, '$1 $2'), clip.name)))
        if (clips.some(clip => clip.name === selected)) animation.value = selected
        const selectedMode = savedAttack?.mode ?? attackMode.value
        attackMode.replaceChildren(new Option('Běžný útok', 'normal'))
        if (equipped) {
            attackMode.append(equipped.category === WeaponCategories.BOW
                ? new Option('Precise Shot', 'preciseShot') : new Option('Power Strike', 'powerStrike'))
        }
        if (Array.from(attackMode.options).some(option => option.value === selectedMode)) attackMode.value = selectedMode
        weaponRange.hidden = !weapon
        weaponRange.value = weapon ? `Dosah ${weapon.range.toLocaleString('cs')}` : ''
        idle(model)
        frameCamera()
        skeleton?.node.setEnabled(!!weapon)
        refreshControls()
    }
    weaponSelect.addEventListener('change', () => {
        changeWeapon(weaponSelect.value === '' ? null : Number(weaponSelect.value))
        refreshCharacter()
    })
    const loadSkeleton = () => {
        if (skeleton || loadingSkeleton) return
        showStatus('Načítám kostlivce…')
        loadingSkeleton = createSkeletonPreviewTarget().then(model => {
            model.node.name = 'weaponEffectsTarget'
            skeleton = {
                ...model, id: -2, pos: model.node.position, insideView: true,
                getEffectAnchorNode: () => model.node, isEffectVisible: () => model.node.isEnabled(),
            }
            setTargetPosition()
            skeleton.node.setEnabled(active && !!weapon)
            showStatus('')
            refreshControls()
        }).catch(error => {
            console.error('Weapon Effects target failed to load:', error)
            showStatus('Kostlivce se nepodařilo načíst.')
        }).finally(() => { loadingSkeleton = undefined })
    }
    const showImpact = (time: number, attack: Swing, lightningOrigin?: Vector3) => {
        if (!skeleton) return
        hitTime = time
        AudioManager.playWeaponHit(WeaponSoundTypes.SWORD, skeleton.getBodySoundType(), undefined, attack.mode !== 'normal', attack.enchant?.element)
        const startEffect = (effect: CharacterEffect) => {
            effect.onStart(time)
            impacts.push(effect)
        }
        if (attack.enchant) startEffect(new ElementalWeaponImpactEffect(scene, skeleton, attacker.pos, attack.enchant,
            lightningOrigin, () => targetPos.y))
        if (attack.mode !== 'normal') startEffect(new HitSparkEffect(skeleton, attacker.pos, 'sparks', attack.mode === 'powerStrike'))
        if (attack.mode === 'preciseShot') startEffect(new PreciseShotSparkFountainEffect(skeleton))
    }
    const saveSettings = () => {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({
                element: element.value, strength: strength.valueAsNumber, loop: loop.checked, attacks: savedAttacks,
            }))
        } catch { /* The preview also works without storage. */ }
    }
    const saveAttack = () => {
        if (!weapon) return
        savedAttacks[weapon.modelId] = { animation: animation.value, mode: attackMode.value }
        saveSettings()
    }
    element.addEventListener('change', () => {
        selectedEnchant = readEnchant()
        refreshControls()
        saveSettings()
    })
    strength.addEventListener('input', () => {
        selectedEnchant = readEnchant()
        strengthValue.value = formatEnchantStrength(strength.valueAsNumber)
        saveSettings()
    })
    animation.addEventListener('change', saveAttack)
    attackMode.addEventListener('change', saveAttack)
    loop.addEventListener('change', saveSettings)
    const playAttack = () => {
        const model = getCharacter()
        const item = model.weaponEquipItem
        const clip = clips.find(candidate => candidate.name === animation.value)
        if (!weapon || !item || !clip || !skeleton) return
        stopSwing()
        model.actualAnim?.stop(true)
        model.actualAnim = undefined
        const enchant = selectedEnchant
        const mode = attackMode.value as AttackMode
        swing = { clip, item, enchant, mode, released: false, swingSoundPlayed: false }
        const clipMs = (clip.to - clip.from) * 1000 / clip.targetedAnimations[0].animation.framePerSecond
        clip.start(false, clipMs / weapon.speed * (mode === 'powerStrike' ? POWER_STRIKE_SPEED_MULTIPLIER : 1))
        if (weapon.category !== WeaponCategories.BOW) item.setWeaponTrailEnabled(true, mode === 'powerStrike', enchant)
    }
    replay.addEventListener('click', () => {
        Engine.audioEngine?.unlock()
        playAttack()
    })

    return {
        controls,
        isActive: () => active,
        refreshCharacter,
        setActive(next: boolean) {
            if (next === active) return
            active = next
            configureSpellGlowLayer(scene, active, false)
            controls.hidden = !active
            if (active) {
                characterView = { alpha: camera.alpha, beta: camera.beta }
                refreshCharacter()
                loadSkeleton()
                return
            }
            resetAttack()
            getCharacter().weaponEquipItem?.setWeaponElementalEffect()
            skeleton?.node.setEnabled(false)
            if (characterView) {
                camera.alpha = characterView.alpha
                camera.beta = characterView.beta
            }
            restoreCharacter()
        },
        onFrame(time: number, timeRate: number) {
            if (!active || !weapon || !skeleton) return
            for (let i = impacts.length - 1; i >= 0; i--) {
                const effect = impacts[i]
                if (effect.isFinished(time)) {
                    effect.onEnd()
                    impacts.splice(i, 1)
                } else {
                    effect.onUpdate(time)
                }
            }
            const recoil = hitTime === undefined ? 1 : Math.min(1, (time - hitTime) / 320)
            skeleton.node.rotation.z = -0.13 * Math.sin(Math.PI * recoil)
            if (!swing) {
                getCharacter().weaponEquipItem?.setWeaponElementalEffect(selectedEnchant)
                if (repeatAt && loop.checked && time >= repeatAt) playAttack()
                return
            }
            const { clip, item, enchant, mode } = swing
            const phase = weaponAttackPhase(clip)
            const ranged = weapon.category === WeaponCategories.BOW
            const elementalProgress = swing.released ? undefined
                : Math.min(1, phase / ATTACK_RELEASE_PHASE) * (ranged ? BOW_LIGHTNING_NOCK_PROGRESS : 1)
            item.setWeaponElementalEffect(enchant, elementalProgress)
            if (!ranged && !swing.swingSoundPlayed && phase >= MELEE_SWING_SOUND_PHASE) {
                swing.swingSoundPlayed = true
                AudioManager.playWeaponSwing(WeaponSoundTypes.SWORD, undefined, mode === 'powerStrike')
            }
            if (!swing.released && phase >= ATTACK_RELEASE_PHASE) {
                swing.released = true
                if (ranged) {
                    if (ArrowsManager.mesh?.getScene() !== scene) ArrowsManager.initialize()
                    arrow = new Arrow(attacker, skeleton, time + 90, undefined, mode === 'preciseShot', undefined, enchant)
                    arrow.assignHandNode(getCharacter().lhandNode)
                } else {
                    item.setWeaponTrailEnabled(false)
                    showImpact(time, swing, item.getLightningOrigin())
                }
            }
            if (arrow) {
                const wasFlying = arrow.startedFlying
                arrow.onFrame(time, timeRate)
                if (!wasFlying && arrow.startedFlying) AudioManager.playWeaponSwing(WeaponSoundTypes.SWORD, undefined, mode === 'preciseShot')
                if (arrow.disposed) {
                    showImpact(time, swing, arrow.getLightningOrigin())
                    arrow = undefined
                }
            }
            if (!clip.isPlaying && !arrow) {
                swing = undefined
                repeatAt = loop.checked ? time + 420 : 0
                idle(getCharacter())
            }
        },
    }
}
