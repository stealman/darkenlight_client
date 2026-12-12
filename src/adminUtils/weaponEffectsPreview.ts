import { Vector3, type AnimationGroup, type ArcRotateCamera, type Scene } from '@babylonjs/core'
import { WeaponsCodebookData, WeaponCategories, type CbWeapon } from '@game/character/items/codebook/weaponsCodebook'
import type { DamageElement, WeaponElementalDamage } from '@game/game/mechanics/constants'
import type { CharacterModel } from '@/babylon/character/characterModel'
import type { EquipItem } from '@/babylon/item/equipManager'
import type { EffectTarget } from '@/babylon/gfx/characterEffect'
import { ElementalWeaponImpactEffect } from '@/babylon/gfx/elementalWeaponEffect'
import { Arrow, ArrowsManager } from '@/babylon/world/arrowsManager'
import { EquipSlotModelsCb } from '@/data/items/item'
import { slotOptions } from './previewEquipmentOptions'
import { createSkeletonPreviewTarget } from './previewSkeleton'

const enchantElements: Record<DamageElement, string> = {
    fire: 'Oheň', ice: 'Led', lightning: 'Blesk', poison: 'Jed',
}

type SkeletonTarget = Awaited<ReturnType<typeof createSkeletonPreviewTarget>> & EffectTarget

