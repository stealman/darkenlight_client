<template>
    <GameDialog backdrop-class="camp-menu camp-creation" window-class="adaptive camp-window"
        :close-on-backdrop="false" @close="goBack">
        <h1>{{ t('localCharacters.new') }}</h1>
        <div class="camp-rule" aria-hidden="true">✦ <i/> ✦</div>
        <div v-if="editable" class="camp-name">
            <label for="guest-character-name">{{ t('interface.name') }}</label>
            <input id="guest-character-name" type="text" :value="name" :disabled="creating" :aria-invalid="nameTaken"
                :aria-describedby="nameTaken ? 'guest-character-name-error' : shortName ? 'guest-character-hint' : undefined"
                maxlength="40" autocomplete="off"
                @input="emit('update:name', ($event.target as HTMLInputElement).value)" />
            <small v-if="shortName" id="guest-character-hint">{{ t('interface.short') }}</small>
        </div>
        <p v-if="nameTaken" id="guest-character-name-error" role="alert">{{ t('login.accountCharacterNameTaken') }}</p>
        <div class="guest-character-gender" role="group" :aria-label="t('characterGender.label')">
            <button v-for="option in ['M', 'F'] as const" :key="option" type="button"
                :aria-label="t(option === 'M' ? 'characterGender.male' : 'characterGender.female')"
                :aria-pressed="gender === option" :disabled="creating" @click="selectGender(option)">
                <span aria-hidden="true">{{ option === 'M' ? '♂' : '♀' }}</span>
                {{ t(option === 'M' ? 'characterGender.male' : 'characterGender.female') }}
            </button>
        </div>
        <div class="camp-classes">
            <div v-for="classKey in ['FIGHTER', 'MYSTIC'] as const" :key="classKey" class="guest-character-class-option">
                <button type="button" class="guest-character-class-label" :disabled="previewsLoading || creating"
                    :aria-pressed="selectedClass === classKey" @click="activatePreview(classKey)">
                    <img class="class-medallion" :src="classIcon(classKey)" alt="">
                    <span :class="'guest-character-creation-class--' + classKey.toLowerCase()">{{ t('classes.' + classKey.toLowerCase()) }}</span>
                </button>
            </div>
        </div>
        <div class="camp-specialty">{{ t(selectedClass === 'FIGHTER' ? 'interface.combat' : 'interface.magic') }}</div>
        <button class="dialog-button camp-play guest-character-creation-continue-action"
            :disabled="creating || (editable && !canCreate) || (!checkpointId && previewsLoading)" @click="continueCreation">
            {{ t(checkpointId ? 'checkpoints.load' : 'interface.enter') }}
        </button>
        <button class="camp-link guest-character-creation-back-action" @click="goBack">← {{ t('interface.back') }}</button>
        <details v-if="checkpoints?.length">
            <summary>{{ t('interface.more') }}</summary>
            <label>{{ t('checkpoints.label') }}
                <select v-model="checkpointId" :disabled="creating">
                    <option value="">{{ t('checkpoints.choose') }}</option>
                    <option v-for="checkpoint in checkpoints" :key="checkpoint.id" :value="checkpoint.id">{{ checkpointOption(checkpoint) }}</option>
                </select>
            </label>
        </details>
        <p v-if="checkpointError" role="alert">{{ checkpointError }}</p>
        <template #overlay>
            <div class="guest-character-preview" :aria-busy="previewsLoading">
                <canvas v-for="classKey in ['FIGHTER', 'MYSTIC'] as const" :key="classKey"
                    :ref="element => { if (element) previewCanvases[classKey] = element as HTMLCanvasElement }"
                    :class="{active: selectedClass === classKey}" aria-hidden="true"/>
                <strong>{{ name }}</strong>
            </div>
        </template>
    </GameDialog>
</template>


<script setup lang="ts">
import {classIcon} from "@/gui/classIcon"
import {computed, onMounted, onUnmounted, ref, watch} from 'vue'
import {prepareStarterPreviews} from '@/babylon/character/starterPreviews'
import GameDialog from '@/vue/views/GameDialog.vue'
import { useI18n } from '@/i18n'
import { AudioManager } from '@/babylon/audio/audioManager'
import {listCheckpoints, type CheckpointInfo} from '@/local/checkpoints'

const props = defineProps<{name: string, editable?: boolean, canCreate?: boolean, nameTaken?: boolean, allowCheckpoints?: boolean, preparedPreviews?: ReturnType<typeof prepareStarterPreviews>}>()
const emit = defineEmits<{
    'update:name': [name: string]
    create: [classKey: 'FIGHTER' | 'MYSTIC', gender: 'M' | 'F']
    restoreCheckpoint: [id: string]
    back: []
}>()
const { t, locale } = useI18n()
const shortName = computed(() => !props.nameTaken && props.name.trim().length < 3)
const checkpoints = ref<CheckpointInfo[]>()
const checkpointError = ref('')
const checkpointId = ref('')
const checkpointDate = computed(() => new Intl.DateTimeFormat(locale.value, {dateStyle: 'short', timeStyle: 'medium'}))
function checkpointOption(checkpoint: CheckpointInfo) {
    const name = checkpoint.questTitle ? `${t(checkpoint.questTitle)} · ${checkpoint.characterName}` : checkpoint.characterName
    return `${name} · ${checkpointDate.value.format(checkpoint.createdAt)}`
}
const previewCanvases: Record<string, HTMLCanvasElement> = {}
const previewsLoading = ref(true)
type StarterClass = 'FIGHTER' | 'MYSTIC'
const selectedClass = ref<StarterClass>('FIGHTER')
let previewRequests = 0
const creating = ref(false)
const gender = ref<'M' | 'F'>('M')
function selectGender(value: 'M' | 'F') {
    if (gender.value === value) return
    AudioManager.playGuiButtonClick()
    gender.value = value
}
function activatePreview(classKey: StarterClass) {
    if (previewsLoading.value) return
    AudioManager.playGuiButtonClick()
    selectedClass.value = classKey
    previewRequests++
}
let previews = props.preparedPreviews
async function refreshPreviews() {
    if (!previews || previews.controller.signal.aborted) previews = prepareStarterPreviews(gender.value)
    const {controller, ready} = previews
    previewsLoading.value = true
    const attach = await ready
    if (controller.signal.aborted) return
    if (attach) attach({
        canvases: [previewCanvases.FIGHTER, previewCanvases.MYSTIC],
        activeClass: () => selectedClass.value,
        previewRequests: () => previewRequests,
    })
    previewsLoading.value = false
}
onMounted(refreshPreviews)
watch(() => props.allowCheckpoints, async (available, _previous, onCleanup) => {
    if (!available) return
    let active = true
    onCleanup(() => { active = false })
    try {
        const list = await listCheckpoints()
        if (active) checkpoints.value = list
    } catch (error) {
        if (active) checkpointError.value = String(error)
    }
}, {immediate: true})
watch(gender, () => {
    previews?.controller.abort()
    void refreshPreviews()
})
onUnmounted(() => previews?.controller.abort())

const continueCreation = () => {
    if (creating.value || (props.editable && !props.canCreate) || (!checkpointId.value && previewsLoading.value)) return
    creating.value = true
    AudioManager.playGuiButtonClick()
    if (checkpointId.value) emit('restoreCheckpoint', checkpointId.value)
    else emit('create', selectedClass.value, gender.value)
}

const goBack = () => {
    if (creating.value) return
    AudioManager.playGuiButtonClick()
    emit('back')
}
</script>
