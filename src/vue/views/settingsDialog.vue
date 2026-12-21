<template>
    <div class="settings-dialog-root">
        <GameDialog :title="t('app.settings')" backdrop-id="setting-dialog-backdrop" @close="closeDialog">
            <template #header>
                <button v-for="tab in tabs" :key="tab.id" type="button" class="tab-item"
                    :aria-pressed="tab.id === activeTabId" :class="{active: tab.id === activeTabId}" @click="activeTabId = tab.id">
                    <i :class="['pi',tab.icon]" aria-hidden="true"/>{{ tab.name }}
                </button>
            </template>

            <div v-if="activeTabId == 1">
                <div class="settings-scroll">
                    <div>{{ t('settings.deviceDescription') }}</div>
                    <div class="dialog-actions dialog-actions--spaced">
                        <button class="dialog-button" :class="{ selected: selectedDeviceType === 'DESKTOP' }" @click="setDeviceType('DESKTOP')">
                            <span class="ui-text-gradient--button-state">{{ t('settings.deviceDesktop') }}</span>
                        </button>
                        <button class="dialog-button" :class="{ selected: selectedDeviceType === 'TABLET' }" @click="setDeviceType('TABLET')">
                            <span class="ui-text-gradient--button-state">{{ t('settings.deviceTablet') }}</span>
                        </button>
                        <button class="dialog-button" :class="{ selected: selectedDeviceType === 'PHONE' }" @click="setDeviceType('PHONE')">
                            <span class="ui-text-gradient--button-state">{{ t('settings.devicePhone') }}</span>
                        </button>
                    </div>

                    <div v-if="storedSettings.deviceType == 'TABLET' || storedSettings.deviceType == 'PHONE'" class="settings-row">
                        <table>
                            <tbody>
                                <tr>
                                    <td class="settings-joystick-label">{{ t('settings.joystickSettings') }}</td>
                                </tr>

                                <tr>
                                    <td align="center">
                                        <div>
                                            <button class="dialog-button" @click="joystickSizeChanged(10)"><span class="ui-text-gradient--button-state">+</span></button>
                                            <button class="dialog-button" @click="joystickSizeChanged(-10)"><span class="ui-text-gradient--button-state">-</span></button>
                                        </div>
                                    </td>
                                </tr>

                                <tr>
                                    <td align="center">
                                        <div>
                                            <button class="dialog-button" @click="joystickLeftChanged(-10)"><span class="ui-text-gradient--button-state">&larr;</span></button>
                                            <button class="dialog-button" @click="joystickBottomChanged(10)"><span class="ui-text-gradient--button-state">&uarr;</span></button>
                                            <button class="dialog-button" @click="joystickBottomChanged(-10)"><span class="ui-text-gradient--button-state">&darr;</span></button>
                                            <button class="dialog-button" @click="joystickLeftChanged(10)"><span class="ui-text-gradient--button-state">&rarr;</span></button>
                                        </div>
                                    </td>
                                </tr>
                            </tbody>
                        </table>

                        <table class="settings-row">
                            <tbody>
                                <tr>
                                    <td class="settings-joystick-label">{{ t('settings.targetLockSettings') }}</td>
                                </tr>

                                <tr>
                                    <td align="center">
                                        <div>
                                            <button class="dialog-button" @click="targetLockSizeChanged(10)"><span class="ui-text-gradient--button-state">+</span></button>
                                            <button class="dialog-button" @click="targetLockSizeChanged(-10)"><span class="ui-text-gradient--button-state">-</span></button>
                                        </div>
                                    </td>
                                </tr>

                                <tr>
                                    <td align="center">
                                        <div>
                                            <button class="dialog-button" @click="targetLockLeftChanged(-10)"><span class="ui-text-gradient--button-state">&larr;</span></button>
                                            <button class="dialog-button" @click="targetLockBottomChanged(10)"><span class="ui-text-gradient--button-state">&uarr;</span></button>
                                            <button class="dialog-button" @click="targetLockBottomChanged(-10)"><span class="ui-text-gradient--button-state">&darr;</span></button>
                                            <button class="dialog-button" @click="targetLockLeftChanged(10)"><span class="ui-text-gradient--button-state">&rarr;</span></button>
                                        </div>
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            <section class="graphics-options" :inert="activeTabId !== 2">
                <div class="quality">
                    <strong>{{ t('settings.graphicsLevel') }}</strong>
                    <div class="dialog-actions">
                        <button v-for="level in detailLevels" :key="level.name" class="dialog-button"
                            :class="{selected: storedSettings.detailLevel.name === level.name}"
                            @click="setDetailsLevel(level.name)">{{ t(level.label) }}</button>
                    </div>
                </div>
                <div class="graphics-ranges">
                    <label><i class="pi pi-sun"/>{{ t('settings.brightness') }}<output>{{ storedSettings.brightness }}</output>
                        <input class="range-slider" type="range" :min="BRIGHTNESS_MIN" :max="BRIGHTNESS_MAX" step="1"
                            v-model.number="storedSettings.brightness" @change="brightnessChanged()" />
                    </label>
                    <label><i class="pi pi-eye"/>{{ t('settings.cameraDistance') }}<output>{{ storedSettings.cameraDistance }} %</output>
                        <input class="range-slider" type="range" min="80" max="100" step="1"
                            v-model.number="storedSettings.cameraDistance" @input="cameraDistanceChanged()" />
                    </label>
                    <label><i class="pi pi-compass"/>{{ t('settings.targetMarkerBrightness') }}<output>{{ Math.round(storedSettings.targetMarkerOpacity * 100) }} %</output>
                        <input class="range-slider" type="range" min="0.2" max="1.8" step="0.1"
                            v-model="storedSettings.targetMarkerOpacity" @change="targetMarkerOpacityChanged()" />
                    </label>
                </div>
                <div class="graphics-checks">
                    <label><Checkbox input-id="foggy-areas-enabled" v-model="foggyAreasEnabled" binary />{{ t('settings.foggyAreas') }}</label>
                    <label><Checkbox input-id="glow-layer-enabled" v-model="glowLayerEnabled" binary />{{ t('settings.glowLayer') }}</label>
                    <label><Checkbox input-id="limit-fps-90" v-model="storedSettings.limitFps90" binary @change="storeSettings" />{{ t('settings.limitFps90') }}</label>
                </div>
            </section>


            <div v-if="activeTabId == 3">
                <div class="settings-scroll">
                    <template v-if="selectedDeviceType !== 'DESKTOP'">
                        {{ t('settings.actionButtons') }}
                        <div class="dialog-actions dialog-actions--spaced">
                            <button class="dialog-button" :class="storedSettings.actionButtonsLayout == '1COLUMN' ? 'selected' : ''" @click="setActionButtonsLayout('1COLUMN')">
                                <span class="ui-text-gradient--button-state">{{ t('settings.layoutOneColumn') }}</span>
                            </button>
                            <button class="dialog-button" :class="storedSettings.actionButtonsLayout == '2COLUMN' ? 'selected' : ''" @click="setActionButtonsLayout('2COLUMN')">
                                <span class="ui-text-gradient--button-state">{{ t('settings.layoutTwoColumns') }}</span>
                            </button>
                            <button class="dialog-button" :class="storedSettings.actionButtonsLayout == 'CORNER' ? 'selected' : ''" @click="setActionButtonsLayout('CORNER')">
                                <span class="ui-text-gradient--button-state">{{ t('settings.layoutCorner') }}</span>
                            </button>
                        </div>
                    </template>

                    <div class="settings-row">
                        <table>
                            <tbody>
                                <tr>
                                    <td class="item-label">{{ t('settings.buttonSize') }}</td>
                                    <td>
                                        <input
                                            class="range-slider"
                                            type="range"
                                            min="32"
                                            max="64"
                                            step="2"
                                            v-model="storedSettings.actionButtonSize"
                                            @change="actionButtonsChanged()"
                                        />
                                    </td>

                                    <td class="item-label">{{ t('settings.miniMapSize') }}</td>
                                    <td>
                                        <input class="range-slider" type="range" min="25" max="100" step="5"  v-model="storedSettings.miniMapSize" @change="miniMapSizeChanged()" />
                                    </td>
                                </tr>
                                <tr v-if="selectedDeviceType !== 'DESKTOP'">
                                    <td class="item-label">{{ t('settings.buttonsOffsetBottom') }}</td>
                                    <td>
                                        <input
                                            class="range-slider"
                                            type="range"
                                            min="0"
                                            max="512"
                                            step="16"

                                            v-model="storedSettings.actionButtonsYOffset"
                                            @change="actionButtonsChanged()"
                                        />
                                    </td>

                                    <td class="item-label">{{ t('settings.buttonCount') }}</td>
                                    <td>
                                        <input
                                            class="range-slider"
                                            type="range"
                                            min="4"
                                            max="10"
                                            step="2"
                                            v-model="storedSettings.actionButtonCount"
                                            @change="actionButtonsChanged()"
                                        />
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                    <section class="hud-settings">
                        <div class="hud-settings-header">
                            <strong>{{ t('settings.hud.title') }}</strong>
                            <button v-for="enabled in [false, true]" :key="String(enabled)" type="button"
                                class="dialog-button" @click="setAllHud(enabled)">
                                <span class="ui-text-gradient--button-state">{{ t(enabled ? 'settings.hud.allOn' : 'settings.hud.allOff') }}</span>
                            </button>
                        </div>
                        <div class="hud-settings-options">
                            <div v-for="key in hudOptions" :key="key">
                                <Checkbox :input-id="'hud-toggle-' + key" v-model="storedSettings.hud[key]" binary @change="storeSettings" />
                                <label :for="'hud-toggle-' + key">{{ t('settings.hud.' + key) }}</label>
                            </div>
                        </div>
                        <div class="hud-settings-fps">
                            <Checkbox input-id="hud-toggle-fps" v-model="showFps" binary />
                            <label for="hud-toggle-fps">{{ t('settings.hud.fps') }}</label>
                        </div>
                    </section>
                </div>
            </div>

            <div v-if="activeTabId == 4">
                <div class="settings-row">
                    <div class="settings-row">
                        <table>
                            <tbody>
                                <tr>
                                    <td class="item-label">{{ t('settings.volume') }}</td>
                                    <td>
                                        <input class="range-slider" type="range" min="0" max="1" step="0.1"  v-model="storedSettings.volume" @change="volumeChanged()" />
                                    </td>
                                    <td class="item-label">{{ t('settings.ambient') }}</td>
                                    <td>
                                        <input class="range-slider" type="range" min="0" max="2" step="0.1"  v-model="storedSettings.ambientVolume" @change="ambientVolumeChanged()" />
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            <div v-if="activeTabId == 5">
                <div class="settings-scroll">
                    <div>{{ t('common.language') }}</div>
                    <div class="dialog-actions dialog-actions--spaced">
                        <button class="dialog-button" :class="storedSettings.language == 'cs' ? 'selected' : ''" @click="setLanguage('cs')">
                            <span class="ui-text-gradient--button-state">{{ t('common.czech') }}</span>
                        </button>
                        <button class="dialog-button" :class="storedSettings.language == 'en' ? 'selected' : ''" @click="setLanguage('en')">
                            <span class="ui-text-gradient--button-state">{{ t('common.english') }}</span>
                        </button>
                    </div>

                    <div class="dialog-actions dialog-actions--spaced">
                        <button class="dialog-button" :disabled="checkpointSaving" @click="logoutFromAccount()">
                            <span class="ui-text-gradient--button-state">{{ t('settings.logout') }}</span>
                        </button>
                    </div>
                    <div v-if="checkpointAvailable" class="dialog-actions settings-row">
                        <button class="dialog-button" :disabled="checkpointSaving" @click="storeCheckpoint">
                            <span class="ui-text-gradient--button-state">{{ t('checkpoints.save') }}</span>
                        </button>
                    </div>
                    <p v-if="savedCheckpoint" role="status">{{ t('checkpoints.saved', {
                        name: savedCheckpoint.questTitle ? t(savedCheckpoint.questTitle) : savedCheckpoint.characterName,
                    }) }}</p>
                    <p v-if="checkpointError" role="alert">{{ checkpointError }}</p>
                </div>
            </div>

            <div v-if="graphicSettingsChanged" class="text-warning settings-row">{{ t('settings.graphicsRestartWarning') }}</div>
        <template #footer>
            <div class="settings-footer">
                <button @click="resetConfirmationVisible = true"><i class="pi pi-replay"/>{{ t('interface.reset') }}</button>
                <button :aria-label="t('interface.fullscreen')" @click="emit('toggle-fullscreen')"><i class="pi pi-window-maximize"/></button>
                <button class="dialog-button primary" @click="closeDialog">{{ t('interface.done') }}</button>
            </div>
        </template>
        </GameDialog>

        <div v-if="resetConfirmationVisible" class="dialog-backdrop settings-reset-confirm-backdrop" @click.self="resetConfirmationVisible = false">
            <div class="dialog-window adaptive">
                <DialogFrame />
                <div class="dialog-surface">
                    <div class="dialog-header">{{ t('settings.restoreDefaultsTitle') }}</div>
                    <div class="dialog-content dialog-content--modal settings-reset-confirm-content">
                        {{ t('settings.restoreDefaultsDescription') }}
                        <div class="dialog-actions dialog-actions--spaced">
                            <button class="dialog-button" @click="restoreDefaultSettings">
                                <span class="ui-text-gradient--button-state">{{ t('settings.restoreDefaultsConfirm') }}</span>
                            </button>
                            <button class="dialog-button" @click="resetConfirmationVisible = false">
                                <span class="ui-text-gradient--button-state">{{ t('settings.restoreDefaultsCancel') }}</span>
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup>
import DialogFrame from '@/vue/views/DialogFrame.vue'
import { computed, onMounted, ref, triggerRef, watch } from 'vue'
import GameDialog from '@/vue/views/GameDialog.vue'
import { BRIGHTNESS_MAX, BRIGHTNESS_MIN, HUD_DEFAULTS, Settings } from '@/settings/settings'
import { MyPlayer } from '@/data/myPlayer'
import { Renderer } from '@/babylon/scene/renderer'
import { Lights } from '@/babylon/scene/lights'
import { FoggyAreaManager } from '@/babylon/world/foggyAreaManager'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { ActionButtonsManager } from '@/gui/actionButtonsManager'
import { ViewportManager } from '@/utils/viewport'
import { setLocale, useI18n } from '@/i18n'
import { Connector } from '@/network/connector'
import { canAuthorLocalWorld } from '@/local/authoring'
import { saveCheckpoint } from '@/local/checkpoints'

