<template>
    <GameDialog v-if="dialogVisible" window-class="adaptive inventory-dialog-window npc-details-dialog-window dialog-themed-fields" @close="closeDialog">
        <template #header>NPC details</template>

        <div class="npc-details-dialog-content">
            <div class="npc-details-row">
                <label class="npc-details-control">
                    <span>Name</span>
                    <input v-model="npcName" type="text" maxlength="32" placeholder="NPC name" />
                </label>

                <label class="npc-details-control">
                    <span>Wandering range</span>
                    <input v-model.number="wanderingRange" type="number" min="0" max="32" step="1" />
                </label>
            </div>

            <div class="npc-details-row">
                <label class="npc-details-control">
                    <span>Spawn X</span>
                    <input v-model.number="spawnX" type="number" min="1" step="1" />
                </label>
                <label class="npc-details-control">
                    <span>Spawn Z</span>
                    <input v-model.number="spawnZ" type="number" min="1" step="1" />
                </label>
            </div>

            <div v-if="npcType === 'guard'" class="npc-details-row">
                <label class="npc-details-control">
                    <span>Guard level</span>
                    <input v-model.number="guardLevel" type="number" min="1" max="10" step="1" />
                </label>
                <label class="npc-details-control">
                    <span>Respawn (s)</span>
                    <input v-model.number="guardRespawnSeconds" type="number" min="1" max="3600" step="1" />
                </label>
                <label class="npc-details-control">
                    <span>Aggro range</span>
                    <input v-model.number="guardAggroRange" type="number" min="1" max="32" step="1" />
                </label>
                <label class="npc-details-control">
                    <span>Pursue range</span>
                    <input v-model.number="guardPursueRange" type="number" min="1" max="64" step="1" />
                </label>
            </div>

            <label v-if="npcType === 'guard'" class="npc-details-control">
                <span>Patrol points</span>
                <textarea v-model="guardPatrolPoints" rows="3" placeholder="One absolute X,Z point per line"></textarea>
            </label>

            <div class="npc-details-row">
                <label class="npc-details-control">
                    <span>Title CZ</span>
                    <input v-model="titleCZ" type="text" maxlength="48" placeholder="Český titul" />
                </label>

                <label class="npc-details-control">
                    <span>Title EN</span>
                    <input v-model="titleEN" type="text" maxlength="48" placeholder="English title" />
                </label>
            </div>

            <div class="npc-details-row">
                <label class="npc-details-control">
                    <span>Body type</span>
                    <select v-model="npcGender" aria-label="Body type">
                        <option value="M">Male</option>
                        <option value="F">Female</option>
                    </select>
                </label>
                <label v-if="npcType !== 'guard'" class="npc-details-control">
                    <span>Outfit</span>
                    <select v-model="outfit">
                        <option value="steve">Equipment</option>
                        <option value="tunic">Artisan tunic</option>
                        <option value="robe">Healer robe</option>
                    </select>
                </label>
                <label class="npc-details-control">
                    <span>Hair type</span>
                    <select v-model.number="hairTypeId" aria-label="Hair type">
                        <option v-for="(preset, index) in characterHairPresets" :key="preset.id" :value="index + 1">{{ index + 1 }} · {{ preset.label }}</option>
                    </select>
                </label>
                <label class="npc-details-control">
                    <span>Hair color</span>
                    <select v-model.number="hairColorId" aria-label="Hair color">
                        <option v-for="(shade, index) in hairPalette" :key="index" :value="index + 1" :style="{backgroundColor: shade.color}">{{ shade.name }}</option>
                    </select>
                </label>
            </div>
            <div v-if="npcType === 'guard'" class="npc-details-equipment">
                <GuardEquipment v-model="guardEquipment" field-class="npc-details-control" />
            </div>
            <div v-else class="npc-details-equipment">
                <label class="npc-details-control">
                    <span>Helm</span>
                    <select v-model="headSelection">
                        <option v-for="option in headOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>
                </label>

                <label v-if="outfit === 'steve'" class="npc-details-control">
                    <span>Arms</span>
                    <select v-model="armsSelection">
                        <option v-for="option in armsOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>
                </label>

                <label v-if="outfit === 'steve'" class="npc-details-control">
                    <span>Legs</span>
                    <select v-model="legsSelection">
                        <option v-for="option in legsOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>
                </label>

                <label v-if="outfit === 'steve'" class="npc-details-control">
                    <span>Body</span>
                    <select v-model="bodySelection">
                        <option v-for="option in bodyOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>
                </label>

                <label class="npc-details-control">
                    <span>Weapon</span>
                    <select v-model="weaponSelection">
                        <option v-for="option in weaponOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>
                </label>

                <label class="npc-details-control">
                    <span>Shield</span>
                    <select v-model="shieldSelection">
                        <option v-for="option in shieldOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>
                </label>
            </div>

            <div class="npc-features-divider"></div>

            <div v-if="npcType !== 'guard'" class="npc-feature-add">
                <span>Features</span>
                <select v-model="featureTypeToAdd">
                    <option value="">Add feature</option>
                    <option v-for="featureType in availableFeatureTypes" :key="featureType.value" :value="featureType.value">{{ t(featureType.label) }}</option>
                </select>
                <button class="dialog-button" :disabled="!featureTypeToAdd" @click="addFeature"><span class="ui-text-gradient--button-state">Add</span></button>
            </div>

            <label v-if="npcType !== 'guard' && features.some(feature => ['crafting', 'repairer', 'enchanting'].includes(feature.type))" class="npc-details-control">
                <span>{{ t('vendor.artisanTier') }}</span>
                <select v-model.number="artisanTier">
                    <option v-for="tier in 4" :key="tier" :value="tier">T{{ tier }}</option>
                </select>
            </label>

            <div v-if="npcType !== 'guard'" class="npc-features-list">
            <div v-for="(feature, index) in features" :key="feature.type" class="npc-feature">
                <div class="npc-feature-heading">
                    <span>{{ t(featureLabels[feature.type]) }}</span>
                    <button class="dialog-button" @click="removeFeature(index)"><span class="ui-text-gradient--button-state">Remove</span></button>
                </div>

                <template v-if="feature.type === 'vendor'">
                    <div class="npc-feature-checkboxes">
                        <label v-for="category in vendorCategories" :key="category.value" class="npc-feature-checkbox" :class="{ 'npc-feature-checkbox-selected': feature.settings.itemCategories.includes(category.value) }">
                            <input v-model="feature.settings.itemCategories" type="checkbox" :value="category.value" />
                            <span>{{ category.label }}</span>
                        </label>
                    </div>

                    <div v-if="feature.settings.itemCategories.includes('weapons')" class="npc-vendor-materials">
                        <strong>Weapons</strong>
                        <div class="npc-feature-checkboxes npc-feature-material-checkboxes">
                            <label v-for="material in metalWeaponMaterials" :key="material.value" class="npc-feature-checkbox" :class="{ 'npc-feature-checkbox-selected': feature.settings.weaponMaterials.includes(material.value) }">
                                <input v-model="feature.settings.weaponMaterials" type="checkbox" :value="material.value" />
                                <span>{{ material.label }}</span>
                            </label>
                        </div>

                        <div class="npc-vendor-individual-items">
                            <div class="npc-vendor-item-add">
                                <select v-model="vendorItemSelections.weapons">
                                    <option :value="null">Add individual weapon</option>
                                    <option v-for="option in vendorIndividualItemOptions.weapons" :key="option.codebookId" :value="option.codebookId">{{ option.label }}</option>
                                </select>
                                <button class="dialog-button" :disabled="vendorItemSelections.weapons === null" @click="addVendorIndividualItem(feature, 'weapons')"><span class="ui-text-gradient--button-state">Add</span></button>
                            </div>
                            <div v-if="feature.settings.individualItems.weapons.length" class="npc-vendor-item-list">
                                <button v-for="itemId in feature.settings.individualItems.weapons" :key="itemId" class="npc-vendor-item-chip" @click="removeVendorIndividualItem(feature, 'weapons', itemId)">{{ getVendorIndividualItemLabel('weapons', itemId) }} ×</button>
                            </div>
                        </div>
                    </div>

                    <template v-for="group in woodenWeaponVendorGroups" :key="group.category">
                        <div v-if="feature.settings.itemCategories.includes(group.category)" class="npc-vendor-materials">
                            <strong>{{ group.label }}</strong>
                            <div class="npc-feature-checkboxes npc-feature-material-checkboxes">
                                <label v-for="material in bowFeatureMaterials" :key="material.value" class="npc-feature-checkbox" :class="{ 'npc-feature-checkbox-selected': feature.settings[group.materials].includes(material.value) }">
                                    <input v-model="feature.settings[group.materials]" type="checkbox" :value="material.value" />
                                    <span>{{ material.label }}</span>
                                </label>
                            </div>

                            <div class="npc-vendor-individual-items">
                                <div class="npc-vendor-item-add">
                                    <select v-model="vendorItemSelections[group.category]">
                                        <option :value="null">Add individual weapon</option>
                                        <option v-for="option in vendorIndividualItemOptions[group.category]" :key="option.codebookId" :value="option.codebookId">{{ option.label }}</option>
                                    </select>
                                    <button class="dialog-button" :disabled="vendorItemSelections[group.category] === null" @click="addVendorIndividualItem(feature, group.category)"><span class="ui-text-gradient--button-state">Add</span></button>
                                </div>
                                <div v-if="feature.settings.individualItems[group.category].length" class="npc-vendor-item-list">
                                    <button v-for="itemId in feature.settings.individualItems[group.category]" :key="itemId" class="npc-vendor-item-chip" @click="removeVendorIndividualItem(feature, group.category, itemId)">{{ getVendorIndividualItemLabel(group.category, itemId) }} ×</button>
                                </div>
                            </div>
                        </div>
                    </template>

                    <div v-if="feature.settings.itemCategories.includes('metalArmor')" class="npc-vendor-materials">
                        <strong>Metal armor</strong>
                        <div class="npc-feature-checkboxes npc-feature-material-checkboxes">
                            <label v-for="material in metalArmorMaterials" :key="material.value" class="npc-feature-checkbox" :class="{ 'npc-feature-checkbox-selected': feature.settings.armorMaterials.includes(material.value) }">
                                <input v-model="feature.settings.armorMaterials" type="checkbox" :value="material.value" />
                                <span>{{ material.label }}</span>
                            </label>
                        </div>

                        <div class="npc-vendor-individual-items">
                            <div class="npc-vendor-item-add">
                                <select v-model="vendorItemSelections.metalArmor">
                                    <option :value="null">Add individual metal armor</option>
                                    <option v-for="option in vendorIndividualItemOptions.metalArmor" :key="option.codebookId" :value="option.codebookId">{{ option.label }}</option>
                                </select>
                                <button class="dialog-button" :disabled="vendorItemSelections.metalArmor === null" @click="addVendorIndividualItem(feature, 'metalArmor')"><span class="ui-text-gradient--button-state">Add</span></button>
                            </div>
                            <div v-if="feature.settings.individualItems.metalArmor.length" class="npc-vendor-item-list">
                                <button v-for="itemId in feature.settings.individualItems.metalArmor" :key="itemId" class="npc-vendor-item-chip" @click="removeVendorIndividualItem(feature, 'metalArmor', itemId)">{{ getVendorIndividualItemLabel('metalArmor', itemId) }} ×</button>
                            </div>
                        </div>
                    </div>

                    <div v-if="feature.settings.itemCategories.includes('leatherArmor')" class="npc-vendor-materials">
                        <strong>Leather armor</strong>
                        <div class="npc-feature-checkboxes npc-feature-material-checkboxes">
                            <label v-for="material in LeatherArmorMaterials" :key="material.name" class="npc-feature-checkbox" :class="{ 'npc-feature-checkbox-selected': feature.settings.leatherArmorMaterials.includes(material.name) }">
                                <input v-model="feature.settings.leatherArmorMaterials" type="checkbox" :value="material.name" />
                                <span>{{ t(`items.leatherMaterials.${material.name}`) }}</span>
                            </label>
                        </div>
                        <div class="npc-vendor-individual-items">
                            <div class="npc-vendor-item-add">
                                <select v-model="vendorItemSelections.leatherArmor">
                                    <option :value="null">Select leather armor</option>
                                    <option v-for="option in vendorIndividualItemOptions.leatherArmor" :key="option.codebookId" :value="option.codebookId">{{ option.label }}</option>
                                </select>
                                <button class="dialog-button" :disabled="vendorItemSelections.leatherArmor === null" @click="addVendorIndividualItem(feature, 'leatherArmor')"><span class="ui-text-gradient--button-state">Add</span></button>
                            </div>
                            <div v-if="feature.settings.individualItems.leatherArmor.length" class="npc-vendor-item-list">
                                <button v-for="itemId in feature.settings.individualItems.leatherArmor" :key="itemId" class="npc-vendor-item-chip" @click="removeVendorIndividualItem(feature, 'leatherArmor', itemId)">{{ getVendorIndividualItemLabel('leatherArmor', itemId) }} ×</button>
                            </div>
                        </div>
                    </div>

                    <template v-for="category in resourceVendorCategories" :key="category.value">
                        <div v-if="feature.settings.itemCategories.includes(category.value)" class="npc-vendor-materials">
                            <strong>{{ category.label }}</strong>
                            <span v-if="category.value === 'food' && !feature.settings.individualItems.food.length">{{ t('vendor.allFood') }}</span>
                            <div class="npc-vendor-individual-items">
                                <div class="npc-vendor-item-add">
                                    <select v-model="vendorItemSelections[category.value]">
                                        <option :value="null">Add individual item</option>
                                        <option v-for="option in vendorIndividualItemOptions[category.value]" :key="option.codebookId" :value="option.codebookId">{{ option.label }}</option>
                                    </select>
                                    <button class="dialog-button" :disabled="vendorItemSelections[category.value] === null" @click="addVendorIndividualItem(feature, category.value)"><span class="ui-text-gradient--button-state">Add</span></button>
                                </div>
                                <div v-if="feature.settings.individualItems[category.value].length" class="npc-vendor-item-list">
                                    <button v-for="itemId in feature.settings.individualItems[category.value]" :key="itemId" class="npc-vendor-item-chip" @click="removeVendorIndividualItem(feature, category.value, itemId)">{{ getVendorIndividualItemLabel(category.value, itemId) }} ×</button>
                                </div>
                            </div>
                        </div>
                    </template>
                </template>

                <template v-else-if="feature.type === 'crafting' || feature.type === 'repairer'">
                    <div class="npc-feature-checkboxes">
                        <label v-for="category in feature.type === 'repairer' ? repairerCategories : craftingCategories" :key="category.value"
                            class="npc-feature-checkbox" :class="{ 'npc-feature-checkbox-selected': feature.settings.itemCategories.includes(category.value) }">
                            <input v-model="feature.settings.itemCategories" type="checkbox" :value="category.value" />
                            <span>{{ category.label }}</span>
                        </label>
                    </div>
                </template>

                <template v-else-if="feature.type === 'healer'">
                    <div class="npc-feature-checkboxes">
                        <label v-for="tier in healerPotionTiers" :key="tier.value" class="npc-feature-checkbox" :class="{ 'npc-feature-checkbox-selected': feature.settings.potionTiers.includes(tier.value) }">
                            <input v-model="feature.settings.potionTiers" type="checkbox" :value="tier.value" />
                            <span>{{ tier.label }}</span>
                        </label>
                    </div>
                </template>
            </div>
            </div>

            <div class="dialog-actions">
                <button class="dialog-button" @click="saveDetails"><span class="ui-text-gradient--button-state">Save</span></button>
                <button class="dialog-button npc-delete-button" @click="deleteDetails"><span class="ui-text-gradient--button-state">Delete</span></button>
                <button class="dialog-button" @click="closeDialog"><span class="ui-text-gradient--button-state">Cancel</span></button>
            </div>
        </div>
    </GameDialog>
