import { shallowReactive } from 'vue'
import { getLocale, t } from '@/i18n'
import csMonsters from '@/i18n/locales/cs_monsters.json'
import type { MonsterCatalogEntry, MonsterKnowledgeTO } from '@/network/messageIfs'

const czechNames: Readonly<Record<number, string>> = csMonsters

type MonsterKill = NonNullable<MonsterKnowledgeTO['kills']>[number]
const sharedPortraits: Readonly<Partial<Record<number, string>>> = {6: '4', 7: '4', 8: '4'}
export type BestiaryMonster = MonsterKill & {icon: string, name: string, lowestHp?: number}

function guardPortrait(recorded: MonsterKill[]): BestiaryMonster {
    // Guard type IDs encode level. Show the range for the levels the player has defeated.
    const hp = recorded.flatMap(kill => kill.maxHp == null ? [] : [kill.maxHp])
    return {
        type: recorded[0].type, icon: 'guard', name: t('npcs.defaultGuardName'),
        count: recorded.reduce((sum, kill) => sum + kill.count, 0),
        locations: [...new Set(recorded.flatMap(kill => kill.locations ?? []))],
        lowestHp: hp.length ? Math.min(...hp) : undefined,
        maxHp: hp.length ? Math.max(...hp) : undefined,
    }
}

export function bestiaryMonsters({category, kills}: MonsterKnowledgeTO): BestiaryMonster[] {
    const recorded = kills?.filter(kill => kill.count > 0)
    if (!recorded?.length) return []
    return category === 'Guards'
        ? [guardPortrait(recorded)]
        : recorded.map(kill => ({...kill, icon: sharedPortraits[kill.type] ?? String(kill.type), name: MonsterCatalog.getName(kill.type)}))
}

export function bestiaryRows(knowledge: readonly MonsterKnowledgeTO[]) {
    const rows = []
    for (const entry of knowledge) {
        const monsters = bestiaryMonsters(entry)
        if (!monsters.length) continue
        const {category, damageBonusPercent} = entry
        rows.push({category, title: t(`skills.monsterKnowledge.categories.${category}`), damageBonusPercent, monsters})
    }
    return rows.sort((a, b) => a.title.localeCompare(b.title, getLocale()))
}

// Public type metadata only; runtime state continues to arrive with individual monsters.
export const MonsterCatalog = {
    entries: shallowReactive(new Map<number, MonsterCatalogEntry | null>()),
    pending: new Set<number>(),
    queued: new Set<number>(),
    send: null as ((types: number[]) => void) | null,

    reset(send: (types: number[]) => void) {
        this.entries.clear()
        this.pending.clear()
        this.queued.clear()
        this.send = send
    },

    get(type: number): MonsterCatalogEntry | null | undefined {
        if (this.send && !this.entries.has(type) && !this.pending.has(type)) {
            this.pending.add(type)
            this.queued.add(type)
            queueMicrotask(() => this.flush())
        }
        return this.entries.get(type)
    },

    getName(type: number): string {
        const entry = this.get(type)
        if (entry?.category === 'Guards') return t('npcs.defaultGuardName')
        const localized = getLocale() === 'cs' ? czechNames[type] : undefined
        return localized ?? entry?.name ?? t('common.unknownMonster', {id: type})
    },

    flush() {
        while (this.send && this.queued.size) {
            const types = Array.from(this.queued).slice(0, 64)
            types.forEach(type => this.queued.delete(type))
            this.send(types)
        }
    },

    receive(data: {entries: MonsterCatalogEntry[], missing: number[]}) {
        for (const entry of data.entries) {
            this.entries.set(entry.type, entry)
            this.pending.delete(entry.type)
        }
        for (const type of data.missing) {
            this.entries.set(type, null)
            this.pending.delete(type)
        }
    },
}
