import type { GameCharacterTO } from '@game/character/characterTO'
import { Renderer } from '@/babylon/scene/renderer'
import { ViewportManager } from '@/utils/viewport'
import { OverlayManager } from '@/gui/overlay/overlayManager'
import type { Targetable } from '@/gui/targettingManager'
import type { AutoAttackResult } from '@/network/messageIfs'
// Preserve module evaluation order in the character/NPC dependency cycle.
import '@/gui/targettingManager'
import { MyPlayer } from '@/data/myPlayer'
import { GAME_SETTINGS_STORAGE_KEY, Settings } from '@/settings/settings'
import { Connector } from '@/network/connector'
import { LogoutMsg } from '@/network/messages'
import { ActionButtonsManager } from '@/gui/actionButtonsManager'
import { InventoryManager } from '@/data/inventoryManager'
import { setLocale } from '@/i18n'
import { WorldDataManager } from '@/data/worldDataManager'
import { UiIconManager } from '@/gui/uiIconManager'
import {PartyManager} from '@/data/partyManager'
import { GMManager } from '@/gm/GM'
import uiImageSettings from '@/gui/uiImageSettings.json'
import { StoryManager } from '@/data/storyManager'
import { MiniMap } from '@/utils/minimap'

const UI_IMAGE_PROGRESS_START = 5
const UI_IMAGE_PROGRESS_END = 30
const WARMUP_PROGRESS = {
    characters: {start: 81, end: 83, key: 'app.loadingAppearance'},
    terrain: {start: 83, end: 85, key: 'app.loadingTerrain'},
    monsters: {start: 85, end: 87, key: 'app.loadingMonsters'},
    lighting: {start: 87, end: 98, key: 'app.loadingLighting'},
}

function reportLoadingProgress(progress: number, phaseKey: string) {
    window.dispatchEvent(new CustomEvent('game:loading-progress', { detail: { progress, phaseKey } }))
}

export const GameManager = {
    started: false as boolean,

    async prepareGame(canvas: HTMLCanvasElement) {
        reportLoadingProgress(5, 'app.loadingPreparing')
        // Load or initialize settings
        let storedSettings = null
        const storedSettingsString = localStorage.getItem(GAME_SETTINGS_STORAGE_KEY)
        if (!storedSettingsString) {
            storedSettings = Settings.getDefaultSettings()
            localStorage.setItem(GAME_SETTINGS_STORAGE_KEY, JSON.stringify(storedSettings))
        } else {
            storedSettings = JSON.parse(storedSettingsString)
        }
        Settings.initialize(storedSettings)
        this.applyHudProfile()
        setLocale(Settings.language)

        await UiIconManager.initialize(
            uiImageSettings.saturation,
            (completed, total) => {
                const ratio = total > 0 ? completed / total : 1
                const progress = Math.floor(
                    UI_IMAGE_PROGRESS_START + ratio * (UI_IMAGE_PROGRESS_END - UI_IMAGE_PROGRESS_START),
                )
                reportLoadingProgress(progress, 'app.loadingPreparing')
            },
        )

        // Initialize Renderer and load assets
        reportLoadingProgress(35, 'app.loadingPreparingRenderer')
        await Renderer.initialize(canvas)
        reportLoadingProgress(100, 'app.loadingReady')
    },

    async initializeCharacter(charData: GameCharacterTO) {
        reportLoadingProgress(35, 'app.loadingCharacter')
        GMManager.blockTerrain.value = false
        MiniMap.restoreExploration(charData.mapExploration)
        await MyPlayer.initialize(charData)
        StoryManager.initializeQuests(charData.escapeQuest, charData.escapeQuestObjectives)
        if (charData.awakeningPending && !MyPlayer.isDead.value) StoryManager.prepareAwakening(Renderer.scene)
        GMManager.noAggro.value = charData.gmNoAggro ?? false
        GMManager.fastMode.value = charData.gmFastMode ?? false
        GMManager.oneShot.value = charData.oneShot ?? false
        GMManager.weakHits.value = charData.weakHits ?? false
        reportLoadingProgress(70, 'app.loadingWorld')
        InventoryManager.initializeWeaponSetupsForCharacter(charData.awakeningPending)
        ActionButtonsManager.loadBindingsForCharacter(MyPlayer.myChar.id, MyPlayer.myChar.name,
            charData.awakeningPending, charData.escapeQuest === 'completed')
        this.onResize(true)
        Renderer.prepareGameView()
    },

    async startGame() {
        reportLoadingProgress(80, 'app.loadingWorld')
        await Renderer.gameStarted((phase, completed, total) => {
            const {start, end, key} = WARMUP_PROGRESS[phase]
            const ratio = total > 0 ? completed / total : 1
            reportLoadingProgress(start + Math.floor(ratio * (end - start)), key)
        })
        reportLoadingProgress(99, 'app.loadingStarting')
        this.started = true
    },

    async stopGame(notifyServer: boolean = true) {
        Renderer.engine?.stopRenderLoop()
        if (notifyServer) {
            Connector.sendMessage(new LogoutMsg())
        }
        // Drain the active response and save/stop the runtime while the world
        // still exists. No network callbacks may run against the reset scene.
        await Connector.closeConnection()
        PartyManager.reset()
        MyPlayer.reset()
        MiniMap.restoreExploration()
        WorldDataManager.reset()
        this.started = false
        await Renderer.gameStopped()
    },

    applyHudProfile() {
        ViewportManager.updateHudProfile()
        ViewportManager.updateHudSize()
        if (ActionButtonsManager.buttonsPanel1) ActionButtonsManager.renderActionButtons()
    },

    onResize(forceViewport = false) {
        Renderer.engine!.resize();
        OverlayManager.onResize()
        return ViewportManager.onResize(forceViewport)
    }
}

export interface Attackable extends Targetable {
    hpPercent: number
    insideView: boolean
    onDirectHit?(result: AutoAttackResult, source?: Targetable['pos']): void

    getWeaponSoundType(): string
    getBodySoundType(): string
    getParrySoundType(): string | null

}
