<template>
    <GuestCharacterCreationDialog v-if="chooseClass" v-model:name="name" editable :can-create="canCreate"
        :name-taken="nameTaken" :allow-checkpoints="checkpointAvailable" :prepared-previews="previews"
        @restore-checkpoint="restore" @create="create" @back="chooseClass = false" />
    <GameDialog v-else :backdrop-class="showPreview ? 'camp-menu camp-roster-menu' : 'camp-menu'" window-class="adaptive camp-window"
        content-class="local-characters" :close-on-backdrop="false" :close-on-escape="false">
        <h1>{{ t(pendingDelete ? 'localCharacters.deleteTitle' : showList ? 'interface.characters' : 'interface.newGame') }}</h1>
        <div class="camp-rule" aria-hidden="true">✦ <i/> ✦</div>
        <template v-if="pendingDelete">
            <p>{{ t('localCharacters.deleteDescription', {name: pendingDelete.name}) }}</p>
            <div class="dialog-actions">
                <button type="button" class="dialog-button" :disabled="busy" @click="AudioManager.playGuiButtonClick(); pendingDelete = null">{{ t('localCharacters.cancel') }}</button>
                <button type="button" class="dialog-button camp-delete" :disabled="busy" @click="removeCharacter">{{ t('localCharacters.delete') }}</button>
            </div>
        </template>
        <template v-else-if="showList">
            <div class="camp-roster">
                <div v-for="profile in visibleProfiles" :key="profile.id" class="camp-row" :class="{selected: selected === profile}">
                    <button class="camp-profile" :data-profile-id="profile.id" :disabled="busy" :aria-pressed="selected === profile"
                        @click="selectedId = profile.id; AudioManager.playGuiButtonClick()" @dblclick="start(profile)">
                        <img class="class-medallion" :src="classIcon(characterClass(profile))" alt="">
                        <span>
                            <strong>{{ profile.name }}</strong>
                            <b :class="{mystic: characterClass(profile) === 'MYSTIC'}">{{ t('classes.' + characterClass(profile).toLowerCase()) }}<template v-if="profile.godmode"> · GODMODE</template></b>
                            <small v-if="profile.gm">{{ t(characterGameMode(profile) === 'authoring' ? 'localCharacters.authoringMode' : 'localCharacters.bundledMode') }}</small>
                            <small v-else-if="summaries[profile.id]">{{ characterTime(profile) }}</small>
                        </span>
                    </button>
                    <button class="camp-link" :data-delete-profile-id="profile.id" :disabled="busy"
                        :aria-label="t('localCharacters.deleteNamed', {name: profile.name})" :title="t('localCharacters.deleteNamed', {name: profile.name})"
                        @click="AudioManager.playGuiButtonClick(); error = ''; pendingDelete = profile"><i class="pi pi-trash"/></button>
                </div>
            </div>
            <button type="button" class="dialog-button camp-play" :disabled="busy" @click="start(selected)">{{ t('localCharacters.continue') }}</button>
            <button type="button" class="camp-link camp-new" :disabled="busy" @click="adding = true; preparePreviews(); AudioManager.playGuiButtonClick()">
                <i class="pi pi-plus"/> {{ t('localCharacters.new') }}
            </button>
        </template>
        <template v-else-if="profilesLoaded">
            <form @submit.prevent="beginCreation">
                <div class="camp-name">
                    <label for="local-character-name">{{ t('interface.name') }}</label>
                    <input id="local-character-name" v-model.trim="name" type="text" :disabled="busy" :aria-invalid="nameTaken"
                        :aria-describedby="nameTaken ? 'local-character-name-error' : shortName ? 'local-character-hint' : undefined"
                        maxlength="40" autocomplete="off" @focus="preparePreviews" />
                    <small v-if="shortName" id="local-character-hint">{{ t('interface.short') }}</small>
                </div>
                <p v-if="nameTaken" id="local-character-name-error" role="alert">{{ t('login.accountCharacterNameTaken') }}</p>
                <button class="dialog-button camp-play" :disabled="!canCreate">{{ t(gm ? 'interface.enter' : 'interface.choose') }}</button>
                <details :open="gm || godmode">
                    <summary>{{ t('interface.more') }}</summary>
                    <label for="local-character-gm">
                        <Checkbox input-id="local-character-gm" v-model="gm" binary :disabled="busy || godmode" /> {{ t('localCharacters.gm') }}
                    </label>
                    <label for="local-character-godmode">
                        <Checkbox input-id="local-character-godmode" v-model="godmode" binary :disabled="busy || gm" /> GODMODE
                    </label>
                    <label v-if="gm && authoringAvailable" for="local-character-authoring">
                        <Checkbox input-id="local-character-authoring" v-model="authoring" binary :disabled="busy" /> {{ t('localCharacters.authoring') }}
                    </label>
                </details>
            </form>
            <button v-if="visibleProfiles.length" class="camp-link" :disabled="busy" @click="adding = false; AudioManager.playGuiButtonClick()">← {{ t('interface.back') }}</button>
        </template>
        <p v-if="error" role="alert">{{ error }}</p>
        <template #overlay>
            <div v-if="showPreview" :key="selected.id" class="guest-character-preview camp-selected-preview" :aria-busy="!previewReady">
                <canvas ref="rosterCanvas" :class="{active: previewReady}" aria-hidden="true"/>
                <span v-if="!previewReady" role="status">{{ t('app.loadingCharacter') }}…</span>
                <strong>{{ selected.name }}</strong>
            </div>
        </template>
    </GameDialog>
