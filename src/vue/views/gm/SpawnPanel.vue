<template>
    <section class="gm-editor">
        <header class="gm-editor__header">
            <strong>{{ editorTitle }}</strong>
            <small v-if="selectedSpawn">X {{ selectedSpawn.x }} · Z {{ selectedSpawn.z }}</small>
            <small v-else>{{ allSpawns.length }} spawns</small>
        </header>

        <template v-if="selectedSpawn">
            <fieldset class="gm-editor__fields" :disabled="fieldsLocked">
                <legend>Monsters</legend>
                <label class="gm-editor__field gm-editor__full">
                    Family
                    <select v-model.number="selectedSpawn.mobGrpId" @change="clearCounts()">
                        <option v-for="group in monsterGroups" :key="group.id" :value="group.id">{{ group.name.replace(/_/g, ' ') }}</option>
                    </select>
                </label>
                <div class="gm-editor__full gm-editor__range-label">
                    <strong>{{ selectedSpawn.mobs.length ? 'Fixed' : 'Random' }} &middot; {{ selectedSpawn.maxCount }} / 32</strong>
                    <button v-if="selectedSpawn.mobs.length" class="dialog-button" @click="clearCounts">Use random</button>
                </div>
                <label v-if="!selectedSpawn.mobs.length" class="gm-editor__field gm-editor__full spawn-count">
                    Random count
                    <input v-model.number="selectedSpawn.maxCount" type="number" min="1" max="32" @focus="$event.target.select()" @input="GMSpawns.saveEditedSpawn()">
                </label>
                <small v-if="!selectedSpawn.mobs.length" class="gm-editor__hint gm-editor__full">Set a count below to switch to a fixed group.</small>
                <div v-for="{mob, count, limit} in rows" :key="mob.id" class="gm-editor__field gm-editor__full spawn-count">
                    <label :for="'spawn-type-' + mob.id">{{ mob.name }}</label>
                    <button class="dialog-button" :aria-label="'Remove one ' + mob.name" :disabled="!count"
                            @click="GMSpawns.setMobCount(mob.id, count - 1)">&minus;</button>
                    <input :id="'spawn-type-' + mob.id" type="number" min="0" :max="limit" :value="count"
                           @focus="$event.target.select()" @change="changeCount($event.target, mob.id)">
                    <button class="dialog-button" :aria-label="'Add one ' + mob.name" :disabled="count >= limit"
                            @click="GMSpawns.setMobCount(mob.id, count + 1)">+</button>
                </div>
            </fieldset>

            <fieldset class="gm-editor__fields gm-editor__fields--compact" :disabled="fieldsLocked">
                <legend>Ranges (tiles)</legend>
                <label class="gm-editor__field">
                    Spawn
                    <input v-model.number="selectedSpawn.spawnRange" type="number" min="1" max="32" @focus="$event.target.select()" @input="GMSpawns.saveEditedSpawn()">
                </label>
                <label class="gm-editor__field">
                    Aggro
                    <input v-model.number="selectedSpawn.aggroRange" type="number" min="0" max="32" @focus="$event.target.select()" @input="GMSpawns.saveEditedSpawn()">
                </label>
                <label class="gm-editor__field">
                    Pursue
                    <input v-model.number="selectedSpawn.pursueRange" type="number" min="1" max="128" @focus="$event.target.select()" @input="GMSpawns.saveEditedSpawn()">
                </label>
            </fieldset>

            <fieldset class="gm-editor__fields" :disabled="fieldsLocked">
                <legend>Respawn time</legend>
                <label class="gm-editor__field">
                    Days
                    <input v-model.number="selectedSpawn.respawnDays" type="number" min="0" max="3650" @focus="$event.target.select()" @input="GMSpawns.saveEditedSpawn()">
                </label>
                <label class="gm-editor__field">
                    Hours
                    <input v-model.number="selectedSpawn.respawnHours" type="number" min="0" max="23" @focus="$event.target.select()" @input="GMSpawns.saveEditedSpawn()">
                </label>
                <small class="gm-editor__hint gm-editor__full">Set both to 0 for one-time mobs.</small>
            </fieldset>

            <div class="gm-editor__actions">
                <template v-if="selectedSpawn.id > 0">
                    <button v-if="selectedSpawnAction === 'COPY_PENDING'" class="dialog-button" disabled>Copying…</button>
                    <button v-else-if="selectedSpawnAction === 'MOVE' || selectedSpawnAction === 'COPY'" class="dialog-button" @click="onClickCancelMove()">Cancel</button>
                    <button v-else class="dialog-button" @click="onClickMove()">Move</button>
                    <button class="dialog-button" :disabled="selectedSpawnAction === 'COPY_PENDING' || !GMSpawns.validSettings(selectedSpawn)" @click="GMSpawns.startCopy()">Copy</button>
                    <button class="dialog-button gm-editor__danger" @click="onClickKill()">Kill All</button>
                    <button class="dialog-button gm-editor__danger" @click="onClickDelete()">Delete</button>
                </template>
                <template v-else>
                    <button class="dialog-button gm-editor__primary" :disabled="!GMSpawns.validSettings(selectedSpawn)" @click="onClickSaveCreate()">Create</button>
                    <button class="dialog-button" @click="onClickCancelCreate()">Cancel</button>
                </template>
            </div>
            <p v-if="selectedSpawnAction === 'MOVE'" class="gm-editor__hint">Click the destination tile.</p>
            <p v-else-if="selectedSpawnAction === 'COPY'" class="gm-editor__hint">Click a tile to place the copy.</p>
            <p v-else-if="selectedSpawnAction === 'EDIT'" class="gm-editor__hint">Changes are saved automatically.</p>
        </template>

        <p v-else class="gm-editor__hint">Click an empty tile to start a new spawn, or an existing spawn to edit it.</p>
    </section>
