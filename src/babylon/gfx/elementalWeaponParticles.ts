import { Color3, Color4, ParticleSystem, RawTexture, Texture, Vector3, type BoundingBox, type Matrix, type Scene } from '@babylonjs/core'
import type { DamageElement } from '@game/game/mechanics/constants'
import { ElementalWeaponWisps } from './elementalWeaponWisps'
import type { GroundHeight } from './lightningGroundSparks'
import { WeaponFlameWake } from './weaponFlameWake'

export type ParticleElement = Exclude<DamageElement, 'air'>

const clamp = (value: number) => Math.min(1, Math.max(0, value))
const TAU = Math.PI * 2
type TextureName = 'flames' | 'dust' | 'spark' | 'flash' | 'ice' | 'iceGlint' | 'venom' | 'bubble' | 'fume' | 'leaf' | 'pollen'
type ParticleColor = [number, number, number, number]
type LayerStyle = {texture: TextureName, colors: [ParticleColor, ParticleColor, ParticleColor], additive: boolean, gravity: number}

const styles = {
    flame: {texture: 'flames', colors: [[1, .9, .61, .87], [1, .49, .15, .74], [.72, .12, .025, 0]], additive: true, gravity: .87},
    groundFlame: {texture: 'flames', colors: [[1, .91, .61, .95], [1, .55, .19, .85], [.83, .17, .03, 0]], additive: true, gravity: 1.24},
    ember: {texture: 'spark', colors: [[1, .88, .52, .98], [1, .39, .07, .90], [.95, .15, .027, 0]], additive: true, gravity: -2.15},
    smoke: {texture: 'dust', colors: [[.26, .19, .16, 0], [.35, .29, .26, .43], [.34, .27, .23, 0]], additive: false, gravity: .38},
    frost: {texture: 'dust', colors: [[.83, .95, 1, .15], [.73, .88, .98, .50], [.52, .72, .87, 0]], additive: false, gravity: -.22},
    shard: {texture: 'ice', colors: [[1, 1, 1, 1], [.94, .98, 1, .94], [.74, .88, 1, 0]], additive: false, gravity: -3.2},
    glitter: {texture: 'iceGlint', colors: [[1, 1, 1, 1], [.85, .95, 1, .85], [.59, .81, 1, 0]], additive: true, gravity: -1.65},
    leaf: {texture: 'leaf', colors: [[.74, 1, .52, .94], [.21, .87, .43, .97], [.05, .55, .25, 0]], additive: false, gravity: -1.6},
    pollen: {texture: 'pollen', colors: [[1, 1, .69, .95], [.52, 1, .52, .93], [.12, .94, .46, 0]], additive: true, gravity: .24},
    venom: {texture: 'venom', colors: [[.85, 1, .34, 1], [.48, .82, .11, .95], [.21, .53, .05, 0]], additive: false, gravity: -4.5},
    mist: {texture: 'dust', colors: [[.34, .6, .13, 0], [.53, .78, .16, .60], [.20, .40, .15, 0]], additive: false, gravity: -.10},
    bubble: {texture: 'bubble', colors: [[.8, 1, .4, .45], [1, 1, .85, 1], [.55, .97, .35, 0]], additive: false, gravity: .54},
    fume: {texture: 'fume', colors: [[.48, .85, .09, 0], [.53, .93, .12, .48], [.08, .68, .28, 0]], additive: true, gravity: .1},
} satisfies Record<string, LayerStyle>

type StyleName = keyof typeof styles
type AuraLayer = {style: StyleName, rate: [number, number], size: number, lifetime: number, lift: number}
const auraLayers: Record<ParticleElement, AuraLayer[]> = {
    fire: [
        {style: 'flame', rate: [16, 70], size: .33, lifetime: .26, lift: .49},
        {style: 'ember', rate: [11, 69], size: .13, lifetime: .30, lift: .91},
    ],
    water: [
        {style: 'frost', rate: [12, 88], size: .43, lifetime: .34, lift: .22},
        {style: 'shard', rate: [8, 84], size: .18, lifetime: .32, lift: .68},
    ],
    nature: [
        {style: 'pollen', rate: [11, 52], size: .095, lifetime: .64, lift: .43},
        {style: 'leaf', rate: [3, 32], size: .14, lifetime: .62, lift: .41},
    ],
}