</template>

<script setup>
import hairPalette from '@/babylon/character/hairPalette.json'
import { characterHairPresets } from '@/babylon/character/characterHeadHair'
import { computed, ref } from 'vue'
import { GMManager } from '@/gm/GM'
import GameDialog from '@/vue/views/GameDialog.vue'
import GuardEquipment from './GuardEquipment.vue'
import {useI18n} from '@/i18n'
import { EquipSlotModelsCb } from '@/data/items/item'
import { isSpellWeapon, WeaponsCodebookData } from '@game/character/items/codebook/weaponsCodebook'
import { ArmorsCodebookData, ArmorCategories, LeatherArmorMaterials } from '@game/character/items/codebook/armorsCodebook'

const featureTypes = [
    { value: 'vendor', label: 'Vendor' },
    { value: 'sell', label: 'vendor.sell' },
    { value: 'repairer', label: 'Repairer' },
    { value: 'crafting', label: 'Crafting' },
    { value: 'enchanting', label: 'vendor.enchanting' },
    { value: 'banker', label: 'Banker' },
    { value: 'healer', label: 'Healer' },
    { value: 'trainer', label: 'Trainer' },
]
const featureLabels = Object.fromEntries(featureTypes.map((featureType) => [featureType.value, featureType.label]))
const vendorCategories = [
    { value: 'weapons', label: 'Weapons' },
    { value: 'bows', label: 'Bows' },
    { value: 'stavesAndWands', label: 'Wands and Staves' },
    { value: 'metalArmor', label: 'Metal armor' },
    { value: 'leatherArmor', label: 'Leather armor' },
    { value: 'jewels', label: 'Jewels' },
    { value: 'resources', label: 'Resources' },
    { value: 'potions', label: 'Potions' },
    { value: 'food', label: 'Food' },
    { value: 'ingredients', label: 'Ingredients' },
    { value: 'trinkets', label: 'Trinkets' },
]
const resourceVendorCategories = vendorCategories.filter(category => ['resources', 'potions', 'food', 'ingredients'].includes(category.value))
const woodenWeaponVendorGroups = [
    { category: 'bows', label: 'Bows', materials: 'bowMaterials' },
    { category: 'stavesAndWands', label: 'Wands and Staves', materials: 'wandMaterials' },
]
const repairerCategories = vendorCategories.filter((category) => ['weapons', 'bows', 'stavesAndWands', 'metalArmor', 'leatherArmor'].includes(category.value))
const {t} = useI18n()
const craftingCategories = computed(() => [
    ...vendorCategories.filter((category) => ['weapons', 'bows', 'stavesAndWands', 'metalArmor', 'leatherArmor', 'jewels'].includes(category.value)),
    {value: 'potions', label: t('vendor.potions')},
    {value: 'resources', label: t('vendor.resources')},
])
const healerPotionTiers = [
    {value: 'small', label: 'Small potions'},
    {value: 'normal', label: 'Normal potions'},
    {value: 'great', label: 'Great potions'},
]
const metalWeaponMaterials = [
    { value: 'steel', label: 'Steel' },
    { value: 'pyroxide', label: 'Pyroxide' },
    { value: 'geonite', label: 'Geonite' },
    { value: 'mythril', label: 'Mythril' },
    { value: 'chaotite', label: 'Chaotite' },
]
const bowFeatureMaterials = [
    { value: 'wooden', label: 'Wooden' },
    { value: 'cherrywood', label: 'Cherrywood' },
    { value: 'mahogany', label: 'Mahogany' },
    { value: 'ebony', label: 'Ebony' },
    { value: 'elven', label: 'Elven' },
    { value: 'ethereal', label: 'Ethereal' },
]
const metalArmorMaterials = [
    { value: 'steel', label: 'Steel', id: 1 },
    { value: 'gold', label: 'Gold', id: 4 },
    { value: 'agapyte', label: 'Agapyte', id: 3 },
    { value: 'astracyte', label: 'Astracyte', id: 2 },
    { value: 'blood-stone', label: 'Blood Stone', id: 5 },
    { value: 'dark-stone', label: 'Dark Stone', id: 6 },
    { value: 'mythril', label: 'Mythril', id: 8 },
]
const optionValue = (modelId, materialId) => `${modelId}:${materialId}`
const armorOptions = (armorName, modelId, codebookIds) =>
    metalArmorMaterials.map((material, index) => ({
        label: `${material.label} ${armorName}`,
        value: optionValue(modelId, material.id),
        codebookId: codebookIds[index],
    }))
