import { Vector3 } from '@babylonjs/core'
import { TreeManager } from '@/babylon/world/treeManager'
import { MonsterManager } from '@/babylon/monsters/monsterManager'
import { WorldDataManager } from '@/data/worldDataManager'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { Monster } from '@/babylon/monsters/monster'
import { Attackable } from '@/GameManager'
import type { EffectTarget } from '@/babylon/gfx/characterEffect'
import { MyPlayer } from '@/data/myPlayer'
import { CharacterManager } from '@/babylon/character/characterManager'
import { NpcManager } from '@/babylon/npc/npcManager'
import { BuildingManager } from '@/babylon/world/buildings/buildingManager'
import { blocksSeaMovement, outdoorSurfaceHeight } from '@/babylon/world/terrainRoofShape'
import { TerrainManager } from '@/babylon/world/terrainManager'
import { sampleWaterBedHeight } from '@/babylon/world/terrainWaterBed'
import { WALKABLE_BLOCK_MAX_OVERHANG } from '@game/world/statics/walkableBlock'
import { isCavernGap } from '@game/world/cavernTerrain'
import { Lights } from '@/babylon/scene/lights'

// Keep local terrain collision slightly inside the server-valid movement area.
// This absorbs the client/server movement tick offset when sliding along cliffs.
const TERRAIN_COLLISION_MARGIN = 0.2

function distanceSquaredXZ(x: number, z: number, otherX: number, otherZ: number): number {
    const dx = x - otherX, dz = z - otherZ
    return dx * dx + dz * dz
}

