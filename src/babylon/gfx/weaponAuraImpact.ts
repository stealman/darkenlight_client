import { Vector3, type Scene } from '@babylonjs/core'
import type { WeaponAuraEffect, WeaponAuraKind } from '@/data/items/weaponEffect'
import type { EquipItem } from '@/babylon/item/equipManager'
import type { AutoAttackResult } from '@/network/messageIfs'
import type { CharacterEffect, EffectTarget } from './characterEffect'
import type { LightningRibbons } from './lightningRibbons'
import { enchantmentStrength } from './enchantmentEffectStrength'
import { auraDistanceFactor, enchantRibbons } from './weaponAura'

const joined = { joinStart: true, joinEnd: true }

// Only signal conditional effects that the result actually confirms.
// The hit message cannot tell us whether poison or clumsiness was applied.
export function showsAuraImpact(kind: WeaponAuraKind, hit?: AutoAttackResult) {
    switch (kind) {
        case 'lifeDrain':
            return !hit || (hit.ld ?? 0) > 0
        case 'perfectHitDamage':
            return !hit || hit.q === 'P'
        case 'bleeding':
            return !hit || (hit.q === 'P' && hit.d > 0 && hit.tgt.hpp > 0)
        case 'flanking':
            return !hit || !!hit.a
        case 'highGround':
            return !hit || (hit.v ?? 0) > 0
        case 'precision':
        case 'piercing':
            return true
        default:
            return false
    }
}

export class WeaponAuraImpact implements CharacterEffect {
    readonly positionOffset = Vector3.Zero()
    private readonly destination = Vector3.Zero()
    private readonly origin = Vector3.Zero()
    private readonly side = Vector3.Zero()
    private readonly direction = Vector3.Zero()
    private readonly a = Vector3.Zero()
    private readonly b = Vector3.Zero()
    private readonly power: number
    private readonly duration: number
    private start = 0
    private lines?: LightningRibbons

    constructor(
        private readonly scene: Scene,
        readonly target: EffectTarget,
        private readonly attacker: Vector3,
        private readonly effect: WeaponAuraEffect,
        private readonly weapon?: EquipItem | null,
    ) {
        this.power = enchantmentStrength(effect.ratio)
        this.duration = effect.kind === 'lifeDrain' ? 510 : 260
    }

    onStart(time: number) {
        if (!this.target.isEffectVisible(true)) return
        this.start = time
        this.target.pos.subtractToRef(this.attacker, this.direction)
        this.direction.y = 0
        if (this.direction.lengthSquared() < 0.001) this.direction.x = 1
        this.direction.normalize()
        this.side.set(-this.direction.z, 0, this.direction.x)
        const offset = this.target.getBoxSize() * 0.5 + 0.06
        this.origin
            .copyFrom(this.target.pos)
            .addInPlaceFromFloats(-this.direction.x * offset, this.target.getModelHeight() * 0.5, -this.direction.z * offset)
        this.lines = enchantRibbons(this.scene, this.effect.kind, this.effect.kind === 'lifeDrain' ? 24 : 14)
        this.onUpdate(time)
    }

    onUpdate(time: number) {
        if (!this.lines) return
        const u = Math.min(1, (time - this.start) / this.duration)
        const width = 1.1 + 0.65 * auraDistanceFactor(this.scene, this.origin)
        const light = (1 - u) * this.power
        const { origin, side, direction, a, b } = this
        this.lines.clear()
        const kind = this.effect.kind
        if (kind === 'lifeDrain') {
            const tip = this.weapon?.type.weaponTipInMesh
            const destination = this.destination
            if (tip && this.weapon) this.weapon.transformMeshPointToRef(tip, destination)
            else destination.copyFrom(this.attacker).addInPlaceFromFloats(0, 1.15, 0)
            for (let i = 0; i < 3; i++) {
                for (let j = 0; j <= 8; j++) {
                    const f = Math.max(0, Math.min(1, u * 1.52 - 0.47 + j * 0.055 - i * 0.027))
                    const r = 0.21 * Math.sin(Math.PI * f)
                    const angle = f * 7 + (i * Math.PI * 2) / 3
                    const x = Math.sin(angle) * r
                    Vector3.LerpToRef(origin, destination, f, b)
                    b.addInPlaceFromFloats(side.x * x, r * (1 + Math.cos(angle)), side.z * x)
                    if (j) this.lines.segment(a, b, (0.02 + j * 0.005) * width, this.power * j * 0.11 * Math.sin(u * Math.PI), joined)
                    a.copyFrom(b)
                }
            }
        } else if (kind === 'bleeding' || kind === 'flanking') {
            for (let i = -1; i <= 1; i++) {
                const x = i * 0.16 + 0.26 * u
                a.copyFrom(origin).addInPlaceFromFloats(side.x * (x - 0.34), 0.34, side.z * (x - 0.34))
                b.copyFrom(origin).addInPlaceFromFloats(side.x * (x + 0.26), -0.26, side.z * (x + 0.26))
                this.lines.segment(a, b, 0.066 * width, light)
            }
        } else {
            const count = kind === 'precision' ? 4 : 12
            for (let i = 0; i < count; i++) {
                const angle = (i * Math.PI * 2) / count
                const through = kind === 'piercing' ? 1.35 : 0
                const x = (through ? 0.32 : 1) * Math.cos(angle)
                const y = (through ? 0.35 : 1) * Math.sin(angle)
                const reach = (0.31 + 0.4 * u) * (i % 2 ? 0.56 : 1)
                a.copyFrom(origin)
                b.copyFrom(origin).addInPlaceFromFloats(
                    (side.x * x + through * direction.x) * reach,
                    y * reach,
                    (side.z * x + through * direction.z) * reach,
                )
                Vector3.LerpToRef(a, b, u * 0.82, a)
                this.lines.segment(a, b, 0.052 * width, light)
            }
        }
        this.lines.upload()
    }

    isFinished(time: number) {
        return !this.lines || time - this.start >= this.duration
    }
    onEnd() {
        this.lines?.dispose()
    }
}
