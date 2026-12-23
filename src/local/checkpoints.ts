import {EJSON} from 'bson'
import {AUTHORING_SAVE_CONTENT_ID, readCheckpointSave, type CheckpointInfo} from '@game/db/localStorage'
import {Connector} from '@/network/connector'
import {createProfile, loadSave} from './saveStore'
import {loadWorldSaveBase} from './worldBundle'

declare const __AUTHORING_TOKEN__: string

export type {CheckpointInfo}

async function checkpointRequest<T>(operation: 'list-checkpoints' | 'save-checkpoint' | 'load-checkpoint', value?: string): Promise<T> {
    if (!import.meta.env.DEV || import.meta.env.VITE_GM_MODE !== 'true' || '__TAURI_INTERNALS__' in window) {
        throw new Error('Checkpoints require local GM authoring')
    }
    const response = await fetch(new URL('/__game_io', document.baseURI), {
        method: 'POST',
        headers: {'content-type': 'application/json', 'x-darkenlight-authoring': __AUTHORING_TOKEN__},
        body: JSON.stringify({operation, value}),
    })
    const body = await response.json()
    if (!response.ok || body.error) throw new Error(body.error || 'Checkpoint request failed')
    return body.result
}

export function listCheckpoints() {
    return checkpointRequest<CheckpointInfo[]>('list-checkpoints')
}

export async function saveCheckpoint() {
    const slot = Connector.localSaveSlot
    const transport = Connector.transport
    if (!slot || !transport?.open) throw new Error('No local game is running')
    await transport.save()
    const contents = await loadSave(slot)
    if (!contents) throw new Error('No local save was written')
    return checkpointRequest<CheckpointInfo>('save-checkpoint', contents)
}

export async function restoreCheckpoint(id: string, name: string, godmode = false) {
    const contents = await checkpointRequest<string>('load-checkpoint', id)
    const {save, character} = readCheckpointSave(contents)
    const authoring = save.contentId === AUTHORING_SAVE_CONTENT_ID
    if (!authoring) {
        const {contentId, worldJson} = await loadWorldSaveBase(document.baseURI)
        const {worlds} = EJSON.parse(worldJson)
        if (!worlds.some((world: {id: number}) => world.id === character.gameData.world)) {
            throw new Error(`Checkpoint world ${character.gameData.world} is missing from the current world bundle`)
        }
        save.contentId = contentId
    }
    character.name = name.trim()
    const gm = character.class === 'GM'
    if (godmode && !gm) character.godmode = true
    return createProfile(character.name, gm, character.class === 'MYSTIC' ? 'MYSTIC' : 'FIGHTER',
        character.gender === 'F' ? 'F' : 'M', {authoring, godmode: character.godmode, initialSave: EJSON.stringify(save)})
}
