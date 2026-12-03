import {AbstractMesh, Color3, Color4, FreeCamera, HemisphericLight, Matrix, ShadowGenerator, SpotLight, TransformNode, Vector3} from '@babylonjs/core'
import '@babylonjs/core/Engines/Extensions/engine.views'
import Character from './character'
import {HUMAN_ANIMATION_SPEED} from './humanModelRig'
import {Renderer} from '@/babylon/scene/renderer'
import {EquipManager} from '@/babylon/item/equipManager'
import {AudioManager} from '@/babylon/audio/audioManager'
import {MagicArrowEffect, setSpellGlowEnabled} from '@/babylon/gfx/magicArrowEffect'
import {Builder} from '@/babylon/builder'
import {FoliageManager} from '@/babylon/world/foliageManager'
import {createGrassRenderer} from '@/babylon/world/grassRenderer'
import {Settings} from '@/settings/settings'
import {updateWorldInstanceBuffers} from '@/babylon/world/worldInstanceBuffers'
import {ArmorsCodebookData} from '@game/character/items/codebook/armorsCodebook'
import {WeaponsCodebookData} from '@game/character/items/codebook/weaponsCodebook'
import {getStarterHairAppearance} from '@game/character/characterAppearance'
import {MagicArrow} from '@game/game/spells/magicArrow'
import {CHARACTER_COLLISION_WIDTH} from '@game/game/mechanics/constants'

const previewOutfits = {
    FIGHTER: {weapon: 100, armor: [8, 11]},
    MYSTIC: {weapon: 630, armor: [1016, 1001, 1011]},
} as const

