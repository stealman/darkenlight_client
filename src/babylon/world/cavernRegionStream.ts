import {type CavernChunk, type CavernChunkPosition} from './cavernChunks'
import {CAVERN_REGION_SIZE, cavernIndexName, cavernRegionKey, decodeCavernIndex, decodeCavernRegion} from './cavernRegionData'
import type {CavernDetail} from './rockyCavernSurface'

declare const __CLIENT_BUILD_ID__: string

const MAX_REQUESTS = 3
const REGION_CACHE_SIZE = 24

type RegionCallbacks = {
    origin(x: number, z: number): void
    load(chunks: CavernChunk[]): void
    evict(chunks: CavernChunk[]): void
    fail(error: unknown): void
}

export class CavernRegionStream {
    private readonly controller = new AbortController()
    private readonly base = new URL('./world/', document.baseURI)
    private index?: ReturnType<typeof decodeCavernIndex>
    private readonly loaded = new Map<string, CavernChunk[]>()
    private readonly loading = new Set<string>()
    private desired: string[] = []

    constructor(private readonly worldId: number, private readonly detail: CavernDetail, private readonly callbacks: RegionCallbacks) {
        void this.open()
    }

    isPendingAt(x: number, z: number) {
        const key = cavernRegionKey(x + 0.5, z + 0.5)
        return !this.index || (this.index.regions.has(key) && !this.loaded.has(key))
    }

    update(wanted: ReadonlySet<string>, center: CavernChunkPosition) {
        if (!this.index) return
        const regions = new Set<string>()
        for (const key of wanted) {
            const [x, z] = key.split(':').map(Number)
            const region = cavernRegionKey(x, z)
            if (this.index.regions.has(region)) regions.add(region)
        }
        const current = cavernRegionKey(center.x, center.z)
        const distance = (key: string) => {
            const [x, z] = key.split(':').map(Number)
            return (x + CAVERN_REGION_SIZE / 2 - center.x) ** 2 + (z + CAVERN_REGION_SIZE / 2 - center.z) ** 2
        }
        this.desired = [...regions].sort((a, b) => a === current ? -1 : b === current ? 1 : distance(a) - distance(b))
        for (const key of this.desired) {
            const chunks = this.loaded.get(key)
            if (!chunks) continue
            this.loaded.delete(key)
            this.loaded.set(key, chunks)
        }
        this.trim()
        this.pump()
    }

    dispose() {
        this.controller.abort()
    }

    private async open() {
        try {
            const response = await this.fetch(cavernIndexName(this.worldId, __CLIENT_BUILD_ID__))
            this.index = decodeCavernIndex(await response.json(), this.detail)
            if (!this.controller.signal.aborted) this.callbacks.origin(this.index.x, this.index.z)
        } catch (error) {
            this.fail(error)
        }
    }

    private async fetch(path: string) {
        const response = await fetch(new URL(path, this.base), {signal: this.controller.signal})
        if (!response.ok) throw new Error(`Missing cavern asset: ${path} (${response.status})`)
        return response
    }

    private pump() {
        if (this.controller.signal.aborted || !this.index) return
        for (const key of this.desired) {
            if (this.loading.size >= MAX_REQUESTS) break
            if (this.loading.has(key) || this.loaded.has(key)) continue
            this.loading.add(key)
            void this.load(key, this.index.regions.get(key)!)
        }
    }

    private async load(key: string, file: string) {
        try {
            const response = await this.fetch(`caverns/${this.worldId}/${this.detail}/${file}`)
            if (!response.body) throw new Error('Empty cavern response')
            const bytes = response.body.pipeThrough(new DecompressionStream('gzip'))
            const buffer = await new Response(bytes).arrayBuffer()
            if (this.controller.signal.aborted) return
            const chunks = decodeCavernRegion(buffer, key)
            this.loaded.set(key, chunks)
            this.callbacks.load(chunks)
            this.trim()
        } catch (error) {
            this.fail(error)
        } finally {
            this.loading.delete(key)
            this.pump()
        }
    }

    private trim() {
        for (const [key, chunks] of this.loaded) {
            if (this.loaded.size <= REGION_CACHE_SIZE) break
            if (this.desired.includes(key)) continue
            this.loaded.delete(key)
            this.callbacks.evict(chunks)
        }
    }

    private fail(error: unknown) {
        if (this.controller.signal.aborted) return
        this.dispose()
        this.callbacks.fail(error)
    }
}