const props = defineProps({
    visible: Boolean,
})
const storedSettings = ref(Settings)
const foggyAreasEnabled = computed({
    get: () => storedSettings.value.isFoggyAreasEnabled(),
    set: (enabled) => {
        storedSettings.value.foggyAreasOverride = enabled
        FoggyAreaManager.refreshVisibleAreas()
        storeSettings()
    },
})
const glowLayerEnabled = computed({
    get: () => storedSettings.value.isGlowLayerEnabled(),
    set: (enabled) => {
        storedSettings.value.glowLayerOverride = enabled
        Renderer.updateSpellGlow()
        storeSettings()
    },
})
const emit = defineEmits(['close', 'closeWithRestartPrompt', 'deviceTypeSelected', 'touchColtrolsChanged', 'logout', 'toggle-fullscreen', 'target-lock-settings-active'])
const { t } = useI18n()
const checkpointAvailable = ref(false)
const checkpointSaving = ref(false)
const savedCheckpoint = ref(null)
const checkpointError = ref('')

watch(() => props.visible, async (visible, _previous, onCleanup) => {
    checkpointAvailable.value = false
    if (!visible || !Connector.localSaveSlot) return
    savedCheckpoint.value = null
    checkpointError.value = ''
    let active = true
    onCleanup(() => { active = false })
    const available = await canAuthorLocalWorld()
    if (active) checkpointAvailable.value = available
})

