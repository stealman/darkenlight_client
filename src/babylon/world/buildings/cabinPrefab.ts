import { Matrix, Mesh, MeshBuilder, PBRMaterial, Scene, Vector2 } from '@babylonjs/core'
import { MaterialEnum1 } from '@/babylon/materials'
import { createBuildingBoxSurface } from './buildingBoxSurface'
import { type CabinWall, type OpaquePartGroup, cabinWallGroups, cabinFrontWalls, type BuildingBlockPart, HOUSE_DEPTH, CABIN_WIDTH, CABIN_WALL_THICKNESS, FLOOR_HEIGHT, WALL_HEIGHT, BUILDING_WALL_TOP, DOOR_OPENING_WIDTH, DOOR_WIDTH, DOOR_HEIGHT, DOOR_THICKNESS, DOOR_BRACE_HEIGHT, DOOR_BRACE_DEPTH, WINDOW_WIDTH, WINDOW_HEIGHT, WINDOW_BOTTOM, ROOF_ANGLE, ROOF_END_OVERHANG, ROOF_RISE, ROOF_SLOPE_LENGTH, CABIN_ROOF_THICKNESS, type BuildingPrefabs, createBuildingFloor } from './buildingGeometry'

export function createCabinPrefab(scene: Scene, fadeMaterial: PBRMaterial, detailedFloor: boolean): BuildingPrefabs {
    const doorCenter = (CABIN_WIDTH - 1) / 2
    const groups = {} as Record<OpaquePartGroup, {parts: Mesh[], uvData: number[]}>
    const blockParts = {} as Record<OpaquePartGroup, BuildingBlockPart[]>
    const glassPanes: Matrix[] = []
    for (const group of [...cabinWallGroups, 'roof', 'door'] as const) {
        groups[group] = {parts: [], uvData: []}
        blockParts[group] = []
    }
    const addBox = (name: string, width: number, height: number, depth: number, x: number, y: number, z: number,
        material: Vector2, rotationX: number, group: OpaquePartGroup, rotationZ = 0) => {
        const box = MeshBuilder.CreateBox(name, {width, height, depth, wrap: true}, scene)
        box.position.set(x, y, z)
        box.rotation.set(rotationX, 0, rotationZ)
        const {parts, uvData} = groups[group]
        for (let i = 0; i < box.getTotalVertices(); i++) uvData.push(material.x, material.y)
        parts.push(box)
        blockParts[group].push({
            matrix: Matrix.Scaling(width, height, depth)
                .multiply(Matrix.RotationYawPitchRoll(0, rotationX, rotationZ))
                .setTranslationFromFloats(x, y + 0.5, z),
            material,
        })
    }
    const addWallGrid = (name: string, length: number, height: number, x: number, y: number, z: number,
        runsAlongX: boolean, group: OpaquePartGroup) => {
        for (let lengthOffset = 0; lengthOffset < length - 0.001;) {
            const pieceLength = Math.min(0.5, length - lengthOffset)
            const horizontalOffset = -length / 2 + lengthOffset + pieceLength / 2
            for (let heightOffset = 0; heightOffset < height - 0.001;) {
                const pieceHeight = Math.min(0.25, height - heightOffset)
                const centerX = x + (runsAlongX ? horizontalOffset : 0)
                const centerY = y - height / 2 + heightOffset + pieceHeight / 2
                const centerZ = z + (runsAlongX ? 0 : horizontalOffset)
                // Two overlapping blocks form the rounded profile of a horizontal log.
                for (const [logHeight, logDepth] of [[pieceHeight, CABIN_WALL_THICKNESS * 0.8],
                    [pieceHeight * 0.8, CABIN_WALL_THICKNESS]]) {
                    addBox(name, runsAlongX ? logHeight : logDepth, pieceLength,
                        runsAlongX ? logDepth : logHeight, centerX, centerY, centerZ,
                        MaterialEnum1.WOOD_3.uv, runsAlongX ? 0 : Math.PI / 2, group, runsAlongX ? Math.PI / 2 : 0)
                }
                heightOffset += pieceHeight
            }
            lengthOffset += pieceLength
        }
    }
    const addWindowPane = (x: number, z: number, rotationY = 0) => {
        glassPanes.push(Matrix.Scaling(WINDOW_WIDTH, WINDOW_HEIGHT, 1)
            .multiply(Matrix.RotationY(rotationY))
            .setTranslationFromFloats(x, WINDOW_BOTTOM + WINDOW_HEIGHT / 2, z))
    }

    const addWindowSection = (
        sectionStart: number,
        sectionEnd: number,
        windowCenter: number,
        z: number,
        group: OpaquePartGroup,
        runsAlongX = true,
    ) => {
        addWindowPane(runsAlongX ? windowCenter : z, runsAlongX ? z : windowCenter,
            runsAlongX ? 0 : Math.PI / 2)
        const sectionLength = sectionEnd - sectionStart
        const sectionCenter = (sectionStart + sectionEnd) / 2
        const windowStart = windowCenter - WINDOW_WIDTH / 2
        const windowEnd = windowCenter + WINDOW_WIDTH / 2
        const bottomHeight = WINDOW_BOTTOM - FLOOR_HEIGHT
        const topHeight = FLOOR_HEIGHT + WALL_HEIGHT * 2 - WINDOW_BOTTOM - WINDOW_HEIGHT
        addWallGrid(
            'buildingWindowBottom',
            sectionLength,
            bottomHeight,
            runsAlongX ? sectionCenter : z,
            FLOOR_HEIGHT + bottomHeight / 2,
            runsAlongX ? z : sectionCenter,
            runsAlongX,
            group,
        )
        addWallGrid(
            'buildingWindowTop',
            sectionLength,
            topHeight,
            runsAlongX ? sectionCenter : z,
            WINDOW_BOTTOM + WINDOW_HEIGHT + topHeight / 2,
            runsAlongX ? z : sectionCenter,
            runsAlongX,
            group,
        )
        const leftJambWidth = windowStart - sectionStart
        const rightJambWidth = sectionEnd - windowEnd
        if (leftJambWidth > 0) {
            addWallGrid(
                'buildingWindowJamb',
                leftJambWidth,
                WINDOW_HEIGHT,
                runsAlongX ? sectionStart + leftJambWidth / 2 : z,
                WINDOW_BOTTOM + WINDOW_HEIGHT / 2,
                runsAlongX ? z : sectionStart + leftJambWidth / 2,
                runsAlongX,
                group,
            )
        }
        if (rightJambWidth > 0) {
            addWallGrid(
                'buildingWindowJamb',
                rightJambWidth,
                WINDOW_HEIGHT,
                runsAlongX ? windowEnd + rightJambWidth / 2 : z,
                WINDOW_BOTTOM + WINDOW_HEIGHT / 2,
                runsAlongX ? z : windowEnd + rightJambWidth / 2,
                runsAlongX,
                group,
            )
        }
    }
    addWindowSection(-0.65, CABIN_WIDTH - 0.35, 0.75, -0.5, 'wallMinZ')
    const doorStart = doorCenter - DOOR_OPENING_WIDTH / 2
    const doorEnd = doorCenter + DOOR_OPENING_WIDTH / 2
    addWindowSection(-0.65, doorStart, 0.25, HOUSE_DEPTH - 0.5, 'wallMaxZ')
    addWallGrid('cabinLogWall', CABIN_WIDTH - 0.35 - doorEnd, 2, (doorEnd + CABIN_WIDTH - 0.35) / 2,
        FLOOR_HEIGHT + 1, HOUSE_DEPTH - 0.5, true, 'wallMaxZ')
    addWallGrid(
        'buildingDoorLintel',
        DOOR_OPENING_WIDTH,
        0.2,
        doorCenter,
        FLOOR_HEIGHT + DOOR_HEIGHT + 0.1,
        HOUSE_DEPTH - 0.5,
        true,
        'wallMaxZ',
    )
    for (let xStep = 0; xStep < 2; xStep++) {
        for (let yStep = 0; yStep < 4; yStep++) {
            addBox(
                'buildingDoor',
                DOOR_WIDTH / 2,
                DOOR_HEIGHT / 4,
                DOOR_THICKNESS,
                doorCenter - DOOR_WIDTH / 4 + xStep * DOOR_WIDTH / 2,
                FLOOR_HEIGHT + DOOR_HEIGHT / 8 + yStep * DOOR_HEIGHT / 4,
                HOUSE_DEPTH - 0.5,
                MaterialEnum1.WOOD_PLANKS_DARK.uv,
                0,
                'door',
            )
        }
    }
    for (const heightRatio of [0.25, 0.75]) {
        addBox(
            'buildingDoorBrace',
            DOOR_WIDTH,
            DOOR_BRACE_HEIGHT,
            DOOR_BRACE_DEPTH,
            doorCenter,
            FLOOR_HEIGHT + DOOR_HEIGHT * heightRatio,
            HOUSE_DEPTH - 0.5 + DOOR_THICKNESS / 2 + DOOR_BRACE_DEPTH / 2,
            MaterialEnum1.WOOD_1.uv,
            0,
            'door',
        )
    }
    for (const x of [-0.5, CABIN_WIDTH - 0.5]) {
        if (x > 0) {
            addWindowSection(-0.65, HOUSE_DEPTH - 0.35, (HOUSE_DEPTH - 1) / 2,
                x, 'wallMaxX', false)
            continue
        }
        addWallGrid('cabinLogWall', HOUSE_DEPTH + 0.3, 2, x, FLOOR_HEIGHT + 1,
            (HOUSE_DEPTH - 1) / 2, false, x < 0 ? 'wallMinX' : 'wallMaxX')
    }

    const wallTop = BUILDING_WALL_TOP
    for (const x of [-0.5, CABIN_WIDTH - 0.5]) {
        for (let offset = 0; offset < ROOF_RISE; offset += 0.25) {
            const height = Math.min(0.25, ROOF_RISE - offset)
            const length = Math.min(HOUSE_DEPTH,
                2 * (ROOF_RISE - offset - height - CABIN_ROOF_THICKNESS / 2) / Math.tan(ROOF_ANGLE))
            if (length <= 0) continue
            addWallGrid('cabinGableLog', length, height, x, wallTop + offset + height / 2,
                (HOUSE_DEPTH - 1) / 2, false, 'roof')
        }
    }
    const roofCenterZ = (HOUSE_DEPTH - 1) / 2
    const minX = -0.5 - ROOF_END_OVERHANG
    const length = CABIN_WIDTH + ROOF_END_OVERHANG * 2
    for (const side of [-1, 1]) {
        for (let x = 0, strip = 0; x < length - 0.001; x += 0.5, strip++) {
            const width = Math.min(0.5, length - x)
            const offset = Math.sin(strip * 17.13) * 0.025
            const heightOffset = Math.sin(strip * 91.71) * 0.005
            for (let distance = 0; distance < ROOF_SLOPE_LENGTH - 0.001; distance += 0.5) {
                const depth = Math.min(0.5, ROOF_SLOPE_LENGTH - distance)
                const run = (distance + depth / 2 + offset) * Math.cos(ROOF_ANGLE)
                addBox('cabinRoofPlank', width, CABIN_ROOF_THICKNESS, depth,
                    minX + x + width / 2, wallTop + ROOF_RISE - run * Math.tan(ROOF_ANGLE) + heightOffset,
                    roofCenterZ + side * run, MaterialEnum1.WOOD_PLANKS_DARK.uv,
                    side * ROOF_ANGLE, 'roof')
            }
        }
    }
    for (let x = 0; x < length - 0.001; x += 0.5) {
        const width = Math.min(0.5, length - x)
        addBox('cabinRoofRidge', width, 0.12, 0.16, minX + x + width / 2,
            wallTop + ROOF_RISE, roofCenterZ, MaterialEnum1.WOOD_PLANKS_DARK.uv, 0, 'roof')
    }

    const walls = {} as Record<CabinWall, Mesh>
    for (const wall of cabinWallGroups) {
        const {parts, uvData} = groups[wall]
        walls[wall] = createBuildingBoxSurface(parts, uvData, `cabin${wall}Source`).mesh
        walls[wall].setEnabled(false)
    }
    const frontWalls = {} as BuildingPrefabs['frontWalls']
    for (const facing of ['+X', '-X', '+Z', '-Z'] as const) {
        const sources = cabinFrontWalls[facing].map(group => walls[group])
        const clones = sources.map(mesh => mesh.clone(mesh.name + facing))
        clones.forEach(mesh => mesh.setEnabled(true))
        const merged = Mesh.MergeMeshes(clones, true, true)!
        merged.name = `cabinFrontWalls_${facing}`
        merged.setVerticesData('uvc', sources.flatMap(mesh => Array.from(mesh.getVerticesData('uvc') ?? [])), false, 2)
        merged.setEnabled(false)
        frontWalls[facing] = merged
    }
    Object.values(walls).forEach(mesh => mesh.dispose())
    const surface = (group: 'roof' | 'door') => {
        const {parts, uvData} = groups[group]
        const mesh = createBuildingBoxSurface(parts, uvData, `cabin_${group}Prefab`).mesh
        mesh.material = fadeMaterial
        mesh.isPickable = false
        mesh.setEnabled(false)
        return mesh
    }
    return {
        frontWalls, roof: surface('roof'), door: surface('door'), blocks: blockParts, glassPanes,
        floor: createBuildingFloor(CABIN_WIDTH, HOUSE_DEPTH, CABIN_WALL_THICKNESS, 0, detailedFloor),
    }
}
