import { Engine, Vector3, type AnimationGroup, type ArcRotateCamera, type Scene } from '@babylonjs/core'
import { WeaponsCodebookData, WeaponCategories, type CbWeapon } from '@game/character/items/codebook/weaponsCodebook'
import { characterAutoAttackCooldown, type DamageElement } from '@game/game/mechanics/constants'
import type { CharacterModel } from '@/babylon/character/characterModel'
import { Renderer } from '@/babylon/scene/renderer'
import { AudioManager } from '@/babylon/audio/audioManager'
import { WeaponSoundTypes } from '@/babylon/audio/combatSoundTypes'
import type { EquipItem } from '@/babylon/item/equipManager'
import type { CharacterEffect, EffectTarget } from '@/babylon/gfx/characterEffect'
import { WeaponAuraImpact, showsAuraImpact } from '@/babylon/gfx/weaponAuraImpact'
import { ElementalWeaponImpactEffect } from '@/babylon/gfx/elementalWeaponEffect'
import { ELEMENT_REFERENCE, weaponEffectReference, type WeaponAuraKind, type WeaponEffect } from '@/data/items/weaponEffect'
import { enchantmentStrength } from '@/babylon/gfx/enchantmentEffectStrength'
import { HitSparkEffect, PreciseShotSparkFountainEffect } from '@/babylon/gfx/hitSparkEffect'
import { configureSpellGlowLayer } from '@/babylon/gfx/spellGlowLayer'
import { BOW_LIGHTNING_NOCK_PROGRESS, weaponAttackPhase } from '@/babylon/gfx/weaponLightningEffect'
import { Arrow, ArrowsManager } from '@/babylon/world/arrowsManager'
import { EquipSlotModelsCb } from '@/data/items/item'
import { slotOptions } from './previewEquipmentOptions'
import { createSkeletonPreviewTarget } from './previewSkeleton'
import { startPreviewAttack } from './previewAttack'

