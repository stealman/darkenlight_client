import { Matrix, type Mesh } from '@babylonjs/core'

const SETTLE_MS = 350
const FRAME_BUDGET_MS = 9
const JOB_INTERVAL_MS = 110

type Job = () => Promise<void> | void

// Rebuild priorities at each stop. A running job can finish, but cannot start
// another one until the player stops again. Visible work bypasses this queue.
export class IdlePreparation {
    private readonly prepared = new WeakSet<object>()
    private readonly jobs = new Map<object, Job>()
    private stationarySince = -1
    private running = 0
    private collectAt = 0
    private lastJobAt = 0

    add(key: object, job: Job) {
        if (!this.prepared.has(key) && !this.jobs.has(key)) this.jobs.set(key, job)
    }

    addInstances(mesh: Mesh, allocate?: () => void) {
        if (mesh.isEnabled()) return
        this.add(mesh, () => {
            if (mesh.isDisposed() || mesh.isEnabled()) return
            // Babylon selects THIN_INSTANCES from the live count. Submit the
            // shader with a temporary instance, restoring the batch before
            // movement or equipment changes can use it on the next frame.
            const count = mesh.thinInstanceCount
            const skipBounds = mesh.doNotSyncBoundingInfo
            let temporary = false
            try {
                mesh.doNotSyncBoundingInfo = true
                allocate?.()
                temporary = !mesh.getVertexBuffer('world0')
                if (temporary) mesh.thinInstanceSetBuffer('matrix', new Float32Array(Matrix.Identity().m), 16, false)
                else mesh.thinInstanceCount = 1
                for (const sub of mesh.subMeshes) mesh.material?.isReadyForSubMesh(mesh, sub, true)
            } finally {
                if (temporary) mesh.thinInstanceSetBuffer('matrix', null)
                else mesh.thinInstanceCount = count
                mesh.doNotSyncBoundingInfo = skipBounds
            }
        })
    }

    update(start: number, moving: boolean, collect: (queue: IdlePreparation) => void) {
        if (moving) {
            if (this.jobs.size) this.jobs.clear()
            this.collectAt = 0
            this.stationarySince = -1
            return
        }
        if (this.stationarySince < 0) this.stationarySince = start
        if (start - this.stationarySince < SETTLE_MS || start - this.lastJobAt < JOB_INTERVAL_MS || this.running >= 2
            || (performance.now() - start > FRAME_BUDGET_MS &&
                start - Math.max(this.stationarySince, this.lastJobAt) < 1000)) return
        if (start >= this.collectAt) {
            this.collectAt = start + 1500
            collect(this)
            return
        }
        if (!this.jobs.size) return
        const [key, job] = this.jobs.entries().next().value!
        this.jobs.delete(key)
        this.prepared.add(key)
        this.lastJobAt = start
        void this.run(job)
    }

    private async run(job: Job) {
        this.running++
        try {
            await job()
        } catch (error) {
            console.warn('Idle preparation failed', error)
        } finally {
            this.running--
        }
    }
}