const armorSlotOptions = (...options) => [{ label: 'None', value: '' }, ...options.flat()]
const leatherArmorOptions = ArmorsCodebookData.filter(armor => armor.category === ArmorCategories.LEATHER)
    .map(armor => ({
        slot: armor.slot,
        label: t(`items.armors.${armor.name}`),
        value: optionValue(armor.modelId, armor.materialId),
        codebookId: armor.id,
        isLeather: true,
    }))
const headOptions = armorSlotOptions(
    armorOptions('plate helmet', EquipSlotModelsCb.HELM.modelId, [3, 301, 302, 303, 304, 305, 306]),
    armorOptions('Chain Coif', EquipSlotModelsCb.CHAIN_COIF.modelId, [10, 801, 802, 803, 804, 805, 806]),
    leatherArmorOptions.filter(option => option.slot === 'head'),
)
const armsOptions = armorSlotOptions(
    armorOptions('plate pauldrons', EquipSlotModelsCb.PAULDRONS_PLATE.modelId, [2, 201, 202, 203, 204, 205, 206]),
    armorOptions('Chain Pauldrons', EquipSlotModelsCb.CHAIN_PAULDRONS.modelId, [9, 701, 702, 703, 704, 705, 706]),
    leatherArmorOptions.filter(option => option.slot === 'arms'),
)
const legsOptions = armorSlotOptions(
    armorOptions('plate greaves', EquipSlotModelsCb.LEGS_PLATE.modelId, [1, 101, 102, 103, 104, 105, 106]),
    armorOptions('Chain Greaves', EquipSlotModelsCb.CHAIN_GREAVES.modelId, [8, 601, 602, 603, 604, 605, 606]),
    leatherArmorOptions.filter(option => option.slot === 'legs'),
)
const bodyOptions = armorSlotOptions(
    armorOptions('plate armor', EquipSlotModelsCb.ARMOR_PLATE.modelId, [6, 401, 402, 403, 404, 405, 406]),
    armorOptions('Chain Mail', EquipSlotModelsCb.CHAIN_MAIL.modelId, [11, 901, 902, 903, 904, 905, 906]),
    leatherArmorOptions.filter(option => option.slot === 'body'),
)
const shieldOptions = armorSlotOptions(
    armorOptions('shield', EquipSlotModelsCb.SHIELD.modelId, [7, 501, 502, 503, 504, 505, 506]),
)
const weaponNames = {
    LONGSWORD: 'Longsword', BROADSWORD: 'Broadsword', GREATSWORD: 'Greatsword',
    HAND_AXE: 'Hand axe', BATTLE_AXE: 'Battle axe', GREATAXE: 'Great axe', PICKAXE: 'Pickaxe',
    LIGHT_MACE: 'Light mace', WARMACE: 'Warmace', WARHAMMER: 'Warhammer',
    HUNTING_SPEAR: 'Hunting spear', HALBERD: 'Halberd',
    HUNTINGBOW: 'Hunting bow', RECURVE_BOW: 'Recurve bow', BATTLEBOW: 'Battle bow',
}
const metalMaterials = [[1, 'Steel'], [2, 'Pyroxide'], [3, 'Geonite'], [4, 'Mythril'], [5, 'Chaotite']]
const bowMaterials = [[1, 'Wooden'], [2, 'Cherrywood'], [3, 'Mahogany'], [6, 'Ebony'], [4, 'Elven'], [5, 'Ethereal']]
const pickaxeMaterials = [[1, 'Steel'], [6, 'Diamond'], [2, 'Pyroxide'], [3, 'Geonite'], [4, 'Mythril'], [5, 'Chaotite']]
const weaponCodebookBaseIds = {
    LONGSWORD: 100, BROADSWORD: 110, GREATSWORD: 120,
    HAND_AXE: 200, BATTLE_AXE: 210, GREATAXE: 220,
    LIGHT_MACE: 300, WARMACE: 310, WARHAMMER: 320,
    HUNTING_SPEAR: 400, HALBERD: 420,
    HUNTINGBOW: 600, RECURVE_BOW: 610, BATTLEBOW: 620,
}
const pickaxeCodebookIds = { 1: 3, 2: 5, 3: 6, 4: 7, 5: 8, 6: 4 }
const resourceOptions = [
    { codebookId: 311, label: 'Common Hide' },
    { codebookId: 312, label: 'Hard Hide' },
    { codebookId: 313, label: 'Wolf Hide' },
    { codebookId: 314, label: 'Lizard Hide' },
    { codebookId: 315, label: 'Dragon Hide' },

    { codebookId: 1, label: 'Bandages' },
    { codebookId: 1031, label: 'Small empty potion bottle' },
    { codebookId: 1032, label: 'Empty potion bottle' },
    { codebookId: 1033, label: 'Great empty potion bottle' },
    { codebookId: 101, label: 'Iron ore' },
    { codebookId: 119, label: 'Coal' },
    { codebookId: 201, label: 'Wooden log' },
    { codebookId: 231, label: 'Coarse Bowstring' },
    { codebookId: 232, label: 'Fine Bowstring' },
    { codebookId: 233, label: 'Superior Bowstring' },
    { codebookId: 234, label: 'Spider Silk Bowstring' },
    { codebookId: 235, label: 'Unicorn Mane Bowstring' },
    { codebookId: 236, label: 'Demonic Bowstring' },
    { codebookId: 302, label: 'Wool (10 pieces)' },
    { codebookId: 303, label: 'Cloth' },
]
const ingredientOptions = [
    { codebookId: 401, label: 'Dried Herbs' },
    { codebookId: 402, label: 'Ginseng' },
    { codebookId: 403, label: 'Bone Shards' },
    { codebookId: 404, label: 'Garlic' },
    { codebookId: 405, label: 'Claw' },
    { codebookId: 406, label: 'Venom Sac' },
    { codebookId: 407, label: 'Spider Silk' },
    { codebookId: 408, label: 'Mandrake' },
    { codebookId: 409, label: 'Ectoplasm' },
    { codebookId: 410, label: 'Scales' },
]
const foodOptions = [
    { codebookId: 301, label: 'Raw meat' },
    { codebookId: 361, label: 'Salt' },
    { codebookId: 362, label: 'Bread' },
    { codebookId: 363, label: 'Potatoes' },
    { codebookId: 364, label: 'Milk' },
    { codebookId: 365, label: 'Cheese' },
    { codebookId: 366, label: 'Cheap spices' },
    { codebookId: 367, label: 'Exclusive spices' },
    { codebookId: 368, label: 'Onion' },
]
const potionOptions = [
    { codebookId: 1001, label: 'Small healing potion' },
    { codebookId: 1002, label: 'Healing potion' },
    { codebookId: 1003, label: 'Great healing potion' },
    { codebookId: 1011, label: 'Small mana potion' },
    { codebookId: 1012, label: 'Mana potion' },
    { codebookId: 1013, label: 'Great mana potion' },
    { codebookId: 1021, label: 'Small stamina potion' },
    { codebookId: 1022, label: 'Stamina potion' },
    { codebookId: 1023, label: 'Great stamina potion' },
]
const weaponOptions = [
    { label: 'None', value: '' },
    ...Object.entries(weaponNames).flatMap(([key, name]) => {
        const modelId = EquipSlotModelsCb[key].modelId
        const isBow = key.endsWith('BOW')
        const materials = key === 'PICKAXE' ? pickaxeMaterials : isBow ? bowMaterials : metalMaterials
        return materials.map(([codebookOffset, material]) => ({
            label: `${material} ${name}`,
            value: optionValue(modelId, codebookOffset),
            codebookId: key === 'PICKAXE' ? pickaxeCodebookIds[codebookOffset] : weaponCodebookBaseIds[key] + codebookOffset - 1,
            isBow,
        }))
    }),
    ...WeaponsCodebookData.filter(weapon => isSpellWeapon(weapon.category)).map(weapon => ({
        label: t(`items.weapons.${weapon.name}`),
        value: optionValue(weapon.modelId, weapon.materialId),
        codebookId: weapon.id,
        isSpellWeapon: true,
    })),
]
const vendorIndividualItemOptions = {
    weapons: weaponOptions.filter((option) => option.codebookId && !option.isBow && !option.isSpellWeapon),
    bows: weaponOptions.filter((option) => option.codebookId && option.isBow),
    stavesAndWands: weaponOptions.filter((option) => option.codebookId && option.isSpellWeapon),
    metalArmor: [...headOptions, ...armsOptions, ...legsOptions, ...bodyOptions].filter(option => option.codebookId && !option.isLeather),
    leatherArmor: leatherArmorOptions,
    resources: resourceOptions,
    potions: potionOptions,
    food: foodOptions,
    ingredients: ingredientOptions,
}
const dialogVisible = ref(false)
const npcName = ref('')
const npcGender = ref('M')
const outfit = ref('steve')
const spawnX = ref(1)
const spawnZ = ref(1)
const npcType = ref('common')
const wanderingRange = ref(0)
const guardLevel = ref(1)
const guardEquipment = ref(null)
const guardAggroRange = ref(6)
const guardPursueRange = ref(12)
const guardRespawnSeconds = ref(15)
const guardPatrolPoints = ref('')
const titleCZ = ref('')
const titleEN = ref('')
const hairTypeId = ref(1)
const hairColorId = ref(1)
const headSelection = ref('')
const armsSelection = ref('')
const legsSelection = ref('')
const bodySelection = ref('')
const weaponSelection = ref('')
const shieldSelection = ref('')
const features = ref([])
const artisanTier = ref(1)
const featureTypeToAdd = ref('')
const vendorItemSelections = ref({weapons: null, bows: null, stavesAndWands: null, metalArmor: null, leatherArmor: null, resources: null, potions: null, food: null, ingredients: null})
const availableFeatureTypes = computed(() => featureTypes.filter((featureType) => !features.value.some((feature) => feature.type === featureType.value)))