</template>


<script setup lang="ts">
import {classIcon} from "@/gui/classIcon"
import {computed, onBeforeUnmount, onMounted, ref, shallowReactive, watch} from 'vue'
import Checkbox from 'primevue/checkbox'
import GameDialog from './GameDialog.vue'
import GuestCharacterCreationDialog from './guestCharacterCreationDialog.vue'
import {createProfile, deleteProfile, listProfiles, loadSave, type CharacterProfile} from '@/local/saveStore'
import {canAuthorLocalWorld} from '@/local/authoring'
import {restoreCheckpoint} from '@/local/checkpoints'
import {characterGameMode} from '@/local/workerProtocol'
import {useI18n} from '@/i18n'
import {EJSON} from 'bson'
import {OUTDOOR_DAY_NIGHT_CYCLE_DURATION_MS} from '@game/world/dayNightCycle'
import {AudioManager} from '@/babylon/audio/audioManager'
import {preloadStarterAssets, prepareStarterPreviews, showSavedPreview, type SavedAppearance} from '@/babylon/character/starterPreviews'

const emit = defineEmits<{start: [profile: CharacterProfile], enter: []}>()
const {t} = useI18n()
const profiles = ref<CharacterProfile[]>([])
const authoringAvailable = ref(false)
const checkpointAvailable = computed(() => authoringAvailable.value && new URLSearchParams(location.search).get('transport') !== 'websocket')
const authoring = ref(true)
const visibleProfiles = computed(() => profiles.value.filter(profile => characterGameMode(profile) === 'play' || authoringAvailable.value))
const adding = ref(false)
const selectedId = ref<string>()
const selected = computed(() => visibleProfiles.value.find(profile => profile.id === selectedId.value) ?? visibleProfiles.value[0])
const showList = computed(() => !adding.value && visibleProfiles.value.length > 0)
const summaries = shallowReactive<Record<string, SavedAppearance & {gameTimeMs: number}>>({})
function characterClass(profile: CharacterProfile) {
    return profile.gm ? 'GM' : summaries[profile.id]?.classKey ?? profile.classKey
}
function characterTime(profile: CharacterProfile) {
    const cycles = summaries[profile.id].gameTimeMs / OUTDOOR_DAY_NIGHT_CYCLE_DURATION_MS
    const minutes = Math.floor((cycles % 1) * 24 * 60)
    const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
    return t('dayNight.dateTime', {day: Math.floor(cycles) + 1, time})
}
const name = ref('')
const profilesLoaded = ref(false)
const nameTaken = computed(() => profiles.value.some(profile => profile.name.trim().toLowerCase() === name.value.trim().toLowerCase()))
const shortName = computed(() => !nameTaken.value && name.value.length > 0 && name.value.trim().length < 3)
const canCreate = computed(() => profilesLoaded.value && !busy.value && name.value.trim().length >= 3 && name.value.trim().length <= 40 && !nameTaken.value)
const gm = ref(false)
const godmode = ref(false)
const chooseClass = ref(false)
const busy = ref(false)
const error = ref('')
const pendingDelete = ref<CharacterProfile | null>(null)
const rosterCanvas = ref<HTMLCanvasElement>()
const previewReady = ref(false)
const failedPreviews = shallowReactive(new Set<string>())
const showPreview = computed(() => showList.value && !pendingDelete.value && !busy.value && !failedPreviews.has(selected.value.id))
let previews: ReturnType<typeof prepareStarterPreviews> | undefined
function preparePreviews() {
    if (!previews || previews.controller.signal.aborted) previews = prepareStarterPreviews()
}
// The roster and class chooser share one engine and must never own it simultaneously.
watch(showList, active => { if (active) previews?.controller.abort() }, {flush: 'sync'})
watch([rosterCanvas, () => showPreview.value ? summaries[selected.value.id] : undefined], ([canvas, appearance], _, onCleanup) => {
    previewReady.value = false
    if (!canvas || !appearance) return
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    void showSavedPreview(controller.signal, appearance, canvas, () => { previewReady.value = true }).catch(reason => {
        if (controller.signal.aborted) return
        console.warn('Could not render saved character', reason)
        failedPreviews.add(selected.value.id)
    })
}, {flush: 'post'})
watch(() => profilesLoaded.value && !visibleProfiles.value.length, empty => {
    if (empty) preparePreviews()
})
onBeforeUnmount(() => previews?.controller.abort())
onMounted(async () => {
    void preloadStarterAssets().catch(error => console.warn('Could not preload starter assets', error))
    try {
        const [available, savedProfiles] = await Promise.all([canAuthorLocalWorld(), listProfiles()])
        authoringAvailable.value = available
        profiles.value = savedProfiles
        profilesLoaded.value = true
        await Promise.all(visibleProfiles.value.map(async profile => {
            try {
                const contents = await loadSave(profile.id)
                const character = contents ? EJSON.parse(contents).collections?.characters?.[0] : undefined
                summaries[profile.id] = {
                    classKey: character?.class ?? (profile.gm ? 'GM' : profile.classKey),
                    gender: character?.gender ?? profile.gender,
                    headTypeId: character?.headTypeId,
                    hairTypeId: character?.hairTypeId,
                    hairColorId: character?.hairColorId,
                    equipSet: character?.equipSet,
                    gameTimeMs: Number.isFinite(character?.gameTimeMs) && character.gameTimeMs >= 0 ? character.gameTimeMs : 0,
                }
            } catch (value) { failedPreviews.add(profile.id); error.value = String(value) }
        }))
    } catch (value) { error.value = String(value) }
})
function start(profile: CharacterProfile) {
    if (busy.value) return
    AudioManager.playGuiButtonClick()
    busy.value = true
    emit('enter')
    emit('start', profile)
}
async function removeCharacter() {
    if (busy.value || !pendingDelete.value) return
    AudioManager.playGuiButtonClick()
    busy.value = true
    error.value = ''
    try {
        const id = pendingDelete.value.id
        await deleteProfile(id)
        delete summaries[id]
        profiles.value = profiles.value.filter(profile => profile.id !== id)
        pendingDelete.value = null
    } catch (value) { error.value = String(value) }
    finally { busy.value = false }
}
async function create(classKey: 'FIGHTER' | 'MYSTIC', gender: 'M' | 'F' = 'M') {
    busy.value = true
    try {
        const profile = await createProfile(name.value.trim(), gm.value, classKey, gender, {
            authoring: gm.value && authoringAvailable.value && authoring.value, godmode: godmode.value,
        })
        chooseClass.value = false
        emit('start', profile)
    } catch (value) { error.value = String(value); chooseClass.value = false; busy.value = false }
}
async function restore(id: string) {
    busy.value = true
    try {
        const profile = await restoreCheckpoint(id, name.value.trim(), godmode.value)
        chooseClass.value = false
        emit('start', profile)
    } catch (value) {
        error.value = String(value)
        chooseClass.value = false
        busy.value = false
    }
}
function beginCreation() {
    if (!canCreate.value) return
    AudioManager.playGuiButtonClick()
    // Request fullscreen synchronously from the submit gesture, before class selection.
    emit('enter')
    error.value = ''
    if (gm.value) void create('FIGHTER')
    else chooseClass.value = true
}
</script>
