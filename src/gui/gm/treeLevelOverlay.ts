import { Vector3 } from '@babylonjs/core'
import { TreeManager } from '@/babylon/world/treeManager'
import { TREE_SPECIES_BY_TYPE } from '@/babylon/world/trees/treeSpecies'
import { getLocale, t } from '@/i18n'
import { GMManager, GmTabs } from '@/gm/GM'
import { MyPlayer } from '@/data/myPlayer'
import { ViewportManager } from '@/utils/viewport'
import { WeaponTags } from '@/data/items/item'

const names = new Map<number, string>()
let namesLocale: string | undefined

export const TreeLevelOverlay = {
    labelPosition: new Vector3(),

    onFrame(ctx: CanvasRenderingContext2D) {
        const char = MyPlayer.myChar
        const showGmValues = char?.className === 'GM' && GMManager.gmPanelVisible.value && GMManager.tab === GmTabs.BIOME_EDIT
        if (!showGmValues && char?.gatheringTool !== 'L' && !char?.getWeapon()?.hasWeaponTag(WeaponTags.GREAT_AXE)) return
        if (namesLocale !== getLocale()) {
            namesLocale = getLocale()
            for (const [type, species] of TREE_SPECIES_BY_TYPE) names.set(type, t(`trees.${species}`))
        }

        ctx.save()
        ctx.font = 'bold 13px "Roboto", Arial, sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.lineWidth = 3
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)'
        ctx.fillStyle = '#ffd45a'

        for (const tree of TreeManager.visibleTrees) {
            if (tree.level <= 1) continue
            this.labelPosition.copyFrom(tree.position)
            this.labelPosition.y += tree.visualHeight
            const screenPosition = ViewportManager.getPositionOnScreen(this.labelPosition)
            if (!screenPosition) continue
            const label = names.get(tree.type)!
            ctx.strokeText(label, screenPosition.x, screenPosition.y)
            ctx.fillText(label, screenPosition.x, screenPosition.y)
        }
        ctx.restore()
    },
}