const selectionFromItem = (item) => item ? optionValue(item.modelId, item.materialId) : ''
const itemFromSelection = (selection) => {
    if (!selection) {
        return undefined
    }
    const [modelId, materialId] = selection.split(':').map(Number)
    return { modelId, materialId }
}

const createFeature = (type) => ({
    type,
    settings: type === 'vendor'
        ? { itemCategories: [], weaponMaterials: [], armorMaterials: [], leatherArmorMaterials: [], bowMaterials: [], wandMaterials: [], individualItems: {weapons: [], bows: [], stavesAndWands: [], metalArmor: [], leatherArmor: [], resources: [], potions: [], food: [], ingredients: []} }
        : type === 'crafting' || type === 'repairer'
            ? {itemCategories: []}
        : type === 'healer'
            ? {potionTiers: healerPotionTiers.map((tier) => tier.value)}
        : {},
})

const addFeature = () => {
    if (!featureTypeToAdd.value) {
        return
    }
    features.value.push(createFeature(featureTypeToAdd.value))
    featureTypeToAdd.value = ''
}

const removeFeature = (index) => {
    features.value.splice(index, 1)
}

const addVendorIndividualItem = (feature, category) => {
    const itemId = vendorItemSelections.value[category]
    if (!Number.isInteger(itemId) || feature.settings.individualItems[category].includes(itemId)) {
        return
    }
    feature.settings.individualItems[category].push(itemId)
    vendorItemSelections.value[category] = null
}