/** Live Babylon views share the already loaded runtime models and equipment. */
export async function startStarterPreviews(canvases: HTMLCanvasElement[], signal: AbortSignal, activeClass: () => string | null,
                                          mysticCastRequests: () => number, gender: 'M' | 'F' = 'M'): Promise<void> {
    if (signal.aborted) return
    const {createSnowBlockMaterial, terrainBlockAtlasUv} = await import('@/adminUtils/terrainAtlasPreview')
    if (signal.aborted) return
    const classKeys = ['FIGHTER', 'MYSTIC'] as const
    const equipmentByPreview = classKeys.map(classKey => {
        const {weapon, armor} = previewOutfits[classKey]
        return [
            {slot: 'weapon', cbType: 'W' as const, cb: WeaponsCodebookData.find(item => item.id === weapon)!},
            ...armor.map(id => {
                const cb = ArmorsCodebookData.find(item => item.id === id)!
                return {slot: cb.slot, cbType: 'A' as const, cb}
            }),
        ]
    })
    await Promise.all(equipmentByPreview.flatMap(equipment => equipment.map(({cb}) => EquipManager.requestModel(cb.modelId))))
    if (signal.aborted) return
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
    const platformRoot = new TransformNode('starterPreviewPlatforms', scene)
    const platforms = Builder.createBlockWithFaces(scene, platformRoot)
    const platformMaterial = createSnowBlockMaterial(scene, 'starterPreviewSnow')
    platforms.material = platformMaterial
    platforms.layerMask = previewMask
    platforms.isPickable = false
    updateWorldInstanceBuffers(platforms, [Matrix.Identity(), Matrix.Translation(10, 0, 0)],
        [terrainBlockAtlasUv(0, 0, 0), terrainBlockAtlasUv(10, 0, 0)])
    const grass = createGrassRenderer(scene, platformRoot, 0)
    const tufts = classKeys.flatMap((_, block) => [-0.33, 0.33].map((side, clump) => {
        const seed = block * 2 + clump
        return {matrix: FoliageManager.tuftMatrix(seed, 0, block * 10 + side, 0,
            (FoliageManager.roll(seed, 0, 7) - 0.5) * 0.44, 0, 0.55), tone: 1 as const, snowed: true}
    }))
    grass.setTufts(tufts)
    grass.render(5, 0, Settings.isDetalLevelLow() ? 'low' : 'high', 1)
    for (const mesh of grass.meshes) mesh.layerMask = previewMask
    const originalLights = scene.lights.map(light => ({light, enabled: light.isEnabled()}))
    originalLights.forEach(({light}) => light.setEnabled(false))
    const fill = new HemisphericLight('starterPreviewFill', Vector3.Up(), scene)
    fill.intensity = 0.12
    const lights = classKeys.map((_, index) => {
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
    platforms.receiveShadows = true
    shadows.forEach(shadow => {
        shadow.addShadowCaster(platforms, false)
        for (const mesh of grass.meshes) if (mesh.isEnabled()) shadow.addShadowCaster(mesh, false)
    })
    let previousActive: string | null = null
    let lastMysticCastRequest = mysticCastRequests()
    let mysticSpell: MagicArrowEffect | null = null
    let castStartedAt: number | null = null
    let stopMysticCastingSound: (() => void) | undefined
    let fighterAttackPhase: 'swing' | 'hit' | 'recovery' | null = null
    const render = () => {
        if (signal.aborted) return
        const active = activeClass()
        const enteredFighter = active === 'FIGHTER' && previousActive !== active
        const castRequest = mysticCastRequests()
        previousActive = active
        lights.forEach((light, index) => { light.intensity = active === classKeys[index] ? 4.2 : 3.2 })
        for (const [index, character] of characters.entries()) {
            const model = character.model!
            const highlighted = active === classKeys[index]
            const combatIdle = character.getWeapon()?.handsRequired === 2 ? model.combatIdleTwoHandedAnim : model.combatIdleAnim
            if (classKeys[index] === 'MYSTIC') {
                if (castRequest !== lastMysticCastRequest && (!mysticSpell || mysticSpell.isDisposed)) {
                    lastMysticCastRequest = castRequest
                    castStartedAt = performance.now()
                    stopMysticCastingSound?.()
                    stopMysticCastingSound = AudioManager.playSpellCastingSound(scene, MagicArrow.castDuration)
                    model.updateSpellStance()
                    mysticSpell = new MagicArrowEffect(scene, (feet, crystal) => {
                        feet.copyFrom(character.pos)
                        model.getSpellOriginToRef(feet, crystal)
                    }, 'HIGH', 1, spellMask)
                }
                if (mysticSpell && !mysticSpell.isDisposed) {
                    if (castStartedAt !== null) {
                        const elapsed = performance.now() - castStartedAt
                        if (elapsed >= MagicArrow.castDuration) {
                            model.releaseSpellStance()
                            mysticSpell.finishCharge()
                            castStartedAt = null
                        } else {
                            model.updateSpellStance(elapsed)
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
            if (index === 0 && enteredFighter) {
                const attacks = [model.slashAnim, model.slashAnim2, model.rightSlashAnim, model.jabAnim, model.highJabAnim]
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
                        AudioManager.playPreviewSwordSound('swing')
                        fighterAttackPhase = 'hit'
                    } else if (fighterAttackPhase === 'hit' && progress >= 0.87) {
                        AudioManager.playPreviewSwordSound('hit')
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
                character.model!.onFrame(Math.min(engine.getDeltaTime(), 50) / 1000 / canvases.length)
            }
            EquipManager.onFrame()
        })
        scene.render()
    }
    const cleanup = () => {
        engine.stopRenderLoop(render)
        stopMysticCastingSound?.()
        mysticSpell?.dispose()
        Renderer.updateSpellGlow()
        for (const canvas of canvases) engine.unRegisterView(canvas)
        for (const character of characters) character.model?.removeFromScene()
        EquipManager.onFrame()
        layers.forEach((mask, mesh) => { if (!mesh.isDisposed()) mesh.layerMask = mask })
        shadowReceivers.forEach((receive, mesh) => { if (!mesh.isDisposed()) mesh.receiveShadows = receive })
        cameras.forEach(camera => camera.dispose())
        platformRoot.dispose()
        grass.dispose()
        platformMaterial.dispose(false, true)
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
        for (const [index, classKey] of classKeys.entries()) {
            if (signal.aborted) return
            const equipSet: Record<string, unknown> = {}
            for (const {slot, cbType, cb} of equipmentByPreview[index]) {
                equipSet[slot] = {id: -1, cb: cb.id, tp: cbType, mId: cb.modelId, matId: cb.materialId,
                    img: cb.url, atts: new Map(), slot: cbType === 'W' ? 'R_HAND' : cb.slot}
            }
            const position = new Vector3(index * 10, 0, 0)
            const character = new Character({id: -9001-index, name: '', gender, x: position.x, z: 0, bsz: CHARACTER_COLLISION_WIDTH, cls: classKey, equipSet,
                ...getStarterHairAppearance(classKey)}, false, position)
            characters.push(character)
            await character.createModel(true)
            if (signal.aborted) { character.model?.removeFromScene(); return }
            const model = character.model!
            await model.addToView()
            model.model!.getChildMeshes().forEach(mesh => include(mesh))
            model.equipSet.forEach((item, slot) => {
                if (item.type.mesh) include(item.type.mesh, slot !== 'HAIR' || item.type.castsShadows)
            })
            const camera = new FreeCamera('starterPreviewCamera'+index, position.add(new Vector3(3, 2.4, -5)), scene)
            camera.setTarget(position.add(new Vector3(0, 0.55, 0)))
            model.model!.rotation.y = Math.atan2(position.z - camera.position.z, camera.position.x - position.x)
            camera.fov = 0.6
            camera.layerMask = previewMask | (classKey === 'MYSTIC' ? spellMask : fighterTrailMask)
            cameras.push(camera)
        }
        if (signal.aborted) return
        scene.clearColor = new Color4(0, 0, 0, 0)
        scene.autoClear = true
        scene.autoClearDepthAndStencil = true
        setSpellGlowEnabled(scene, true, true)
        canvases.forEach((canvas, index) => engine.registerView(canvas, cameras[index], true))
        engine.runRenderLoop(render)
    } catch (error) {
        signal.removeEventListener('abort', cleanup)
        cleanup()
        throw error
    }
}
