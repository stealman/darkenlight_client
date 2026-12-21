import type { Vector3 } from '@babylonjs/core'
import { createOverlayRaster, type OverlayCanvasView } from '@/gui/canvasTextUtils'
import { MonsterManager } from '@/babylon/monsters/monsterManager'
import { CharacterManager } from '@/babylon/character/characterManager'
import { MyPlayer } from '@/data/myPlayer'
import type { MonsterAggroAlertData } from '@/network/messageIfs'

interface AnimatedHpBar {
    displayedPercent: number
    lastUpdatedAt: number
    lastSeenAt: number
}

const fillWidth = 48
const fillHeight = 4
const rim = 2
const barWidth = fillWidth + 2 * rim
const barHeight = fillHeight + 2 * rim
const alertWidth = 28
const alertHeight = 36

function createAggroIcon() {
    const theme = getComputedStyle(document.documentElement)
    const color = (token: string) => theme.getPropertyValue(token).trim()
    const {canvas, ctx} = createOverlayRaster(alertWidth, alertHeight)
    const gem = new Path2D('M14 5 L18 8 L15.5 20 L14 21 L12.5 20 L10 8 Z M14 25 L17 28 L14 31 L11 28 Z')
    const edge = ctx.createLinearGradient(0, 5, 0, 31)
    edge.addColorStop(0, color('--gold-bright'))
    edge.addColorStop(.45, color('--hud-light'))
    edge.addColorStop(.65, color('--hud-mid'))
    edge.addColorStop(.78, color('--gold-bright'))
    edge.addColorStop(1, color('--hud-mid'))
    ctx.lineJoin = 'round'
    ctx.shadowColor = color('--hud-danger-dark')
    ctx.shadowBlur = 4 * (window.devicePixelRatio || 1)
    ctx.strokeStyle = color('--ink')
    ctx.lineWidth = 4
    ctx.stroke(gem)
    ctx.shadowBlur = 0
    ctx.strokeStyle = edge
    ctx.lineWidth = 1.7
    ctx.stroke(gem)
    const face = ctx.createLinearGradient(10, 8, 15, 17)
    face.addColorStop(0, color('--hud-danger-light'))
    face.addColorStop(.8, color('--hud-danger'))
    ctx.fillStyle = face
    ctx.fill(gem)
    ctx.fillStyle = color('--hud-danger-dark')
    ctx.fill(new Path2D('M14 10 L18 8 L15.5 20 L14 21 Z M14 28 L17 28 L14 31 L11 28 Z'))
    ctx.fillStyle = color('--hud-danger-light')
    ctx.fill(new Path2D('M14 5 L18 8 L14 10 L10 8 Z M14 25 L14 28 L11 28 Z'))
    return canvas
}

// Keep the bronze rim and reflections out of the per-actor drawing loop.
function createHealthBars() {
    const theme = getComputedStyle(document.documentElement)
    const color = (token: string) => theme.getPropertyValue(token).trim()
    const {canvas: frame, ctx} = createOverlayRaster(barWidth, barHeight)
    const bronze = ctx.createLinearGradient(0, 0, barWidth, 0)
    bronze.addColorStop(0, color('--hud-light'))
    bronze.addColorStop(.14, color('--hud-mid'))
    bronze.addColorStop(.5, color('--hud-shadow'))
    bronze.addColorStop(.86, color('--hud-mid'))
    bronze.addColorStop(1, color('--hud-light'))
    ctx.fillStyle = color('--ink')
    ctx.beginPath()
    ctx.roundRect(0, 0, barWidth, barHeight, 4)
    ctx.fill()
    ctx.strokeStyle = bronze
    ctx.beginPath()
    ctx.roundRect(1.5, 1.5, barWidth - 3, barHeight - 3, 2.5)
    ctx.stroke()

    function makeFill(tone: string) {
        const {canvas, ctx} = createOverlayRaster(fillWidth, fillHeight)
        const liquid = ctx.createLinearGradient(0, 0, 0, fillHeight)
        liquid.addColorStop(0, color(tone + '-light'))
        liquid.addColorStop(.38, color(tone))
        liquid.addColorStop(1, color(tone + '-dark'))
        ctx.beginPath()
        ctx.roundRect(0, 0, fillWidth, fillHeight, 2)
        ctx.fillStyle = liquid
        ctx.fill()
        const glint = ctx.createLinearGradient(0, 0, fillWidth, 0)
        glint.addColorStop(0, color('--shadow-soft'))
        glint.addColorStop(.94, 'transparent')
        glint.addColorStop(1, color('--glint'))
        ctx.fillStyle = glint
        ctx.fill()
        return canvas
    }

    return {frame, friendly: makeFill('--hud-hp'), enemy: makeFill('--hud-danger'), dpr: window.devicePixelRatio || 1}
}

export class OverlayIndicators {
    private bars!: ReturnType<typeof createHealthBars>
    animatedHpBars = new WeakMap<object, AnimatedHpBar>()
    monsterAggroAlerts = new Map<number, {worldId: number, startedAt: number}>()
    private aggroAlertIcon!: HTMLCanvasElement

    constructor(private readonly view: OverlayCanvasView) {}

    initialize() {
        this.bars = createHealthBars()
        this.aggroAlertIcon = createAggroIcon()
    }

    reset() {
        this.monsterAggroAlerts.clear()
        this.animatedHpBars = new WeakMap<object, AnimatedHpBar>()
    }