const removeVendorIndividualItem = (feature, category, itemId) => {
    feature.settings.individualItems[category] = feature.settings.individualItems[category].filter((id) => id !== itemId)
}

const getVendorIndividualItemLabel = (category, itemId) => vendorIndividualItemOptions[category].find((option) => option.codebookId === itemId)?.label ?? `Item #${itemId}`

const openDialog = () => {
    const npc = GMManager.selectedNpc.value
    if (!npc) {
        return
    }
    const legacyTitle = npc?.title ?? ''
    titleCZ.value = npc?.titleCZ ?? legacyTitle
    titleEN.value = npc?.titleEN ?? legacyTitle
    npcGender.value = npc.gender === 'F' ? 'F' : 'M'
    outfit.value = npc.bodyType ?? 'steve'
    npcName.value = npc.name ?? ''
    spawnX.value = npc.spawn.x
    spawnZ.value = npc.spawn.z
    npcType.value = npc.type ?? 'common'
    wanderingRange.value = npc.wanderingRange ?? 0
    guardLevel.value = npc.guard?.level ?? 1
    guardEquipment.value = {
        kind: npc.guard?.kind ?? 'fighter',
        materialId: npc.guard?.materialId ?? 1,
        weapon: npc.equipment?.weapon,
    }
    guardAggroRange.value = npc.guard?.aggroRange ?? 6
    guardPursueRange.value = npc.guard?.pursueRange ?? 12
    guardRespawnSeconds.value = npc.guard?.respawnSeconds ?? 15
    guardPatrolPoints.value = (npc.guard?.patrolPoints ?? []).map((point) => `${point.x},${point.z}`).join('\n')
    hairTypeId.value = npc.hairTypeId ?? 1
    hairColorId.value = npc.hairColorId ?? 1
    headSelection.value = selectionFromItem(npc?.equipment?.head)
    armsSelection.value = selectionFromItem(npc?.equipment?.arms)
    legsSelection.value = selectionFromItem(npc?.equipment?.legs)
    bodySelection.value = selectionFromItem(npc?.equipment?.body)
    weaponSelection.value = selectionFromItem(npc?.equipment?.weapon)
    shieldSelection.value = selectionFromItem(npc?.equipment?.shield)
    artisanTier.value = npc.artisanTier ?? 1
    features.value = (npc?.features ?? []).map((feature) => ({
        type: feature.type,
        settings: feature.type === 'vendor'
            ? {
                itemCategories: [...(feature.settings?.itemCategories ?? [])],
                weaponMaterials: [...(feature.settings?.weaponMaterials ?? [])],
                armorMaterials: [...(feature.settings?.armorMaterials ?? [])],
                leatherArmorMaterials: [...(feature.settings?.leatherArmorMaterials ?? [])],
                bowMaterials: [...(feature.settings?.bowMaterials ?? [])],
                wandMaterials: [...(feature.settings?.wandMaterials ?? [])],
                individualItems: {
                    weapons: [...(feature.settings?.individualItems?.weapons ?? [])],
                    bows: [...(feature.settings?.individualItems?.bows ?? [])],
                    stavesAndWands: [...(feature.settings?.individualItems?.stavesAndWands ?? [])],
                    metalArmor: [...(feature.settings?.individualItems?.metalArmor ?? [])],
                    leatherArmor: [...(feature.settings?.individualItems?.leatherArmor ?? [])],
                    resources: [...(feature.settings?.individualItems?.resources ?? [])],
                    potions: [...(feature.settings?.individualItems?.potions ?? [])],
                    food: [...(feature.settings?.individualItems?.food ?? [])],
                    ingredients: [...(feature.settings?.individualItems?.ingredients ?? [])],
                },
            }
            : feature.type === 'crafting' || feature.type === 'repairer'
                ? {itemCategories: [...(feature.settings?.itemCategories ?? [])]}
                : feature.type === 'healer'
                    ? {potionTiers: [...(feature.settings?.potionTiers ?? healerPotionTiers.map((tier) => tier.value))]}
                : {},
    }))
    featureTypeToAdd.value = ''
    dialogVisible.value = true
}