export const enchantElements: Record<DamageElement, string> = {
    fire: 'Oheň', water: 'Voda', air: 'Vzduch', nature: 'Příroda',
}
const auraNames: Record<WeaponAuraKind, string> = {
    piercing: 'Průraz zbroje', precision: 'Přesnost', defense: 'Obrana', perfectHitDamage: 'Síla perfektního zásahu',
    flanking: 'Útok z boku i zezadu', highGround: 'Bonus z výšky', lifeDrain: 'Vysátí života',
    poisonOnHit: 'Otrava zásahem', bleeding: 'Krvácení', clumsiness: 'Neobratnost',
    healingPower: 'Síla léčení', manaDrain: 'Vysátí many', magicPenetration: 'Průraz magické obrany',
    interferenceReduction: 'Snížení interference',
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
type Swing = {
    clip: AnimationGroup, item: EquipItem, enchant?: WeaponEffect, mode: AttackMode,
    released: boolean, swingSoundPlayed: boolean, advance?: ReturnType<typeof startPreviewAttack>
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
        <output id="weaponEffectsWeapon" for="weaponEffectsWeaponSelect" aria-label="Dosah zbraně a interval AA" hidden></output>
        <label class="admin-utils__field">
            <span>Pohled</span>
            <select id="weaponEffectsCamera">
                <option value="attack">Celý útok</option>
                <option value="detail">Detail postavy</option>
                <option value="game">Herní kamera</option>
            </select>
        </label>
        <label class="admin-utils__field">
            <span>Efekt zbraně</span>
            <select id="weaponEffectsElement" disabled>
                <option value="">Bez enchantu</option>
                ${Object.entries({...enchantElements, ...auraNames}).map(([element, name]) => `<option value="${element}">${name}</option>`).join('')}
            </select>
        </label>
        <label class="admin-utils__field">
            <span>Síla enchantu · <output id="weaponEffectsStrengthValue" for="weaponEffectsStrength"></output></span>
            <input id="weaponEffectsStrength" type="range" min="0.1" max="60" step="0.1" value="${defaultStrength}" disabled>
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
    const view = controls.querySelector<HTMLSelectElement>('#weaponEffectsCamera')!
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
    if (typeof saved.loop === 'boolean') loop.checked = saved.loop
    const reference = () => weaponEffectReference[element.value as WeaponAuraKind] ?? ELEMENT_REFERENCE
    const readEnchant = (): WeaponEffect | undefined => {
        const value = strength.valueAsNumber
        const ratio = value / reference()
        const points = element.value === 'precision' || element.value === 'defense'
        strengthValue.value = element.value
            ? `+${value.toLocaleString('cs')}${points ? '' : ' %'} · efekt ${Math.round(enchantmentStrength(ratio) * 100)} %` : '—'
        if (!element.value) return
        return element.value in auraNames
            ? {kind: element.value as WeaponAuraKind, ratio}
            : {element: element.value as DamageElement, percent: value}
    }
    const setRange = (ratio: number) => {
        const max = reference()
        const stacks = !element.value || element.value in enchantElements ||
            ['precision', 'defense', 'perfectHitDamage', 'flanking'].includes(element.value)
        strength.max = String(stacks ? max * 3 : max)
        strength.step = max >= 20 ? '0.5' : '0.1'
        strength.min = strength.step
        strength.valueAsNumber = max * ratio
    }
    setRange(typeof saved.strength === 'number' && Number.isFinite(saved.strength)
        ? saved.strength / reference() : defaultStrength / ELEMENT_REFERENCE)
    let selectedEnchant = readEnchant()
    const attacker = { pos: Vector3.Zero() }
    const targetPos = Vector3.Zero()
    let active = false
    let characterView: { alpha: number, beta: number, upperRadiusLimit: number | null } | undefined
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
        getCharacter().resetAnimationBlend()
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
        if (view.value === 'game') {
            const {cameraPosition, cameraViewY} = Renderer.getCameraSetup()
            const target = attacker.pos.clone().addInPlaceFromFloats(0, cameraViewY, 0)
            const position = cameraPosition.addInPlace(attacker.pos)
            camera.upperRadiusLimit = Vector3.Distance(position, target)
            camera.setTarget(target)
            camera.setPosition(position)
            return
        }
        if (characterView) camera.upperRadiusLimit = characterView.upperRadiusLimit
        const detail = view.value === 'detail'
        const ranged = weapon?.category === WeaponCategories.BOW
        const staff = weapon?.category === WeaponCategories.STAFF
        const focus = detail ? Math.min(.25, .42 / (weapon?.range || 1)) : ranged ? .5 : .33
        const height = detail ? (staff ? 1.68 : 1.28) : 1
        camera.setTarget(Vector3.Lerp(attacker.pos, targetPos, focus).addInPlaceFromFloats(0, height, 0))
        if (weapon) camera.alpha = Math.atan2(targetPos.z - attacker.pos.z, targetPos.x - attacker.pos.x) + (detail && !ranged ? -1.32 : Math.PI / 2)
        camera.beta = detail ? 1.38 : 1.24
        const aspect = Math.max(0.35, scene.getEngine().getAspectRatio(camera))
        const halfWidth = Math.tan(camera.fov / 2) * aspect
        camera.radius = detail ? Math.max(staff ? 3 : 2.65, 1.13 / halfWidth) : Math.max(4, ((weapon?.range ?? 0) + (ranged ? 2.2 : 2.65)) / (2 * halfWidth) + 1)
    }
    view.addEventListener('change', frameCamera)
    const refreshCharacter = () => {
        if (!active) return
        resetAttack()
        const model = getCharacter()
        const modelId = model.weaponEquipItem?.type.id
        weaponSelect.value = modelId?.toString() ?? ''
        const equipped = WeaponsCodebookData.find(entry => entry.modelId === modelId)
        weapon = equipped
        clips = equipped ? model.getWeaponAttackAnimations({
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
        weaponRange.value = weapon ? `Dosah ${weapon.range.toLocaleString('cs')} · AA ${characterAutoAttackCooldown(weapon.speed)} ms` : ''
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
        // Simulate the trigger on every preview strike, including a defensive parry.
        attack.item.onWeaponParry()
        const startEffect = (effect: CharacterEffect) => {
            effect.onStart(time)
            impacts.push(effect)
        }
        if (attack.enchant?.element) startEffect(new ElementalWeaponImpactEffect(scene, skeleton, attacker.pos, attack.enchant,
            lightningOrigin, () => targetPos.y))
        if (attack.enchant && 'kind' in attack.enchant && showsAuraImpact(attack.enchant.kind)) {
            startEffect(new WeaponAuraImpact(scene, skeleton, attacker.pos, attack.enchant, attack.item))
        }
        startEffect(new HitSparkEffect(skeleton, attacker.pos, 'sparks', attack.mode === 'powerStrike'))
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
        const previous = selectedEnchant
        setRange(previous ? ('kind' in previous ? previous.ratio : previous.percent / ELEMENT_REFERENCE) : defaultStrength / ELEMENT_REFERENCE)
        if (swing || impacts.length) {
            resetAttack()
            idle(getCharacter())
            if (loop.checked) repeatAt = Date.now() + 200
        }
        selectedEnchant = readEnchant()
        refreshControls()
        saveSettings()
    })
    strength.addEventListener('input', () => {
        selectedEnchant = readEnchant()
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
        const enchant = selectedEnchant
        const mode = attackMode.value as AttackMode
        swing = { clip, item, enchant, mode, released: false, swingSoundPlayed: false }
        if (weapon.category !== WeaponCategories.BOW) idle(model)
        else {
            model.actualAnim?.stop(true)
            model.actualAnim = undefined
        }
        if (mode !== 'preciseShot') swing.advance = startPreviewAttack(model, clip, weapon)
        else {
            const clipMs = (clip.to - clip.from) * 1000 / clip.targetedAnimations[0].animation.framePerSecond
            clip.start(false, clipMs / weapon.speed)
        }
        if (weapon.category !== WeaponCategories.BOW) item.setWeaponTrailEnabled(true, mode === 'powerStrike')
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
            configureSpellGlowLayer(scene, active)
            controls.hidden = !active
            if (active) {
                characterView = { alpha: camera.alpha, beta: camera.beta, upperRadiusLimit: camera.upperRadiusLimit }
                refreshCharacter()
                loadSkeleton()
                return
            }
            resetAttack()
            getCharacter().weaponEquipItem?.setWeaponEffect()
            skeleton?.node.setEnabled(false)
            if (characterView) {
                camera.alpha = characterView.alpha
                camera.beta = characterView.beta
                camera.upperRadiusLimit = characterView.upperRadiusLimit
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
                getCharacter().weaponEquipItem?.setWeaponEffect(selectedEnchant)
                if (repeatAt && loop.checked && time >= repeatAt) playAttack()
                return
            }
            const { clip, item, mode } = swing
            const ranged = weapon.category === WeaponCategories.BOW
            const repeat = loop.checked && animation.value === clip.name && attackMode.value === mode
            if (swing.advance?.(timeRate, repeat)) {
                swing.enchant = selectedEnchant
                swing.released = false
                swing.swingSoundPlayed = false
                if (!ranged) item.setWeaponTrailEnabled(true, mode === 'powerStrike')
            }
            const enchant = swing.enchant
            const phase = weaponAttackPhase(clip)
            const effectProgress = swing.released ? undefined
                : Math.min(1, phase / ATTACK_RELEASE_PHASE) * (ranged ? BOW_LIGHTNING_NOCK_PROGRESS : 1)
            item.setWeaponEffect(enchant, effectProgress)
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
            if (!clip.isPlaying && !arrow && !(swing.advance && repeat)) {
                swing = undefined
                repeatAt = loop.checked ? time + 420 : 0
                idle(getCharacter())
            }
        },
    }
}
