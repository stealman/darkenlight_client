import {computed, ref, shallowRef} from 'vue'
import {InventoryManager} from '@/data/inventoryManager'
import {bagColumns, bagMinRows, bagRows, fitsBag, layoutInventory, type BagPositions, type BagTile} from '@/gui/bagLayout'

export function useBag(hideOverlay: () => void) {
    const tiles = shallowRef<BagTile[]>([])
    const rows = computed(() => Math.max(bagMinRows, bagRows(tiles.value)))
    const used = computed(() => tiles.value.reduce((sum, t) => sum + t.w * t.h, 0))
    let positions: BagPositions = {}
    let key: string | null = null
    let lastSaved = ''

    function refreshBag(sort = false) {
        const nextKey = InventoryManager.getCharacterStorageKey('BAG')
        if (nextKey !== key) {
            key = nextKey
            positions = {}
            try {
                lastSaved = key ? localStorage.getItem(key) ?? '' : ''
                const saved = JSON.parse(lastSaved || 'null')
                if (saved && typeof saved === 'object') positions = saved
            } catch { /* Invalid preferences must not block opening the inventory. */ }
        }
        tiles.value = layoutInventory(InventoryManager.inventory, sort ? {} : positions)
        positions = Object.fromEntries(tiles.value.map(({id, x, y}) => [id, {x, y}]))
        if (key) {
            try {
                const value = JSON.stringify(positions)
                if (value !== lastSaved) localStorage.setItem(key, value)
                lastSaved = value
            } catch { /* The in-memory arrangement still works when storage is full. */ }
        }
    }

    const ghost = ref<{src: string, x: number, y: number, w: number, h: number}>()
    const target = ref<BagTile>()
    const valid = computed(() => target.value && fitsBag(tiles.value, target.value))
    let origin: {pointer: number, rect: DOMRect, index: number, x: number, y: number, tile: BagTile} | undefined

    function begin(index: number, e: PointerEvent) {
        if (origin || e.button !== 0 || !e.isPrimary) return
        const el = e.currentTarget as HTMLElement
        const rect = el.getBoundingClientRect()
        origin = {index, pointer: e.pointerId, rect, x: e.clientX, y: e.clientY, tile: tiles.value[index]}
        el.setPointerCapture(e.pointerId)
    }
    function move(e: PointerEvent) {
        if (!origin || origin.pointer !== e.pointerId) return
        const {rect, x, y, tile} = origin
        const dx = e.clientX - x, dy = e.clientY - y
        if (!ghost.value && Math.hypot(dx, dy) < 7) return
        const el = e.currentTarget as HTMLElement
        const grid = el.parentElement!
        const view = grid.parentElement!
        if (!ghost.value) hideOverlay()
        const bounds = view.getBoundingClientRect()
        if (e.clientY < bounds.top + 20) view.scrollTop -= 14
        if (e.clientY > bounds.bottom - 20) view.scrollTop += 14
        ghost.value = {src: el.querySelector('img')!.src, x: rect.x + dx, y: rect.y + dy, w: rect.width, h: rect.height}
        const area = grid.getBoundingClientRect()
        const cell = area.width / bagColumns
        const col = Math.round((rect.x + dx - area.x) / cell)
        const row = Math.round((rect.y + dy - area.y) / cell)
        target.value = row + tile.h <= rows.value ? {...tile, x: col, y: row} : undefined
    }
    function cancel() {
        origin = ghost.value = target.value = undefined
    }
    function end(e: PointerEvent, tap: (index: number, event: PointerEvent) => void) {
        if (!origin || origin.pointer !== e.pointerId) return
        const {index, tile} = origin
        const item = InventoryManager.inventory[index]
        if (item?.id === tile.id) {
            const slot = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-equip-slot]')?.dataset.equipSlot
            if (!ghost.value) tap(index, e)
            else if (slot && item.isEquippable() && (slot === item.slotInfo.slot
                || (slot === 'R_RING' && item.slotInfo.slot === 'L_RING'))) {
                InventoryManager.equipItem(item, slot)
            } else if (valid.value && target.value) {
                positions[item.id] = target.value
                refreshBag()
            }
        }
        cancel()
    }
    return {tiles, rows, used, refreshBag, ghost, target, valid, begin, move, end, cancel}
}