const closeDialog = () => {
    dialogVisible.value = false
}

const saveDetails = () => {
    if (!Number.isFinite(spawnX.value) || !Number.isFinite(spawnZ.value) || spawnX.value < 1 || spawnZ.value < 1) {
        window.alert('Spawn coordinates must be valid numbers greater than or equal to 1.')
        return
    }
    const patrolPoints = guardPatrolPoints.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
        const [x, z] = line.split(',').map((value) => Number(value.trim()))
        return {x, z}
    })
    if (npcType.value === 'guard' && patrolPoints.some((point) => !Number.isInteger(point.x) || !Number.isInteger(point.z))) {
        window.alert('Patrol points must use one integer X,Z pair per line.')
        return
    }
    if (npcType.value === 'guard' && (!Number.isInteger(guardLevel.value) || guardLevel.value < 1 || guardLevel.value > 10
        || guardAggroRange.value < 1 || guardAggroRange.value > 32
        || guardPursueRange.value < guardAggroRange.value || guardPursueRange.value > 64
        || !Number.isInteger(guardRespawnSeconds.value) || guardRespawnSeconds.value < 1 || guardRespawnSeconds.value > 3600)) {
        window.alert('Guard values are invalid. Pursue range must be at least the aggro range.')
        return
    }
    const guard = npcType.value === 'guard'
    const equipment = guard ? {weapon: guardEquipment.value.weapon} : {
        head: itemFromSelection(headSelection.value),
        arms: itemFromSelection(armsSelection.value),
        legs: itemFromSelection(legsSelection.value),
        body: itemFromSelection(bodySelection.value),
        weapon: itemFromSelection(weaponSelection.value),
        shield: itemFromSelection(shieldSelection.value),
    }
    const metadata = guard ? {
        kind: guardEquipment.value.kind,
        materialId: guardEquipment.value.materialId,
        level: guardLevel.value,
        aggroRange: guardAggroRange.value,
        pursueRange: guardPursueRange.value,
        respawnSeconds: guardRespawnSeconds.value,
        patrolPoints,
    } : undefined
    GMManager.setSelectedNpcDetails(npcName.value, titleCZ.value.trim(), titleEN.value.trim(), guard ? 'steve' : outfit.value,
        equipment, guard ? [] : features.value, wanderingRange.value, metadata, {x: spawnX.value, z: spawnZ.value},
        npcGender.value, hairTypeId.value, hairColorId.value, artisanTier.value)
    GMManager.saveSelectedNpc()
    closeDialog()
}