export function createWeaponEffectsPreview(scene: Scene, camera: ArcRotateCamera, getCharacter: () => CharacterModel, restoreCharacter: () => void) {
    const controls = document.createElement('section')
    controls.className = 'admin-utils__controls'
    controls.hidden = true
    controls.innerHTML = `
        <h2>Weapon Effects</h2>
        <output id="weaponEffectsWeapon" aria-label="Vybraná zbraň a dosah"></output>
        <label class="admin-utils__field">
            <span>Efekt zbraně</span>
            <select id="weaponEffectsElement" disabled>
                <option value="">Bez enchantu</option>
                ${Object.entries(enchantElements).map(([element, name]) => `<option value="${element}">${name}</option>`).join('')}
            </select>
        </label>
        <label class="admin-utils__field">
            <span>Síla enchantu · <output id="weaponEffectsStrengthValue" for="weaponEffectsStrength">+15 %</output></span>
            <input id="weaponEffectsStrength" type="range" min="5" max="20" step="0.5" value="15" disabled>
        </label>
        <label class="admin-utils__field">
            <span>Animace útoku</span>
            <select id="weaponEffectsAnimation" disabled></select>
        </label>
        <label class="admin-utils__checkbox"><input id="weaponEffectsLoop" type="checkbox"> Opakovat útok</label>
        <button id="weaponEffectsAttack" type="button" disabled>Přehrát útok</button>
        <p id="weaponEffectsStatus" role="status" hidden></p>
    `
    const weaponLabel = controls.querySelector<HTMLOutputElement>('#weaponEffectsWeapon')!
    const element = controls.querySelector<HTMLSelectElement>('#weaponEffectsElement')!
    const strength = controls.querySelector<HTMLInputElement>('#weaponEffectsStrength')!
    const strengthValue = controls.querySelector<HTMLOutputElement>('#weaponEffectsStrengthValue')!
    const animation = controls.querySelector<HTMLSelectElement>('#weaponEffectsAnimation')!
    const loop = controls.querySelector<HTMLInputElement>('#weaponEffectsLoop')!
    const replay = controls.querySelector<HTMLButtonElement>('#weaponEffectsAttack')!
    const status = controls.querySelector<HTMLElement>('#weaponEffectsStatus')!
    const attacker = { pos: Vector3.Zero() }
    const targetPos = Vector3.Zero()
    let active = false
    let characterView: { alpha: number, beta: number } | undefined
    let skeleton: SkeletonTarget | undefined
    let loadingSkeleton: Promise<void> | undefined
    let weapon: CbWeapon | undefined
    let clips: AnimationGroup[] = []
    let swing: { clip: AnimationGroup, item: EquipItem, enchant?: WeaponElementalDamage, released: boolean } | undefined
    let arrow: Arrow | undefined
    let impact: ElementalWeaponImpactEffect | undefined
    let hitTime: number | undefined

    const showStatus = (message: string) => {
        status.textContent = message
        status.hidden = !message
    }
    const refreshControls = () => {
        element.disabled = !weapon
        strength.disabled = !weapon || !element.value
        animation.disabled = !clips.length
        replay.disabled = loop.disabled = !clips.length || !skeleton
    }
    const stopSwing = () => {
        swing?.item.stopWeaponTrailImmediately()
        swing?.clip.stop(true)
        swing = undefined
        arrow?.dispose()
        arrow = undefined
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
        camera.setTarget(Vector3.Center(attacker.pos, targetPos).addInPlaceFromFloats(0, 1, 0))
        if (weapon) camera.alpha = Math.atan2(targetPos.z - attacker.pos.z, targetPos.x - attacker.pos.x) + Math.PI / 2
        camera.beta = 1.24
        const aspect = Math.max(0.35, scene.getEngine().getAspectRatio(camera))
        const halfWidth = Math.tan(camera.fov / 2) * aspect
        camera.radius = Math.max(4, ((weapon?.range ?? 0) + 2.2) / (2 * halfWidth) + 1)
    }
    const refreshCharacter = () => {
        if (!active) return
        stopSwing()
        const model = getCharacter()
        const modelId = model.weaponEquipItem?.type.id
        const equipped = WeaponsCodebookData.find(entry => entry.modelId === modelId)
        weapon = equipped
        clips = equipped ? model.getWeaponAttackAnimations({
            modelId: equipped.modelId,
            slotInfo: EquipSlotModelsCb.getById(equipped.modelId),
            weaponCategory: equipped.category,
            isTwoHanded: () => equipped.handsRequired === 2,
        }).filter(clip => clip !== undefined) : []
        const selected = animation.value
        animation.replaceChildren(...clips.map(clip => new Option(clip.name.replace(/([a-z])([A-Z])/g, '$1 $2'), clip.name)))
        if (clips.some(clip => clip.name === selected)) animation.value = selected
        const label = slotOptions.weapon.find(option => option.value === modelId)?.label
        weaponLabel.value = weapon ? `${label} · Dosah ${weapon.range.toLocaleString('cs')}` : 'Vyber zbraň v tabu Postava.'
        idle(model)
        frameCamera()
        skeleton?.node.setEnabled(!!weapon)
        refreshControls()
    }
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
    const showImpact = (time: number, enchant?: WeaponElementalDamage) => {
        if (!skeleton) return
        hitTime = time
        if (!enchant) return
        impact?.onEnd()
        impact = new ElementalWeaponImpactEffect(scene, skeleton, attacker.pos, enchant)
        impact.onStart(time)
    }
    element.addEventListener('change', refreshControls)
    strength.addEventListener('input', () => { strengthValue.value = `+${strength.value} %` })
    const playAttack = () => {
        const model = getCharacter()
        const item = model.weaponEquipItem
        const clip = clips.find(candidate => candidate.name === animation.value)
        if (!weapon || !item || !clip || !skeleton) return
        stopSwing()
        model.actualAnim?.stop(true)
        model.actualAnim = undefined
        const enchant = element.value ? { element: element.value as DamageElement, percent: strength.valueAsNumber } : undefined
        swing = { clip, item, enchant, released: false }
        const clipMs = (clip.to - clip.from) * 1000 / clip.targetedAnimations[0].animation.framePerSecond
        clip.start(false, clipMs / weapon.speed)
        if (weapon.category !== WeaponCategories.BOW) item.setWeaponTrailEnabled(true, false, enchant)
    }
    replay.addEventListener('click', playAttack)

    return {
        controls,
        isActive: () => active,
        refreshCharacter,
        setActive(next: boolean) {
            if (next === active) return
            active = next
            controls.hidden = !active
            if (active) {
                characterView = { alpha: camera.alpha, beta: camera.beta }
                refreshCharacter()
                loadSkeleton()
                return
            }
            stopSwing()
            impact?.onEnd()
            impact = undefined
            hitTime = undefined
            skeleton?.node.setEnabled(false)
            if (characterView) {
                camera.alpha = characterView.alpha
                camera.beta = characterView.beta
            }
            restoreCharacter()
        },
        onFrame(time: number, timeRate: number) {
            if (!active || !weapon || !skeleton) return
            if (impact?.isFinished(time)) {
                impact.onEnd()
                impact = undefined
            }
            const recoil = hitTime === undefined ? 1 : Math.min(1, (time - hitTime) / 320)
            skeleton.node.rotation.z = -0.13 * Math.sin(Math.PI * recoil)
            if (!swing) return
            const { clip, item, enchant } = swing
            const phase = clip.isPlaying ? (clip.getCurrentFrame() - clip.from) / (clip.to - clip.from) : 1
            if (!swing.released && phase >= 0.62) {
                swing.released = true
                if (weapon.category === WeaponCategories.BOW) {
                    if (ArrowsManager.mesh?.getScene() !== scene) ArrowsManager.initialize()
                    arrow = new Arrow(attacker, skeleton, time + 90, undefined, false, undefined, enchant)
                    arrow.assignHandNode(getCharacter().lhandNode)
                } else {
                    item.setWeaponTrailEnabled(false)
                    showImpact(time, enchant)
                }
            }
            if (arrow) {
                arrow.onFrame(time, timeRate)
                if (arrow.disposed) {
                    arrow = undefined
                    showImpact(time, enchant)
                }
            }
            if (!clip.isPlaying && !arrow) {
                swing = undefined
                if (loop.checked) playAttack()
                else idle(getCharacter())
            }
        },
    }
}