async function storeCheckpoint() {
    checkpointSaving.value = true
    savedCheckpoint.value = null
    checkpointError.value = ''
    try { savedCheckpoint.value = await saveCheckpoint() }
    catch (error) { checkpointError.value = String(error) }
    finally { checkpointSaving.value = false }
}

const detailLevels = [
    {name: 'LOW', label: 'settings.graphicsLow'},
    {name: 'MEDIUM', label: 'settings.graphicsMedium'},
    {name: 'HIGH', label: 'settings.graphicsHigh'},
]
const tabs = computed(() => [
    { name: t('settings.tabs.controls'), id: 1, icon: 'pi-directions' },
    { name: t('settings.tabs.graphics'), id: 2, icon: 'pi-image' },
    { name: t('settings.tabs.gui'), id: 3, icon: 'pi-th-large' },
    { name: t('settings.tabs.audio'), id: 4, icon: 'pi-volume-up' },
    { name: t('settings.tabs.account'), id: 5, icon: 'pi-user' },
])
const activeTabId = ref(1)
const selectedDeviceType = ref('DESKTOP')
const hudOptions = computed(() => Object.keys(HUD_DEFAULTS).filter(key => selectedDeviceType.value === 'DESKTOP'
    ? !['joystick', 'aim'].includes(key)
    : !['hp', 'mp', 'st', 'flow', 'transitions', 'jewels'].includes(key)))
