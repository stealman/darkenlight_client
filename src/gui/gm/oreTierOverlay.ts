import { t } from '@/i18n'
import { Vector3 } from '@babylonjs/core'
import { WorldDataManager } from '@/data/worldDataManager'
import { GMManager, GmTabs } from '@/gm/GM'
import { MyPlayer } from '@/data/myPlayer'
import { StoryManager } from '@/data/storyManager'
import { ViewportManager } from '@/utils/viewport'
import { WeaponTags } from '@/data/items/item'

export const GmOreTierOverlay = {
    underfoot: [{x: 0, z: 0}],
    orePosition: new Vector3(0, 0, 0),

    onFrame(ctx: CanvasRenderingContext2D) {
        const char = MyPlayer.myChar
        const showGmValues = char?.className === 'GM' && GMManager.gmPanelVisible.value && GMManager.tab === GmTabs.TERRAIN_EDIT
        if (!GMManager.indoorTerrain.value || !StoryManager.oreMiningAvailable) return
        if (!showGmValues && !char?.getWeapon()?.hasWeaponTag(WeaponTags.PICKAXE)) {
            return
        }

        const blockMap = WorldDataManager.getBlockMap()
        if (ViewportManager.visibleTileOffsets.length === 0) {
            return
        }

        ctx.save()
        ctx.font = 'bold 13px "Roboto", Arial, sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.lineWidth = 3
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)'
        ctx.fillStyle = '#ffd45a'

        const position = char.getPositionRounded()
        for (const tile of showGmValues ? ViewportManager.visibleTileOffsets : this.underfoot) {
            const x = position.x + tile.x
            const z = position.z + tile.z
            const block = blockMap[x]?.[z]
            if (!block?.deposit) continue

            this.orePosition.set(x, block.totalHeight + 0.35, z)
            const screenPosition = ViewportManager.getPositionOnScreen(this.orePosition)
            if (!screenPosition) {
                continue
            }

            const label = showGmValues ? block.deposit.name : t(`items.resources.${block.deposit.key}`)
            ctx.strokeText(label, screenPosition.x, screenPosition.y)
            ctx.fillText(label, screenPosition.x, screenPosition.y)
        }

        ctx.restore()
    }
}
