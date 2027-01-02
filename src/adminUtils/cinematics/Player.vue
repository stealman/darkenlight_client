<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { controls, createDirector, loadSettings } from './player'
import { defaults, shots, type makeShot } from './shots'

const canvas = ref<HTMLCanvasElement>()
const index = ref(0),
    elapsed = ref(0)
const playing = ref(false),
    continuous = ref(true),
    clean = ref(false),
    free = ref(false)
const busy = ref(true),
    failure = ref('')
const shot = computed(() => shots[index.value])
const settings = ref(loadSettings())
const params = computed(() => settings.value[index.value])
let director: ReturnType<typeof createDirector>
let prepared: Awaited<typeof director.ready>
let active: Awaited<ReturnType<typeof makeShot>> | undefined
let dirty = true

function refresh() {
    active?.light(params.value)
    if (!free.value) active?.frame(elapsed.value / shot.value.duration)
    dirty = true
}
watch(
    params,
    () => {
        refresh()
        try {
            localStorage.setItem(
                'darkenlight.cinematics',
                JSON.stringify(Object.fromEntries(shots.map(({ id }, i) => [id, settings.value[i]]))),
            )
        } catch {
            /* Playback is independent of storage. */
        }
    },
    { deep: true },
)

function select(i: number, autoplay = false) {
    if (free.value) toggleCamera()
    const result = prepared[i]
    index.value = i
    elapsed.value = 0
    active = result.status === 'fulfilled' ? result.value : undefined
    failure.value = result.status === 'rejected' ? String(result.reason) : ''
    playing.value = !!active && autoplay
    refresh()
}
function seek(time: number) {
    if (!active) return
    if (free.value) toggleCamera()
    elapsed.value = Math.min(shot.value.duration, Math.max(0, time))
    active.frame(elapsed.value / shot.value.duration)
    dirty = true
}
function play() {
    if (!active) return
    if (free.value) toggleCamera()
    if (elapsed.value >= shot.value.duration) seek(0)
    playing.value = !playing.value
}
function toggleCamera() {
    if (!active) return
    playing.value = false
    free.value = !free.value
    if (free.value) {
        active.camera.attachControl(canvas.value!, true)
        canvas.value!.focus()
    } else {
        active.camera.detachControl()
        active.camera.cameraDirection.setAll(0)
        active.camera.cameraRotation.setAll(0)
        refresh()
    }
}
async function fullscreen() {
    if (document.fullscreenElement) await document.exitFullscreen()
    else {
        clean.value = true
        try {
            await document.documentElement.requestFullscreen()
        } catch {
            /* H still restores controls when fullscreen is unavailable. */
        }
    }
}
function fullscreenChanged() {
    clean.value = !!document.fullscreenElement
}
function keydown(e: KeyboardEvent) {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return
    if (e.code === 'Escape') clean.value = false
    else if (e.code === 'KeyH') clean.value = !clean.value
    else if (e.code === 'KeyF') void fullscreen()
    else if (e.code === 'KeyR') seek(0)
    else if (e.code === 'KeyC') toggleCamera()
    else if (e.code === 'Space') play()
    else return
    e.preventDefault()
}
function render() {
    if (!active || (!dirty && !playing.value && !free.value)) return
    if (playing.value && !dirty) {
        seek(elapsed.value + director.engine.getDeltaTime() * 0.001 * params.value.speed)
    }
    active.scene.render()
    dirty = false
    if (playing.value && elapsed.value >= shot.value.duration) {
        playing.value = false
        if (continuous.value && index.value + 1 < shots.length) select(index.value + 1, true)
    }
}
onMounted(async () => {
    director = createDirector(canvas.value!)
    director.engine.onResizeObservable.add(() => {
        dirty = true
    })
    director.engine.runRenderLoop(render)
    window.addEventListener('keydown', keydown)
    document.addEventListener('fullscreenchange', fullscreenChanged)
    prepared = await director.ready
    busy.value = false
    const initial = new URLSearchParams(location.search).get('scene')
    select(Math.max(0, shots.findIndex(({ id }) => id === initial)))
})
onBeforeUnmount(() => {
    window.removeEventListener('keydown', keydown)
    document.removeEventListener('fullscreenchange', fullscreenChanged)
    director?.dispose()
})
</script>