const setAllHud = enabled => {
    for (const key of hudOptions.value) storedSettings.value.hud[key] = enabled
    storeSettings()
}
const showFps = computed({
    get: () => storedSettings.value.showFps ?? (MyPlayer.myCharRef.value?.className === 'GM'),
    set: enabled => {
        storedSettings.value.showFps = enabled
        storeSettings()
    },
})

const graphicSettingsChanged = ref(false)
const resetConfirmationVisible = ref(false)

onMounted(() => {
    Settings.touchEnabled = 'ontouchstart' in window || navigator.maxTouchPoints > 0 || navigator.msMaxTouchPoints > 0
    Settings.mouseEnabled = !Settings.touchEnabled
    syncSelectedDeviceType()
})

const openDialog = () => {
    triggerRef(storedSettings)
    graphicSettingsChanged.value = false
    syncSelectedDeviceType()
}

const syncSelectedDeviceType = () => {
    const deviceType = Settings.deviceType
    selectedDeviceType.value = ['DESKTOP', 'TABLET', 'PHONE'].includes(deviceType) ? deviceType : Settings.touchEnabled ? 'PHONE' : 'DESKTOP'
    storedSettings.value.deviceType = selectedDeviceType.value
}

const setLanguage = (language) => {
    storedSettings.value.language = language
    setLocale(language)
    storeSettings()
}