const textures = new WeakMap<Scene, Partial<Record<TextureName, Texture>>>()
const textureFiles: Partial<Record<TextureName, string>> = {flames: 'flames_sprite.png', dust: 'dust.png', flash: 'flare-star.png'}

function detailTexture(scene: Scene, texture: TextureName) {
    const size = 64
    const data = new Uint8Array(size * size * 4)
    for (let j = 0; j < size; j++) {
        const y = (j + .5) / size * 2 - 1
        for (let i = 0; i < size; i++) {
            const x = (i + .5) / size * 2 - 1
            const offset = (j * size + i) * 4
            if (texture === 'leaf') {
                const mid = x + .12 * (1 - y*y)
                const width = .54 * (1 - Math.abs(y) ** 1.55)
                const vein = Math.exp(-Math.abs(mid) * 29)
                data.set([255 * ((mid > 0 ? .8 : .49) + vein * .5), 255, 215, 255 * clamp((width - Math.abs(mid)) * 14)], offset)
            } else if (texture === 'pollen') {
                const r2 = x*x + y*y
                data.set([255, 255, 255, 255 * clamp(Math.exp(-26*r2) + .47 * Math.exp(-4*r2))], offset)
            } else if (texture === 'fume') {
                const r = Math.hypot(x, y)
                const angle = Math.atan2(y, x) + 4 * r
                const wisp = .66 + .21 * Math.sin(3 * angle) + .13 * Math.cos(5 * angle + 2 * r)
                data.set([255, 255, 255, 255 * Math.exp(-4.8 * r * r) * wisp * clamp((1 - r) * 5)], offset)
            } else if (texture === 'bubble') {
                const r = Math.hypot(x, y)
                const rim = Math.exp(-170 * (r - .75) ** 2)
                const glint = Math.exp(-30 * ((x + .34) ** 2 + (y - .38) ** 2))
                const glow = Math.exp(-8 * (x * x + (y + .48) ** 2))
                data.set([255 * clamp(.14 + .55 * rim + .9 * glint + .45 * glow),
                    255 * clamp(.54 + .46 * rim + glint + .44 * glow), 255 * clamp(.08 + .19 * rim + glint),
                    255 * clamp(.3 + rim + glint + .5 * glow) * clamp((.9 - r) * 12)], offset)
            } else if (texture === 'ice') {
                const slope = x + y * .21
                const edge = Math.abs(slope) / .64 + Math.abs(y) / .92
                const center = 1 - clamp((edge - .24) / .72)
                const facet = slope > -.06 ? 1 : .86
                const ridge = Math.max(0, 1 - Math.abs(slope + .06) * 15) * center * .19
                const white = clamp(center * center * (3 - 2 * center) * facet + ridge)
                data.set([255 * (.36 + .64 * white), 255 * (.69 + .31 * white), 255,
                    255 * clamp((1 - edge) * 23)], offset)
            } else if (texture === 'spark' || texture === 'iceGlint') {
                const brightness = Math.exp(-8 * x * x - 3.8 * (y - .12) ** 2) * clamp((1 - Math.abs(y)) * 4)
                const blueRim = texture === 'iceGlint' ? 1 - brightness : 0
                data.set([255 * (1 - .53 * blueRim), 255 * (1 - .28 * blueRim), 255, 255 * brightness], offset)
            } else {
                const width = .30 + .46 * clamp((.79 - y) / 1.40)
                const shape = Math.hypot(x / width, (y + .06) / .84)
                const highlight = Math.exp(-19 * ((x + .23) ** 2 + (y - .29) ** 2))
                const rim = clamp((shape - .51) * 2.8) * .24
                data.set([255 * (.36 + .46 * highlight + rim), 255 * (.55 + .36 * highlight + rim * .22),
                    255 * (.12 + .72 * highlight + rim), 255 * clamp((1 - shape) * 23)], offset)
            }
        }
    }
    return RawTexture.CreateRGBATexture(data, size, size, scene, false, false, Texture.BILINEAR_SAMPLINGMODE)
}

