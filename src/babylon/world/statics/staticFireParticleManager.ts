import {
    Color4,
    Constants,
    CustomParticleEmitter,
    GPUParticleSystem,
    ParticleSystem,
    Scene,
    ShaderStore,
    Sprite,
    SpriteManager,
    Texture,
    Vector3,
} from '@babylonjs/core'
import '@babylonjs/core/Shaders/gpuUpdateParticles.vertex.js'
import '@babylonjs/core/ShadersWGSL/gpuUpdateParticles.compute.js'
import {
    STATIC_FIRE_SMOKE_PARTICLE_FACTORS,
    USE_ANIMATED_STATIC_FIRE_SPRITES,
    USE_SHARED_GPU_STATIC_FIRE_PARTICLES,
} from '@/babylon/scene/lighting/lightConfig'
import { Settings } from '@/settings/settings'

export type StaticFireParticleProfile = 'fireplaceSmall' | 'fireplaceLarge' | 'wallTorch' | 'lantern' | 'embers'

export interface StaticFireParticleSource {
    profile: StaticFireParticleProfile
    x: number
    y: number
    z: number
    fireHalfWidth?: number
    fireHalfDepth?: number
    fireMaxY?: number
    smokeHalfWidth: number
    smokeHalfDepth: number
    smokeMinY: number
    smokeMaxY: number
}

interface StaticFireMotion {
    capacity: number
    emitRate: number
    minSize: number
    maxSize: number
    directionX: number
    minDirectionY: number
    maxDirectionY: number
    minPower: number
    maxPower: number
    gravity: number
}

interface StaticFireSmoke extends StaticFireMotion {
    peakAlpha: number
    lateAlpha: number
}

interface StaticFireParticleProfileConfig {
    fire?: StaticFireMotion
    smoke: StaticFireSmoke
}
type StaticFireSpriteProfile = 'lantern'

const usesSprite = (profile: StaticFireParticleProfile): profile is StaticFireSpriteProfile =>
    profile === 'lantern'

interface StaticFireProfileSystems {
    sourceKey: string
    fire: GPUParticleSystem | null
    smoke: GPUParticleSystem
}

interface StaticFireSpriteProfileConfig {
    count: number
    width: number
    height: number
    color: Color4
}

interface StaticFireSprite {
    profile: StaticFireParticleProfile
    sprites: Sprite[]
}

interface RetiringParticleSystem {
    system: GPUParticleSystem
    timeout: ReturnType<typeof setTimeout>
}