const setDeviceType = (deviceType) => {
    selectedDeviceType.value = deviceType
    storedSettings.value.deviceType = deviceType

    if (deviceType == 'PHONE') {
        Settings.setCameraDistance(85)
        storedSettings.value.joystickBottom = 100
        storedSettings.value.joystickLeft = 30
        storedSettings.value.joystickSize = 100
        storedSettings.value.targetLockSize = 64
        storedSettings.value.actionButtonSize = 40
        storedSettings.value.actionButtonsLayout = 'CORNER'
        storedSettings.value.actionButtonsYOffset = 0
    } else if (deviceType == 'TABLET') {
        storedSettings.value.joystickBottom = 200
        storedSettings.value.joystickLeft = 80
        storedSettings.value.joystickSize = 120
        storedSettings.value.targetLockSize = 92
        storedSettings.value.actionButtonSize = 56
        storedSettings.value.actionButtonsLayout = '2COLUMN'
        storedSettings.value.actionButtonsYOffset = 120
    } else {
        storedSettings.value.actionButtonSize = 64
        storedSettings.value.actionButtonsLayout = '1COLUMN'
    }

    emit('deviceTypeSelected')
    storeSettings()
    Renderer.updateCamera()
    FoggyAreaManager.refreshVisibleAreas()
}