const deleteDetails = () => {
    if (!window.confirm(`Delete NPC "${npcName.value}"?`)) {
        return
    }
    GMManager.deleteSelectedNpc()
    closeDialog()
}

defineExpose({
    openDialog,
})
</script>

<style scoped>
.npc-details-dialog-content {
    width: 100%;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    height: min(650px, calc(85vh - 48px));
    gap: var(--space-sm);
    padding: var(--space-md);
}

.npc-features-list {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
    gap: var(--space-sm);
    overflow-y: auto;
    padding-right: var(--space-xs);
}

.npc-details-dialog-content .dialog-button {
    padding: var(--space-xs) var(--space-md);
    font-size: 0.9rem;
    line-height: 1;
}

.npc-details-control,
.npc-details-equipment :deep(.npc-details-control) {
    display: grid;
    grid-template-columns: 86px minmax(0, 1fr);
    align-items: center;
    gap: var(--space-sm);
    font-size: 12px;
}

.npc-details-row,
.npc-details-equipment {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-sm);
}


.npc-details-control input[type="color"] {
    height: 34px;
    padding: var(--space-2xs);
    cursor: pointer;
}

.npc-details-control input,
.npc-details-control select,
.npc-details-equipment :deep(select) {
    width: 100%;
    box-sizing: border-box;
}