const PROFILES: StaticFireParticleProfile[] = ['fireplaceSmall', 'fireplaceLarge', 'wallTorch', 'lantern', 'embers']
const SHARED_SYSTEM_NAME_PREFIX = 'sharedStatic'
const SHARED_STATIC_FIRE_SPRITE_CAPACITY = 256
const STATIC_FIRE_SPRITE_FRAME_DELAY_MS = 35
const PARTICLE_BASELINE_FPS = 60
const RETIRING_SYSTEM_GRACE_MS = 100
const FIRE_RANDOM_TEXTURE_SIZE = 512
const PROFILE_CONFIGS: Record<StaticFireParticleProfile, StaticFireParticleProfileConfig> = {
    fireplaceSmall: {
        smoke: {
            capacity: 80,
            emitRate: 20,
            minSize: 0.75,
            maxSize: 1,
            directionX: 1,
            minDirectionY: 0.45,
            maxDirectionY: 0.7,
            minPower: 0.15,
            maxPower: 0.3,
            gravity: 0.22,
            peakAlpha: 0.05,
            lateAlpha: 0.015,
        },
    },
    fireplaceLarge: {
        smoke: {
            capacity: 160,
            emitRate: 40,
            minSize: 1.125,
            maxSize: 1.5,
            directionX: 2,
            minDirectionY: 0.675,
            maxDirectionY: 1.05,
            minPower: 0.225,
            maxPower: 0.45,
            gravity: 0.33,
            peakAlpha: 0.05,
            lateAlpha: 0.015,
        },
    },
    wallTorch: {
        smoke: {
            capacity: 50,
            emitRate: 12,
            minSize: 0.35,
            maxSize: 0.5,
            directionX: 0.8,
            minDirectionY: 0.35,
            maxDirectionY: 0.55,
            minPower: 0.12,
            maxPower: 0.22,
            gravity: 0.15,
            peakAlpha: 0.08,
            lateAlpha: 0.03,
        },
    },
    lantern: {
        fire: {
            capacity: 40,
            emitRate: 40,
            minSize: 0.065,
            maxSize: 0.1,
            directionX: 0.035,
            minDirectionY: 0.55,
            maxDirectionY: 0.85,
            minPower: 0.3,
            maxPower: 0.45,
            gravity: 0.36,
        },
        smoke: {
            capacity: 15,
            emitRate: 3,
            minSize: 0.12,
            maxSize: 0.18,
            directionX: 0.25,
            minDirectionY: 0.2,
            maxDirectionY: 0.35,
            minPower: 0.06,
            maxPower: 0.1,
            gravity: 0.08,
            peakAlpha: 0.05,
            lateAlpha: 0.015,
        },
    },
    embers: {
        fire: {
            capacity: 18,
            emitRate: 8,
            minSize: 0.025,
            maxSize: 0.045,
            directionX: 0.16,
            minDirectionY: 1,
            maxDirectionY: 1.8,
            minPower: 0.45,
            maxPower: 0.8,
            gravity: -0.7,
        },
        smoke: {
            capacity: 24,
            emitRate: 5,
            minSize: 0.14,
            maxSize: 0.24,
            directionX: 0.3,
            minDirectionY: 0.2,
            maxDirectionY: 0.4,
            minPower: 0.05,
            maxPower: 0.11,
            gravity: 0.06,
            peakAlpha: 0.035,
            lateAlpha: 0.01,
        },
    },
}
const STATIC_FIRE_SPRITE_CONFIGS: Record<StaticFireSpriteProfile, StaticFireSpriteProfileConfig> = {
    lantern: { count: 1, width: 0.18, height: 0.36, color: new Color4(1, 0.68, 0.18, 0.65) },
}
const STATIC_FIRE_BALLISTIC_DEFINE = '#define STATIC_FIRE_BALLISTIC_EMITTER'
let ballisticShaderInstalled: boolean | null = null

class StaticFireBallisticEmitter extends CustomParticleEmitter {
    getEffectDefines(): string {
        return `${super.getEffectDefines()}\n${STATIC_FIRE_BALLISTIC_DEFINE}`
    }
}

function installBallisticEmitterShader(): boolean {
    if (ballisticShaderInstalled != null) {
        return ballisticShaderInstalled
    }

    const glslName = 'gpuUpdateParticlesVertexShader'
    const glslShader = ShaderStore.ShadersStore[glslName]
    const glslPositionSource = '#if defined(CUSTOMEMITTER)\noutPosition=position+(direction-position)*ageGradient; \noutInitialPosition=initialPosition;\n#else'
    const glslPositionReplacement = `#if defined(CUSTOMEMITTER)\n#ifdef STATIC_FIRE_BALLISTIC_EMITTER\nif(newAge>=life&&stopFactor==0.) {outPosition=vec3(0.,-10000.,0.);} else {outPosition=initialPosition+(direction*newAge)+(gravity*(0.5*newAge*newAge));}\n#else\noutPosition=position+(direction-position)*ageGradient;\n#endif\noutInitialPosition=initialPosition;\n#else`
    const patchedGlsl = glslShader?.replace(glslPositionSource, glslPositionReplacement)

    const wgslName = 'gpuUpdateParticlesComputeShader'
    const wgslShader = ShaderStore.ShadersStoreWGSL[wgslName]
    const wgslPositionSource = '#if defined(CUSTOMEMITTER)\nparticlesOut.particles[index].position=position+(direction-position)*ageGradient; \nparticlesOut.particles[index].initialPosition=particlesIn.particles[index].initialPosition;\n#else'
    const wgslPositionReplacement = `#if defined(CUSTOMEMITTER)\n#ifdef STATIC_FIRE_BALLISTIC_EMITTER\nif(newAge>=life&&params.stopFactor==0.) {particlesOut.particles[index].position=vec3<f32>(0.,-10000.,0.);} else {particlesOut.particles[index].position=particlesIn.particles[index].initialPosition+(direction*newAge)+(params.gravity*(0.5*newAge*newAge));}\n#else\nparticlesOut.particles[index].position=position+(direction-position)*ageGradient;\n#endif\nparticlesOut.particles[index].initialPosition=particlesIn.particles[index].initialPosition;\n#else`
    const patchedWgsl = wgslShader?.replace(wgslPositionSource, wgslPositionReplacement)

    const glslReady = glslShader?.includes('STATIC_FIRE_BALLISTIC_EMITTER') === true
        || (patchedGlsl != null && patchedGlsl !== glslShader)
    const wgslReady = wgslShader == null
        || wgslShader.includes('STATIC_FIRE_BALLISTIC_EMITTER')
        || (patchedWgsl != null && patchedWgsl !== wgslShader)
    if (glslReady) {
        ShaderStore.ShadersStore[glslName] = patchedGlsl
    }
    if (wgslShader != null && patchedWgsl != null && patchedWgsl !== wgslShader) {
        ShaderStore.ShadersStoreWGSL[wgslName] = patchedWgsl
    }

    ballisticShaderInstalled = glslReady && wgslReady
    return ballisticShaderInstalled
}

