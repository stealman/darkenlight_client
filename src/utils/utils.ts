import { Vector3 } from '@babylonjs/core'
import { TreeManager } from '@/babylon/world/treeManager'
import { MonsterManager } from '@/babylon/monsters/monsterManager'
import { WorldDataManager } from '@/data/worldDataManager'
import { StaticsManager } from '@/babylon/world/statics/staticsManager'
import { Monster } from '@/babylon/monsters/monster'
import { Attackable } from '@/GameManager'
import { MyPlayer } from '@/data/myPlayer'
import { CharacterManager } from '@/babylon/character/characterManager'
import { NpcManager } from '@/babylon/npc/npcManager'
import { BuildingManager } from '@/babylon/world/buildings/buildingManager'
import { outdoorSurfaceHeight } from '@/babylon/world/terrainRoofShape'
import { TerrainManager } from '@/babylon/world/terrainManager'
import { sampleWaterBedHeight } from '@/babylon/world/terrainWaterBed'

// Keep local terrain collision slightly inside the server-valid movement area.
// This absorbs the client/server movement tick offset when sliding along cliffs.
const TERRAIN_COLLISION_MARGIN = 0.2

export const Utils = {

    getAttackTargetByTypeAndId(type: string, id: number, includeKilled: boolean = false): Attackable | null {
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
    },

    calculateYPos(x: number, z: number, boxSize: number): number {
        const coveredBlocks = Utils.getCoveredBlocks(x, z, boxSize)

        // From map get all blocks that are covered by the player and find the highest one
        let highest = 0
        coveredBlocks.forEach(block => {
            const walkHeight = Utils.getWalkHeightAtTile(block.x, block.z, false)
            if (walkHeight > highest) {
                highest = walkHeight
            }
        })

        return highest
    },

    calculateWalkYPos(x: number, z: number, boxSize: number, terrainMargin: number = 0): number {
        const coveredBlocks = Utils.getCoveredBlocks(x, z, boxSize, 1, terrainMargin)

        let highest = 0
        coveredBlocks.forEach(block => {
            const walkHeight = Utils.getWalkHeightAtTile(block.x, block.z)
            if (walkHeight > highest) {
                highest = walkHeight
            }
        })

        return highest
    },

    calculateCharacterYPos(x: number, z: number, boxSize: number): number {
        const support = Utils.calculateWalkYPos(x, z, boxSize)
        const map = WorldDataManager.getBlockMap()
        const tx = Math.round(x), tz = Math.round(z)
        const block = map[tx]?.[tz]
        const surface = TerrainManager?.outdoorTerrain?.sampleSurface(x, z)
        if (surface !== undefined && block && Utils.getWalkHeightAtTile(tx, tz) === block.walkHeight) return surface
        // Bridges, cliffs and deep-water collision keep their normal tile support.
        if (!block?.shallowWater || support > block.height || Utils.getWalkHeightAtTile(tx, tz) !== block.walkHeight) return support
        return Math.max(0, sampleWaterBedHeight(x, z, block.walkHeight, block.height,
            (nx, nz) => outdoorSurfaceHeight(map[nx]?.[nz])))
    },

    getWalkHeightAtTile(x: number, z: number, useWaterWalkHeight: boolean = true): number {
        const block = WorldDataManager.getBlockMap()[x]?.[z]
        if (!block) {
            return 0
        }
        const platformHeight = StaticsManager.getWalkableHeightAtTile(x, z)
        const buildingFloorHeight = BuildingManager.getFloorHeightAtTile(x, z)
        if (platformHeight > 0 || buildingFloorHeight > 0) {
            return block.totalHeight + Math.max(platformHeight, buildingFloorHeight)
        }
        const terrainHeight = useWaterWalkHeight ? block.walkHeight : block.totalHeight
        return terrainHeight
    },

    getTerrainCollisionMarginDepth(xPos: number, zPos: number, characterWidth: number, minWalkHeight: number): number {
        const map = WorldDataManager.getBlockMap()
        const threshold = 1 - (characterWidth / 2) + TERRAIN_COLLISION_MARGIN
        let marginDepth = 0

        for (let x = Math.floor(xPos) - 2; x <= Math.ceil(xPos) + 2; x++) {
            for (let z = Math.floor(zPos) - 2; z <= Math.ceil(zPos) + 2; z++) {
                const block = map[x]?.[z]
                if (!block || Utils.getWalkHeightAtTile(x, z) < minWalkHeight) continue

                const depth = threshold - Math.max(Math.abs(x - xPos), Math.abs(z - zPos))
                if (depth > marginDepth) marginDepth = depth
            }
        }

        return marginDepth
    },

    getCoveredBlocks(xPos: number, zPos: number, characterWidth: number, blockSize = 1, terrainMargin = 0) {
        const threshold = blockSize - (characterWidth / 2) + terrainMargin;

        const coveredBlocks = [];
        for (let x = Math.floor(xPos) -2; x <= Math.ceil(xPos) + 2; x++) {
            for (let z = Math.floor(zPos) -2; z <= Math.ceil(zPos) + 2; z++) {

                if (Math.abs(x - xPos) < threshold && Math.abs(z - zPos) < threshold) {
                    coveredBlocks.push( {x: x, z: z} )
                }

            }
        }

        return coveredBlocks;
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

        // Shallow water is walkable, only deep water blocks movement
        const map = WorldDataManager.getBlockMap()
        const coveredTargetBlocks = Utils.getCoveredBlocks(targetPos.x, targetPos.z, charSize)
        if (coveredTargetBlocks.some(({x, z}) => map[x][z].deepWater && StaticsManager.getWalkableHeightAtTile(x, z) === 0)) {
            return {x: targetPos.x, z: targetPos.z}
        }

        const pointInTree = TreeManager.getPointInTree(targetPos.x, targetPos.z, charSize)
        if (pointInTree) {
            // Check if targetPos is further away from tree than charPos
            const tgtDist = Vector3.Distance(new Vector3(pointInTree.x, 0, pointInTree.z), new Vector3(targetPos.x, 0, targetPos.z))
            const origDist = Vector3.Distance(new Vector3(pointInTree.x, 0, pointInTree.z), new Vector3(charPos.x, 0, charPos.z))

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
            const tgtDist = Vector3.Distance(new Vector3(monsterInWay.pos.x, 0, monsterInWay.pos.z), new Vector3(targetPos.x, 0, targetPos.z))
            const origDist = Vector3.Distance(new Vector3(monsterInWay.pos.x, 0, monsterInWay.pos.z), new Vector3(charPos.x, 0, charPos.z))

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
            const tgtDist = Vector3.Distance(new Vector3(characterInWay.pos.x, 0, characterInWay.pos.z), new Vector3(targetPos.x, 0, targetPos.z))
            const origDist = Vector3.Distance(new Vector3(characterInWay.pos.x, 0, characterInWay.pos.z), new Vector3(charPos.x, 0, charPos.z))

            if (tgtDist < origDist) {
                return {x: characterInWay.pos.x, z: characterInWay.pos.z}
            }
        }

        const npcInWay = NpcManager.isPointInNpc(targetPos.x, targetPos.z, charSize)
        if (npcInWay) {
            const tgtDist = Vector3.Distance(new Vector3(npcInWay.pos.x, 0, npcInWay.pos.z), new Vector3(targetPos.x, 0, targetPos.z))
            const origDist = Vector3.Distance(new Vector3(npcInWay.pos.x, 0, npcInWay.pos.z), new Vector3(charPos.x, 0, charPos.z))

            if (tgtDist < origDist) {
                return {x: npcInWay.pos.x, z: npcInWay.pos.z}
            }
        }
        return null
    },

    getAlternateMovementPos(charBoxSize: number, moveAngle: number, charX: number, charZ: number, tgtPosX: number, tgtPosZ: number, speed: number, timeRate: number): Vector3 | null {
        const plusTgtPosX = charX + Math.cos(moveAngle + Math.PI / 1.5) * speed * timeRate
        const plusTgtPosZ = charZ - Math.sin(moveAngle + Math.PI / 1.5) * speed * timeRate
        const plusTgtPointDistance = Vector3.Distance(new Vector3(plusTgtPosX, 0, plusTgtPosZ), new Vector3(tgtPosX, 0, tgtPosZ))

        const minusTgtPosX = charX + Math.cos(moveAngle - Math.PI / 1.5) * speed * timeRate
        const minusTgtPosZ = charZ - Math.sin(moveAngle - Math.PI / 1.5) * speed * timeRate
        const minusTgtPointDistance = Vector3.Distance(new Vector3(minusTgtPosX, 0, minusTgtPosZ), new Vector3(tgtPosX, 0, tgtPosZ))

        const plusMovePossible = !Utils.isMovementCollision(charBoxSize, new Vector3(charX, 0, charZ), new Vector3(plusTgtPosX, 0, plusTgtPosZ))
        const minusMovePossible = !Utils.isMovementCollision(charBoxSize, new Vector3(charX, 0, charZ), new Vector3(minusTgtPosX, 0, minusTgtPosZ))

        if (plusMovePossible && (plusTgtPointDistance <= minusTgtPointDistance || !minusMovePossible)) {
            return new Vector3(plusTgtPosX, 0, plusTgtPosZ)
        }

        if (minusMovePossible && (minusTgtPointDistance < plusTgtPointDistance || !plusMovePossible)) {
            return new Vector3(minusTgtPosX, 0, minusTgtPosZ)
        }

        if (!plusMovePossible && !minusMovePossible) {
            return null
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