function particleTexture(scene: Scene, name: TextureName) {
    let cache = textures.get(scene)
    if (!cache) {
        cache = {}
        textures.set(scene, cache)
    }
    const file = textureFiles[name]
    const texture = cache[name] ??= file ? new Texture(`images/gfx/${file}`, scene) : detailTexture(scene, name)
    return texture.clone()
}

export function createElementalLayer(scene: Scene, name: string, styleName: StyleName, emitter: Vector3, capacity: number) {
    const style = styles[styleName]
    const flames = style.texture === 'flames'
    const particles = new ParticleSystem(name, capacity, scene, null, flames)
    particles.particleTexture = particleTexture(scene, style.texture)
    particles.emitter = emitter
    particles.updateSpeed = 1 / 60
    particles.blendMode = style.additive ? ParticleSystem.BLENDMODE_ADD : ParticleSystem.BLENDMODE_STANDARD
    if (flames) {
        particles.spriteCellWidth = 128
        particles.spriteCellHeight = 256
        particles.endSpriteCellID = 31
        particles.spriteRandomStartCell = true
        particles.minScaleY = 1.35
        particles.maxScaleY = 2.1
    }
    if (flames || styleName === 'ember' || styleName === 'glitter' || styleName === 'venom') {
        particles.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED
    } else {
        particles.minInitialRotation = -Math.PI
        particles.maxInitialRotation = Math.PI
        particles.minAngularSpeed = styleName === 'shard' ? -7 : -.9
        particles.maxAngularSpeed = -particles.minAngularSpeed
    }
    if (styleName === 'ember' || styleName === 'glitter') {
        particles.minScaleX = .48
        particles.maxScaleX = .75
        particles.minScaleY = 1.4
        particles.maxScaleY = 2.4
    }
    particles.gravity.y = style.gravity
    particles.addColorGradient(0, new Color4(...style.colors[0]))
    particles.addColorGradient(.27, new Color4(...style.colors[1]))
    particles.addColorGradient(1, new Color4(...style.colors[2]))
    return particles
}

export class ElementalWeaponAura {
    private readonly layers: {particles: ParticleSystem, profile: AuraLayer}[]
    private readonly wisps: ElementalWeaponWisps
    private readonly flameWake?: WeaponFlameWake
    private readonly origin = Vector3.Zero()
    private base = Vector3.Zero()
    private tip = Vector3.Zero()
    private bounds?: BoundingBox
    private boundsWorld?: Matrix
    private thinAxis: 'x' | 'y' | 'z' = 'z'
    private spread = 0

    constructor(scene: Scene, readonly element: ParticleElement, private readonly projectile = false) {
        this.wisps = new ElementalWeaponWisps(scene, element, projectile)
        if (element === 'fire' && !projectile) this.flameWake = new WeaponFlameWake(scene)
        this.layers = auraLayers[element].map(profile => {
            const particles = createElementalLayer(scene, `elementalWeaponAura-${element}-${profile.style}`, profile.style, this.origin, 80)
            const slowFlame = profile.style === 'flame' && !projectile
            if (slowFlame) {
                particles.spriteCellChangeSpeed = .24
                particles.gravity.y = .32
            }
            particles.startPositionFunction = (_emitter, position) => this.samplePosition(position)
            particles.startDirectionFunction = (_emitter, direction) => {
                const angle = Math.random() * TAU
                const drift = (.21 + Math.random() * .62) * this.spread * (slowFlame ? .31 : 1)
                const lift = profile.lift + (Math.random() - .28) * (slowFlame ? .28 : .76)
                direction.set(Math.cos(angle) * drift, lift * this.spread, Math.sin(angle) * drift)
            }
            particles.disposeOnStop = true
            return {particles, profile}
        })
    }

