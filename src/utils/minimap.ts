import { EXPLORATION_BLOCK_SIZE, MapExploration, type MapExplorationData } from '@game/world/mapExploration'
import { ref } from 'vue'
import { WorldDataManager } from '@/data/worldDataManager'
import { MyPlayer } from '@/data/myPlayer'
import { WorldAreaManager } from '@/data/worldAreaManager'
import { TooltipOverlayContent, TooltipOverlayManager } from '@/gui/tooltipOverlayManager'
import { getLocale, t } from '@/i18n'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { MonsterManager } from '@/babylon/monsters/monsterManager'
import { NpcManager } from '@/babylon/npc/npcManager'
import { TerrainManager } from '@/babylon/world/terrainManager'
import { Lights } from '@/babylon/scene/lights'
import { PartyManager } from '@/data/partyManager'
import { StoryManager } from '@/data/storyManager'
import { getRelationColor } from '@/gui/combatColors'
import { getQuestMarkerColor, QUEST_MARKER_STAR } from '@/gui/questMarkers'
import { MinimapTerrainLayer } from './minimapTerrainLayer'
import { Settings } from '@/settings/settings'

const countFormat = {cs: new Intl.NumberFormat('cs'), en: new Intl.NumberFormat('en')}
export const miniMapFps = ref('')
export const miniMapRenderStats = ref('')
export const miniMapUnfreezeCount = ref('0')

