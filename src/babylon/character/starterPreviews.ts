import {AbstractMesh, Color3, Color4, FreeCamera, HemisphericLight, ShadowGenerator, SpotLight, Vector3} from '@babylonjs/core'
import '@babylonjs/core/Engines/Extensions/engine.views'
import Character from './character'
import {CharacterModel} from './characterModel'
import type {CharacterAppearanceData} from '@/network/messageIfs'
import {EquipSetDocument} from '@game/db/documents/items'
import {ItemCodebook} from '@game/character/items/codebook/codebook'
import {EquipSetTO} from '@game/character/items/equipSet'
import {HUMAN_ANIMATION_SPEED} from './humanModelRig'
import {Renderer} from '@/babylon/scene/renderer'
import {EquipManager} from '@/babylon/item/equipManager'
import {AudioManager} from '@/babylon/audio/audioManager'
import {configureSpellGlowLayer} from '@/babylon/gfx/spellGlowLayer'
import {BurningFlamesCharge} from '@/babylon/gfx/burningFlamesCharge'
import {getClassOutfit} from '@game/character/starterEquipment'
import {getStarterHairAppearance} from '@game/character/characterAppearance'
import {BurningFlames} from '@game/game/spells/burningFlames'
import {spellTime} from '@game/game/spells/spellTiming'
import {CHARACTER_COLLISION_WIDTH} from '@game/game/mechanics/constants'

const classKeys = ['FIGHTER', 'MYSTIC'] as const
const equipmentByPreview = classKeys.map(getClassOutfit)

type PreviewViews = {
    canvases: HTMLCanvasElement[]
    activeClass?: () => typeof classKeys[number]
    previewRequests?: () => number
    onReady?: () => void
}

export type SavedAppearance = CharacterAppearanceData & {
    classKey: string
    equipSet?: EquipSetDocument
}

export async function showSavedPreview(signal: AbortSignal, appearance: SavedAppearance, canvas: HTMLCanvasElement, onReady: () => void) {
    // The local simulation initializes its codebook in a separate worker.
    if (!ItemCodebook.weapons.size) ItemCodebook.initialize()
    const attach = await buildPreviews(signal, appearance.gender ?? 'M', appearance)
    attach?.({canvases: [canvas], onReady})
}

export async function preloadStarterAssets() {
    await Promise.all(equipmentByPreview.flatMap(equipment =>
        equipment.map(({cb}) => EquipManager.requestModel(cb.modelId, cb.materialId - 1))))
}

export function prepareStarterPreviews(gender: 'M' | 'F' = 'M') {
    const controller = new AbortController()
    const ready = buildPreviews(controller.signal, gender).catch(error => {
        if (!controller.signal.aborted) console.error('Could not render starter previews', error)
    })
    return {controller, ready}
}