    addMonsterAggroAlert(data: MonsterAggroAlertData) {
        if (data.worldId !== MyPlayer.worldId) return
        this.monsterAggroAlerts.set(data.id, {worldId: data.worldId, startedAt: Date.now()})
    }

    renderMonsterAggroAlerts(time: number) {
        if (!this.monsterAggroAlerts.size) return
        const ctx = this.view.ctx!
        const dpr = window.devicePixelRatio || 1
        if (this.aggroAlertIcon.width !== Math.ceil(alertWidth * dpr)) this.aggroAlertIcon = createAggroIcon()
        ctx.save()
        for (const [id, alert] of this.monsterAggroAlerts) {
            const age = Math.max(0, time - alert.startedAt)
            const monster = MonsterManager.monsters.get(id)
            if (age >= 5000 || alert.worldId !== MyPlayer.worldId || monster?.killedTime || (monster && monster.hpPercent <= 0)) {
                this.monsterAggroAlerts.delete(id)
                continue
            }
            if (!monster || !MonsterManager.visibleMonsters.has(id)) continue
            const pos = monster.getNameTextNodeScreenPosition()
            if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) continue
            // A single lift on acquisition, then hold still even when several monsters aggro together.
            const lift = age < 320 ? Math.sin(Math.PI * age / 320) : 0
            const scale = 1 + .12 * lift
            const width = alertWidth * scale
            const height = alertHeight * scale
            const nameSpace = monster.nameDisplayTime > time ? this.view.fontSize * Math.min(1, (monster.nameDisplayTime - time) / 140) : 0
            const x = Math.round((pos.x - width / 2) * dpr) / dpr
            const y = Math.round((pos.y - nameSpace - 6 - height - 4 * lift) * dpr) / dpr
            ctx.globalAlpha = (.92 + .08 * lift) * Math.min(1, (5000 - age) / 600)
            ctx.drawImage(this.aggroAlertIcon, x, y, width, height)
        }
        ctx.restore()
    }

    renderDamagedBars(time: number) {
        if (this.bars.dpr !== (window.devicePixelRatio || 1)) this.bars = createHealthBars()
        MonsterManager.monsters.forEach((monster) => {
            if (!MonsterManager.visibleMonsters.has(monster.id)) {
                return
            }
            const displayedPercent = this.getAnimatedHpPercent(monster, monster.hpPercent, time)
            if (monster.hpPercent < 100 || displayedPercent < 99.95) {
                const pos = monster.getNameTextNodeScreenPosition()
                if (pos) {
                    this.renderDamagedBar(pos, displayedPercent, monster.getRelationToMyPlayer() === 'ENEMY')
                }
            }
        })

        CharacterManager.characters.forEach((char) => {
            if (!CharacterManager.visibleCharacters.has(char.id)) {
                return
            }
            const displayedPercent = this.getAnimatedHpPercent(char, char.hpPercent, time)
            if (char.hpPercent < 100 || displayedPercent < 99.95) {
                const pos = char.getNameTextNodeScreenPosition()
                if (pos) {
                    this.renderDamagedBar(pos, displayedPercent, char.getRelationToMyPlayer() === 'ENEMY')
                }
            }
        })

        const displayedMyHpPercent = this.getAnimatedHpPercent(MyPlayer.myChar, MyPlayer.myChar.hpPercent, time)
        if (MyPlayer.myChar.hpPercent < 99 || displayedMyHpPercent < 99.95) {
            const pos = MyPlayer.myChar.getNameTextNodeScreenPosition()
            if (pos) {
                this.renderDamagedBar(pos, displayedMyHpPercent, false)
            }
        }

    }

    getAnimatedHpPercent(target: object, hpPercent: number, time: number) {
        const numericHpPercent = Number(hpPercent)
        const targetPercent = Number.isFinite(numericHpPercent) ? Math.max(0, Math.min(100, numericHpPercent)) : 100
        let state = this.animatedHpBars.get(target)
        if (state && state.lastSeenAt + 15000 < time) {
            this.animatedHpBars.delete(target)
            state = undefined
        }
        if (!state) {
            if (targetPercent >= 100) {
                return targetPercent
            }
            state = {
                displayedPercent: 100,
                lastUpdatedAt: time,
                lastSeenAt: time,
            }
            this.animatedHpBars.set(target, state)
            return state.displayedPercent
        }

        const elapsed = Math.max(0, Math.min(100, time - state.lastUpdatedAt))
        const progress = 1 - Math.exp(-elapsed / 65)
        const nextPercent = state.displayedPercent + (targetPercent - state.displayedPercent) * progress

        state.displayedPercent = Math.abs(targetPercent - nextPercent) < 0.05 ? targetPercent : nextPercent
        state.lastUpdatedAt = time
        state.lastSeenAt = time
        return state.displayedPercent
    }

    renderDamagedBar(pos: Vector3, percent: number, enemy: boolean) {
        if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(percent)) {
            return
        }

        const ctx = this.view.ctx!
        const {frame, friendly, enemy: hostile, dpr} = this.bars
        const x = Math.round((pos.x - barWidth / 2) * dpr) / dpr
        const y = Math.round((pos.y + 1 - barHeight / 2) * dpr) / dpr
        ctx.drawImage(frame, x, y, barWidth, barHeight)
        if (percent > 0) {
            const width = Math.max(1, fillWidth * percent / 100)
            ctx.drawImage(enemy ? hostile : friendly, x + rim, y + rim, width, fillHeight)
        }
    }
}