export const Utils = {

    getAttackTargetByTypeAndId(type: string, id: number, includeKilled: boolean = false): (Attackable & EffectTarget) | null {
        if (type === 'M') {
            const target = MonsterManager.monsters.get(id) || NpcManager.guards.get(id)
            if (target) return target
            // Late hit results still need the dying model for impact effects.
            if (includeKilled) {
                for (const killed of MonsterManager.killedMonsters) {
                    if (killed.id === id) return killed
                }
            }
            return null
        }
        if (type === 'C') {
            return id === MyPlayer.myChar.id ? MyPlayer.myChar : CharacterManager.characters.get(id) || null
        }
        return null
    },

    calculateYPos(x: number, z: number, boxSize: number): number {
        return Utils.calculateWalkYPos(x, z, boxSize, 0, false)
    },

    calculateWalkYPos(x: number, z: number, boxSize: number, terrainMargin = 0, useWaterWalkHeight = true,
        sampleSurface = false): number {
        const tileReach = 1 - boxSize / 2 + terrainMargin
        const reach = tileReach + WALKABLE_BLOCK_MAX_OVERHANG
        let highest = 0
        let hasPlatform = false
        const map = WorldDataManager.getBlockMap()
        for (let tx = Math.ceil(x - reach); tx <= x + reach; tx++) {
            for (let tz = Math.ceil(z - reach); tz <= z + reach; tz++) {
                const dx = tx - x, dz = tz - z
                const platformHeight = StaticsManager.getWalkableHeightAtTile(tx, tz, dx, dz, tileReach)
                if (platformHeight > 0) hasPlatform = true
                if (Math.max(Math.abs(dx), Math.abs(dz)) < tileReach) {
                    highest = Math.max(highest, Utils.getWalkHeightAtTile(tx, tz, useWaterWalkHeight, platformHeight))
                } else if (platformHeight > 0 && map[tx]?.[tz]) {
                    highest = Math.max(highest, map[tx][tz].totalHeight + platformHeight)
                }
            }
        }

        if (!sampleSurface || hasPlatform) return highest
        const tx = Math.round(x), tz = Math.round(z)
        const block = map[tx]?.[tz]
        if (!block || BuildingManager.getFloorHeightAtTile(tx, tz)) return highest
        if (Lights.indoor) return TerrainManager.sampleIndoorSurface(x, z) ?? highest
        const surface = TerrainManager?.outdoorTerrain?.sampleSurface(x, z)
        if (surface !== undefined) return surface
        if (!block.shallowWater || highest > block.height) return highest
        return Math.max(0, sampleWaterBedHeight(x, z, block.walkHeight, block.height,
            (nx, nz) => outdoorSurfaceHeight(map[nx]?.[nz])))
    },

    calculateCharacterYPos(x: number, z: number, boxSize: number): number {
        return Utils.calculateWalkYPos(x, z, boxSize, 0, true, true)
    },

    sampleLoadedGroundY(x: number, z: number): number | undefined {
        if (!WorldDataManager.getBlockMap()[Math.round(x)]?.[Math.round(z)]) return undefined
        return Utils.calculateWalkYPos(x, z, 1, 0, false, true)
    },

    getWalkHeightAtTile(x: number, z: number, useWaterWalkHeight: boolean = true,
        platformHeight = StaticsManager.getWalkableHeightAtTile(x, z)): number {
        const block = WorldDataManager.getBlockMap()[x]?.[z]
        if (!block) {
            return 0
        }
        const buildingFloorHeight = BuildingManager.getFloorHeightAtTile(x, z)
        if (platformHeight > 0 || buildingFloorHeight > 0) {
            return block.totalHeight + Math.max(platformHeight, buildingFloorHeight)
        }
        if (Lights.indoor && isCavernGap(block.type)) return TerrainManager.getIndoorEntranceFloor(x, z) ?? 0
        const terrainHeight = useWaterWalkHeight ? block.walkHeight : block.totalHeight
        return terrainHeight
    },

    getTerrainCollisionMarginDepth(xPos: number, zPos: number, characterWidth: number, minWalkHeight: number): number {
        const map = WorldDataManager.getBlockMap()
        const threshold = 1 - (characterWidth / 2) + TERRAIN_COLLISION_MARGIN
        const reach = threshold + WALKABLE_BLOCK_MAX_OVERHANG
        let marginDepth = 0

        for (let x = Math.ceil(xPos - reach); x <= xPos + reach; x++) {
            for (let z = Math.ceil(zPos - reach); z <= zPos + reach; z++) {
                const block = map[x]?.[z]
                if (!block) continue
                const dx = x - xPos, dz = z - zPos
                if (Utils.getWalkHeightAtTile(x, z, true, 0) >= minWalkHeight) {
                    marginDepth = Math.max(marginDepth, threshold - Math.max(Math.abs(dx), Math.abs(dz)))
                }
                const platform = StaticsManager.walkableObjectsByTile.get(`${x};${z}`)
                const platformHeight = platform && StaticsManager.getPlatformHeight(platform, x, z)
                if (platform && platformHeight && block.totalHeight + platformHeight >= minWalkHeight) {
                    marginDepth = Math.max(marginDepth, StaticsManager.getWalkableMarginDepth(platform, dx, dz, threshold))
                }
            }
        }

        return marginDepth
    },

    getCoveredBlocks(xPos: number, zPos: number, characterWidth: number, blockSize = 1, terrainMargin = 0) {
        const threshold = blockSize - characterWidth / 2 + terrainMargin
        const startZ = Math.floor(zPos) - 2, endZ = Math.ceil(zPos) + 2
        const endX = Math.ceil(xPos) + 2
        const coveredBlocks: {x: number, z: number}[] = []
        for (let x = Math.floor(xPos) - 2; x <= endX; x++) {
            if (!(Math.abs(x - xPos) < threshold)) continue
            for (let z = startZ; z <= endZ; z++) {
                if (Math.abs(z - zPos) < threshold) coveredBlocks.push({x, z})
            }
        }
        return coveredBlocks
    },

    getMovementBlockingEntity(charSize: number, charPos: Vector3, targetPos: Vector3): Attackable | null {
        const monster = MonsterManager.isPointInMonster(targetPos.x, targetPos.z, charSize)
        if (monster && monster.hpPercent > 0
            && Math.hypot(monster.pos.x - targetPos.x, monster.pos.z - targetPos.z)
                < Math.hypot(monster.pos.x - charPos.x, monster.pos.z - charPos.z)) {
            return monster
        }

        const character = CharacterManager.isPointInCharacter(targetPos.x, targetPos.z, charSize, MyPlayer.myChar?.id)
        if (character
            && Math.hypot(character.pos.x - targetPos.x, character.pos.z - targetPos.z)
                < Math.hypot(character.pos.x - charPos.x, character.pos.z - charPos.z)) {
            return character
        }

        const npc = NpcManager.isPointInNpc(targetPos.x, targetPos.z, charSize)
        if (npc && npc.hpPercent > 0
            && Math.hypot(npc.pos.x - targetPos.x, npc.pos.z - targetPos.z)
                < Math.hypot(npc.pos.x - charPos.x, npc.pos.z - charPos.z)) {
            return npc
        }
        return null
    },

    isMovementCollision(charSize: number, charPos: Vector3, targetPos: Vector3, shrubImpactAt?: number): {x: number, z: number} | null {

        //  Check terrain height difference
        const actualY = Utils.calculateWalkYPos(charPos.x, charPos.z, charSize)
        const targetWalkY = Utils.calculateWalkYPos(targetPos.x, targetPos.z, charSize)
        const targetY = Utils.calculateWalkYPos(targetPos.x, targetPos.z, charSize, TERRAIN_COLLISION_MARGIN)
        if (actualY - targetWalkY >= 1.8) {
            return {x: targetPos.x, z: targetPos.z}
        }
        if (Math.abs(targetY - actualY) >= 1.8) {
            const actualMarginDepth = Utils.getTerrainCollisionMarginDepth(charPos.x, charPos.z, charSize, actualY + 1.8)
            const targetMarginDepth = Utils.getTerrainCollisionMarginDepth(targetPos.x, targetPos.z, charSize, actualY + 1.8)

            // A latency correction can leave the player inside the local safety margin.
            // Keep blocking moves deeper into it, but let the player move back out.
            if (targetMarginDepth >= actualMarginDepth) {
                return {x: targetPos.x, z: targetPos.z}
            }
        }

        const map = WorldDataManager.getBlockMap()
        const coveredTargetBlocks = Utils.getCoveredBlocks(targetPos.x, targetPos.z, charSize)
        if (Lights.indoor) {
            for (const {x, z} of coveredTargetBlocks) {
                const block = map[x]?.[z]
                if ((!block || (isCavernGap(block.type) && TerrainManager.getIndoorEntranceFloor(x, z) === undefined))
                    && Math.max(Math.abs(x - targetPos.x), Math.abs(z - targetPos.z))
                    <= Math.max(Math.abs(x - charPos.x), Math.abs(z - charPos.z))) {
                    return {x, z}
                }
            }
            const cave = TerrainManager.cavernTerrain
            if (cave?.isCurrent(MyPlayer.worldId) && cave.hasSurfaceDataAt(charPos.x, charPos.z)) {
                if (cave.isAwaitingRegionAt(targetPos.x, targetPos.z)) return {x: targetPos.x, z: targetPos.z}
                if (cave.hasSurfaceDataAt(targetPos.x, targetPos.z) && cave.sampleWalkSurface(charPos.x, charPos.z) !== undefined
                    && cave.sampleWalkSurface(targetPos.x, targetPos.z) === undefined) return {x: targetPos.x, z: targetPos.z}
            }
        }
        const seaLevel = Lights.indoor ? null : TerrainManager?.seaWaterLevel
        if (coveredTargetBlocks.some(({x, z}) => {
            const tile = map[x]?.[z]
            if (!tile?.deepWater && (seaLevel == null || !blocksSeaMovement(map, x, z, seaLevel))) return false
            if (StaticsManager.getWalkableHeightAtTile(x, z, x - targetPos.x, z - targetPos.z, 1 - charSize / 2) > 0) return false
            if (tile?.deepWater || !tile || tile.type <= 0 || seaLevel == null) return true

            // Older saves could start on the seabed. Allow a level or uphill
            // retreat until the whole footprint has cleared the blocked water.
            if (Math.max(Math.abs(x - targetPos.x), Math.abs(z - targetPos.z))
                > Math.max(Math.abs(x - charPos.x), Math.abs(z - charPos.z))) return false
            const cx = Math.round(charPos.x), cz = Math.round(charPos.z)
            const origin = map[cx]?.[cz]
            return !origin || tile.height < origin.height || !blocksSeaMovement(map, cx, cz, seaLevel)
                || StaticsManager.getWalkableHeightAtPoint(charPos.x, charPos.z) > 0
        })) {
            return {x: targetPos.x, z: targetPos.z}
        }

        const pointInTree = TreeManager.getPointInTree(targetPos.x, targetPos.z, charSize)
        if (pointInTree) {
            // Check if targetPos is further away from tree than charPos
            const tgtDist = distanceSquaredXZ(pointInTree.x, pointInTree.z, targetPos.x, targetPos.z)
            const origDist = distanceSquaredXZ(pointInTree.x, pointInTree.z, charPos.x, charPos.z)

            if (tgtDist < origDist) {
                return {x: pointInTree.x, z: pointInTree.z}
            }
        }

        const pointInStatic = StaticsManager.getPointInStatic(targetPos.x, targetPos.z, charSize, charPos, shrubImpactAt)
        if (pointInStatic) {
            return {x: pointInStatic.x, z: pointInStatic.z}
        }

        const monsterInWay: Monster | null = MonsterManager.isPointInMonster(targetPos.x, targetPos.z, charSize)
        if (monsterInWay) {
            // Check if targetPos is further away from monster than charPos
            const tgtDist = distanceSquaredXZ(monsterInWay.pos.x, monsterInWay.pos.z, targetPos.x, targetPos.z)
            const origDist = distanceSquaredXZ(monsterInWay.pos.x, monsterInWay.pos.z, charPos.x, charPos.z)

            if (tgtDist < origDist) {
                return {x: monsterInWay.pos.x, z: monsterInWay.pos.z}
            }
        }

        const pointInBuilding = BuildingManager.getPointInBuilding(
            targetPos.x,
            targetPos.z,
            charSize,
            coveredTargetBlocks,
        )
        if (pointInBuilding) {
            return pointInBuilding
        }

        const characterInWay = CharacterManager.isPointInCharacter(targetPos.x, targetPos.z, charSize, MyPlayer.myChar?.id)
        if (characterInWay) {
            // Check if targetPos is further away from character than charPos
            const tgtDist = distanceSquaredXZ(characterInWay.pos.x, characterInWay.pos.z, targetPos.x, targetPos.z)
            const origDist = distanceSquaredXZ(characterInWay.pos.x, characterInWay.pos.z, charPos.x, charPos.z)

            if (tgtDist < origDist) {
                return {x: characterInWay.pos.x, z: characterInWay.pos.z}
            }
        }

        const npcInWay = NpcManager.isPointInNpc(targetPos.x, targetPos.z, charSize)
        if (npcInWay) {
            const tgtDist = distanceSquaredXZ(npcInWay.pos.x, npcInWay.pos.z, targetPos.x, targetPos.z)
            const origDist = distanceSquaredXZ(npcInWay.pos.x, npcInWay.pos.z, charPos.x, charPos.z)

            if (tgtDist < origDist) {
                return {x: npcInWay.pos.x, z: npcInWay.pos.z}
            }
        }
        return null
    },

    getAlternateMovementPos(charBoxSize: number, moveAngle: number, charX: number, charZ: number, tgtPosX: number, tgtPosZ: number, speed: number, timeRate: number): Vector3 | null {
        const plusTgtPosX = charX + Math.cos(moveAngle + Math.PI / 1.5) * speed * timeRate
        const plusTgtPosZ = charZ - Math.sin(moveAngle + Math.PI / 1.5) * speed * timeRate
        const plusTgtPointDistance = Math.sqrt(distanceSquaredXZ(plusTgtPosX, plusTgtPosZ, tgtPosX, tgtPosZ))

        const minusTgtPosX = charX + Math.cos(moveAngle - Math.PI / 1.5) * speed * timeRate
        const minusTgtPosZ = charZ - Math.sin(moveAngle - Math.PI / 1.5) * speed * timeRate
        const minusTgtPointDistance = Math.sqrt(distanceSquaredXZ(minusTgtPosX, minusTgtPosZ, tgtPosX, tgtPosZ))

        const origin = new Vector3(charX, 0, charZ)
        const plusTarget = new Vector3(plusTgtPosX, 0, plusTgtPosZ)
        const minusTarget = new Vector3(minusTgtPosX, 0, minusTgtPosZ)
        const plusMovePossible = !Utils.isMovementCollision(charBoxSize, origin, plusTarget)
        const minusMovePossible = !Utils.isMovementCollision(charBoxSize, origin, minusTarget)

        if (plusMovePossible && (plusTgtPointDistance <= minusTgtPointDistance || !minusMovePossible)) {
            return plusTarget
        }

        if (minusMovePossible && (minusTgtPointDistance < plusTgtPointDistance || !plusMovePossible)) {
            return minusTarget
        }
        return null
    },

    getAngleBetweenPoints(src: Vector3, tgt: Vector3): number {
        return Math.atan2(
            -(tgt.z - src.z), tgt.x - src.x
        )
    },

    normalizeAngle(angle: number): number {
        angle = angle % (2 * Math.PI)
        if (angle < 0) {
            angle += 2 * Math.PI
        }
        return angle
    },

    rollDice(sides: number, fromZero: boolean = false) {
        return Math.floor(Math.random() * sides) + (fromZero ? 0 : 1)
    },

    getRandomFromTo(min: number, max: number) {
        if (min === max) return min
        return this.rollDice((1 + max) - min, true) + min
    },

    roundToOneDecimal(value: number): number {
        return Math.round(value * 10) / 10
    },

    roundToTwoDecimals(value: number): number {
        return Math.round(value * 100) / 100
    },
}