<template>
    <main class="studio" :class="{clean}">
        <section class="monitor">
            <canvas ref="canvas" tabindex="0" aria-label="Náhled scény" @dblclick="fullscreen"></canvas>
            <p v-if="failure || (busy && !clean)" role="status">{{ failure || 'Připravuji scénu…' }}</p>
        </section>
        <aside v-show="!clean">
            <a href="adminUtils">‹ &nbsp; Darkenlight</a>
            <h1>Filmové scény</h1>
            <nav aria-label="Výběr scény">
                <button v-for="(item,i) in shots" :key="item.id" :disabled="busy" :aria-pressed="index===i"
                    @click="select(i)"><small>0{{ i+1 }}</small> {{ item.title }} <small>{{ item.duration }} s</small></button>
            </nav>
            <label><input v-model="continuous" type="checkbox"> Navázat další scénou</label>
            <hr>
            <label v-for="c in controls" :key="c.key" class="parameter">
                {{ c.label }} <output>{{ c.format(params[c.key]) }}</output>
                <input v-model.number="params[c.key]" type="range" :min="c.min" :max="c.max" :step="c.step" :aria-label="c.label">
            </label>
            <button @click="settings[index]=defaults(shot)">Výchozí nastavení záběru</button>
            <hr>
            <button :disabled="busy" :aria-pressed="free" @click="toggleCamera">{{ free?'Zpět na trasu':'Volná kamera' }} · C</button>
            <p>{{ free?'Pohyb WASD · výška Q/E · rozhlížení tažením myši':'Mezerník přehrává a pozastaví · R vrátí záběr na začátek' }}</p>
            <p>H skryje a zobrazí ovládání · F přepne celou obrazovku</p>
        </aside>
        <footer v-show="!clean">
            <button title="Na začátek záběru (R)" aria-label="Na začátek záběru" @click="seek(0)">↺</button>
            <button class="play" :disabled="busy" @click="play">{{ playing?'Pauza':'Přehrát' }}</button>
            <input type="range" aria-label="Čas záběru" min="0" :max="shot.duration" step=".01" :value="elapsed"
                @input="seek(($event.target as HTMLInputElement).valueAsNumber)">
            <output>{{ elapsed.toFixed(2) }} / {{ shot.duration }} s</output>
            <button title="Celá obrazovka (F)" aria-label="Celá obrazovka" @click="fullscreen">⛶</button>
        </footer>
    </main>
</template>

<style>
body { margin:0 }
.studio { display:grid; grid-template-columns:minmax(0,1fr) 292px; grid-template-rows:minmax(0,1fr) auto;
    height:100dvh; background:var(--black); color:var(--hud-text); font:16px var(--font-body); color-scheme:dark }
.studio.clean { display:block; cursor:none }
.monitor { position:relative; height:100%; overflow:hidden }
.monitor canvas { display:block; width:100%; height:100%; outline:none; touch-action:none }
.monitor p { position:absolute; inset:45% 0 auto; text-align:center; background:var(--shadow-heavy); padding:12px }
.studio aside,.studio footer { background:var(--ink); padding:16px; border:var(--edge) }
.studio aside { grid-area:1/2/3/3; overflow:auto; padding:24px 20px }
.studio a,.studio h1 { font-family:var(--font-title); color:var(--gold-bright); text-decoration:none }
.studio a { font-size:13px; letter-spacing:2px; color:var(--hud-light) }
.studio h1 { font-size:22px; margin:4px 0 20px }
.studio hr { height:1px; border:none; background:var(--rule); margin:18px 0 }
.studio button { font:inherit; color:inherit; cursor:pointer; padding:8px; border:var(--edge);
    background:var(--button-face); border-radius:var(--radius-sm) }
.studio aside button { width:100% }
.studio button:hover,.studio button[aria-pressed=true] { border:var(--edge-active); background:var(--button-amber) }
.studio nav button { display:flex; align-items:center; gap:9px; margin-bottom:6px; min-height:44px }
.studio small,.studio aside p,.studio output { color:var(--paper-dim); font-variant-numeric:tabular-nums }
.studio small:last-child { margin-left:auto }
.studio aside p { font-size:14px; margin:10px 0 }
.studio .parameter { display:block; margin-bottom:12px }
.studio aside output { float:right }
.studio input { accent-color:var(--hud-light); cursor:pointer }
.studio aside input[type=range] { width:100%; margin:4px 0 0 }
.studio footer { display:flex; gap:12px; align-items:center; font-variant-numeric:tabular-nums }
.studio footer input { flex:1; min-width:0 }
.studio footer button { min-width:42px }
.studio footer .play { min-width:87px; background:var(--button-primary) }
.studio footer output { width:96px; text-align:center }
@media (max-width:800px) {
    .studio { grid-template-columns:100%; grid-template-rows:50vh auto 1fr }
    .studio aside { grid-area:3/1 }
    .studio footer { padding:5px; gap:4px }
}
</style>