function deterministicRandom(index: number, salt: number): number {
    const value = Math.sin((index + 1) * (12.9898 + (salt * 3.173))) * 43758.5453123
    return value - Math.floor(value)
}

function sourcesEqual(a: StaticFireParticleSource, b: StaticFireParticleSource): boolean {
    return a.profile === b.profile
        && a.x === b.x
        && a.y === b.y
        && a.z === b.z
        && a.fireHalfWidth === b.fireHalfWidth
        && a.fireHalfDepth === b.fireHalfDepth
        && a.fireMaxY === b.fireMaxY
        && a.smokeHalfWidth === b.smokeHalfWidth
        && a.smokeHalfDepth === b.smokeHalfDepth
        && a.smokeMinY === b.smokeMinY
        && a.smokeMaxY === b.smokeMaxY
}

function setParticleStartPosition(source: StaticFireParticleSource, index: number, smoke: boolean, target: Vector3) {
    const halfWidth = smoke ? source.smokeHalfWidth : source.fireHalfWidth ?? 0
    const halfDepth = smoke ? source.smokeHalfDepth : source.fireHalfDepth ?? 0
    const minY = smoke ? source.smokeMinY : 0
    const maxY = smoke ? source.smokeMaxY : source.fireMaxY ?? 0

    target.set(
        source.x + ((deterministicRandom(index, 1) * 2 - 1) * halfWidth),
        source.y + minY + (deterministicRandom(index, 2) * (maxY - minY)),
        source.z + ((deterministicRandom(index, 3) * 2 - 1) * halfDepth),
    )
}

function createEmitter(
    sources: StaticFireParticleSource[],
    config: StaticFireMotion,
    smoke: boolean,
): CustomParticleEmitter {
    const emitter = new StaticFireBallisticEmitter()
    emitter.particlePositionGenerator = (index, _particle, position) => {
        setParticleStartPosition(sources[index % sources.length], index, smoke, position)
    }
    emitter.particleDestinationGenerator = (index, _particle, destination) => {
        const {directionX, minDirectionY, maxDirectionY, minPower, maxPower} = config
        const power = minPower + deterministicRandom(index, 7) * (maxPower - minPower)

        destination.set(
            (deterministicRandom(index, 4) * 2 - 1) * directionX * power,
            (minDirectionY + (deterministicRandom(index, 5) * (maxDirectionY - minDirectionY))) * power,
            (deterministicRandom(index, 6) * 2 - 1) * directionX * power,
        )
    }
    return emitter
}

function getSpriteSeed(id: string): number {
    let hash = 0
    for (let index = 0; index < id.length; index++) {
        hash = ((hash * 31) + id.charCodeAt(index)) | 0
    }
    return hash >>> 0
}

