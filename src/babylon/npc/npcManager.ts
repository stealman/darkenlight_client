import type { Guard, Npc } from '@/babylon/npc/npc'
import { ViewportManager } from '@/utils/viewport'
import { MyPlayer } from '@/data/myPlayer'
import { Utils } from '@/utils/utils'
import { TargetingManager } from '@/gui/targettingManager'
import type { NpcActivityData } from '@/network/messageIfs'

let npcModels: typeof import('@/babylon/npc/npc')

export const NpcManager = {
    npcs: new Map<number, Npc>(),
    visibleNpcs: new Set<number>(),
    guards: new Map<number, Guard>(),
    visibleGuards: new Set<number>(),

    async initialize() {
        // NPCs extend Character, which reaches this manager through the renderer.
        npcModels = await import('@/babylon/npc/npc')
        this.npcs = new Map<number, Npc>()
        this.visibleNpcs = new Set<number>()
        this.guards = new Map<number, Guard>()
        this.visibleGuards = new Set<number>()
    },

    async addGuard(data: any) {
        if (this.guards.has(data.id)) {
            const guard = this.guards.get(data.id)!
            this.setNpcPosition(guard, data.x, data.z)
            guard.hpPercent = Number(data.hpp ?? guard.hpPercent)
            await guard.updateAppearance(data.guard)
            return
        }
        const guard = new npcModels.Guard(data)
        this.guards.set(guard.id, guard)
        this.setNpcPosition(guard, data.x, data.z)
        if (data.mv?.length >= 3) {
            this.guardMove([guard.id, data.x, data.z, data.mv[0], data.mv[1], data.mv[2]])
        }
        await guard.createModel(false)
        if (this.guards.get(data.id) !== guard) {
            guard.model?.removeFromScene()
            return
        }
        guard.insideView = this.isNpcVisible(guard)
        if (guard.insideView) {
            await guard.model!.initAsync()
            if (!guard.insideView) guard.model!.removeFromView()
        }
    },

    removeGuard(id: number, dead: boolean) {
        const guard = this.guards.get(id)
        if (!guard) return
        if (dead) {
            guard.clearMovementTarget()
            guard.killedTime = Date.now()
            guard.die()
        } else {
            guard.model?.removeFromScene()
            this.guards.delete(id)
            this.visibleGuards.delete(id)
        }
        if (guard === TargetingManager.selectedTarget) TargetingManager.unselectTarget()
    },

    guardMove(data: number[]) {
        const guard = this.guards.get(data[0])
        if (!guard) return
        this.setNpcPosition(guard, data[1], data[2])
        const angle = Math.atan2(-(data[4] - guard.pos.z), data[3] - guard.pos.x)
        guard.setMovementTarget(data[3], data[4])
        guard.setMoveAngle(angle)
        guard.setActualSpeed(data[5])
        guard.setMoveType('W')
    },

    guardMoveStop(data: readonly [number, number, number, boolean?]) {
        const guard = this.guards.get(data[0])
        if (!guard) return
        this.setNpcPosition(guard, data[1], data[2])
        guard.clearMovementTarget()
        guard.stopMovementLocally()
        if (data[3] === true) guard.model?.snapToParentPosition()
    },

    async addNpc(data: any) {
        if (this.npcs.has(data.id)) {
            await this.npcs.get(data.id)!.changeCharacterAppearance(data)
            const npc = this.npcs.get(data.id)!
            this.applyNpcData(npc, data)
            return
        }

        const npc = new npcModels.Npc(data)
        this.npcs.set(npc.id, npc)
        this.applyNpcData(npc, data)
        await npc.createModel(false)
        if (this.npcs.get(data.id) !== npc) {
            npc.model?.removeFromScene()
            return
        }
        npc.insideView = this.isNpcVisible(npc)
        if (npc.insideView) {
            await npc.model!.initAsync()
            if (!npc.insideView) npc.model!.removeFromView()
        }
    },

    removeNpc(id: number) {
        const npc = this.npcs.get(id)
        if (!npc) {
            return
        }
        npc.model?.removeFromScene()
        this.visibleNpcs.delete(id)
        this.npcs.delete(id)
        if (npc === TargetingManager.selectedTarget) {
            TargetingManager.unselectTarget()
        }
    },

    clearWorld() {
        Array.from(this.npcs.keys()).forEach((id) => this.removeNpc(id))
        Array.from(this.guards.keys()).forEach((id) => this.removeGuard(id, false))
    },

    npcMove(data: number[]) {
        const npc = this.npcs.get(data[0])
        if (!npc) {
            return
        }
        this.setNpcPosition(npc, data[1], data[2])
        const angle = Math.atan2(-(data[4] - npc.pos.z), data[3] - npc.pos.x)
        npc.setMovementTarget(data[3], data[4])
        npc.setMoveAngle(angle)
        npc.setActualSpeed(data[5])
        npc.setMoveType('W')
    },

    npcMoveStop(data: number[]) {
        const npc = this.npcs.get(data[0])
        if (!npc) {
            return
        }
        this.setNpcPosition(npc, data[1], data[2])
        npc.clearMovementTarget()
        npc.stopMovementLocally()
        npc.setLookAngle(data[3] - Math.PI / 4)
    },

    applyNpcActivity(data: NpcActivityData) {
        if (MyPlayer.worldId !== data.worldId) return
        const npc = this.npcs.get(data.id)
        if (!npc) return
        npc.storyPose = data.pose ?? undefined
        npc.canInteract = data.canInteract !== false
        const previousWeapon = npc.equipment.weapon
        const weapon = data.equipment.weapon
        if (previousWeapon?.modelId !== weapon?.modelId || previousWeapon?.materialId !== weapon?.materialId) {
            npc.changeAppearance(npc.bodyType, data.equipment)
        }
    },

    applyNpcData(npc: Npc, data: any) {
        this.setNpcPosition(npc, data.x, data.z)
        npc.name = data.name
        npc.nameKey = data.nameKey
        npc.storyPose = data.storyPose
        npc.canInteract = data.canInteract !== false
        const legacyTitle = data.title ?? ''
        npc.titleCZ = data.titleCZ ?? legacyTitle
        npc.titleEN = data.titleEN ?? legacyTitle
        npc.type = data.type
        npc.changeAppearance(data.bodyType, data.equipment)
        npc.wanderingRange = data.wr ?? 0
        if (data.mv?.length === 3) {
            this.npcMove([npc.id, data.x, data.z, data.mv[0], data.mv[1], data.mv[2]])
        } else {
            npc.clearMovementTarget()
            npc.stopMovementLocally()
            npc.setLookAngle((data.a ?? npc.getLookAngle()) - Math.PI / 4)
        }
    },

    setNpcPosition(npc: Npc, x: number, z: number) {
        npc.pos.x = x
        npc.pos.z = z
        npc.logicYpos = Utils.calculateCharacterYPos(npc.pos.x, npc.pos.z, npc.getBoxSize())
        npc.pos.y = npc.logicYpos
    },

    onFrame(timeRate: number, actualTime: number, frame: number) {
        if (frame % 10 === 3) {
            this.updateVisibleNpcs()
            this.npcs.forEach((npc) => {
                npc.setVisible(this.visibleNpcs.has(npc.id))
            })
            this.visibleGuards.clear()
            this.guards.forEach((guard, id) => {
                if (!guard.killedTime && this.isNpcVisible(guard)) {
                    this.visibleGuards.add(id)
                }
                guard.setVisible(this.visibleGuards.has(id) || guard.killedTime > 0)
            })
        }

        this.npcs.forEach((npc) => {
            npc.onFrame(timeRate, actualTime, false)
        })
        this.guards.forEach((guard, id) => {
            guard.onFrame(timeRate, actualTime, false)
            if (guard.killedTime && actualTime - guard.killedTime > 4000) {
                guard.model?.removeFromScene()
                this.guards.delete(id)
                this.visibleGuards.delete(id)
            }
        })
    },

    updateVisibleNpcs() {
        this.visibleNpcs.clear()
        this.npcs.forEach((npc, id) => {
            if (this.isNpcVisible(npc)) {
                this.visibleNpcs.add(id)
            }
        })
    },

    isNpcVisible(npc: Npc) {
        return npc.getDistanceFromMyPlayer() <= MyPlayer.visibilityRadius && this.isNpcInViewport(npc)
    },

    isNpcInViewport(npc: Npc) {
        return ViewportManager.isPointInVisibleMatrix(Math.floor(npc.pos.x), Math.floor(npc.pos.z), 1, npc.pos.y, 3)
    },

    getNpcOnTile(x: number, z: number): Npc | null {
        for (const npc of this.npcs.values()) {
            if (Math.abs(npc.pos.x - x) < 0.75 && Math.abs(npc.pos.z - z) < 0.75) {
                return npc
            }
        }
        for (const guard of this.guards.values()) {
            if (!guard.killedTime && Math.abs(guard.pos.x - x) < 0.75 && Math.abs(guard.pos.z - z) < 0.75) {
                return guard
            }
        }
        return null
    },

    isPointInNpc(x: number, z: number, size: number): Npc | null {
        const halfSize = size / 2
        for (const npc of this.npcs.values()) {
            if (Math.abs(npc.pos.x - x) < size && Math.abs(npc.pos.z - z) < halfSize + npc.getBoxSize() / 2) {
                return npc
            }
        }
        for (const guard of this.guards.values()) {
            if (!guard.killedTime && Math.abs(guard.pos.x - x) < size && Math.abs(guard.pos.z - z) < halfSize + guard.getBoxSize() / 2) {
                return guard
            }
        }
        return null
    },

    getInteractionNpc(maxDistance: number): Npc | null {
        if (!MyPlayer.myChar) {
            return null
        }

        let closestNpc: Npc | null = null
        let closestDistance = maxDistance
        for (const npc of this.npcs.values()) {
            if (!npc.canInteract) continue
            const distance = npc.getDistanceFromMyPlayer()
            if (npc === TargetingManager.selectedTarget && distance <= maxDistance) return npc
            if (distance <= closestDistance) {
                closestNpc = npc
                closestDistance = distance
            }
        }
        return closestNpc
    }
}