    update(base: Vector3, tip: Vector3, power: number, charge: number, bounds?: BoundingBox, boundsWorld?: Matrix, swinging = false) {
        this.base = base
        this.tip = tip
        this.bounds = bounds
        this.boundsWorld = boundsWorld
        if (bounds) {
            const {x, y, z} = bounds.extendSize
            this.thinAxis = x <= y && x <= z ? 'x' : y <= z ? 'y' : 'z'
        }
        this.spread = .38 + .93 * charge
        this.wisps.update(base, tip, power, charge, bounds, boundsWorld)
        this.flameWake?.update(Date.now(), base, tip, swinging ? power * Math.max(0, charge - .17) : 0, bounds, boundsWorld)
        for (const {particles, profile} of this.layers) {
            const [idleRate, peakRate] = profile.rate
            particles.emitRate = (idleRate + (peakRate - idleRate) * charge) * power
            const size = profile.size * (.56 + .48 * charge) * (.66 + .34 * power) * (this.projectile ? .78 : 1)
            particles.minSize = size * .57
            particles.maxSize = size
            particles.minLifeTime = profile.lifetime * .60
            particles.maxLifeTime = profile.lifetime * (.78 + .22 * charge)
            if (!particles.isStarted()) particles.start()
        }
    }

    private samplePosition(position: Vector3) {
        if (this.bounds && this.boundsWorld) {
            const {minimum: lo, maximum: hi} = this.bounds
            position.set(lo.x + (hi.x - lo.x) * Math.random(), lo.y + (hi.y - lo.y) * Math.random(), lo.z + (hi.z - lo.z) * Math.random())
            position[this.thinAxis] = Math.random() < .5 ? lo[this.thinAxis] - .015 : hi[this.thinAxis] + .015
            Vector3.TransformCoordinatesToRef(position, this.boundsWorld, position)
        } else {
            Vector3.LerpToRef(this.base, this.tip, .1 + .88 * Math.random(), position)
            position.addInPlaceFromFloats((Math.random() - .5) * .07, (Math.random() - .5) * .07, (Math.random() - .5) * .07)
        }
    }

    stop() {
        this.wisps.dispose()
        this.flameWake?.dispose()
        for (const {particles} of this.layers) particles.stop()
    }

    dispose() {
        this.wisps.dispose()
        this.flameWake?.dispose()
        for (const {particles} of this.layers) particles.dispose()
    }
}

export function createGroundFire(scene: Scene, center: Vector3, floor: number, extent: number, power: number, groundHeight: GroundHeight) {
    const sources: Vector3[] = []
    const direction = Math.random() * TAU
    for (let i = 0; i < 11; i++) {
        const angle = direction + i * Math.PI * (3 - Math.sqrt(5))
        const radius = extent * .8 * (.29 + .59 * Math.random())
        const x = center.x + Math.cos(angle) * radius, z = center.z + Math.sin(angle) * radius
        const y = groundHeight(x, z)
        if (y !== undefined && Math.abs(y - floor) < .44) sources.push(new Vector3(x, y, z))
    }
    if (!sources.length) return undefined

    const flames = createElementalLayer(scene, 'elementalImpactGround-fire-flames', 'groundFlame', center, 48)
    const size = .40 + .16 * power
    flames.minScaleY = 1.35
    flames.maxScaleY = 2.45
    flames.spriteCellChangeSpeed = .62
    flames.minLifeTime = .22
    flames.maxLifeTime = .41
    flames.targetStopDuration = .27
    flames.addEmitRateGradient(0, 115 * power)
    flames.addEmitRateGradient(.34, 96 * power)
    flames.addEmitRateGradient(1, 24 * power)
    flames.addSizeGradient(0, size * .47, size * .87)
    flames.addSizeGradient(.26, size * .66, size)
    flames.addSizeGradient(1, size * .32, size * .70)
    flames.startPositionFunction = (_emitter, position) => {
        const source = sources[Math.floor(Math.random() * sources.length)]
        position.copyFrom(source).addInPlaceFromFloats((Math.random() - .5) * .11, .13, (Math.random() - .5) * .11)
    }
    flames.startDirectionFunction = (_emitter, direction) => {
        direction.set((Math.random() - .5) * .84, .56 + Math.random() * .94, (Math.random() - .5) * .84)
    }
    flames.start()
    return flames
}