const setActionButtonsLayout = (layout) => {
    storedSettings.value.actionButtonsLayout = layout
    storeSettings()
    ActionButtonsManager.renderActionButtons()
}

const setDetailsLevel = (level) => {
    storedSettings.value.setDetailLevel(level)
    ViewportManager.updateHudProfile()
    Renderer.updateSpellGlow()
    FoggyAreaManager.refreshVisibleAreas()
    graphicSettingsChanged.value = true
    storeSettings()
}

const brightnessChanged = () => {
    Renderer.brightnessChanged()
    Lights.brightnessChanged()
    storeSettings()
}

const cameraDistanceChanged = () => {
    Settings.setCameraDistance(storedSettings.value.cameraDistance)
    Renderer.updateCamera()
    storeSettings()
}

const volumeChanged = () => {
    Settings.setVolume(storedSettings.value.volume)
    storeSettings()
}

const ambientVolumeChanged = () => {
    Settings.setAmbientVolume(storedSettings.value.ambientVolume)
    storeSettings()
}

const targetMarkerOpacityChanged = () => {
    Settings.setTargetMarkerOpacity(Number(storedSettings.value.targetMarkerOpacity))
    storeSettings()
}

const joystickSizeChanged = (change) => {
    storedSettings.value.joystickSize += change
    touchControlsChanged()
}

const joystickLeftChanged = (change) => {
    storedSettings.value.joystickLeft += change
    touchControlsChanged()
}

const joystickBottomChanged = (change) => {
    storedSettings.value.joystickBottom += change
    touchControlsChanged()
}

const targetLockSizeChanged = (change) => {
    storedSettings.value.targetLockSize += change
    touchControlsChanged()
}

const targetLockLeftChanged = (change) => {
    storedSettings.value.targetLockLeft += change
    touchControlsChanged()
}

const targetLockBottomChanged = (change) => {
    storedSettings.value.targetLockBottom += change
    touchControlsChanged()
}

const touchControlsChanged = () => {
    storeSettings()
    emit('touchColtrolsChanged')
}

const actionButtonsChanged = () => {
    storedSettings.value.actionButtonSize = parseInt(storedSettings.value.actionButtonSize)
    storedSettings.value.actionButtonsYOffset = parseInt(storedSettings.value.actionButtonsYOffset)
    storedSettings.value.actionButtonCount = parseInt(storedSettings.value.actionButtonCount)
    ActionButtonsManager.renderActionButtons()
    storeSettings()
}

const miniMapSizeChanged = () => {
    storedSettings.value.miniMapSize = parseInt(storedSettings.value.miniMapSize)
    ViewportManager.updateHudSize()
    storeSettings()
}

const restoreDefaultSettings = () => {
    const defaultSettings = Settings.getDefaultSettings()
    const detailLevelChanged = storedSettings.value.detailLevelName !== defaultSettings.detailLevelName

    Object.assign(storedSettings.value, defaultSettings)
    storedSettings.value.setDetailLevel(defaultSettings.detailLevelName)
    Renderer.updateSpellGlow()
    syncSelectedDeviceType()
    Settings.setVolume(defaultSettings.volume)
    Settings.setAmbientVolume(defaultSettings.ambientVolume)
    FoggyAreaManager.refreshVisibleAreas()
    WorldRenderer.refreshTreeRendering()
    setLocale(defaultSettings.language)
    Renderer.brightnessChanged()
    Lights.brightnessChanged()
    Renderer.updateCamera()
    emit('deviceTypeSelected')
    graphicSettingsChanged.value = graphicSettingsChanged.value || detailLevelChanged
    resetConfirmationVisible.value = false
    storeSettings()
}

const storeSettings = () => {
    Settings.storeSettings()
}

const closeDialog = () => {
    if (graphicSettingsChanged.value) {
        emit('closeWithRestartPrompt')
    } else {
        emit('close')
    }
}

const logoutFromAccount = () => {
    emit('logout')
    activeTabId.value = 1
    closeDialog()
}

