import { Vector3 } from '@babylonjs/core'
import { CharacterManager } from '@/babylon/character/characterManager'
import { MonsterManager } from '@/babylon/monsters/monsterManager'
import { NpcManager } from '@/babylon/npc/npcManager'
import { Lights } from '@/babylon/scene/lights'
import { MyPlayer } from '@/data/myPlayer'
import { Settings } from '@/settings/settings'
import { StaticsManager } from './statics/staticsManager'
import { TerrainManager } from './terrainManager'
import { FOLIAGE_TRAIL_SECONDS, SHRUB_CONTACT_LIMIT, SHRUB_TRAIL_SECONDS, shrubMotion, updateShrubPressure } from './foliageMotion'

const SAMPLE_MS = 150
const GRASS_TRAIL_MS = FOLIAGE_TRAIL_SECONDS * 1000
const SHRUB_TRAIL_MS = SHRUB_TRAIL_SECONDS * 1000
const SHRUB_PATH_SAMPLES = Math.ceil(SHRUB_TRAIL_MS / SAMPLE_MS) + 2
const CLOCK_ORIGIN = Date.now()

type Actor = {pos: Vector3, hpPercent: number}
type Track = {
    position: Vector3, start: Vector3, end: Vector3, previousStart: Vector3,
    seenAt: number, movedAt: number, previousMovedAt: number, distance: number
    shrubPath?: {position: Vector3, time: number}[]
}
type Grass = NonNullable<typeof TerrainManager.outdoorTerrain>['grass']

let tracks = new WeakMap<Actor, Track>()
const nearest: Track[] = []
let nearestGrass: Track | undefined
let activeGrass: Grass | undefined
let activeShrubs = false
let worldId: number | undefined
let lastSampleAt = 0
let nextSampleAt = 0
let activeUntil = 0

function appendShrubPath(path: NonNullable<Track['shrubPath']>, position: Vector3, time: number) {
    const point = path.length === SHRUB_PATH_SAMPLES ? path.shift()! : {position: Vector3.Zero(), time}
    point.position.copyFrom(position)
    point.time = time
    path.push(point)
}

function sampleActor(actor: Actor | undefined, center: Vector3, maxDistanceSquared: number, now: number) {
    if (!actor || actor.hpPercent <= 0) return
    const dx = actor.pos.x - center.x, dz = actor.pos.z - center.z
    const distance = actor === MyPlayer.myChar ? -1 : dx * dx + dz * dz
    if (distance > maxDistanceSquared) return

    let track = tracks.get(actor)
    if (!track) {
        track = {position: actor.pos.clone(), start: Vector3.Zero(), end: Vector3.Zero(), previousStart: Vector3.Zero(),
            seenAt: now, movedAt: -Infinity, previousMovedAt: -Infinity, distance}
        tracks.set(actor, track)
        return
    }
    if (track.seenAt === now) return
    const moveX = actor.pos.x - track.position.x, moveZ = actor.pos.z - track.position.z
    const movementSquared = moveX * moveX + moveZ * moveZ
    if (track.seenAt !== lastSampleAt || now - track.seenAt > SAMPLE_MS * 2
        || movementSquared > 4 || Math.abs(actor.pos.y - track.position.y) > 1.5) {
        // A newly visible actor, a teleport or a missed sample has no continuous path.
        track.movedAt = -Infinity
        track.previousMovedAt = -Infinity
        if (track.shrubPath) track.shrubPath.length = 0
        track.position.copyFrom(actor.pos)
    } else if (movementSquared >= 0.02 ** 2) {
        track.previousStart.copyFrom(track.start)
        track.previousMovedAt = track.movedAt
        track.start.copyFrom(track.position)
        track.end.copyFrom(actor.pos)
        track.position.copyFrom(actor.pos)
        track.movedAt = now
        if (activeShrubs) {
            const path = track.shrubPath ??= []
            const last = path.at(-1)
            if (last && now - last.time >= SHRUB_TRAIL_MS) path.length = 0
            if (!last || now - last.time > SAMPLE_MS * 2) appendShrubPath(path, track.start, track.seenAt)
            appendShrubPath(path, track.end, now)
        }
    }
    track.seenAt = now
    track.distance = distance
    if (activeGrass && now - track.movedAt < GRASS_TRAIL_MS && (!nearestGrass || distance < nearestGrass.distance)) nearestGrass = track
    const lastShrubPoint = track.shrubPath?.at(-1)
    if (!activeShrubs || !lastShrubPoint || now - lastShrubPoint.time >= SHRUB_TRAIL_MS) return
    if (nearest.length === SHRUB_CONTACT_LIMIT && distance >= nearest[nearest.length - 1].distance) return
    let index = Math.min(nearest.length, SHRUB_CONTACT_LIMIT - 1)
    while (index > 0 && distance < nearest[index - 1].distance) {
        nearest[index] = nearest[index - 1]
        index--
    }
    nearest[index] = track
}