function disposeOrphanedSystems(scene: Scene) {
    const orphanedTextures = new Set<Texture>()
    for (let index = scene.particleSystems.length - 1; index >= 0; index--) {
        const system = scene.particleSystems[index]
        if (!(system instanceof GPUParticleSystem) || !system.name.startsWith(SHARED_SYSTEM_NAME_PREFIX)) {
            continue
        }

        if (system.particleTexture instanceof Texture) {
            orphanedTextures.add(system.particleTexture)
        }
        system.dispose(false)
    }
    orphanedTextures.forEach(texture => texture.dispose())
}

export const StaticFireParticleManager = {
    scene: null as Scene | null,
    sources: new Map<string, StaticFireParticleSource>(),
    systems: new Map<StaticFireParticleProfile, StaticFireProfileSystems>(),
    retiringSystems: new Set<RetiringParticleSystem>(),
    spareSystems: new Map<string, GPUParticleSystem>(),
    fireSpriteManagers: new Map<StaticFireParticleProfile, SpriteManager>(),
    fireSprites: new Map<string, StaticFireSprite>(),
    fireTexture: null as Texture | null,
    smokeTexture: null as Texture | null,
    dirty: false,

    register(scene: Scene, id: string, source: StaticFireParticleSource): boolean {
        if (!USE_SHARED_GPU_STATIC_FIRE_PARTICLES || !GPUParticleSystem.IsSupported || !installBallisticEmitterShader()) {
            this.unregister(id)
            return false
        }

        if (this.scene !== scene) {
            this.disposeResources()
            disposeOrphanedSystems(scene)
            this.scene = scene
            scene.onDisposeObservable.addOnce(() => {
                if (this.scene === scene) this.disposeResources()
            })
        }

        const previous = this.sources.get(id)
        if (!previous || !sourcesEqual(previous, source)) {
            this.sources.set(id, source)
            this.dirty = true
        }
        return true
    },

    unregister(id: string) {
        if (this.sources.delete(id)) {
            this.dirty = true
        }
    },

    flush() {
        if (!this.dirty) {
            return
        }

        this.dirty = false
        if (this.scene == null) {
            return
        }

        if (USE_ANIMATED_STATIC_FIRE_SPRITES) {
            this.syncFireSprites()
        } else {
            this.disposeFireSprites()
        }

        const needsParticleFireTexture = Array.from(this.sources.values()).some(({profile}) =>
            PROFILE_CONFIGS[profile].fire && (!USE_ANIMATED_STATIC_FIRE_SPRITES || !usesSprite(profile)))
        if (needsParticleFireTexture && this.sources.size > 0 && this.fireTexture == null) {
            this.fireTexture = new Texture('images/gfx/flare.png', this.scene)
        }
        if (this.sources.size > 0 && this.smokeTexture == null) {
            this.smokeTexture = new Texture('images/gfx/dust.png', this.scene)
        }

        for (const profile of PROFILES) {
            const profileSources: StaticFireParticleSource[] = []
            const sourceKeyParts: string[] = []
            for (const [id, source] of this.sources) {
                if (source.profile === profile) {
                    profileSources.push(source)
                    sourceKeyParts.push(`${id}:${source.x}:${source.y}:${source.z}`)
                }
            }
            const sourceKey = sourceKeyParts.join('|')
            const current = this.systems.get(profile)
            if (current?.sourceKey === sourceKey) {
                continue
            }

            if (current != null) {
                if (current.fire != null) {
                    this.retireSystem(current.fire)
                }
                this.retireSystem(current.smoke)
                this.systems.delete(profile)
            }
            if (profileSources.length === 0) {
                continue
            }

            const config = PROFILE_CONFIGS[profile]
            this.systems.set(profile, {
                sourceKey,
                fire: config.fire && (!USE_ANIMATED_STATIC_FIRE_SPRITES || !usesSprite(profile))
                    ? this.createSystem(profile, profileSources, config.fire, this.fireTexture!)
                    : null,
                smoke: this.createSystem(profile, profileSources, config.smoke, this.smokeTexture!),
            })
        }
    },

    syncFireSprites() {
        for (const [id, fireSprite] of this.fireSprites) {
            const source = this.sources.get(id)
            if (source != null && source.profile === fireSprite.profile) {
                continue
            }
            for (const sprite of fireSprite.sprites) {
                sprite.dispose()
            }
            this.fireSprites.delete(id)
        }

        for (const [id, source] of this.sources) {
            if (!usesSprite(source.profile)) continue
            const config = STATIC_FIRE_SPRITE_CONFIGS[source.profile]
            let fireSprite = this.fireSprites.get(id)
            if (fireSprite == null) {
                let manager = this.fireSpriteManagers.get(source.profile)
                if (manager == null) {
                    manager = new SpriteManager(
                        `${SHARED_SYSTEM_NAME_PREFIX}FireSprite_${source.profile}`,
                        'images/gfx/flames_sprite.png',
                        SHARED_STATIC_FIRE_SPRITE_CAPACITY,
                        { width: 128, height: 256 },
                        this.scene!,
                    )
                    manager.blendMode = Constants.ALPHA_ADD
                    manager.disableDepthWrite = true
                    manager.isPickable = false
                    this.fireSpriteManagers.set(source.profile, manager)
                }

                const sprites: Sprite[] = []
                const seed = getSpriteSeed(id)
                for (let index = 0; index < config.count; index++) {
                    const sprite = new Sprite(`${SHARED_SYSTEM_NAME_PREFIX}FireSprite_${id}_${index}`, manager)
                    sprite.color = config.color
                    sprite.playAnimation(0, 31, true, STATIC_FIRE_SPRITE_FRAME_DELAY_MS)
                    sprite.cellIndex = (seed + (index * 11)) % 32
                    sprites.push(sprite)
                }
                fireSprite = { profile: source.profile, sprites }
                this.fireSprites.set(id, fireSprite)
            }

            const seed = getSpriteSeed(id)
            for (let index = 0; index < fireSprite.sprites.length; index++) {
                const scale = 0.78 + (deterministicRandom(seed + index, 8) * 0.32)
                const sprite = fireSprite.sprites[index]
                sprite.width = config.width * scale
                sprite.height = config.height * scale
                sprite.position.set(
                    source.x + 0.2 + ((deterministicRandom(seed + index, 9) * 2 - 1) * (source.fireHalfWidth ?? 0) * 1.2),
                    source.y - 0.2 + (sprite.height / 2),
                    source.z + 0.15 + ((deterministicRandom(seed + index, 10) * 2 - 1) * (source.fireHalfDepth ?? 0) * 1.2),
                )
            }
        }
    },

    disposeFireSprites() {
        for (const fireSprite of this.fireSprites.values()) {
            for (const sprite of fireSprite.sprites) {
                sprite.dispose()
            }
        }
        this.fireSprites.clear()
        for (const manager of this.fireSpriteManagers.values()) {
            manager.dispose()
        }
        this.fireSpriteManagers.clear()
    },

    recycleSystem(system: GPUParticleSystem) {
        // A stopped GPU system still participates in scene renders. Detach it,
        // retaining at most one compiled update program per profile and effect.
        this.scene!.removeParticleSystem(system)
        const spare = this.spareSystems.get(system.name)
        if (spare && spare.getCapacity() >= system.getCapacity()) {
            system.dispose(false)
            return
        }
        spare?.dispose(false)
        system.reset()
        this.spareSystems.set(system.name, system)
    },

    retireSystem(system: GPUParticleSystem) {
        // Keep one fading generation per profile and particle type. As the
        // viewport moves, older generations otherwise accumulate for seconds.
        for (const retiring of this.retiringSystems) {
            if (retiring.system.name !== system.name) continue
            clearTimeout(retiring.timeout)
            this.recycleSystem(retiring.system)
            this.retiringSystems.delete(retiring)
            break
        }
        system.emitRate = 0
        system.stop()
        const lifetimeMs = Math.ceil(
            (system.maxLifeTime / (system.updateSpeed * PARTICLE_BASELINE_FPS)) * 1000,
        ) + RETIRING_SYSTEM_GRACE_MS
        let retiring: RetiringParticleSystem
        const timeout = setTimeout(() => {
            this.retiringSystems.delete(retiring)
            this.recycleSystem(system)
        }, lifetimeMs)
        retiring = { system, timeout }
        this.retiringSystems.add(retiring)
    },

    createSystem(
        profile: StaticFireParticleProfile,
        sources: StaticFireParticleSource[],
        config: StaticFireMotion | StaticFireSmoke,
        texture: Texture,
    ): GPUParticleSystem {
        const smoke = 'peakAlpha' in config
        const smokeFactor = smoke ? STATIC_FIRE_SMOKE_PARTICLE_FACTORS[Settings.detailLevel.level - 1] : 1
        const capacityPerSource = Math.round(config.capacity * smokeFactor)
        const emitRatePerSource = config.emitRate * smokeFactor
        const name = `${SHARED_SYSTEM_NAME_PREFIX}${smoke ? 'Smoke' : 'Fire'}_${profile}`
        const capacity = Math.max(1, capacityPerSource * sources.length)
        const spare = this.spareSystems.get(name)
        if (spare && spare.getCapacity() >= capacity) {
            this.spareSystems.delete(name)
            spare.particleEmitterType = createEmitter(sources, config, smoke)
            spare.maxActiveParticleCount = capacity
            spare.emitRate = emitRatePerSource * sources.length
            this.scene!.addParticleSystem(spare)
            spare.start()
            return spare
        }
        const system = new GPUParticleSystem(
            name,
            // Babylon defaults to two random textures as wide as the GPU allows.
            {capacity, randomTextureSize: FIRE_RANDOM_TEXTURE_SIZE},
            this.scene!,
        )

        system.particleTexture = texture
        system.emitter = Vector3.Zero()
        system.particleEmitterType = createEmitter(sources, config, smoke)
        system.minLifeTime = smoke ? 3.5 : 0.5
        system.maxLifeTime = smoke ? 5 : 0.75
        system.emitRate = emitRatePerSource * sources.length
        system.minSize = config.minSize
        system.maxSize = config.maxSize
        system.minAngularSpeed = smoke ? -0.3 : 0
        system.maxAngularSpeed = smoke ? 0.3 : 0
        system.gravity.set(0, config.gravity, 0)
        system.updateSpeed = 0.01
        system.blendMode = smoke ? ParticleSystem.BLENDMODE_STANDARD : ParticleSystem.BLENDMODE_ONEONE

        if (smoke) {
            system.addColorGradient(0, new Color4(0.6, 0.6, 0.6, 0))
            system.addColorGradient(0.3, new Color4(0.7, 0.7, 0.7, config.peakAlpha))
            system.addColorGradient(0.7, new Color4(0.65, 0.65, 0.65, config.lateAlpha))
            system.addColorGradient(1, new Color4(0.5, 0.5, 0.5, 0))
        } else if (profile === 'embers') {
            system.addColorGradient(0, new Color4(1, 0.75, 0.2, 1))
            system.addColorGradient(0.45, new Color4(1, 0.22, 0.02, 0.9))
            system.addColorGradient(1, new Color4(0.25, 0.02, 0, 0))
        } else {
            system.addColorGradient(0, new Color4(1, 0.8, 0.6, 1))
            system.addColorGradient(0.4, new Color4(1, 0.4, 0.1, 1))
            system.addColorGradient(0.8, new Color4(0.1, 0.05, 0.01, 0.2))
            system.addColorGradient(1, new Color4(0.1, 0.05, 0.01, 0))
        }

        system.start()
        return system
    },

    disposeSystems() {
        for (const profileSystems of this.systems.values()) {
            profileSystems.fire?.dispose(false)
            profileSystems.smoke.dispose(false)
        }
        this.systems.clear()
        for (const retiring of this.retiringSystems) {
            clearTimeout(retiring.timeout)
            retiring.system.dispose(false)
        }
        this.retiringSystems.clear()
        for (const spare of this.spareSystems.values()) spare.dispose(false)
        this.spareSystems.clear()
    },

    disposeResources() {
        this.disposeSystems()
        this.disposeFireSprites()
        this.fireTexture?.dispose()
        this.smokeTexture?.dispose()
        this.fireTexture = null
        this.smokeTexture = null
        this.sources.clear()
        this.scene = null
        this.dirty = false
    },
}

if (import.meta.hot) {
    import.meta.hot.dispose(() => StaticFireParticleManager.disposeResources())
}