defineExpose({
    openDialog,
})

watch(activeTabId, (newVal) => {
    if (newVal == null) {
        activeTabId.value = 1
    }
})

watch(
    [activeTabId, () => props.visible],
    () => {
        if (props.visible) {
            triggerRef(storedSettings)
            syncSelectedDeviceType()
        }
        emit('target-lock-settings-active', props.visible && activeTabId.value === 1)
    },
    { immediate: true },
)
</script>

<style>
.settings-scroll { max-height: 65dvh; overflow: hidden auto; }
.settings-row { margin-top: var(--space-md); }
.settings-row td:not(.settings-joystick-label) { width: 25%; }
.settings-row tr + tr td { padding-top: var(--space-lg); }
#setting-dialog-backdrop .dialog-window { width: 800px; min-height: 0; }
#setting-dialog-backdrop .dialog-content {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    padding: var(--space-sm) var(--space-md);
}
/* Graphics sets the minimum tab height without adding scrollable space on short screens. */
#setting-dialog-backdrop .dialog-content > :not(.text-warning) { grid-area: 1 / 1; }
.graphics-options[inert] { visibility: hidden; min-height: 0; overflow: clip; }
.graphics-options {
    display: grid;
    grid-template-columns: 1.4fr 1fr;
    column-gap: var(--space-xl);
    text-align: left;
}
.quality, .settings-footer, .graphics-checks label {
    display: flex;
    align-items: center;
    gap: var(--space-md);
}
.quality {
    grid-column: 1 / -1;
    justify-content: space-between;
    flex-wrap: wrap;
    padding-bottom: var(--space-lg);
    margin-bottom: var(--space-lg);
    border-bottom: var(--edge);
}
.quality strong { color: var(--gold-bright); font: 600 1.2rem var(--font-title); }
.quality .dialog-button { min-width: 6rem; }
.graphics-ranges, .graphics-checks { display: grid; grid-auto-rows: minmax(64px, auto); }
.graphics-ranges label {
    display: grid;
    grid-template-columns: 24px 1fr auto;
    align-items: center;
    gap: 0 var(--space-sm);
}
.graphics-ranges :is(i, output), .settings-footer i { color: var(--gold); }
.graphics-ranges input { grid-column: 2 / -1; margin: 0; }
.graphics-checks { border-left: var(--edge); padding-left: var(--space-xl); }
.settings-footer {
    margin-top: var(--space-lg);
    padding: var(--space-lg) var(--space-sm) 0;
    border-top: var(--edge);
}
.settings-footer button:not(.primary) {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    background: none;
    border: none;
    color: var(--paper-dim);
    cursor: var(--ui-cursor-pointer);
}
.settings-footer button:first-child { margin-right: auto; }
.settings-footer .primary { min-width: 8em; }
@media (max-width: 650px) {
    .graphics-options { grid-template-columns: 1fr; }
    .graphics-checks { padding: 0; border: 0; grid-auto-rows: minmax(38px, auto); }
    .quality .dialog-button, .settings-footer .primary { min-width: 0; }
}

.settings-joystick-label {
    width: 50%;
    text-align: center;
    color: var(--paper);
}

.hud-settings {
    margin: var(--space-md) var(--space-xs) 0;
    color: var(--paper);
    text-align: left;
}
.hud-settings-header, .hud-settings-options > div, .hud-settings-fps {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
}
.hud-settings-header {
    flex-wrap: wrap;
    padding-block: var(--space-md);
    border-top: var(--edge);
}
.hud-settings-header strong { margin-right: auto; color: var(--gold); }
.hud-settings-options {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
    gap: var(--space-md);
}
.hud-settings label { cursor: var(--ui-cursor-pointer); }
.hud-settings-fps {
    margin-top: var(--space-md);
    padding-block: var(--space-md);
    border-top: var(--edge);
}

.settings-reset-confirm-backdrop {
    z-index: 2300;
    background: rgba(0, 0, 0, 0.45);
}

.settings-reset-confirm-content {
    max-width: 440px;
    margin: 0 auto;
    text-align: center;
}
</style>