export const MiniMap = {
    tooltipOwnerKey: 'mini-map' as string,
    terrain: null as MinimapTerrainLayer | null,
    exploration: new MapExploration(),
    canvasSize: 100,
    viewSize: 100,
    fpsInfo: '-' as string,
    positionInfo: '-' as string,

    environmentType: 'outdoor' as 'outdoor' | 'indoor',
    dungeonEntranceColor: '#a484c1' as string,
    partyMarkerColor: '' as string,
    hasMonsterMarkers: false,
    exitQuestMarkerColor: '' as string,

    setEnvironmentType(environmentType?: string | null) {
        this.environmentType = environmentType === 'indoor' ? 'indoor' : 'outdoor'
    },

    restoreExploration(saved?: MapExplorationData) {
        this.exploration = new MapExploration(saved)
    },

    initialize() {
        miniMapFps.value = ''
        miniMapRenderStats.value = ''
        miniMapUnfreezeCount.value = '0'
        this.terrain = new MinimapTerrainLayer(() => this.updateMiniMap())

        const theme = getComputedStyle(document.documentElement)
        const accentPurple = theme.getPropertyValue('--ui-accent-purple').trim()
        this.partyMarkerColor = theme.getPropertyValue('--ui-party-marker').trim()
        this.exitQuestMarkerColor = `rgb(${theme.getPropertyValue('--gui-gold').trim()})`
        if (accentPurple) {
            this.dungeonEntranceColor = `rgb(${accentPurple})`
        }

        this.initializeTooltip()
    },

    initializeTooltip() {
        const canvas = document.getElementById('miniMapCanvas') as HTMLCanvasElement | null
        if (!canvas) {
            return
        }

        canvas.onmouseenter = (event) => this.onMouseEnter(event)
        canvas.onmousemove = (event) => this.onMouseMove(event)
        canvas.onmouseleave = () => this.onMouseLeave()
        TooltipOverlayManager.initialize()
    },

    buildTooltipContent(): TooltipOverlayContent {
        const gameTime = Lights.getGameTimeInfo()
        return {
            title: (MyPlayer.myChar && WorldAreaManager.index.getAt(MyPlayer.myChar.pos.x, MyPlayer.myChar.pos.z)?.name) || MyPlayer.worldName || t('settings.miniMapSize'),
            topRightText: t('dayNight.dateTime', {day: gameTime.day, time: gameTime.time}),
            topRightMeta: t(`dayNight.${gameTime.phaseName}`),
            rows: [
                { label: 'FPS', value: this.fpsInfo },
                { label: t('common.position'), value: this.positionInfo },
            ],
        }
    },

    setDebugInfo(fps: number, theoreticalFps: string, activeMeshesMs: number, positionInfo: string,
        drawCalls: number, activeFaces: number, unfreezeCount: number) {
        const fpsInfo = `${fps} | ${theoreticalFps}`
        miniMapFps.value = fpsInfo
        const format = countFormat[getLocale()]
        miniMapRenderStats.value = `DC ${format.format(drawCalls)} | AF ${format.format(activeFaces)}`
        miniMapUnfreezeCount.value = format.format(unfreezeCount)
        this.fpsInfo = `${fpsInfo} | AM ${activeMeshesMs.toFixed(2)}ms`
        this.positionInfo = positionInfo

        if (TooltipOverlayManager.isVisibleFor(this.tooltipOwnerKey)) {
            TooltipOverlayManager.refresh(this.buildTooltipContent())
        }
    },

    onMouseEnter(event: MouseEvent) {
        if (TooltipOverlayManager.pinned) {
            return
        }

        TooltipOverlayManager.showFromEvent({
            ownerKey: this.tooltipOwnerKey,
            event,
            content: this.buildTooltipContent(),
        })
    },

    onMouseMove(event: MouseEvent) {
        TooltipOverlayManager.moveFromEvent(this.tooltipOwnerKey, event)
    },

    onMouseLeave() {
        TooltipOverlayManager.hideOwnerIfNotPinned(this.tooltipOwnerKey)
    },

    redrawMapChunk(chunk: {x: number, z: number, blockMap: string[][]}, complete: boolean) {
        const world = WorldDataManager.worldDataMap.get(MyPlayer.worldId)
        if (!world) return
        const width = complete ? world.worldSize : chunk.blockMap.length
        const depth = complete ? world.worldSize : chunk.blockMap[0]?.length ?? 0
        this.terrain?.invalidate(world, complete ? 0 : chunk.x, complete ? 0 : chunk.z, width, depth)
        this.updateMiniMap()
    },

    redrawMapChanges(worldId: number, changes: readonly {x: number, z: number}[]) {
        const world = WorldDataManager.worldDataMap.get(worldId)
        if (worldId !== MyPlayer.worldId || !world) return
        for (const {x, z} of changes) this.terrain?.invalidate(world, x, z, 1, 1)
        this.updateMiniMap()
    },

    updateMiniMap(onlyOnChange = false) {
        const character = MyPlayer.myChar
        const worldId = MyPlayer.worldId
        const world = WorldDataManager.worldDataMap.get(worldId)
        if (!character || MyPlayer.worldTransitionPending || !world || !this.terrain) return
        const position = character.pos
        const showFullMap = character.className === 'GM'
        const discovered = !showFullMap && this.exploration.reveal(worldId, world.worldSize, position.x, position.z)
        // Exploration must continue even when the map is hidden.
        if (!Settings.hud.minimap) return
        const hasMonsters = MonsterManager.monsters.size > 0
        // Refresh moving mobs and clear the last dot even when the player stands still.
        if (onlyOnChange && !discovered && !hasMonsters && !this.hasMonsterMarkers) return

        const canvas = document.getElementById('miniMapCanvas') as HTMLCanvasElement | null
        const context = canvas?.getContext('2d')
        if (!canvas || !context) return

        const size = this.canvasSize, center = size / 2
        if (canvas.width !== size) canvas.width = size
        if (canvas.height !== size) canvas.height = size
        const indoor = this.environmentType === 'indoor'
        const view = this.viewSize * (indoor ? 0.68 : 1)
        const scale = size / view
        const radius = view * Math.SQRT1_2
        // The extra half pixel places a whole-number world position at the tile center.
        const sourceX = position.z + 0.5 - radius
        const sourceY = position.x + 0.5 - radius
        const rotation = -3 * Math.PI / 4

        this.terrain.setWorld(world, indoor, indoor ? null : TerrainManager.seaWaterLevel)
        this.terrain.paintView(sourceY - 1, sourceX - 1, 2 * radius + 2)

        context.fillStyle = '#101216'
        context.fillRect(0, 0, size, size)
        context.save()
        context.translate(center, center)
        context.rotate(rotation)
        context.scale(scale, scale)
        context.translate(-position.z - 0.5, -position.x - 0.5)
        this.terrain.drawWorldEdge(context, sourceX, sourceY, 2 * radius)
        if (!showFullMap) {
            context.fillStyle = this.terrain.starPattern ?? '#070911'
            context.fillRect(0, 0, world.worldSize, world.worldSize)
            this.clipExploredTerrain(context, worldId, world.worldSize, sourceY, sourceX, 2 * radius)
        }
        context.drawImage(this.terrain.canvas, sourceX, sourceY, 2 * radius, 2 * radius,
            sourceX, sourceY, 2 * radius, 2 * radius)
        this.hasMonsterMarkers = hasMonsters
        if (hasMonsters) this.drawMonsters(context, scale, showFullMap)
        context.restore()

        this.drawDungeonEntrances(context, position.z, position.x, rotation, scale, showFullMap)
        this.drawPartyMembers(context, position.z, position.x, rotation, scale)
        this.drawNpcQuestMarkers(context, position.z, position.x, rotation, scale, showFullMap)
        this.drawQuestObjectiveMarkers(context, position.z, position.x, rotation, scale)

        context.beginPath()
        context.arc(center, center, Math.max(2.5, 2 * scale), 0, Math.PI * 2)
        context.lineWidth = 2
        context.strokeStyle = '#291d1b'
        context.stroke()
        context.fillStyle = getRelationColor('ALLY')
        context.fill()
    },

    clipExploredTerrain(context: CanvasRenderingContext2D, worldId: number, worldSize: number, x: number, z: number, span: number) {
        const block = EXPLORATION_BLOCK_SIZE
        const minX = Math.floor(Math.max(0, x) / block) * block
        const minZ = Math.floor(Math.max(0, z) / block) * block
        const maxX = Math.min(worldSize, x + span)
        const maxZ = Math.min(worldSize, z + span)
        context.beginPath()
        for (let bx = minX; bx < maxX; bx += block) {
            for (let bz = minZ; bz < maxZ; bz += block) {
                if (!this.exploration.isRevealed(worldId, bx, bz)) continue
                const start = bz
                while (bz + block < maxZ && this.exploration.isRevealed(worldId, bx, bz + block)) bz += block
                context.rect(start, bx, bz + block - start, block)
            }
        }
        // Explored tiles can still be transparent while their terrain is loading.
        context.fillStyle = '#101216'
        context.fill()
        context.clip()
    },

    drawMonsters(context: CanvasRenderingContext2D, scale: number, showFullMap: boolean) {
        const radius = Math.max(1.7 / scale, 1.15)
        context.lineWidth = 1.5 / scale
        context.strokeStyle = '#291d1b'
        for (const monster of MonsterManager.monsters.values()) {
            const {pos} = monster
            if (!showFullMap && !this.exploration.isRevealed(MyPlayer.worldId, Math.round(pos.x), Math.round(pos.z))) continue
            context.beginPath()
            context.arc(pos.z + 0.5, pos.x + 0.5, radius, 0, Math.PI * 2)
            context.stroke()
            context.fillStyle = monster.dangerColor ?? getRelationColor(monster.getRelationToMyPlayer())
            context.fill()
        }
    },

    drawPartyMembers(context: CanvasRenderingContext2D, playerX: number, playerY: number, rotation: number, scale: number) {
        const state = PartyManager.state.value
        if (!state) return
        const size = Math.max(4, Math.round(3 * scale))
        const cos = Math.cos(rotation), sin = Math.sin(rotation)
        context.fillStyle = this.partyMarkerColor
        for (const member of state.members) {
            if (member.id === MyPlayer.myChar.id || member.worldId !== MyPlayer.worldId) continue
            const dx = (member.z - playerX) * scale, dy = (member.x - playerY) * scale
            const x = this.canvasSize / 2 + dx * cos - dy * sin
            const y = this.canvasSize / 2 + dx * sin + dy * cos
            context.fillRect(x - size / 2, y - size / 2, size, size)
        }
    },

    drawDungeonEntrances(context: CanvasRenderingContext2D, playerX: number, playerY: number, mapRotation: number,
        mapScale: number, showFullMap: boolean) {
        const markerSize = Math.max(6, Math.round(9 * mapScale))
        const borderSize = 2
        const halfMarkerSize = markerSize / 2
        const rotationCos = Math.cos(mapRotation)
        const rotationSin = Math.sin(mapRotation)

        for (const obj of StaticsManager.dungeonEntrances) {
            const questTarget = StoryManager.tracksMineExit(MyPlayer.worldId, obj.status.destinationWorldId)
            if (!questTarget && !showFullMap && !this.exploration.isRevealed(MyPlayer.worldId, Math.round(obj.renderPosition.x), Math.round(obj.renderPosition.z))) continue
            const mapX = (obj.renderPosition.z - playerX) * mapScale
            const mapY = (obj.renderPosition.x - playerY) * mapScale
            const screenX = this.canvasSize / 2 + mapX * rotationCos - mapY * rotationSin
            const screenY = this.canvasSize / 2 + mapX * rotationSin + mapY * rotationCos

            const margin = questTarget ? 9 : halfMarkerSize
            if (screenX < -margin || screenX > this.canvasSize + margin
                || screenY < -margin || screenY > this.canvasSize + margin) {
                continue
            }

            if (questTarget) {
                this.drawQuestStar(context, screenX, screenY, this.exitQuestMarkerColor)
                continue
            }

            const left = Math.round(screenX - halfMarkerSize)
            const top = Math.round(screenY - halfMarkerSize)

            context.fillStyle = this.dungeonEntranceColor
            context.fillRect(left, top, markerSize, markerSize)

            context.fillStyle = '#000000'
            context.fillRect(left, top, markerSize, borderSize)
            context.fillRect(left, top, borderSize, markerSize)
            context.fillRect(left + markerSize - borderSize, top, borderSize, markerSize)
        }
    },

    drawNpcQuestMarkers(context: CanvasRenderingContext2D, playerX: number, playerY: number, rotation: number,
        scale: number, showFullMap: boolean) {
        const cos = Math.cos(rotation), sin = Math.sin(rotation)
        const center = this.canvasSize / 2
        for (const marker of StoryManager.npcQuestMarkers.values()) {
            const {x, z} = NpcManager.npcs.get(marker.npcId)?.pos ?? marker
            if (!showFullMap && !this.exploration.isRevealed(MyPlayer.worldId, Math.round(x), Math.round(z))) continue
            const dx = (z - playerX) * scale, dy = (x - playerY) * scale
            const screenX = center + dx * cos - dy * sin
            const screenY = center + dx * sin + dy * cos
            if (screenX < -9 || screenX > this.canvasSize + 9 || screenY < -9 || screenY > this.canvasSize + 9) continue
            this.drawQuestStar(context, screenX, screenY, getQuestMarkerColor(marker.status))
        }
    },

    drawQuestObjectiveMarkers(context: CanvasRenderingContext2D, playerX: number, playerY: number, rotation: number, scale: number) {
        const nests = StoryManager.mineNestTargets
        const target = StoryManager.missingPrisonerMarker ?? StoryManager.lostWandChestMarker
        if (!nests.length && !target) return
        const cos = Math.cos(rotation), sin = Math.sin(rotation)
        const center = this.canvasSize / 2
        context.save()
        context.fillStyle = this.exitQuestMarkerColor
        context.strokeStyle = '#292019'
        context.lineWidth = 1.5
        for (const {centerX, centerZ} of nests) {
            const dx = (centerZ - playerX) * scale, dy = (centerX - playerY) * scale
            const x = center + dx * cos - dy * sin, y = center + dx * sin + dy * cos
            this.drawQuestDiamond(context, x, y)
        }
        if (target) {
            const dx = (target.z - playerX) * scale, dy = (target.x - playerY) * scale
            this.drawQuestDiamond(context, center + dx * cos - dy * sin, center + dx * sin + dy * cos)
        }
        context.restore()
    },

    drawQuestDiamond(context: CanvasRenderingContext2D, x: number, y: number) {
        if (x < -6 || y < -6 || x > this.canvasSize + 6 || y > this.canvasSize + 6) return
        context.beginPath()
        context.moveTo(x, y - 6)
        context.lineTo(x + 6, y)
        context.lineTo(x, y + 6)
        context.lineTo(x - 6, y)
        context.closePath()
        context.fill()
        context.stroke()
        context.beginPath()
        context.moveTo(x, y - 4.5)
        context.lineTo(x + 4.5, y)
        context.lineTo(x, y)
        context.closePath()
        context.save()
        context.fillStyle = 'rgba(255, 255, 255, .28)'
        context.fill()
        context.restore()
    },

    drawQuestStar(context: CanvasRenderingContext2D, x: number, y: number, color: string) {
        context.save()
        context.font = '16px Arial, sans-serif'
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.lineWidth = 2
        context.strokeStyle = '#000000'
        context.fillStyle = color
        context.strokeText(QUEST_MARKER_STAR, x, y)
        context.fillText(QUEST_MARKER_STAR, x, y)
        context.restore()
    },

    updateCanvasSize(size: number, viewSize = size) {
        this.canvasSize = size
        this.viewSize = viewSize
        document.documentElement.style.setProperty('--hud-minimap-size', `${size}px`)
        const canvas = document.getElementById('miniMapCanvas')
        if (canvas) {
            canvas.style.width = `${size}px`
            canvas.style.height = `${size}px`
        }

        this.updateMiniMap()
    }
}
