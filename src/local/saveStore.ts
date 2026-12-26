import {invoke} from '@tauri-apps/api/core'

export interface CharacterProfile {
    id: string
    name: string
    gm: boolean
    godmode?: boolean
    authoring?: boolean
    gender?: 'M' | 'F'
    classKey: 'FIGHTER' | 'MYSTIC'
    createdAt: number
}

async function request<T>(data: Record<string, unknown>): Promise<T> {
    const body = JSON.stringify(data)
    const response = await fetch('/api/saves', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: {'Content-Type': 'application/json'}, body,
        keepalive: data.operation === 'write' && document.hidden && new Blob([body]).size < 64000,
        signal: AbortSignal.timeout(15000),
    })
    if (response.status === 403) throw new Error('Game access expired. Sign in with your invitation again.')
    if (!response.ok) {
        const result = await response.json().catch(() => null)
        throw new Error(result?.error || 'Game saves unavailable (HTTP ' + response.status + ')')
    }
    return response.json()
}

interface Snapshot { contents: string | null, revision: number }

export async function loadSave(id: string): Promise<string | null> {
    if ('__TAURI_INTERNALS__' in window) return invoke('load_game_save', {slot: id})
    return (await request<Snapshot>({operation: 'load', id})).contents
}

// A running worker owns its revision. Other reads cannot advance it.
export function saveSession(id: string) {
    let revision: number | undefined
    return {
        async load(): Promise<string | null> {
            if ('__TAURI_INTERNALS__' in window) return loadSave(id)
            const snapshot = await request<Snapshot>({operation: 'load', id})
            revision = snapshot.revision
            return snapshot.contents
        },
        async write(contents: string): Promise<void> {
            if ('__TAURI_INTERNALS__' in window) return invoke('write_game_save', {slot: id, contents})
            if (revision === undefined) throw new Error('Save has not been loaded')
            const result = await request<{revision: number}>({operation: 'write', id, contents, revision})
            revision = result.revision
        },
    }
}

interface RosterEntry { profile: CharacterProfile, preview: string }

export async function listProfiles(previews?: Map<string, string>): Promise<CharacterProfile[]> {
    if ('__TAURI_INTERNALS__' in window) {
        const profiles = await invoke<CharacterProfile[]>('list_character_profiles')
        return profiles.sort((a, b) => a.createdAt - b.createdAt)
    }
    const {profiles} = await request<{profiles: RosterEntry[]}>({operation: 'list'})
    return profiles.map(({profile, preview}) => {
        previews?.set(profile.id, preview)
        return profile
    })
}

export async function deleteProfile(id: string): Promise<void> {
    if (!/^char-[a-zA-Z0-9_-]{1,59}$/.test(id)) throw new Error('Invalid character profile ID')
    if ('__TAURI_INTERNALS__' in window) return invoke('delete_character_profile', {id})
    await request({operation: 'delete', id})
}

export async function createProfile(name: string, gm: boolean, classKey: CharacterProfile['classKey'],
    gender: 'M' | 'F' = 'M', {authoring = false, godmode = false}: {
        authoring?: boolean, godmode?: boolean
    } = {}): Promise<CharacterProfile> {
    if (gender !== 'M' && gender !== 'F') throw new Error('Invalid character gender')
    name = name.trim()
    if (name.length < 3 || name.length > 40) throw new Error('Character name must contain 3–40 characters')
    if (authoring && (!gm || !import.meta.env.DEV || import.meta.env.VITE_GM_MODE !== 'true')) {
        throw new Error('World authoring requires a GM profile and VITE_GM_MODE=true')
    }
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    const profile = {id: 'char-' + Array.from(bytes, value => value.toString(16).padStart(2, '0')).join(''),
        name, gm, ...(gm ? {authoring} : {godmode}), classKey, gender, createdAt: Date.now()}
    if ('__TAURI_INTERNALS__' in window) {
        await invoke('write_character_profile', {profile})
    } else {
        await request({operation: 'create', id: profile.id, profile})
    }
    return profile
}