export function updateFoliageInteractions(now: number) {
    updateShrubPressure(now)
    if (now < nextSampleAt) {
        // Between samples only the shared shader clock advances, and only during a visible trail.
        if (activeUntil) {
            const seconds = (now - CLOCK_ORIGIN) * 0.001
            activeGrass?.setInteractionClock(seconds)
            if (activeShrubs) shrubMotion.clock.x = seconds
            if (now >= activeUntil) activeUntil = 0
        }
        return
    }
    nextSampleAt = now + SAMPLE_MS

    const outdoorGrass = TerrainManager.outdoorTerrain?.grass
    const player = MyPlayer.myChar
    const grass = !Lights.indoor && outdoorGrass?.interactionRadius && player ? outdoorGrass : undefined
    const shrubs = !Lights.indoor && !!player && !Settings.isDetalLevelLow()
        && StaticsManager.visibleShrubs.some(shrub => shrub.reactsToMovement)
    if (grass !== activeGrass || worldId !== MyPlayer.worldId) {
        activeGrass?.clearInteractions()
        activeGrass?.setInteractionClock(0, 0)
        activeGrass = grass
        worldId = MyPlayer.worldId
        activeUntil = 0
        tracks = new WeakMap()
        shrubMotion.clock.set(0, 0)
    }
    if (!shrubs) shrubMotion.clock.set(0, 0)
    activeShrubs = shrubs
    if (!player || (!grass && !shrubs)) return

    nearest.length = 0
    nearestGrass = undefined
    const maxDistanceSquared = (grass?.interactionRadius ?? (Settings.isDetalLevelHigh() ? 15 : 10)) ** 2
    const center = player.pos
    if (!MyPlayer.isDead.value) sampleActor(player, center, maxDistanceSquared, now)
    for (const id of CharacterManager.visibleCharacters) {
        const actor = CharacterManager.characters.get(id)
        if (actor !== player) sampleActor(actor, center, maxDistanceSquared, now)
    }
    for (const id of MonsterManager.visibleMonsters) sampleActor(MonsterManager.monsters.get(id), center, maxDistanceSquared, now)
    for (const id of NpcManager.visibleNpcs) sampleActor(NpcManager.npcs.get(id), center, maxDistanceSquared, now)
    for (const id of NpcManager.visibleGuards) sampleActor(NpcManager.guards.get(id), center, maxDistanceSquared, now)
    lastSampleAt = now

    if (!nearest.length && !nearestGrass && !activeUntil) return
    const seconds = (now - CLOCK_ORIGIN) * 0.001
    activeUntil = 0
    const first = nearestGrass as Track | undefined
    if (grass) {
        if (first) {
            const {start, end, movedAt, previousStart, previousMovedAt} = first
            grass.setInteractionCenter(center)
            grass.setMovementContact(0, start, end, (movedAt - CLOCK_ORIGIN) * 0.001,
                previousStart, now - previousMovedAt < GRASS_TRAIL_MS ? (previousMovedAt - CLOCK_ORIGIN) * 0.001 : undefined)
            activeUntil = movedAt + GRASS_TRAIL_MS
        } else grass.clearInteractions()
        grass.setInteractionClock(seconds, activeUntil ? (activeUntil - CLOCK_ORIGIN) * 0.001 : seconds)
    }
    if (shrubs) {
        let shrubUntil = 0
        for (let index = 0; index < SHRUB_CONTACT_LIMIT; index++) {
            const path = nearest[index]?.shrubPath
            const contact = shrubMotion.contacts[index]
            if (!path) {
                contact.end.w = -1
                continue
            }
            // Two continuous segments retain the sweep as new samples arrive.
            const start = path[0], middle = path[Math.floor((path.length - 1) / 2)], end = path[path.length - 1]
            contact.start.set(start.position.x, start.position.y, start.position.z, (start.time - CLOCK_ORIGIN) * 0.001)
            contact.middle.set(middle.position.x, middle.position.y, middle.position.z, (middle.time - CLOCK_ORIGIN) * 0.001)
            contact.end.set(end.position.x, end.position.y, end.position.z, (end.time - CLOCK_ORIGIN) * 0.001)
            shrubUntil = Math.max(shrubUntil, end.time + SHRUB_TRAIL_MS)
        }
        shrubMotion.clock.set(seconds, shrubUntil ? (shrubUntil - CLOCK_ORIGIN) * 0.001 : seconds)
        activeUntil = Math.max(activeUntil, shrubUntil)
    }
}
