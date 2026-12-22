import { WorldAreaIndex, type WorldArea } from './worldAreas'
import type { WorldEnvironment } from '@game/db/documents/worldDoc'
import type { EnvironmentMapId } from '@game/world/environmentMaps'
import { DAY_ENVIRONMENT_INTENSITY, INDOOR_ENVIRONMENT_INTENSITY, NIGHT_ENVIRONMENT_INTENSITY } from '@/babylon/scene/lighting/lightConfig'
import type { WorldAreasData } from '@/network/messageIfs'
import { ref } from 'vue'
import { worldLoading } from '@/gui/worldLoading'

const AREA_LIGHTING_DURATION_MS = 3000
type LightingTransition = {start: number, from: number, fromNight: number, day: number, night: number}

export const WorldAreaManager = {
    worldId: -1,
    worldName: '',
    revision: 0,
    announcement: ref<{name: string, sequence: number} | null>(null),
    currentAreaId: undefined as number | null | undefined,
    environmentMap: undefined as EnvironmentMapId | undefined,
    worldLighting: {} as Partial<WorldEnvironment>,
    environmentIntensity: DAY_ENVIRONMENT_INTENSITY,
    nightEnvironmentIntensity: NIGHT_ENVIRONMENT_INTENSITY,
    lightingTransition: null as LightingTransition | null,
    get worldIntensity() {
        return this.worldLighting.environmentIntensity
            ?? (this.worldLighting.type === 'indoor' ? INDOOR_ENVIRONMENT_INTENSITY : DAY_ENVIRONMENT_INTENSITY)
    },
    announcementSequence: 0,
    lastAnnouncementAt: -Infinity,
    pendingAnnouncement: null as string | null,
    lastX: NaN,
    lastZ: NaN,
    resetLocation(resetCooldown = true) {
        if (resetCooldown) this.lastAnnouncementAt = -Infinity
        this.pendingAnnouncement = null
        this.currentAreaId = undefined
        this.environmentMap = undefined
        this.lightingTransition = null
        this.environmentIntensity = this.worldIntensity
        this.nightEnvironmentIntensity = this.worldLighting.nightEnvironmentIntensity ?? NIGHT_ENVIRONMENT_INTENSITY
        this.lastX = this.lastZ = NaN
        this.announcement.value = null
    },
    setAreaLighting(area: WorldArea | null, blend: boolean, now: number) {
        const day = this.index.inherited(area, 'environmentIntensity') ?? this.worldIntensity
        const night = this.index.inherited(area, 'nightEnvironmentIntensity')
            ?? this.worldLighting.nightEnvironmentIntensity ?? NIGHT_ENVIRONMENT_INTENSITY
        const target = this.lightingTransition
        if (day === (target?.day ?? this.environmentIntensity) && night === (target?.night ?? this.nightEnvironmentIntensity)) return
        if (blend) {
            this.lightingTransition = {start: now, from: this.environmentIntensity, fromNight: this.nightEnvironmentIntensity, day, night}
        } else {
            this.lightingTransition = null
            this.environmentIntensity = day
            this.nightEnvironmentIntensity = night
        }
    },
    updateLighting(now: number) {
        const transition = this.lightingTransition
        if (!transition) return
        const t = Math.max(0, (now - transition.start) / AREA_LIGHTING_DURATION_MS)
        if (t >= 1) {
            this.environmentIntensity = transition.day
            this.nightEnvironmentIntensity = transition.night
            this.lightingTransition = null
            return
        }
        const blend = t * t * (3 - 2 * t)
        this.environmentIntensity = transition.from + (transition.day - transition.from) * blend
        this.nightEnvironmentIntensity = transition.fromNight + (transition.night - transition.fromNight) * blend
    },
    updateLocation(worldId: number, x: number, z: number, now = Date.now()) {
        if (worldId !== this.worldId) return
        this.updateLighting(now)
        if (x !== this.lastX || z !== this.lastZ) {
            const refresh = Number.isNaN(this.lastX)
            this.lastX = x; this.lastZ = z
            const area = this.index.getAt(x, z)
            const changed = (area?.id ?? null) !== this.currentAreaId
            if (changed || refresh) {
                this.environmentMap = this.index.inherited(area, 'environmentMap')
                // The first location in a world and edits to the current area apply immediately.
                this.setAreaLighting(area, changed && this.currentAreaId !== undefined, now)
            }
            if (changed) {
                this.currentAreaId = area?.id ?? null
                this.pendingAnnouncement = area?.name ?? (this.worldName || null)
            } else if (this.pendingAnnouncement !== null) {
                this.pendingAnnouncement = area?.name ?? (this.worldName || null)
            }
        }
        // Check the deadline even when standing still after a boundary crossing.
        if (!worldLoading.value && this.pendingAnnouncement !== null && now - this.lastAnnouncementAt >= 5000) {
            this.announcement.value = {name: this.pendingAnnouncement, sequence: ++this.announcementSequence}
            this.lastAnnouncementAt = now
            this.pendingAnnouncement = null
        }
    },
    index: new WorldAreaIndex([]),
    // A single notification stream also serves the GM editor for other worlds.
    response: ref<WorldAreasData | null>(null),
    setWorld(worldId: number, areas: WorldAreasData['areas'], revision = 0, worldName = '', lighting: Partial<WorldEnvironment> = {}) {
        this.worldLighting = lighting
        if (worldId !== this.worldId) this.resetLocation(false)
        this.lastX = this.lastZ = NaN
        this.worldId = worldId
        this.worldName = worldName
        this.revision = revision
        this.index = new WorldAreaIndex(areas)
    },
    receive(data: WorldAreasData) {
        if (!data.error && data.worldId === this.worldId && data.revision >= this.revision) {
            if (data.worldLighting) this.worldLighting = {...this.worldLighting, ...data.worldLighting}
            this.lastX = this.lastZ = NaN
            this.index = new WorldAreaIndex(data.areas)
            this.revision = data.revision
        }
        this.response.value = data
    },
}
