import { t } from '@/i18n'
import { Vector3 } from '@babylonjs/core'
import { type MapBlock, WorldDataManager } from '@/data/worldDataManager'
import { GMManager, GmTabs } from '@/gm/GM'
import { MyPlayer } from '@/data/myPlayer'
import { StoryManager } from '@/data/storyManager'
import { ViewportManager } from '@/utils/viewport'
import { WeaponTags } from '@/data/items/item'
import { Controller } from '@/controlls/controller'
import { containerTitleKey } from '@/data/containerManager'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { staticContainers } from '@game/world/statics/staticContainers'
import { SPIDER_NEST_STATIC_ID } from '@game/world/statics/spiderNest'
import { GuiButtonsManager } from '@/gui/guiButtonsManager'

export const WorldObjectLabels = {
    labelPosition: new Vector3(0, 0, 0),

    onFrame(ctx: CanvasRenderingContext2D) {
        this.drawOres(ctx)
        const hit = Controller.hoveredInteraction
        if (!hit || Controller.hoverWorldId !== MyPlayer.worldId || MyPlayer.isDead.value || MyPlayer.worldTransitionPending
            || StoryManager.blocked.value || StoryManager.interactionBlocked.value) return
        const pos = this.labelPosition
        let key: string
        switch (hit.kind) {
            case 'prop': {
                const {prop} = hit
                const model = staticContainers.get(prop.type)
                if (model) {
                    if (typeof prop.status?.containerId !== 'string') return
                    key = containerTitleKey(model.style)
                } else {
                    if (!GuiButtonsManager.isPlankPileAvailable(prop.position)) return
                    key = 'worldObjects.plankPile'
                }
                pos.set(prop.renderPosition.x, hit.top, prop.renderPosition.z)
                break
            }
            case 'nest': {
                const {nest} = hit
                if (!StoryManager.mineNestTargets.includes(nest)) return
                key = nest.type === SPIDER_NEST_STATIC_ID ? 'worldObjects.spiderNest' : 'worldObjects.ratNest'
                pos.set(nest.centerX, hit.top, nest.centerZ)
                break
            }
            case 'remains':
                if (!StoryManager.missingPrisonerTarget) return
                key = 'worldObjects.tomasVale'
                pos.set(hit.x, hit.top, hit.z)
                break
            case 'stone':
                if (!StaticsManager.stoneObstacles?.visible.has(hit.stone)) return
                key = 'worldObjects.stone'
                Vector3.TransformCoordinatesFromFloatsToRef(0, 1, 0, hit.stone.bodyMatrix, pos)
                break
            case 'signpost':
                key = 'signpost.title'
                pos.copyFrom(hit.signpost.renderPosition)
                pos.y += hit.signpost.height
                break
        }
        pos.y += 0.35
        ctx.save()
        this.setLabelStyle(ctx)
        this.drawLabel(ctx, t(key))
        ctx.restore()
    },

    setLabelStyle(ctx: CanvasRenderingContext2D) {
        ctx.font = 'bold 13px "Roboto", Arial, sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.lineWidth = 3
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)'
        ctx.fillStyle = '#ffd45a'
    },

    drawOres(ctx: CanvasRenderingContext2D) {
        const char = MyPlayer.myChar
        if (!char || !GMManager.indoorTerrain.value || !StoryManager.oreMiningAvailable || !ViewportManager.visibleTileOffsets.length) return
        const showGmValues = char.className === 'GM' && GMManager.gmPanelVisible.value && GMManager.tab === GmTabs.TERRAIN_EDIT
        const hovered = Controller.hoveredCavernTile
        const showUnderfoot = char.gatheringTool === 'M' || char.getWeapon()?.hasWeaponTag(WeaponTags.PICKAXE)
        const showHover = hovered.worldId === MyPlayer.worldId
        if (!showGmValues && !showUnderfoot && !showHover) return

        const blockMap = WorldDataManager.getBlockMap()
        const position = char.getPositionRounded()
        const underfoot = showUnderfoot ? blockMap[position.x]?.[position.z] : undefined
        const pointed = showHover ? blockMap[hovered.x]?.[hovered.z] : undefined
        if (!showGmValues && !underfoot?.deposit && !pointed?.deposit) return

        ctx.save()
        this.setLabelStyle(ctx)

        if (showGmValues) {
            for (const tile of ViewportManager.visibleTileOffsets) {
                const x = position.x + tile.x
                const z = position.z + tile.z
                this.drawOre(ctx, blockMap[x]?.[z], x, z, true)
            }
        } else {
            this.drawOre(ctx, underfoot, position.x, position.z, false)
            if (pointed !== underfoot) this.drawOre(ctx, pointed, hovered.x, hovered.z, false)
        }

        ctx.restore()
    },

    drawOre(ctx: CanvasRenderingContext2D, block: MapBlock | undefined, x: number, z: number, gm: boolean) {
        if (!block?.deposit) return
        this.labelPosition.set(x, block.totalHeight + 0.35, z)
        this.drawLabel(ctx, gm ? block.deposit.name : t(`items.resources.${block.deposit.key}`))
    },

    drawLabel(ctx: CanvasRenderingContext2D, label: string) {
        const screenPosition = ViewportManager.getPositionOnScreen(this.labelPosition)
        if (!screenPosition) return
        ctx.strokeText(label, screenPosition.x, screenPosition.y)
        ctx.fillText(label, screenPosition.x, screenPosition.y)
    },
}
