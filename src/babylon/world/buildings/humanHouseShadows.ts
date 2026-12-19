import { Matrix, MeshBuilder } from '@babylonjs/core'
import type { Scene, TransformNode, Vector3 } from '@babylonjs/core'
import { createSunShadowGable, SunShadowProxyBatch } from '../sunShadowProxyBatch'
import type { HumanBuildingLayout, HumanHouseLayout } from './humanHouseBatch'
import { HOUSE_DOOR_OPEN_ANGLE } from './humanHouseLayout'

interface HumanBuildingShadow {
    wallStart: number
    wallCount: number
    roof?: number
    doorIndex?: number
}

export class HumanHouseShadows {
    private readonly walls: SunShadowProxyBatch
    private readonly roofs: SunShadowProxyBatch
    private readonly door = Matrix.Identity()
    private readonly hinge = Matrix.Identity()

    constructor(scene: Scene, parent: TransformNode) {
        this.walls = new SunShadowProxyBatch(MeshBuilder.CreateBox('humanHouseShadowBoxes', {size: 1}, scene), parent, true)
        this.roofs = createSunShadowGable(scene, parent, true)
    }

    clear() {
        this.walls.clear()
        this.roofs.clear()
    }

    flush() {
        this.walls.flush()
        this.roofs.flush()
    }

    add(layout: HumanBuildingLayout, origin: Vector3, doorProgress: number): HumanBuildingShadow {
        const wallStart = this.walls.length
        if ('shadowBoxes' in layout) {
            const place = Matrix.Translation(origin.x, origin.y, origin.z)
            for (const matrix of layout.shadowBoxes) this.walls.add(matrix.multiply(place))
            return {wallStart, wallCount: layout.shadowBoxes.length}
        }
        const {width, depth, yaw, eaveY, ridgeY, roofLength, chimney, door, win} = layout
        const left = -width / 2, right = width / 2, front = depth / 2
        const thickness = 0.24
        const top = eaveY - 0.12
        const yawMatrix = Matrix.RotationY(yaw)
        const place = yawMatrix.multiply(Matrix.Translation(origin.x, origin.y, origin.z))
        const roof = this.roofs.length
        const box = (x1: number, x2: number, y1: number, y2: number, z: number, d = thickness) => {
            this.walls.add(Matrix.Scaling(x2 - x1, y2 - y1, d)
                .setTranslationFromFloats((x1 + x2) / 2, (y1 + y2) / 2, z).multiply(place))
        }
        box(left, right, 0, top, -front)
        for (const side of [left, right]) box(side - thickness / 2, side + thickness / 2, 0, top, 0, depth)

        const doorLeft = door.x - door.width / 2, doorRight = door.x + door.width / 2
        const winLeft = win.x - win.width / 2, winRight = win.x + win.width / 2
        box(left, doorLeft, 0, top, front)
        box(doorLeft, doorRight, door.y + door.height, top, front)
        box(doorRight, winLeft, 0, top, front)
        box(winLeft, winRight, 0, win.y, front)
        box(winLeft, winRight, win.y + win.height, top, front)
        box(winRight, right, 0, top, front)
        this.roofs.add(Matrix.Scaling(roofLength, ridgeY - top + 0.08, depth + layout.overhang * 2)
            .multiply(yawMatrix).setTranslationFromFloats(origin.x, origin.y + top, origin.z))
        if (chimney) this.walls.add(Matrix.Scaling(0.62, chimney.height, 0.62)
            .setTranslationFromFloats(origin.x + chimney.center.x, origin.y + chimney.center.y, origin.z + chimney.center.z))
        if (layout.detailShadows.length) {
            const translate = Matrix.Translation(origin.x, origin.y, origin.z)
            for (const matrix of layout.detailShadows) this.walls.add(matrix.multiply(translate))
        }

        const doorIndex = this.walls.length
        this.walls.add(this.doorMatrix(layout, origin, doorProgress))
        return {wallStart, wallCount: this.walls.length - wallStart, roof, doorIndex}
    }

    animateDoor(index: number, layout: HumanHouseLayout, origin: Vector3, progress: number) {
        this.walls.set(index, this.doorMatrix(layout, origin, progress))
    }

    raise({wallStart, wallCount, roof}: HumanBuildingShadow, height: number) {
        this.walls.raise(wallStart, wallCount, height)
        if (roof !== undefined) this.roofs.raise(roof, 1, height)
    }

    private doorMatrix({door, leafWidth, doorHinge, yaw}: HumanHouseLayout, origin: Vector3, progress: number) {
        Matrix.RotationYToRef(yaw + progress * HOUSE_DOOR_OPEN_ANGLE, this.hinge)
        this.hinge.setTranslationFromFloats(origin.x + doorHinge.x, origin.y + doorHinge.y, origin.z + doorHinge.z)
        Matrix.ScalingToRef(leafWidth, door.height - 0.05, 0.093, this.door)
        this.door.setTranslationFromFloats(leafWidth / 2, door.y + door.height / 2, 0)
        return this.door.multiplyToRef(this.hinge, this.door)
    }
}
