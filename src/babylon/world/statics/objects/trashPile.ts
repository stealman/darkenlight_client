import { Vector2, Vector3 } from '@babylonjs/core'
import { normalizeTrashPile, TRASH_PILE_STATIC_ID, type TrashPileMetadata } from '@game/world/statics/trashPile'
import { BaseStaticObject } from './baseStaticObject'

export class TrashPile extends BaseStaticObject {
    declare status: ReturnType<typeof normalizeTrashPile>

    constructor(position: Vector3, metadata?: TrashPileMetadata) {
        super(TRASH_PILE_STATIC_ID, position, 0, Vector2.Zero(), null)
        this.status = normalizeTrashPile(metadata)
    }

    render() {} // TrashPileBatches submits the visible piles together.
}
