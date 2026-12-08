import { Vector2, Vector3 } from '@babylonjs/core'
import { normalizeSpiderNest, SPIDER_NEST_STATIC_ID, type SpiderNestMetadata } from '@game/world/statics/spiderNest'
import { BaseStaticObject } from './baseStaticObject'

export class SpiderNest extends BaseStaticObject {
    declare status: ReturnType<typeof normalizeSpiderNest>

    constructor(position: Vector3, metadata?: SpiderNestMetadata) {
        super(SPIDER_NEST_STATIC_ID, position, 0, Vector2.Zero(), null)
        this.status = normalizeSpiderNest(metadata)
        this.renderPosition.x += this.status.offsetX
        this.renderPosition.z += this.status.offsetZ
    }

    render() {} // SpiderNestBatches submits the visible nests together.
}
