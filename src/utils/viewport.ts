import { Frustum, Matrix, Vector3, Viewport } from '@babylonjs/core'
import { Renderer } from '@/babylon/scene/renderer'
import { MiniMap } from '@/utils/minimap'
import { MyPlayer } from '@/data/myPlayer'
import { Settings } from '@/settings/settings'

const cameraSpacePosition = new Vector3()
const projectionViewport = new Viewport(0, 0, 1, 1)

export const ViewportManager = {
    viewPortInitialized: false,
    visibleTileOffsets: [] as Vector3[],
    visibilityMatrix: [],
    visibilityMatricesByHeight: [] as boolean[][][],
    matrixSizeBonus: 4,
    yOffset: 6,
    downwardHeightLayers: 6,

    minX: 0,
    maxX: 0,
    minZ: 0,
    maxZ: 0,

    viewportWidth: 0,
    viewportHeight: 0,
    renderWidth: 0,
    renderHeight: 0,

    getScreenPosition(mesh) {
        if (Renderer.scene == null || Renderer.camera == null || Renderer.engine == null) {
            return new Vector3(0, 0, 0)
        }

        Renderer.camera.viewport.toGlobalToRef(this.viewportWidth, this.viewportHeight, projectionViewport)
        return Vector3.Project(
            mesh.getAbsolutePosition(),
            Matrix.IdentityReadOnly,
            Renderer.scene.getTransformMatrix(),
            projectionViewport
        )
    },

    updateHudProfile() {
        const {dataset} = document.getElementById('app')!
        dataset.device = Settings.deviceType
        dataset.detail = Settings.detailLevel.name
    },

    updateHudSize() {
        const base = {DESKTOP: 150, TABLET: 120, PHONE: 80}[Settings.deviceType]
        MiniMap.updateCanvasSize(Math.round(base * Settings.miniMapSize / 50), base)
    },

    onResize(force = true) {
        const canvasBounds = Renderer.canvas?.getBoundingClientRect()
        const width = canvasBounds?.width || window.innerWidth
        const height = canvasBounds?.height || window.innerHeight
        // A small viewport can scale the selected HUD, never change the control profile.
        const style = document.getElementById('app')!.style
        style.setProperty('--hud-fit', String(Math.min(1, width / 1330, height / 560)))
        style.setProperty('--tablet-fit', String(Math.min(1, width / 1024, height / 560)))
        style.setProperty('--phone-fit', String(Math.min(1, width / 740, height / 360)))
        const renderWidth = Renderer.engine?.getRenderWidth() ?? 0
        const renderHeight = Renderer.engine?.getRenderHeight() ?? 0
        const changed = force || width !== this.viewportWidth || height !== this.viewportHeight
            || renderWidth !== this.renderWidth || renderHeight !== this.renderHeight
        if (changed) this.viewPortInitialized = false
        this.viewportWidth = width
        this.viewportHeight = height
        this.renderWidth = renderWidth
        this.renderHeight = renderHeight
        return changed
    },

    isPointInVisibleMatrix(x, z, tolerance = 0, worldY: number | null = null, positiveXInset = 0,
        center?: {x: number, y: number, z: number}) {
        if (!this.viewPortInitialized) {
            return false
        }

        const originX = center?.x ?? Math.round(MyPlayer.myChar.pos.x)
        const originZ = center?.z ?? Math.round(MyPlayer.myChar.pos.z)
        let heightLayer = 0
        if (worldY != null) {
            const originY = center?.y ?? Math.round(MyPlayer.myChar.pos.y)
            heightLayer = Math.min(this.downwardHeightLayers, Math.max(0, Math.round(originY - worldY)))
        }
        const visibilityMatrix = this.visibilityMatricesByHeight[heightLayer] || this.visibilityMatrix
        x -= originX
        z -= originZ

        // Positive world X projects towards the fog-heavy upper-right part of
        // the isometric view. Selected expensive renderers can move their
        // lookup farther into that edge to stop rendering a few tiles sooner.
        if (positiveXInset > 0 && x > 0) {
            x += positiveXInset
        }

        if (x < this.minX || x > this.maxX || z < this.minZ || z > this.maxZ) {
            return false
        }

        if (!visibilityMatrix[x][z]) {
            if (tolerance === 0) {
                return false
            }

            // Approximate both x and z to the zero by given tolerance and check again
            const xAppr = x < 0 ? x + tolerance : x - tolerance
            const zAppr = z < 0 ? z + tolerance : z - tolerance
            if (!visibilityMatrix[xAppr][zAppr]) {
                return false
            }
        }

        return true
    },

    isPointNearVisibleBounds(x: number, z: number, distance: number) {
        if (!this.viewPortInitialized) {
            return false
        }

        const pos = MyPlayer.myChar.pos
        const relativeX = x - Math.round(pos.x)
        const relativeZ = z - Math.round(pos.z)
        const distanceX = relativeX < this.minX
            ? this.minX - relativeX
            : Math.max(0, relativeX - this.maxX)
        const distanceZ = relativeZ < this.minZ
            ? this.minZ - relativeZ
            : Math.max(0, relativeZ - this.maxZ)

        return (distanceX * distanceX) + (distanceZ * distanceZ) <= distance * distance
    },

    calculateViewport(camera) {
        const myPos = MyPlayer.myChar.getPositionRounded()
        const borderTilesByHeight: Vector3[][] = []
        // This can run before the camera's first render. Babylon combines the cached matrices here.
        camera.getViewMatrix()
        camera.getProjectionMatrix()
        const frustumPlanes = Frustum.GetPlanes(camera.getTransformationMatrix())

        for (let heightLayer = 0; heightLayer <= this.downwardHeightLayers; heightLayer++) {
            const borderTiles: Vector3[] = []
            const layerY = myPos.y - heightLayer
            let axisDistance = 1
            let visibleTileFound = true

            while (visibleTileFound && axisDistance < 50) {
                const points = this.getSurroundingTiles(myPos, axisDistance)
                visibleTileFound = false

                for (const point of points) {
                    point.y = layerY + this.yOffset
                    if (this.isPointInView(point, camera!, frustumPlanes)) {
                        visibleTileFound = true
                        borderTiles.push(point.clone())
                    }

                    point.y = layerY
                    if (this.isPointInView(point, camera!, frustumPlanes)) {
                        visibleTileFound = true
                        borderTiles.push(point.clone())
                    }
                }
                axisDistance++
            }
            borderTilesByHeight.push(borderTiles)
        }

        //console.log("BORDER TILES FOUND: " + borderTiles.length)

        // find min and max x and z from visible tiles
        this.minX = myPos.x
        this.maxX = myPos.x
        this.minZ = myPos.z
        this.maxZ = myPos.z

        for (const borderTiles of borderTilesByHeight) {
            for (const point of borderTiles) {
                if (point.x < this.minX) {
                    this.minX = point.x
                }
                if (point.x > this.maxX) {
                    this.maxX = point.x
                }
                if (point.z < this.minZ) {
                    this.minZ = point.z
                }
                if (point.z > this.maxZ) {
                    this.maxZ = point.z
                }
            }
        }

        this.minX -= this.matrixSizeBonus
        this.maxX += this.matrixSizeBonus
        this.minZ -= this.matrixSizeBonus
        this.maxZ += this.matrixSizeBonus

        //console.log('Viewport tiles X: ' + this.minX + ' to ' + this.maxX + ' Z: ' + this.minZ + ' to ' + this.maxZ)

        // Build a separate screen footprint for the player's height and for
        // each whole unit down to -6. A low object then uses only the wider
        // footprint that its real height requires instead of widening the
        // viewport for everything in the scene.
        const visibleTilesByHeight: Vector3[][] = []
        for (let heightLayer = 0; heightLayer <= this.downwardHeightLayers; heightLayer++) {
            const layerY = myPos.y - heightLayer
            const visibleTiles: Vector3[] = []
            const visibleTileKeys = new Set<string>()
            for (let x = this.minX; x <= this.maxX; x++) {
                for (let z = this.minZ; z <= this.maxZ; z++) {
                    const point = new Vector3(x, layerY + this.yOffset, z)
                    const basePoint = new Vector3(x, layerY, z)

                    if (this.isPointInView(point, camera!, frustumPlanes) || this.isPointInView(basePoint, camera!, frustumPlanes)) {
                        const points = [basePoint, ...this.getSurroundingTiles(basePoint, 1)]
                        for (const visiblePoint of points) {
                            const key = `${visiblePoint.x};${visiblePoint.z}`
                            if (!visibleTileKeys.has(key)) {
                                visibleTileKeys.add(key)
                                visibleTiles.push(visiblePoint)
                            }
                        }
                    }
                }
            }
            visibleTilesByHeight.push(visibleTiles)
        }
        this.visibleTileOffsets = visibleTilesByHeight[0].map(tile => tile.subtract(myPos))

        console.log(this.visibleTileOffsets.length + ' visible tiles found in viewport')

        this.visibilityMatricesByHeight = []
        for (const visibleTiles of visibleTilesByHeight) {
            const visibilityMatrix: boolean[][] = []
            for (let x = this.minX - myPos.x; x <= this.maxX - myPos.x; x++) {
                visibilityMatrix[x] = []
                for (let z = this.minZ - myPos.z; z <= this.maxZ - myPos.z; z++) {
                    visibilityMatrix[x][z] = false
                }
            }

            for (const point of visibleTiles) {
                if (point.x >= this.minX && point.x <= this.maxX && point.z >= this.minZ && point.z <= this.maxZ) {
                    visibilityMatrix[point.x - myPos.x][point.z - myPos.z] = true
                }
            }
            this.visibilityMatricesByHeight.push(visibilityMatrix)
        }
        this.visibilityMatrix = this.visibilityMatricesByHeight[0]

        this.viewPortInitialized = true

        this.minX -= myPos.x
        this.maxX -= myPos.x
        this.minZ -= myPos.z
        this.maxZ -= myPos.z

        //console.log('Viewport tiles X: ' + this.minX + ' to ' + this.maxX + ' Z: ' + this.minZ + ' to ' + this.maxZ)
        //console.log(this.visibilityMatrix)
    },

    getSurroundingTiles(source: Vector3, axisDistance: number) {
        const points = []

        for (let dx = source.x - axisDistance; dx <= source.x + axisDistance; dx += axisDistance) {
            for (let dz = source.z - axisDistance; dz <= source.z + axisDistance; dz += axisDistance) {
                if (dx != source.x || dz != source.z) {
                    points.push(new Vector3(dx, 0, dz))
                }
            }
        }
        return points
    },

    isPointInView (position, camera, existingFrustumPlanes = null) {
        const frustumPlanes = existingFrustumPlanes || Frustum.GetPlanes(camera.getTransformationMatrix());

        // Project the point on each plane and check if it's in front of it
        for (const plane of frustumPlanes) {
            if (plane.dotCoordinate(position) < 0) {
                return false
            }
        }
        return true
    },

    getPositionOnScreen(pos: Vector3): Vector3 | null {
        const scene = Renderer.scene
        const camera = Renderer.camera!

        Vector3.TransformCoordinatesToRef(pos, camera.getViewMatrix(), cameraSpacePosition)
        if (cameraSpacePosition.z <= 0) {
            return null
        }

        // Overlay coordinates use CSS pixels.
        camera.viewport.toGlobalToRef(this.viewportWidth, this.viewportHeight, projectionViewport)
        return Vector3.Project(pos, Matrix.IdentityReadOnly, scene.getTransformMatrix(), projectionViewport)
    },

    /**
     * If position is out of screen bounds, move it to nearest edge
     * @param screenPos
     */
    movePositionToScreen(screenPos: Vector3, xPad: number, yPad: number) {
        let x = screenPos.x
        let y = screenPos.y

        if (x < xPad) {
            x = xPad
        } else if (x > this.viewportWidth - xPad) {
            x = this.viewportWidth - xPad
        }

        if (y < yPad) {
            y = yPad
        } else if (y > this.viewportHeight) {
            y = this.viewportHeight
        }

        screenPos.x = x
        screenPos.y = y
    }
}
