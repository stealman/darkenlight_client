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
                <label class="gm-editor__field">
                    Group
                    <select v-model.number="selectedSpawn.mobGrpId" @change="monsterGroupChanged()">
                        <option v-for="group in monsterGroups" :key="group.id" :value="group.id">{{ group.name.replace(/_/g, ' ') }}</option>
                    </select>
                </label>
                <label class="gm-editor__field">
                    Type
                    <select v-model.number="selectedSpawn.mobTypeId" @change="GMSpawns.saveEditedSpawn()">
                        <option :value="0">Random type</option>
                        <option v-for="mobType in monsterTypesInGroup" :key="mobType.id" :value="mobType.id">{{ mobType.name }}</option>
                    </select>
                </label>
                <label class="gm-editor__field">
                    Max count
                    <input v-model.number="selectedSpawn.maxCount" type="number" min="1" max="32" @focus="$event.target.select()" @input="GMSpawns.saveEditedSpawn()">
                </label>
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
                    <button class="dialog-button" :disabled="selectedSpawnAction === 'COPY_PENDING'" @click="GMSpawns.startCopy()">Copy</button>
                    <button class="dialog-button gm-editor__danger" @click="onClickKill()">Kill All</button>
                    <button class="dialog-button gm-editor__danger" @click="onClickDelete()">Delete</button>
                </template>
                <template v-else>
                    <button class="dialog-button gm-editor__primary" @click="onClickSaveCreate()">Create</button>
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
    return spawn.mobTypeId > 0
        ? MonsterCatalog.get(spawn.mobTypeId)?.name ?? `Monster #${spawn.mobTypeId}`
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

const monsterTypesInGroup = computed(() => {
    if (selectedSpawn.value === null) {
        return []
    }
    return MonsterGroups.getById(selectedSpawn.value.mobGrpId).getAllTypes()
})

const monsterGroupChanged = () => {
    if (selectedSpawn.value === null) {
        return
    }
    selectedSpawn.value.mobTypeId = 0
    GMSpawns.saveEditedSpawn()
}

</script>