/** Share the character rig, lighting and framing between the roster and class chooser. */
async function buildPreviews(signal: AbortSignal, gender: 'M' | 'F', saved?: SavedAppearance) {
    if (!saved) await preloadStarterAssets()
    if (signal.aborted) return
    const classes = saved ? [saved.classKey] : classKeys
    const scene = Renderer.scene
    Renderer.menuPreviewSceneUsed = true
    const engine = Renderer.engine!
    const originalCamera = scene.activeCamera
    const originalClear = scene.clearColor
    const originalAutoClear = scene.autoClear
    const originalDepthClear = scene.autoClearDepthAndStencil
    const originalEnvironmentIntensity = scene.environmentIntensity
    scene.environmentIntensity = 0.08
    const originalSize = {width: engine.getRenderWidth(), height: engine.getRenderHeight()}
    const previewMask = 0x10000000
    const spellMask = 0x20000000
    const fighterTrailMask = 0x40000000
    const layers = new Map<AbstractMesh, number>()
    const shadowReceivers = new Map<AbstractMesh, boolean>()
    const characters: Character[] = []
    const cameras: FreeCamera[] = []
    const originalLights = scene.lights.map(light => ({light, enabled: light.isEnabled()}))
    originalLights.forEach(({light}) => light.setEnabled(false))
    const fill = new HemisphericLight('starterPreviewFill', Vector3.Up(), scene)
    fill.intensity = 0.12
    const lights = classes.map((_, index) => {
        const light = new SpotLight('starterPreviewKey' + index,
            new Vector3(index * 10 + 1.2, 3.5, -1.8), new Vector3(-1.2, -3, 1.8).normalize(),
            Math.PI * 0.8, 1, scene)
        light.diffuse = new Color3(1, 0.82, 0.58)
        light.specular = light.diffuse.clone()
        light.intensity = 3.2
        light.range = 6
        light.shadowMinZ = 0.05
        light.shadowMaxZ = 6
        return light
    })
    const shadows = lights.map(light => {
        const shadow = new ShadowGenerator(1024, light, false)
        shadow.bias = 0.005
        shadow.usePoissonSampling = true
        shadow.forceBackFacesOnly = true
        shadow.setDarkness(0)
        return shadow
    })
    const include = (mesh: AbstractMesh, castsShadows = true) => {
        if (!layers.has(mesh)) layers.set(mesh, mesh.layerMask)
        if (!shadowReceivers.has(mesh)) shadowReceivers.set(mesh, mesh.receiveShadows)
        mesh.layerMask = previewMask
        mesh.receiveShadows = true
        if (castsShadows) shadows.forEach(shadow => shadow.addShadowCaster(mesh, false))
    }
    let views: PreviewViews | undefined
    let warmup: number | undefined
    let lastPreviewRequest = 0
    let mysticSpell: BurningFlamesCharge | null = null
    let castStartedAt: number | null = null
    const mysticCastDuration = spellTime(BurningFlames.castDuration, 'STAFF')
    let stopMysticCastingSound: (() => void) | undefined
    let fighterAttackPhase: 'swing' | 'hit' | 'recovery' | null = null
    const render = () => {
        if (signal.aborted) return
        const active = saved?.classKey ?? views?.activeClass?.()
        const request = views?.previewRequests?.() ?? 0
        const playPreview = request !== lastPreviewRequest
        lastPreviewRequest = request
        lights.forEach((light, index) => { light.intensity = active === classes[index] ? 4.2 : 3.2 })
        for (const [index, character] of characters.entries()) {
            const model = character.model!
            const highlighted = active === classes[index]
            const combatIdle = character.getWeapon()?.handsRequired === 2 ? model.combatIdleTwoHandedAnim : model.combatIdleAnim
            if (classes[index] === 'MYSTIC') {
                if (!highlighted && mysticSpell) {
                    stopMysticCastingSound?.()
                    stopMysticCastingSound = undefined
                    mysticSpell.dispose()
                    mysticSpell = null
                    castStartedAt = null
                }
                if (highlighted && playPreview && (!mysticSpell || mysticSpell.isDisposed)) {
                    castStartedAt = performance.now()
                    stopMysticCastingSound?.()
                    stopMysticCastingSound = AudioManager.playSpellCastingSound(scene, mysticCastDuration)
                    model.updateSpellStance(0, 1, mysticCastDuration)
                    mysticSpell = new BurningFlamesCharge(scene, (feet, crystal) => {
                        feet.copyFrom(character.pos)
                        model.getSpellOriginToRef(feet, crystal)
                    }, 'HIGH', 1, mysticCastDuration, spellMask)
                }
                if (mysticSpell && !mysticSpell.isDisposed) {
                    if (castStartedAt !== null) {
                        const elapsed = performance.now() - castStartedAt
                        if (elapsed >= mysticCastDuration) {
                            model.releaseSpellStance(1, mysticCastDuration)
                            mysticSpell.finishCharge()
                            AudioManager.playBurningFlamesSound(scene)
                            castStartedAt = null
                        } else {
                            model.updateSpellStance(elapsed, 1, mysticCastDuration)
                        }
                        continue
                    }
                    if (model.actualAnim !== combatIdle && model.actualAnim !== model.idleAnim) {
                        if (!model.actualAnim?.isPlaying) model.finishSpellStance()
                        continue
                    }
                    if (model.animTransition) continue
                }
            }
            if (index === 0 && highlighted && playPreview && !fighterAttackPhase) {
                const attacks = [model.slashAnim, model.slashAnim2, model.leftSlashAnim, model.rightSlashAnim]
                    .filter(animation => animation != null)
                const attack = attacks[Math.floor(Math.random() * attacks.length)]
                if (attack) {
                    model.transitionToAnimation(attack, 0.15, false, 1)
                    model.actualAnim = attack
                    fighterAttackPhase = 'swing'
                    const weapon = model.weaponEquipItem
                    weapon?.setWeaponTrailEnabled(true)
                    if (weapon?.weaponTrail) weapon.weaponTrail.layerMask = fighterTrailMask
                }
            }
            const playingAttack = model.actualAnim !== model.idleAnim && model.actualAnim !== combatIdle
                && (model.actualAnim?.isPlaying || model.animTransition != null)
            if (index === 0 && fighterAttackPhase) {
                const attack = model.actualAnim
                if (!highlighted || !playingAttack || !attack) {
                    model.weaponEquipItem?.setWeaponTrailEnabled(false)
                    fighterAttackPhase = null
                } else {
                    const progress = (attack.getCurrentFrame() - attack.from) / (attack.to - attack.from)
                    if (fighterAttackPhase === 'swing' && progress >= 0.72) {
                        AudioManager.playPreviewWeaponSound('swing')
                        fighterAttackPhase = 'hit'
                    } else if (fighterAttackPhase === 'hit' && progress >= 0.87) {
                        AudioManager.playPreviewWeaponSound('hit')
                        fighterAttackPhase = 'recovery'
                    }
                }
            }
            if (index === 0 && highlighted && playingAttack) continue
            const animation = highlighted ? combatIdle : model.idleAnim
            if (animation && model.actualAnim !== animation) {
                model.transitionToAnimation(animation, 0.2, true,
                    highlighted ? HUMAN_ANIMATION_SPEED.combatIdle : HUMAN_ANIMATION_SPEED.idle)
                model.actualAnim = animation
            }
        }
        // Animate once per view; equipment matrices follow the animated bones.
        scene.onAfterAnimationsObservable.addOnce(() => {
            for (const character of characters) {
                character.model!.model!.computeWorldMatrix(true)
                character.model!.skeleton!.prepare()
                character.model!.onFrame(Math.min(engine.getDeltaTime(), 50) / 1000 / characters.length, !!saved)
            }
            EquipManager.onFrame()
        })
        scene.render()
        if (views?.onReady && [...layers.keys()].every(mesh => mesh.isReady(true))) {
            views.onReady()
            views.onReady = undefined
        }
    }
    const cleanup = () => {
        if (warmup !== undefined) cancelAnimationFrame(warmup)
        engine.stopRenderLoop(render)
        stopMysticCastingSound?.()
        mysticSpell?.dispose()
        Renderer.updateSpellGlow()
        views?.canvases.forEach(canvas => engine.unRegisterView(canvas))
        for (const character of characters) character.model?.removeFromScene()
        EquipManager.onFrame()
        layers.forEach((mask, mesh) => { if (!mesh.isDisposed()) mesh.layerMask = mask })
        shadowReceivers.forEach((receive, mesh) => { if (!mesh.isDisposed()) mesh.receiveShadows = receive })
        cameras.forEach(camera => camera.dispose())
        shadows.forEach(shadow => shadow.dispose())
        lights.forEach(light => light.dispose())
        fill.dispose()
        originalLights.forEach(({light, enabled}) => light.setEnabled(enabled))
        scene.activeCamera = originalCamera
        scene.clearColor = originalClear
        scene.autoClear = originalAutoClear
        scene.autoClearDepthAndStencil = originalDepthClear
        scene.environmentIntensity = originalEnvironmentIntensity
        engine.setSize(originalSize.width, originalSize.height)
    }
    signal.addEventListener('abort', cleanup, {once: true})
    try {
        for (const [index, classKey] of classes.entries()) {
            if (signal.aborted) return
            const equipSet = saved
                ? new EquipSetTO(EquipSetDocument.toEquipSet(saved.equipSet ?? {}))
                : starterOutfit(index)
            const position = new Vector3(index * 10, 0, 0)
            const hair = saved ?? getStarterHairAppearance(classKey)
            const character = new Character({
                id: -9001-index, name: '', gender, x: position.x, z: 0, bsz: CHARACTER_COLLISION_WIDTH, cls: classKey, equipSet,
                headTypeId: saved?.headTypeId, hairTypeId: hair.hairTypeId, hairColorId: hair.hairColorId,
                clothing: saved?.clothing,
            }, false, position)
            characters.push(character)
            const model = new CharacterModel(character)
            character.model = model
            await model.addToView()
            if (signal.aborted) return
            if (saved) {
                await Promise.all(Array.from(model.equipSet.values(), item => EquipManager.requestModel(item.type)))
                if (signal.aborted) return
            }
            model.model!.getChildMeshes().forEach(mesh => include(mesh))
            model.equipSet.forEach((item, slot) => {
                if (item.type.mesh) include(item.type.mesh, slot !== 'HAIR' || item.type.castsShadows)
            })
            // Leave room beside the face for long weapons and their enchantments.
            model.model!.rotation.y = saved ? Math.PI * .56 : Math.atan2(5, 3)
            const camera = new FreeCamera('starterPreviewCamera'+index, position.add(new Vector3(0.68, 6.6, -10)), scene)
            camera.setTarget(position.add(new Vector3(0, 0.93, 0)))
            camera.fov = 0.35
            // Idle weapon auras use Babylon's default mesh layer on the single roster view.
            camera.layerMask = previewMask | (saved ? camera.layerMask : classKey === 'MYSTIC' ? spellMask : fighterTrailMask)
            cameras.push(camera)
        }
        if (signal.aborted) return
        scene.clearColor = new Color4(0, 0, 0, 0)
        scene.autoClear = true
        scene.autoClearDepthAndStencil = true
        configureSpellGlowLayer(scene, true, saved ? cameras[0] : cameras[classKeys.indexOf('MYSTIC')])
        // Compile the actual preview materials and shadows on the hidden game canvas.
        // Attaching the views immediately skips this pass when the chooser is already open.
        if (!saved) warmup = requestAnimationFrame(() => {
            warmup = undefined
            try {
                engine.setSize(280, 340)
                for (const camera of cameras) {
                    scene.activeCamera = camera
                    render()
                }
            } finally {
                scene.activeCamera = originalCamera
            }
        })
        return (targets: PreviewViews) => {
            if (warmup !== undefined) cancelAnimationFrame(warmup)
            if (signal.aborted) return
            views = targets
            lastPreviewRequest = views.previewRequests?.() ?? 0
            views.canvases.forEach((canvas, index) => engine.registerView(canvas, cameras[index], true))
            engine.runRenderLoop(render)
        }
    } catch (error) {
        signal.removeEventListener('abort', cleanup)
        cleanup()
        throw error
    }
}

function starterOutfit(index: number) {
    const equipSet: Record<string, unknown> = {}
    for (const {slot, cbType, cb} of equipmentByPreview[index]) {
        equipSet[slot] = {id: -1, cb: cb.id, tp: cbType, mId: cb.modelId, matId: cb.materialId,
            img: cb.url, atts: new Map(), slot: cbType === 'W' ? 'R_HAND' : cb.slot}
    }
    return equipSet
}