.npc-features-divider {
    border-top: 1px solid var(--bronze-muted);
    margin: var(--space-xs) 0;
}

.npc-feature-add {
    display: grid;
    grid-template-columns: 86px minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-sm);
    font-size: 12px;
}

.npc-feature-add select {
    width: 100%;
    box-sizing: border-box;
}

.npc-feature {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
    padding: var(--space-sm);
    border: 1px solid rgba(176, 143, 86, 0.35);
}

.npc-feature-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 14px;
}

.npc-feature-heading > span {
    font-weight: 700;
}

.npc-feature-checkboxes {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: var(--space-xs) var(--space-md);
}

.npc-feature-checkbox {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    font-size: 12px;
    color: rgb(var(--ui-dark));
}

.npc-vendor-materials {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    padding-top: var(--space-xs);
    font-size: 12px;
}

.npc-vendor-individual-items {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
}

.npc-vendor-item-add {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-sm);
}

.npc-vendor-item-add select {
    width: 100%;
    min-width: 0;
}

.npc-vendor-item-list {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-xs);
}

.npc-vendor-item-chip {
    padding: var(--space-xs) var(--space-compact);
    border: 1px solid rgb(var(--ui-darker));
    background: rgba(0, 0, 0, 0.2);
    color: var(--paper);
    font-size: 11px;
    cursor: var(--ui-cursor-pointer);
}

.npc-feature-checkbox.npc-feature-checkbox-selected {
    color: var(--paper);
}

.npc-delete-button {
    color: #b84848;
}
</style>