</template>

<script setup>

import { GMSpawns } from '@/gm/GmSpawns'
import { MonsterGroups } from '@/babylon/monsters/codebook/monsterCodebook'
import { MonsterCatalog } from '@/data/monsterCatalog'
import { computed, ref, watch } from 'vue'

const allSpawns = GMSpawns.allSpawns
const selectedSpawn = GMSpawns.selectedSpawn
const selectedSpawnAction = GMSpawns.selectedSpawnAction
const monsterGroups = ref(MonsterGroups.getAsArray())
const selectedSpawnName = computed(() => {
    const spawn = selectedSpawn.value
    if (!spawn) return ''
    return spawn.mobs.length === 1
        ? MonsterCatalog.get(spawn.mobs[0].type)?.name ?? `Monster #${spawn.mobs[0].type}`
        : MonsterGroups.getById(spawn.mobGrpId)?.name.replace(/_/g, ' ') ?? `Group #${spawn.mobGrpId}`
})
const fieldsLocked = computed(() => selectedSpawn.value?.id > 0 && selectedSpawnAction.value !== 'EDIT')
const editorTitle = computed(() => {
    if (!selectedSpawn.value) return 'Spawns'
    if (selectedSpawn.value.id === 0) return 'New spawn'
    if (selectedSpawnAction.value === 'MOVE') return 'Move ' + selectedSpawnName.value
    if (selectedSpawnAction.value === 'COPY' || selectedSpawnAction.value === 'COPY_PENDING') return 'Copy ' + selectedSpawnName.value
    return 'Edit ' + selectedSpawnName.value
})

watch(() => {
    const spawn = selectedSpawn.value
    return spawn ? [spawn.id, spawn.x, spawn.z, spawn.spawnRange, spawn.aggroRange] : null
}, () => GMSpawns.renderSpawnRanges())

const onClickKill = () => {
    GMSpawns.killAllSpawn()
}

const onClickDelete = () => {
    GMSpawns.deleteSpawn()
}

const onClickMove = () => {
    selectedSpawnAction.value = 'MOVE'
}

const onClickSaveCreate = () => {
    GMSpawns.saveCreatedSpawn()
    selectedSpawnAction.value = ''
}

const onClickCancelMove = () => {
    selectedSpawnAction.value = 'EDIT'
}

const onClickCancelCreate = () => {
    selectedSpawn.value = null
    selectedSpawnAction.value = ''
}

const rows = computed(() => {
    const spawn = selectedSpawn.value
    if (!spawn) return []
    const remaining = spawn.mobs.length ? 32 - spawn.maxCount : 32
    return MonsterGroups.getById(spawn.mobGrpId)?.getAllTypes().map(mob => {
        const count = spawn.mobs.find(entry => entry.type === mob.id)?.count ?? 0
        return {mob, count, limit: count + remaining}
    }) ?? []
})

function changeCount(input, type) {
    if (input.validity.valid) GMSpawns.setMobCount(type, Number(input.value))
    input.value = selectedSpawn.value.mobs.find(entry => entry.type === type)?.count ?? 0
}

function clearCounts() {
    selectedSpawn.value.mobs = []
    GMSpawns.saveEditedSpawn()
}

</script>

<style scoped>
.spawn-count {
    grid-template-columns: minmax(0, 1fr) 2rem 3.75rem 2rem;
    align-items: center;
}
.spawn-count > label {
    overflow-wrap: anywhere;
}
label.spawn-count {
    grid-template-columns: 1fr 3.75rem;
}
.spawn-count input {
    text-align: center;
}
</style>
