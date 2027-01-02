import {ref} from 'vue'
import type {ContainerModel} from '@game/world/statics/staticContainers'
import {Item} from '@/data/items/item'
import {InventoryManager} from '@/data/inventoryManager'
import {Connector} from '@/network/connector'
import type {ContainerStateData, ItemTO} from '@/network/messageIfs'
import {ContainerActionMsg, ContainerOpenMsg} from '@/network/messages'

export function containerTitleKey(style: ContainerModel['style']) {
    return style === 'barrel' ? 'container.barrel'
        : style === 'rough' || style === 'braced' ? 'container.crate' : 'container.chest'
}

export const ContainerManager = {
    containerId: null as string | null,
    items: [] as Item[],
    capacity: 100,
    lootOnly: false,

    titleKey: ref('container.barrel'),

    open(containerId: string, style: ContainerModel['style']) {
        this.titleKey.value = containerTitleKey(style)
        this.containerId = containerId
        this.items = []
        this.lootOnly = false
        this.emitUpdated()
        Connector.sendMessage(new ContainerOpenMsg(containerId))
    },

    action(action: string, itemId: number, splitCount?: number) {
        if (this.containerId && (!this.lootOnly || action === 'WITHDRAW')) {
            Connector.sendMessage(new ContainerActionMsg(this.containerId, action, itemId, splitCount))
        }
    },

    replaceState(data: ContainerStateData) {
        if (!data.open && data.containerId !== this.containerId) {
            return
        }
        this.containerId = data.containerId
        this.items = (data.items || []).map((item: ItemTO) => Item.fromData(item))
        this.capacity = Number.isInteger(data.capacity) ? data.capacity : 100
        this.lootOnly = data.lootOnly === true
        this.items.sort((first, second) => InventoryManager.compareItemsForDisplay(first, second))
        this.emitUpdated()
        if (data.open) {
            window.dispatchEvent(new CustomEvent('ui:open-container'))
        }
    },

    close() {
        this.containerId = null
        this.items = []
        this.capacity = 100
        this.lootOnly = false
        this.emitUpdated()
    },

    canMergeResourceItem(item: Item | null | undefined): boolean {
        return InventoryManager.canMergeResourceItem(item, this.items)
    },

    emitUpdated() {
        window.dispatchEvent(new CustomEvent('ui:container-updated'))
    },
}