type BurstLayer = {style: StyleName, count: number, size: number, lifetime: number, speed: number, lift: number}
const bursts: Record<ParticleElement, BurstLayer[]> = {
    fire: [
        {style: 'flame', count: 32, size: .61, lifetime: .43, speed: 2.45, lift: 1.07},
        {style: 'ember', count: 42, size: .19, lifetime: .58, speed: 3.25, lift: 1.00},
        {style: 'smoke', count: 10, size: .69, lifetime: .71, speed: .68, lift: .84},
    ],
    water: [
        {style: 'shard', count: 38, size: .30, lifetime: .58, speed: 2.85, lift: .76},
        {style: 'frost', count: 25, size: .75, lifetime: .64, speed: 1.50, lift: .24},
        {style: 'glitter', count: 23, size: .18, lifetime: .42, speed: 2.50, lift: .55},
    ],
    nature: [
        {style: 'leaf', count: 32, size: .20, lifetime: .76, speed: 1.86, lift: .77},
        {style: 'pollen', count: 41, size: .145, lifetime: .78, speed: 2.3, lift: .57},
    ],
}

export const elementalFlashTints: Record<ParticleElement, Color3> = {
    fire: new Color3(1, .47, .12), water: new Color3(.38, .79, 1), nature: new Color3(.26, .94, .46),
}

export function createElementalBurst(scene: Scene, element: ParticleElement, position: Vector3, outward: Vector3, power: number) {
    const systems = bursts[element].map(profile => {
        const count = Math.round(profile.count * power)
        const particles = createElementalLayer(scene, `elementalImpact-${element}-${profile.style}`, profile.style, position, count)
        const size = profile.size * (.58 + .42 * power)
        const speed = profile.speed * (.56 + .44 * power)
        particles.minEmitBox.set(-.11, -.12, -.11)
        particles.maxEmitBox.set(.11, .13, .11)
        particles.minLifeTime = profile.lifetime * .58
        particles.maxLifeTime = profile.lifetime
        particles.minSize = size * .40
        particles.maxSize = size
        if (profile.style === 'frost' || profile.style === 'smoke') {
            particles.addSizeGradient(0, size * .36, size * .59)
            particles.addSizeGradient(1, size * .92, size * 1.2)
        }
        particles.startDirectionFunction = (_emitter, direction) => {
            const angle = Math.random() * TAU
            const drift = (.38 + .62 * Math.random()) * speed
            direction.set((Math.cos(angle) + outward.x * .31) * drift,
                (profile.lift + (Math.random() - .30) * .83) * (.65 + power * .35),
                (Math.sin(angle) + outward.z * .31) * drift)
        }
        particles.manualEmitCount = count
        particles.start()
        return particles
    })

    const flash = new ParticleSystem(`elementalImpact-${element}-core`, 1, scene)
    flash.emitter = position
    flash.particleTexture = particleTexture(scene, 'flash')
    flash.blendMode = ParticleSystem.BLENDMODE_ADD
    flash.updateSpeed = 1 / 60
    flash.minLifeTime = flash.maxLifeTime = element === 'nature' ? .10 : .15
    flash.minSize = flash.maxSize = (element === 'nature' ? .62 : 1.18) * (.7 + .30 * power)
    flash.minEmitPower = flash.maxEmitPower = 0
    flash.minEmitBox.setAll(0)
    flash.maxEmitBox.setAll(0)
    const tint = elementalFlashTints[element]
    flash.addColorGradient(0, new Color4(.93, 1, .93, element === 'nature' ? .56 : .97))
    flash.addColorGradient(.37, new Color4(tint.r, tint.g, tint.b, .64))
    flash.addColorGradient(1, new Color4(tint.r, tint.g, tint.b, 0))
    flash.manualEmitCount = 1
    flash.start()
    systems.push(flash)
    return systems
}
