<template>
    <GameDialog
        v-if="dialogVisible && !enchantingService"
        :backdrop-class="conversationPage
            ? 'inventory-dialog-backdrop dialog-backdrop--foreground'
            : 'inventory-dialog-backdrop'"
        :window-class="['adaptive inventory-dialog-window npc-use-dialog-window', {'npc-speaking': !!conversationPage}]"
        :title="npcData?.name" :subtitle="getLocale() === 'cs' ? npcData?.titleCZ : npcData?.titleEN" show-close
        :close-on-backdrop="false"
        @backdrop-click="onBackdropClick"
        @close="closeDialog"
    >
        <template #header>
            <div class="npc-use-header">
                <div class="npc-use-feature-tabs">
                    <button type="button" :aria-pressed="selectedFeatureIndex === index"
                        v-for="(feature, index) in features"
                        :key="feature.type"
                        class="tab-item"
                        :class="{ active: selectedFeatureIndex === index }"
                        @click="selectFeature(index)"
                    >
                        <span class="noselect ui-text-gradient ui-text-gradient--no-shadow">{{ getFeatureLabel(feature.type) }}</span>
                    </button>
                </div>
                <div v-if="!conversationPage" class="npc-use-gold">
                    <img src="/images/icons/gold-coin.png" :alt="t('currency.gold')" />
                    <span class="ui-gold-text-gradient">{{ formattedGold }}</span>
                </div>
            </div>
        </template>

        <div class="npc-use-content-shell" @click="hideItemOverlays">
            <ConversationContent v-if="conversationPage" :key="npcData?.id"
                :heading="npcData?.name" :page="conversationPage" :busy="questReplyPending" :chat="selectedFeature?.type === 'chat'" @reply="replyToConversation" />
            <template v-else-if="selectedFeature?.type === 'vendor' || selectedFeature?.type === 'healer'">
                <div v-if="selectedFeature?.type === 'vendor' && vendorCategories.length > 1" class="npc-use-category-tabs">
                    <button
                        v-for="category in vendorCategories"
                        :key="category.key"
                        class="dialog-button npc-use-tab"
                        :class="{ selected: selectedCategory === category.key }"
                        @click="selectCategory(category.key)"
                    >
                        <span class="ui-text-gradient--button-state">
                            {{ getCategoryLabel(category.key) }}
                        </span>
                    </button>
                </div>

                <div v-if="selectedCategoryItems.length || selectedFeature?.services?.length" :class="['npc-vendor-item-list', { 'npc-vendor-catalog-list': selectedFeature?.type === 'vendor', 'npc-healer-service-list': selectedFeature?.type === 'healer' }]">
                    <button
                        v-for="service in (selectedFeature?.services ?? [])"
                        :key="service.id"
                        class="npc-vendor-item-row npc-healer-service-row"
                        :disabled="service.price < 1"
                        @click.stop="buyHealerService(service, $event)"
                    >
                        <img class="npc-vendor-item-icon" :src="getServiceImage(service)" :alt="service.name" />
                        <span class="npc-vendor-item-name">{{ service.name }}</span>
                        <span class="npc-vendor-item-price">
                            <span class="ui-gold-text-gradient">{{ service.price }}</span>
                            <img src="/images/icons/gold-coin.png" :alt="t('currency.gold')" />
                        </span>
                    </button>
                    <div
                        v-for="item in selectedCategoryItems"
                        :key="`${item.tp}:${item.cb}`"
                        class="npc-vendor-item-row"
                        role="button"
                        tabindex="0"
                        @click.stop="showItemDetails(item, $event)"
                        @keydown.enter="showItemDetails(item, $event)"
                        >
                        <span class="item-icon-frame npc-vendor-item-frame">
                            <img :class="['npc-vendor-item-icon', { 'npc-vendor-item-icon--tooltip-active': detailItem?.tp === item.tp && detailItem?.cb === item.cb }]" :src="getItemImage(item)" :alt="getItemName(item)" />
                            <ItemSlotPips :count="getOpenEnchantSlots(item.atts)" :custom="getCustomEnchantments(item.atts)" />
                        </span>
                        <span class="npc-vendor-item-name">
                            <span class="ui-text-gradient">{{ getItemName(item) }}</span>
                            <span v-if="item.tp === 'R'" class="npc-vendor-item-owned">({{ getOwnedResourceCount(item) }})</span>
                        </span>
                        <span class="npc-vendor-item-price">
                            <span class="ui-gold-text-gradient">{{ getTotalPrice(item) }}</span>
                            <img src="/images/icons/gold-coin.png" :alt="t('currency.gold')" />
                        </span>
                        <div class="npc-vendor-buy-actions" @mouseover="previewVendorPriceFromButton(item, $event)" @mouseleave="clearVendorPricePreview(item)">
                            <button class="dialog-button npc-vendor-buy-button npc-vendor-purchase-button" @mouseenter="previewVendorPrice(item, 1)" @mouseleave="clearVendorPricePreview(item)" @click.stop="buyItem(item, 1, $event)">
                                <span class="ui-text-gradient--button-state">{{ item.tp === 'R' ? '×1' : t('vendor.buy') }}</span>
                            </button>
                            <template v-if="item.tp === 'R'">
                                <button class="dialog-button npc-vendor-quick-buy-button" @click.stop="buyItem(item, 5, $event)"><span class="ui-text-gradient--button-state">×5</span></button>
                                <button class="dialog-button npc-vendor-quick-buy-button" @click.stop="buyItem(item, 25, $event)"><span class="ui-text-gradient--button-state">×25</span></button>
                            </template>
                        </div>
                    </div>
                </div>
                <div v-else class="npc-use-empty-state">{{ t('vendor.emptyCategory') }}</div>
            </template>

            <template v-else-if="selectedFeature?.type === 'banker'">
                <BankPanel v-if="npcData && !bankLoading" :npc-id="npcData.id" />
                <div v-else class="npc-use-empty-state">{{ t('vendor.bankLoading') }}</div>
            </template>

            <NpcSellPanel v-else-if="selectedFeature?.type === 'sell' && npcData" :key="`${npcData.id}:${openedAt}`" :npc-id="npcData.id" />

            <template v-else-if="selectedFeature?.type === 'repairer'">
                <div v-if="repairItems.equipment.length || repairItems.inventory.length" class="npc-vendor-item-list npc-repairer-item-list">
                    <template v-if="repairItems.equipment.length">
                        <h3 class="npc-repairer-section-title"><span class="ui-text-gradient">{{ t('vendor.equipment') }}</span></h3>
                        <div
                            v-for="repairItem in repairItems.equipment"
                            :key="repairItem.item.id"
                            class="npc-vendor-item-row npc-repairer-item-row"
                            role="button"
                            tabindex="0"
                            @click.stop="showRepairItemDetails(repairItem.item, $event)"
                            @keydown.enter="showRepairItemDetails(repairItem.item, $event)"
                        >
                            <div :class="['item-icon-frame', 'npc-vendor-item-frame', 'npc-repairer-item-icon', repairItem.durabilityStatus ? `item-durability--${repairItem.durabilityStatus}` : null]">
                                <img :class="['npc-vendor-item-icon', { 'npc-vendor-item-icon--tooltip-active': repairItemInfoOverlay.visible && repairItemInfoOverlay.sourceItemId === repairItem.item.id }]" :src="getRepairItemImage(repairItem.item)" :alt="repairItem.item.name ?? ''" />
                                <ItemSlotPips :count="repairItem.item.openEnchantSlots" :custom="repairItem.item.customEnchantments" />
                            </div>
                            <span class="npc-vendor-item-name">
                                <span class="ui-text-gradient">{{ repairItem.item.name }}</span>
                                <small v-if="repairItem.materialLabel">{{ repairItem.materialLabel }}</small>
                            </span>
                            <span :class="['npc-repairer-durability', repairItem.durabilityStatus ? `item-durability--${repairItem.durabilityStatus}` : null]">
                                <span class="npc-repairer-durability-value">{{ getItemDurability(repairItem.item) }} / {{ getItemMaxDurability(repairItem.item) }}</span>
                                <span class="npc-repairer-durability-track">
                                    <span :class="['npc-repairer-durability-fill', 'ui-progress-fill-gradient', repairItem.durabilityStatus ? `item-durability--${repairItem.durabilityStatus}` : null]" :style="{ width: `${getRepairDurabilityPercent(repairItem.item)}%` }"></span>
                                </span>
                            </span>
                            <span class="npc-vendor-item-price">
                                <span class="ui-gold-text-gradient">{{ repairItem.price }}</span>
                                <img src="/images/icons/gold-coin.png" :alt="t('currency.gold')" />
                            </span>
                            <button class="dialog-button npc-vendor-buy-button npc-vendor-purchase-button" @click.stop="repairSelectedItem(repairItem, $event)">
                                <span class="ui-text-gradient--button-state">{{ t('vendor.repair') }}</span>
                            </button>
                        </div>
                    </template>
                    <template v-if="repairItems.inventory.length">
                        <h3 class="npc-repairer-section-title"><span class="ui-text-gradient">{{ t('vendor.inventory') }}</span></h3>
                        <div
                            v-for="repairItem in repairItems.inventory"
                            :key="repairItem.item.id"
                            class="npc-vendor-item-row npc-repairer-item-row"
                            role="button"
                            tabindex="0"
                            @click.stop="showRepairItemDetails(repairItem.item, $event)"
                            @keydown.enter="showRepairItemDetails(repairItem.item, $event)"
                        >
                        <div :class="['item-icon-frame', 'npc-vendor-item-frame', 'npc-repairer-item-icon', repairItem.durabilityStatus ? `item-durability--${repairItem.durabilityStatus}` : null]">
                            <img :class="['npc-vendor-item-icon', { 'npc-vendor-item-icon--tooltip-active': repairItemInfoOverlay.visible && repairItemInfoOverlay.sourceItemId === repairItem.item.id }]" :src="getRepairItemImage(repairItem.item)" :alt="repairItem.item.name ?? ''" />
                                <ItemSlotPips :count="repairItem.item.openEnchantSlots" :custom="repairItem.item.customEnchantments" />
                        </div>
                        <span class="npc-vendor-item-name">
                            <span class="ui-text-gradient">{{ repairItem.item.name }}</span>
                            <small v-if="repairItem.materialLabel">{{ repairItem.materialLabel }}</small>
                        </span>
                        <span :class="['npc-repairer-durability', repairItem.durabilityStatus ? `item-durability--${repairItem.durabilityStatus}` : null]">
                            <span class="npc-repairer-durability-value">{{ getItemDurability(repairItem.item) }} / {{ getItemMaxDurability(repairItem.item) }}</span>
                            <span class="npc-repairer-durability-track">
                                <span :class="['npc-repairer-durability-fill', 'ui-progress-fill-gradient', repairItem.durabilityStatus ? `item-durability--${repairItem.durabilityStatus}` : null]" :style="{ width: `${getRepairDurabilityPercent(repairItem.item)}%` }"></span>
                            </span>
                        </span>
                        <span class="npc-vendor-item-price">
                            <span class="ui-gold-text-gradient">{{ repairItem.price }}</span>
                            <img src="/images/icons/gold-coin.png" :alt="t('currency.gold')" />
                        </span>
                        <button class="dialog-button npc-vendor-buy-button npc-vendor-purchase-button" @click.stop="repairSelectedItem(repairItem, $event)">
                            <span class="ui-text-gradient--button-state">{{ t('vendor.repair') }}</span>
                        </button>
                        </div>
                    </template>
                </div>
                <div v-else class="npc-use-empty-state">{{ t('vendor.noRepairableItems') }}</div>
            </template>

            <NpcTrainerPanel
                v-else-if="selectedFeature?.type === 'trainer'"
                :feature="selectedFeature"
                :selected-tab="selectedTrainerTab"
                @update:selected-tab="selectedTrainerTab = $event"
                @learn-skill="learnSkill"
            />

            <template v-else-if="selectedFeature?.type === 'crafting'">
                <div v-if="craftingCategories.length" class="npc-crafting-categories">
                    <button
                        v-for="category in craftingCategories"
                        :key="category"
                        class="npc-crafting-category"
                        type="button"
                        @click="openCrafting(category, $event)"
                    >
                        <span class="item-icon-frame npc-crafting-icon">
                            <img :src="craftingCategoryIcons[category] ?? '/images/icons/buttons/btn_backpack.png'" width="128" height="128" alt="" />
                        </span>
                        <span class="ui-text-gradient">{{ getCategoryLabel(category) }}</span>
                    </button>
                </div>
                <div v-else class="npc-use-empty-state">{{ t('vendor.emptyCategory') }}</div>
            </template>

            <div v-else-if="selectedFeature?.type === 'enchanting'" class="npc-crafting-categories">
                <button class="npc-crafting-category" type="button" @click="openEnchantingService('purification')">
                    <span class="item-icon-frame npc-crafting-icon">
                        <img v-if="selectedFeature.purificationImage" :src="`/images/items/${selectedFeature.purificationImage}.png`" width="128" height="128" alt="" />
                    </span>
                    <span class="ui-text-gradient">{{ t('purification.title') }}</span>
                </button>
                <button class="npc-crafting-category" type="button" @click="openEnchantingService('enchanting')">
                    <span class="item-icon-frame npc-crafting-icon">
                        <img src="/images/icons/buttons/btn_enchanting.png" width="128" height="128" alt="" />
                    </span>
                    <span class="ui-text-gradient">{{ t('vendor.enchanting') }}</span>
                </button>
            </div>

            <div v-else-if="selectedFeature" class="npc-use-empty-state">{{ t('vendor.featureNotAvailable') }}</div>
            <div v-else class="npc-use-empty-state">{{ t('vendor.noFeatures') }}</div>
        </div>

        <template #overlay>
            <div
                v-for="effect in purchaseEffects"
                :key="effect.id"
                class="npc-purchase-effect"
                :class="{ 'npc-purchase-effect-error': effect.error }"
                :style="{ left: `${effect.x}px`, top: `${effect.y}px` }"
            >
                {{ effect.text }}
            </div>
            <div v-if="detailItem" class="npc-vendor-item-overlay" :style="detailOverlayStyle" @click="detailItem = null">
                <div class="npc-vendor-overlay-name"><span class="ui-text-gradient">{{ getItemName(detailItem) }}</span></div>
                <p v-if="detailResourceDescription" class="item-resource-description">{{ detailResourceDescription }}</p>
                <div v-if="detailWeaponDurability || detailEquipmentCategoryLabel" class="npc-vendor-overlay-category-row">
                    <span v-if="detailWeaponDurability" :class="['npc-vendor-overlay-durability', detailWeaponDurabilityStatus ? `item-durability--${detailWeaponDurabilityStatus}` : null]">{{ t('inventory.durability') }}: <strong>{{ detailWeaponDurability }}</strong></span>
                    <span v-if="detailEquipmentCategoryLabel" class="inventory-item-overlay-weapon-category">{{ detailEquipmentCategoryLabel }}</span>
                </div>
                <div v-if="detailItem.tp === 'W'" class="npc-vendor-overlay-stats" :class="{'npc-vendor-overlay-magic': detailWeaponMagicStats.length}">
                    <span v-for="stat in detailWeaponMagicStats" :key="stat.label">{{ stat.label }} <strong class="ui-text-gradient">{{ stat.value }}</strong></span>
                    <span class="weapon-attack">{{ t('vendor.attack') }} <strong class="ui-text-gradient">{{ formatWeaponAttack(detailItem.atts?.patk) }}</strong></span>
                    <span>{{ t('vendor.attackType') }} <strong class="ui-text-gradient">{{ formatDamageTypes(detailItem) }}</strong></span>
                    <span>{{ t('vendor.speed') }} <strong class="ui-text-gradient">{{ formatSpeed(detailItem.atts?.speed) }}</strong></span>
                    <span v-if="isNonZero(detailItem.atts?.precision)">{{ t('inventory.precision') }} <strong class="ui-text-gradient">{{ formatModifier(detailItem.atts?.precision) }}%</strong></span>
                    <span v-if="isNonZero(detailItem.atts?.defense)">{{ t('inventory.defense') }} <strong class="ui-text-gradient">{{ formatModifier(detailItem.atts?.defense) }}%</strong></span>
                    <span v-for="row in detailWeaponBonuses" :key="row.kind" class="npc-vendor-weapon-bonus" :style="{color: `rgb(var(${row.color}))`}">
                        {{ row.label }} <strong>{{ row.value }}</strong>
                    </span>
                </div>
                <div v-else-if="detailItem.tp === 'A'" class="npc-vendor-overlay-stats">
                    <span v-if="isNonZero(detailItem.atts?.precision)">{{ t('inventory.precision') }} <strong class="ui-text-gradient">{{ formatModifier(detailItem.atts?.precision) }}%</strong></span>
                    <span v-if="isNonZero(detailItem.atts?.defense)">{{ t('inventory.defense') }} <strong class="ui-text-gradient">{{ formatModifier(detailItem.atts?.defense) }}%</strong></span>
                    <span>{{ t('inventory.armor') }} <strong class="ui-text-gradient">{{ detailItem.atts?.pdef }}</strong></span>
                    <span v-if="isNonZero(detailItem.atts?.arcaneInterference ?? 0)">{{ t('inventory.magicInterference') }} <strong class="ui-text-gradient">{{ detailItem.atts?.arcaneInterference }}</strong></span>
                    <span v-if="isNonZero(detailItem.atts?.str)">{{ t('character.strength') }} <strong class="ui-text-gradient">{{ formatModifier(detailItem.atts?.str) }}</strong></span>
                    <span v-if="isNonZero(detailItem.atts?.agi)">{{ t('character.agility') }} <strong class="ui-text-gradient">{{ formatModifier(detailItem.atts?.agi) }}</strong></span>
                    <span v-if="isNonZero(detailItem.atts?.int)">{{ t('character.intelligence') }} <strong class="ui-text-gradient">{{ formatModifier(detailItem.atts?.int) }}</strong></span>
                    <span v-if="isNonZero(detailItem.atts?.wis)">{{ t('character.wisdom') }} <strong class="ui-text-gradient">{{ formatModifier(detailItem.atts?.wis) }}</strong></span>
                    <span v-if="isNonZero(detailItem.atts?.maxHp)">{{ t('inventory.maxHealth') }} <strong class="ui-text-gradient">{{ formatModifier(detailItem.atts?.maxHp) }}</strong></span>
                </div>
                <div v-else-if="!detailResourceDescription" class="npc-vendor-overlay-muted">{{ t('vendor.detailsSoon') }}</div>
            </div>
            <ItemInfoOverlay
                v-if="repairItemInfoOverlay.visible"
                ref="repairItemInfoOverlayRef"
                :item-info="repairItemInfoOverlay"
                context="REPAIR"
                :x="repairItemInfoOverlay.x"
                :y="repairItemInfoOverlay.y"
                :action-button-size="0"
                @close="hideRepairItemInfoOverlay"
            />
        </template>
    </GameDialog>
    <NpcPurificationDialog v-else-if="dialogVisible && npcData && enchantingService && active" ref="purificationDialog"
        :npc-id="npcData.id" :mode="enchantingService" @close="closeEnchantingService" />
</template>

<script setup lang="ts">
import {formatWeaponAttack, getItemBonusRows, getWeaponMagicStats} from '@/vue/views/inventory/itemTooltip'
import {computed, nextTick, onMounted, onUnmounted, ref} from 'vue'
import {AudioManager} from '@/babylon/audio/audioManager'
import GameDialog from '@/vue/views/GameDialog.vue'
import {NpcInteractionManager} from '@/data/npcInteractionManager'
import type {NpcHealerService, NpcQuestConversationData, NpcUseData, NpcUseFeatureData, NpcVendorCatalogItem, SkillKey} from '@/network/messageIfs'
import type {ConversationPage} from '@game/game/story/conversation'
import ConversationContent from './ConversationContent.vue'
import {getLocale, t} from '@/i18n'
import {GoldManager} from '@/gui/goldManager'
import {InventoryManager} from '@/data/inventoryManager'
import {NpcManager} from '@/babylon/npc/npcManager'
import {BankManager} from '@/data/bankManager'
import BankPanel from '@/vue/views/npc/BankPanel.vue'
import NpcSellPanel from '@/vue/views/npc/NpcSellPanel.vue'
import NpcPurificationDialog from '@/vue/views/npc/NpcPurificationDialog.vue'
import NpcTrainerPanel from '@/vue/views/npc/NpcTrainerPanel.vue'
import {MyPlayer} from '@/data/myPlayer'
import {getCustomEnchantments, getOpenEnchantSlots, type Item} from '@/data/items/item'
import ItemInfoOverlay from '@/vue/views/inventory/itemInfoOverlay.vue'
import ItemSlotPips from '@/vue/views/inventory/ItemSlotPips.vue'
import {getArmorCategoryLabel, getItemDurabilityStatus, getItemTooltipData, getWeaponCategoryLabel, type ItemDurabilityStatus} from '@/vue/views/inventory/itemTooltip'
import {getResourceDescription} from '@/data/items/resourceDescriptions'

const emit = defineEmits(['close'])
withDefaults(defineProps<{active?: boolean}>(), {active: true})

const featureLabels: Record<string, string> = {quests: 'story.journal.quests', chat: 'story.actOne.mineCamp.chat', vendor: 'vendor.vendor', sell: 'vendor.sell', repairer: 'vendor.repairer', crafting: 'vendor.crafting', enchanting: 'vendor.enchanting', banker: 'vendor.banker', healer: 'vendor.healer', trainer: 'vendor.trainer'}
const categoryLabels: Record<string, string> = {weapons: 'vendor.weapons', bows: 'vendor.bows', stavesAndWands: 'vendor.stavesAndWands', armor: 'vendor.armor', metalArmor: 'vendor.metalArmor', leatherArmor: 'vendor.leatherArmor', jewels: 'vendor.jewels', resources: 'vendor.resources', potions: 'vendor.potions', food: 'vendor.food', ingredients: 'vendor.ingredients', trinkets: 'vendor.trinkets'}
const itemTypeLocalizationSections: Record<string, string> = {W: 'weapons', A: 'armors', J: 'jewels', T: 'trinkets', R: 'resources'}
const damageTypeLabels: Record<string, string> = {PHYSICAL_SLASH: 'vendor.damageSlash', PHYSICAL_PIERCE: 'vendor.damagePierce', PHYSICAL_BLUNT: 'vendor.damageBlunt'}
const IGNORE_BACKDROP_CLICK_AFTER_OPEN_MS = 350
const NPC_PURCHASE_DISTANCE = 4
const NPC_FEATURE_TAB_STORAGE_KEY = 'DARKENLIGHT_NPC_FEATURE_TAB'
const NPC_VENDOR_CATEGORY_TAB_STORAGE_KEY = 'DARKENLIGHT_NPC_VENDOR_CATEGORY_TAB'
const legacyVendorCategoryTabs = new Map([
    ['bows', 'weapons'],
    ['stavesAndWands', 'weapons'],
    ['metalArmor', 'armor'],
    ['leatherArmor', 'armor'],
])

type PurchaseEffect = {
    id: number
    text: string
    x: number
    y: number
    error: boolean
}

type RepairItem = {
    item: Item
    price: number
    durabilityStatus: ItemDurabilityStatus | null
    materialLabel: string
}

type VendorPricePreview = {
    itemType: string
    codebookId: number
    quantity: number
}

type TrainerTab = 'newSkills' | 'promotion'

const dialogVisible = ref(false)
const enchantingService = ref<'purification' | 'enchanting' | null>(null)
const purificationDialog = ref<InstanceType<typeof NpcPurificationDialog> | null>(null)
const npcData = ref<NpcUseData | null>(null)
const questPage = ref<ConversationPage | null>(null)
const conversationPage = computed(() => selectedFeature.value?.type === 'quests' ? questPage.value
    : selectedFeature.value?.type === 'chat' ? selectedFeature.value.conversation : null)
const questReplyPending = ref(false)
const selectedFeatureIndex = ref(0)
const selectedCategory = ref('')
const selectedTrainerTab = ref<TrainerTab>('newSkills')
const vendorPricePreview = ref<VendorPricePreview | null>(null)
const detailItem = ref<NpcVendorCatalogItem | null>(null)
const detailOverlayPosition = ref({x: 0, y: 0})
const repairItemInfoOverlayRef = ref<{ getBoundingClientRect?: () => DOMRect } | null>(null)
const repairItemInfoOverlay = ref({
    visible: false,
    sourceItemId: null as number | null,
    x: 0,
    y: 0,
    name: '',
    quality: null,
    durability: null,
    durabilityMax: null,
    quantity: null,
    weaponCategory: null,
    armorCategory: null,
    weaponAttack: null,
    weaponDamageTypes: [],
    weaponSpeed: null,
    weaponRange: null,
    bonusRows: [],
    weaponPrecision: null,
    weaponDefense: null,
    armorStats: null,
})
const resourceInventoryVersion = ref(0)
const openedAt = ref(0)
const purchaseEffects = ref<PurchaseEffect[]>([])
const bankLoading = ref(false)
let nextPurchaseEffectId = 0

const features = computed(() => {
    const availableFeatures = npcData.value?.features ?? []
    const vendor = availableFeatures.find(feature => feature.type === 'vendor')
    const sell = availableFeatures.find(feature => feature.type === 'sell')
    if (!vendor || !sell) return availableFeatures

    const orderedFeatures = availableFeatures.filter(feature => feature !== sell)
    orderedFeatures.splice(orderedFeatures.indexOf(vendor) + 1, 0, sell)
    return orderedFeatures
})
const selectedFeature = computed<NpcUseFeatureData | null>(() => features.value[selectedFeatureIndex.value] ?? null)
const vendorCategories = computed(() => {
    const {weapons = [], bows = [], stavesAndWands = [], metalArmor = [], leatherArmor = [], ...categories} = selectedFeature.value?.categories ?? {}
    const weaponsById = new Map([...weapons, ...bows, ...stavesAndWands].map(item => [item.cb, item]))
    return Object.entries({weapons: [...weaponsById.values()], armor: [...metalArmor, ...leatherArmor], ...categories})
        .filter(([, items]) => items.length > 0)
        .map(([key, items]) => ({key, items}))
})
const craftingCategoryOrder: Record<string, number> = {weapons: 0, bows: 1, stavesAndWands: 2, metalArmor: 3, leatherArmor: 4, jewels: 5}
const craftingCategoryIcons: Record<string, string> = {
    weapons: '/images/items/weapons/steel-longsword.png',
    bows: '/images/items/bows/cherrywood-recurve-bow.png',
    stavesAndWands: '/images/items/weapons/cherrywood-arcanestaff.png',
    metalArmor: '/images/items/armor/steel-plate-armor.png',
    leatherArmor: '/images/items/armor/hard-leather-armor.png',
    jewels: '/images/items/resources/purity/purity_crystal.png',
    potions: '/images/items/resources/potions/heal_great.png',
    resources: '/images/items/resources/wood/wood_log.png',
}
const craftingCategories = computed(() => [...(selectedFeature.value?.craftingCategories ?? [])]
    .sort((first, second) => (craftingCategoryOrder[first] ?? Number.MAX_SAFE_INTEGER) - (craftingCategoryOrder[second] ?? Number.MAX_SAFE_INTEGER)))
const selectedCategoryItems = computed(() => {
    const items = [...(vendorCategories.value.find(category => category.key === selectedCategory.value)?.items ?? [])]
    if (selectedCategory.value === 'armor' || selectedCategory.value === 'weapons') {
        return items
    }
    return items.sort((first, second) => {
        const priorityDiff = selectedCategory.value === 'resources'
            ? InventoryManager.getResourceSortPriority(first.cb) - InventoryManager.getResourceSortPriority(second.cb)
            : 0
        return priorityDiff || first.price - second.price || first.name.localeCompare(second.name)
    })
})
const repairItems = computed(() => {
    resourceInventoryVersion.value
    const quotes = new Map((selectedFeature.value?.repairItems ?? []).map(quote => [quote.id, quote]))
    const getRepairItems = (items: Item[]): RepairItem[] => items
        .flatMap(item => {
            const quote = quotes.get(item.id)
            if (!quote || getItemDurability(item) >= getItemMaxDurability(item)) return []
            const {material} = quote
            const owned = material ? Math.min(material.quantity, InventoryManager.getTotalResourceItemCountByType(material.id)) : 0
            return [{
                item,
                price: quote.price + (material ? (material.quantity - owned) * material.unitPrice : 0),
                durabilityStatus: getItemDurabilityStatus(item),
                materialLabel: material ? t('vendor.repairMaterial', {
                    owned, quantity: material.quantity, material: t('items.resources.' + material.name),
                }) : '',
            }]
        })
        .sort((first, second) => first.price - second.price || (first.item.name ?? '').localeCompare(second.item.name ?? ''))
    return {
        equipment: getRepairItems(Array.from(MyPlayer.myChar?.equipSet?.values?.() ?? [])),
        inventory: getRepairItems(InventoryManager.inventory),
    }
})
const detailOverlayStyle = computed(() => ({left: `${detailOverlayPosition.value.x}px`, top: `${detailOverlayPosition.value.y}px`}))
const detailResourceDescription = computed(() => detailItem.value?.tp === 'R' ? getResourceDescription(detailItem.value.cb) : null)
const detailWeaponCategoryLabel = computed(() => detailItem.value?.tp === 'W' ? getWeaponCategoryLabel(detailItem.value.wCat) : null)
const detailWeaponMagicStats = computed(() => detailItem.value?.tp === 'W' ? getWeaponMagicStats(detailItem.value) : [])
const detailWeaponBonuses = computed(() => detailItem.value?.tp === 'W' ? getItemBonusRows(detailItem.value, 'W') : [])
const detailArmorCategoryLabel = computed(() => detailItem.value?.tp === 'A' ? getArmorCategoryLabel(detailItem.value.aCat) : null)
const detailEquipmentCategoryLabel = computed(() => detailWeaponCategoryLabel.value || detailArmorCategoryLabel.value)
const detailWeaponDurability = computed(() => {
    const durability = Number(detailItem.value?.atts?.dur)
    const maxDurability = Number(detailItem.value?.atts?.durM)
    return Number.isFinite(durability) && Number.isFinite(maxDurability) ? `${durability} / ${maxDurability}` : null
})
const detailWeaponDurabilityStatus = computed<ItemDurabilityStatus | null>(() => {
    const durability = Number(detailItem.value?.atts?.dur)
    const maxDurability = Number(detailItem.value?.atts?.durM)
    if (!Number.isFinite(durability) || !Number.isFinite(maxDurability)) {
        return null
    }
    if (durability < 5) return 'critical'
    if (durability < 15) return 'danger'
    if (durability < 25) return 'warning'
    return 'worn'
})
const formattedGold = computed(() => GoldManager.formatGoldAmount(GoldManager.gold.value))

const getFeatureLabel = (type: string) => t(featureLabels[type] ?? type)
const getCategoryLabel = (category: string) => t(categoryLabels[category] ?? category)
const getItemName = (item: NpcVendorCatalogItem) => {
    const section = itemTypeLocalizationSections[item.tp]
    const key = section ? `items.${section}.${item.name}` : item.name
    const localized = t(key)
    const name = localized === key ? item.name : localized
    return item.bundleSize && item.bundleSize > 1 ? `${item.bundleSize}× ${name}` : name
}
const getItemImage = (item: NpcVendorCatalogItem) => item.img ? `/images/items/${item.img}.png` : '/images/icons/buttons/btn_backpack.png'
const getServiceImage = (service: NpcHealerService) => `/${service.img}.png`
const formatDamageTypes = (item: NpcVendorCatalogItem) => (item.dmgTypes ?? []).map((type) => t(damageTypeLabels[type] ?? type)).join(' / ')
const formatSpeed = (speed: number | string | undefined) => {
    const milliseconds = Number(speed)
    return Number.isFinite(milliseconds) ? `${(milliseconds / 1000).toFixed(2)}s` : '-'
}
const isNonZero = (value: number | string | undefined) => Number(value) !== 0
const formatModifier = (value: number | string | undefined) => {
    const number = Number(value)
    return `${number > 0 ? '+' : ''}${number}`
}
const getTotalPrice = (item: NpcVendorCatalogItem) => item.price * (vendorPricePreview.value?.itemType === item.tp && vendorPricePreview.value.codebookId === item.cb ? vendorPricePreview.value.quantity : 1)
const previewVendorPrice = (item: NpcVendorCatalogItem, quantity: number) => {
    vendorPricePreview.value = {itemType: item.tp, codebookId: item.cb, quantity}
}
const previewVendorPriceFromButton = (item: NpcVendorCatalogItem, event: MouseEvent) => {
    const label = (event.target as HTMLElement).closest('button')?.textContent?.trim() ?? ''
    previewVendorPrice(item, label.endsWith('25') ? 25 : label.endsWith('5') ? 5 : 1)
}
const clearVendorPricePreview = (item: NpcVendorCatalogItem) => {
    if (vendorPricePreview.value?.itemType === item.tp && vendorPricePreview.value.codebookId === item.cb) {
        vendorPricePreview.value = null
    }
}
const getItemAttribute = (item: Item, attribute: string) => {
    const attributes = item.atts as unknown as Record<string, number | string> & {get?: (key: string) => number | string | undefined}
    return Number(typeof attributes.get === 'function' ? attributes.get(attribute) : attributes[attribute])
}
const getItemDurability = (item: Item) => getItemAttribute(item, 'dur')
const getItemMaxDurability = (item: Item) => getItemAttribute(item, 'durM')
const getRepairDurabilityPercent = (item: Item) => {
    const durability = getItemDurability(item)
    const maxDurability = getItemMaxDurability(item)
    if (!Number.isFinite(durability) || !Number.isFinite(maxDurability) || maxDurability <= 0) {
        return 0
    }
    return Math.max(0, Math.min(100, (durability / maxDurability) * 100))
}
const getRepairItemImage = (item: Item) => item.imgUrl ? `/${item.imgUrl}` : '/images/icons/buttons/btn_backpack.png'
const getOwnedResourceCount = (item: NpcVendorCatalogItem) => {
    resourceInventoryVersion.value
    return InventoryManager.getTotalResourceItemCountByType(item.cb)
}

const getPreferredVendorCategory = () => {
    const storedCategory = localStorage.getItem(NPC_VENDOR_CATEGORY_TAB_STORAGE_KEY) ?? ''
    const preferredCategory = legacyVendorCategoryTabs.get(storedCategory) ?? storedCategory
    return vendorCategories.value.some(category => category.key === preferredCategory)
        ? preferredCategory
        : vendorCategories.value[0]?.key ?? ''
}

const selectFeature = (index: number, remember: boolean = true) => {
    const feature = features.value[index]
    if (!feature) {
        return
    }

    selectedFeatureIndex.value = index
    selectedCategory.value = getPreferredVendorCategory()
    if (feature.type === 'banker' && npcData.value) {
        BankManager.clear()
        bankLoading.value = true
        NpcInteractionManager.openBank(npcData.value.id)
    }
    if (feature.type === 'trainer') {
        selectedTrainerTab.value = 'newSkills'
    }
    if (remember) {
        localStorage.setItem(NPC_FEATURE_TAB_STORAGE_KEY, feature.type)
    }
    hideItemOverlays()
}

const selectCategory = (category: string) => {
    selectedCategory.value = category
    localStorage.setItem(NPC_VENDOR_CATEGORY_TAB_STORAGE_KEY, category)
    hideItemOverlays()
}

const hideRepairItemInfoOverlay = () => {
    repairItemInfoOverlay.value.visible = false
    repairItemInfoOverlay.value.sourceItemId = null
}

const hideItemOverlays = () => {
    detailItem.value = null
    hideRepairItemInfoOverlay()
}

const clampRepairItemInfoOverlayPosition = () => {
    const overlayRect = repairItemInfoOverlayRef.value?.getBoundingClientRect?.()
    if (!overlayRect) {
        return
    }

    repairItemInfoOverlay.value.x = Math.max(8, Math.min(repairItemInfoOverlay.value.x, window.innerWidth - overlayRect.width - 8))
    repairItemInfoOverlay.value.y = Math.max(8, Math.min(repairItemInfoOverlay.value.y, window.innerHeight - overlayRect.height - 8))
}

const showRepairItemDetails = (item: Item, event: MouseEvent | KeyboardEvent) => {
    if (repairItemInfoOverlay.value.visible && repairItemInfoOverlay.value.sourceItemId === item.id) {
        hideRepairItemInfoOverlay()
        return
    }

    detailItem.value = null
    Object.assign(repairItemInfoOverlay.value, getItemTooltipData(item))
    repairItemInfoOverlay.value.visible = true
    repairItemInfoOverlay.value.sourceItemId = item.id
    repairItemInfoOverlay.value.x = event instanceof MouseEvent ? event.clientX + 8 : Math.max(12, window.innerWidth / 2 - 135)
    repairItemInfoOverlay.value.y = event instanceof MouseEvent ? event.clientY : Math.max(12, window.innerHeight / 2 - 80)

    nextTick(() => {
        clampRepairItemInfoOverlayPosition()
    })
}

const addPurchaseEffect = (text: string, event: MouseEvent, error: boolean = false) => {
    const effectId = nextPurchaseEffectId++
    purchaseEffects.value.push({
        id: effectId,
        text,
        x: event.clientX,
        y: event.clientY,
        error,
    })
    window.setTimeout(() => {
        purchaseEffects.value = purchaseEffects.value.filter((effect) => effect.id !== effectId)
    }, 750)
}

const buyItem = (item: NpcVendorCatalogItem, quantity: number, event: MouseEvent) => {
    detailItem.value = null
    const npc = npcData.value ? NpcManager.npcs.get(npcData.value.id) : null
    if (!npc || npc.getDistanceFromMyPlayer() > NPC_PURCHASE_DISTANCE) {
        addPurchaseEffect(t('messages.npcUseOutOfRange'), event, true)
        return
    }

    const totalPrice = item.price * quantity
    if (GoldManager.myGold < totalPrice) {
        addPurchaseEffect(t('vendor.notEnoughGold'), event, true)
        return
    }

    addPurchaseEffect(`-${GoldManager.formatGoldAmount(totalPrice)}`, event)
    if (npcData.value) {
        NpcInteractionManager.purchase(npcData.value.id, item, quantity)
    }
}

const buyHealerService = (service: NpcHealerService, event: MouseEvent) => {
    const npc = npcData.value ? NpcManager.npcs.get(npcData.value.id) : null
    if (!npc || npc.getDistanceFromMyPlayer() > NPC_PURCHASE_DISTANCE) {
        addPurchaseEffect(t('messages.npcUseOutOfRange'), event, true)
        return
    }
    if (service.price < 1) {
        return
    }
    if (GoldManager.myGold < service.price) {
        addPurchaseEffect(t('vendor.notEnoughGold'), event, true)
        return
    }

    addPurchaseEffect(`-${GoldManager.formatGoldAmount(service.price)}`, event)
    if (npcData.value) {
        NpcInteractionManager.purchaseHealerService(npcData.value.id)
        service.price = 0
    }
}

const repairSelectedItem = (repairItem: RepairItem, event: MouseEvent) => {
    hideRepairItemInfoOverlay()
    const npc = npcData.value ? NpcManager.npcs.get(npcData.value.id) : null
    if (!npc || npc.getDistanceFromMyPlayer() > NPC_PURCHASE_DISTANCE) {
        addPurchaseEffect(t('messages.npcUseOutOfRange'), event, true)
        return
    }
    if (GoldManager.myGold < repairItem.price) {
        addPurchaseEffect(t('vendor.notEnoughGold'), event, true)
        return
    }

    addPurchaseEffect(`-${GoldManager.formatGoldAmount(repairItem.price)}`, event)
    if (npcData.value) {
        NpcInteractionManager.repair(npcData.value.id, repairItem.item.id)
    }
}

const learnSkill = (skill: SkillKey, event: MouseEvent) => {
    const npc = npcData.value ? NpcManager.npcs.get(npcData.value.id) : null
    if (!npc || npc.getDistanceFromMyPlayer() > NPC_PURCHASE_DISTANCE) {
        addPurchaseEffect(t('messages.npcUseOutOfRange'), event, true)
        return
    }

    const price = selectedFeature.value?.skillLearningPrice ?? 0
    if (GoldManager.myGold < price) {
        addPurchaseEffect(t('vendor.notEnoughGold'), event, true)
        return
    }

    addPurchaseEffect(`-${GoldManager.formatGoldAmount(price)}`, event)
    NpcInteractionManager.learnSkill(npcData.value!.id, skill)
}


const openCrafting = (category: string, event: MouseEvent) => {
    const npc = npcData.value ? NpcManager.npcs.get(npcData.value.id) : null
    if (!npc || npc.getDistanceFromMyPlayer() > NPC_PURCHASE_DISTANCE) {
        addPurchaseEffect(t('messages.npcUseOutOfRange'), event, true)
        return
    }
    if (!npcData.value) {
        return
    }
    AudioManager.playGuiButtonClick()
    closeDialog()
    NpcInteractionManager.openCrafting(npcData.value.id, category)
}

function openEnchantingService(service: 'purification' | 'enchanting') {
    AudioManager.playGuiButtonClick()
    enchantingService.value = service
}

const showItemDetails = (item: NpcVendorCatalogItem, event: MouseEvent | KeyboardEvent) => {
    if (detailItem.value?.tp === item.tp && detailItem.value.cb === item.cb) {
        detailItem.value = null
        return
    }
    detailItem.value = item
    const height = 160 + detailWeaponBonuses.value.length * 20 + (detailWeaponMagicStats.value.length ? 24 : 0)
    detailOverlayPosition.value = event instanceof MouseEvent
        ? {x: Math.max(8, Math.min(event.clientX + 8, window.innerWidth - 280)), y: Math.max(8, Math.min(event.clientY + 8, window.innerHeight - height))}
        : {x: Math.max(12, window.innerWidth / 2 - 135), y: Math.max(12, (window.innerHeight - height) / 2)}
}

const openDialog = (data: NpcUseData & {initialFeature?: string}) => {
    if (purificationDialog.value?.pendingAttempt) return
    enchantingService.value = null
    npcData.value = data
    questPage.value = data.features.find(feature => feature.type === 'quests')?.conversation ?? null
    questReplyPending.value = false
    const storedFeature = data.initialFeature ?? (questPage.value ? 'quests' : localStorage.getItem(NPC_FEATURE_TAB_STORAGE_KEY))
    const storedFeatureIndex = features.value.findIndex(feature => feature.type === storedFeature)
    selectFeature(storedFeatureIndex >= 0 ? storedFeatureIndex : 0, false)
    openedAt.value = Date.now()
    dialogVisible.value = true
}

function closeEnchantingService() {
    enchantingService.value = null
    openedAt.value = Date.now()
}

const closeDialog = () => {
    enchantingService.value = null
    questPage.value = null
    questReplyPending.value = false
    hideItemOverlays()
    bankLoading.value = false
    BankManager.clear()
    dialogVisible.value = false
    emit('close')
}

function replyToConversation(reply: string) {
    if (selectedFeature.value?.type === 'chat') {
        closeDialog()
        return
    }
    if (!npcData.value || questReplyPending.value) return
    questReplyPending.value = true
    NpcInteractionManager.replyToQuest(npcData.value.id, reply)
}

function onQuestConversation(event: Event) {
    const {npcId, page} = (event as CustomEvent<NpcQuestConversationData>).detail
    if (!dialogVisible.value || !questReplyPending.value || npcData.value?.id !== npcId) return
    questReplyPending.value = false
    if (page) questPage.value = page
    else closeDialog()
}

const onBackdropClick = () => {
    if ((Date.now() - openedAt.value) < IGNORE_BACKDROP_CLICK_AFTER_OPEN_MS) {
        return
    }

    closeDialog()
}

const refreshResourceInventoryCounts = () => {
    resourceInventoryVersion.value++
}

const onBankUpdated = () => {
    bankLoading.value = false
}

onMounted(() => {
    window.addEventListener('ui:npc-quest-conversation', onQuestConversation)
    window.addEventListener('ui:inventory-updated', refreshResourceInventoryCounts)
    window.addEventListener('ui:bank-updated', onBankUpdated)
})

onUnmounted(() => {
    window.removeEventListener('ui:npc-quest-conversation', onQuestConversation)
    window.removeEventListener('ui:inventory-updated', refreshResourceInventoryCounts)
    window.removeEventListener('ui:bank-updated', onBankUpdated)
})

defineExpose({openDialog})
</script>

<style scoped>
.npc-use-header { display: flex; width: 100%; align-items: center; gap: var(--space-sm); min-width: 0; }
.npc-use-feature-tabs { display: flex; flex: 1; min-width: 0; overflow-x: auto; padding-bottom: var(--space-sm); margin-bottom: calc(-1 * var(--space-sm)); }
.npc-use-gold { display: inline-flex; flex: 0 0 auto; align-self: stretch; align-items: center; gap: var(--space-xs); margin-left: auto; padding: 0 var(--space-compact); background: var(--shadow-soft); font-size: 14px; text-shadow: 0 0 3px var(--black); white-space: nowrap; }
.npc-use-gold .ui-gold-text-gradient { text-shadow: none; }
.npc-use-gold img { width: 18px; height: 18px; object-fit: contain; }
.npc-use-content-shell { display: flex; flex-direction: column; width: 100%; height: min(550px, max(144px, calc(85dvh - 2 * var(--window-inset) - 155px))); box-sizing: border-box; padding: var(--space-md); gap: var(--space-md); overflow: hidden; }
.npc-use-content-shell:has(.conversation-layout) { height: auto; padding: 0; }
.npc-use-category-tabs { display: flex; flex-wrap: wrap; gap: var(--space-compact); flex: 0 0 auto; }
.npc-use-tab { min-width: 82px; }
.npc-crafting-categories {
    display: flex;
    flex-wrap: wrap;
    align-self: center;
    align-content: flex-start;
    justify-content: center;
    gap: var(--space-xl) var(--space-lg);
    box-sizing: border-box;
    width: 100%;
    max-width: 624px;
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-lg) var(--space-sm);
}
.npc-crafting-category {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-sm);
    width: min(136px, calc((100% - 16px) / 2));
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    font-weight: 600;
    line-height: 1.25;
    text-align: center;
    overflow-wrap: anywhere;
    cursor: var(--ui-cursor-pointer);
}
.npc-crafting-icon {
    --item-icon-frame-width: 5px;
    display: grid;
    place-items: center;
    width: min(128px, 100%);
    aspect-ratio: 1;
}
.npc-crafting-icon img {
    display: block;
    width: 88%;
    height: 88%;
    object-fit: contain;
    filter: drop-shadow(0 4px 5px rgba(var(--ui-menu-backdrop), .8));
}
.npc-crafting-category:is(:hover, :focus-visible) .npc-crafting-icon {
    border-image-source: var(--gui-selected);
}
.npc-crafting-category:active .npc-crafting-icon { border-image-source: var(--gui-pressed); }
.npc-crafting-category:focus-visible { outline: 2px solid var(--gold); outline-offset: 3px; }
.npc-use-tab.selected,
.npc-use-tab:not(:disabled):hover {
    background-image: var(--gui-selected-surface);
}
.npc-vendor-purchase-button:not(:disabled):hover {
    background-image: var(--gui-selected-surface);
}
.npc-use-tab, .npc-vendor-buy-button, .npc-vendor-quick-buy-button { padding: var(--space-xs) var(--space-md); font-size: 0.9rem; line-height: 1; }
.npc-use-content-shell :deep(.bank-panel) { flex: 1 1 auto; min-height: 0; }
.npc-vendor-item-list { display: flex; flex: 1 1 auto; min-height: 0; flex-direction: column; overflow-y: auto; border-top: 1px solid rgba(var(--ui-darker), 0.8); border-bottom: 1px solid rgba(var(--ui-darker), 0.8); }
.npc-vendor-item-row { display: grid; grid-template-columns: 46px minmax(0, 1fr) max-content auto; align-items: center; gap: var(--space-md); min-height: 46px; padding: var(--space-xs) var(--space-sm); border-bottom: 1px solid rgba(var(--ui-darker), 0.65); color: var(--paper); cursor: var(--ui-cursor-pointer); }
.npc-vendor-catalog-list { border-top: 0; border-bottom: 0; }
.npc-vendor-catalog-list .npc-vendor-item-row:last-child { border-bottom: 0; }
.npc-repairer-item-row { grid-template-columns: 46px minmax(0, 1fr) 128px 80px auto; }
.npc-repairer-durability { display: flex; flex-direction: column; align-items: stretch; justify-self: end; width: 128px; row-gap: var(--space-2xs); color: rgb(var(--ui-dark)); font-size: 13px; white-space: nowrap; }
.npc-repairer-durability-value { text-align: center; }
.npc-repairer-durability-track { align-self: center; width: 75%; height: 6px; overflow: hidden; border: 1px solid rgba(var(--ui-darkest), 0.5); background: rgb(var(--ui-darkest)); }
.npc-repairer-durability-fill { display: block; height: 100%; --ui-progress-gradient-left: var(--ui-dark); --ui-progress-gradient-right: var(--ui-darkest); }
.npc-repairer-durability-fill.item-durability--worn { --ui-progress-gradient-left: var(--ui-progress-experience-dark); --ui-progress-gradient-right: var(--ui-success); }
.npc-repairer-durability-fill.item-durability--warning { --ui-progress-gradient-left: var(--ui-durability-warning-bg); --ui-progress-gradient-right: var(--ui-durability-warning); }
.npc-repairer-durability-fill.item-durability--danger { --ui-progress-gradient-left: var(--ui-durability-danger-bg); --ui-progress-gradient-right: var(--ui-durability-danger); }
.npc-repairer-durability-fill.item-durability--critical { --ui-progress-gradient-left: var(--ui-durability-critical-bg); --ui-progress-gradient-right: var(--ui-danger); }
.npc-repairer-item-row .npc-vendor-item-name small { display: block; white-space: normal; }
.npc-repairer-item-row .npc-vendor-item-price { justify-self: end; }
.npc-repairer-durability.item-durability--worn { color: rgb(var(--ui-attribute-agility)); }
.npc-repairer-durability.item-durability--warning { color: rgb(var(--ui-durability-warning)); }
.npc-repairer-durability.item-durability--danger { color: rgb(var(--ui-durability-danger)); }
.npc-repairer-durability.item-durability--critical { color: rgb(var(--ui-danger)); }
.npc-vendor-item-frame { position: relative; display: grid; place-items: center; width: 40px; height: 40px; --item-slot-pip-size: 7px; }
.npc-vendor-item-frame .npc-vendor-item-icon { width: 88%; height: 88%; }
.npc-vendor-item-frame:has(.npc-vendor-item-icon--tooltip-active) { border-image-source: var(--gui-slot-selected); }
.npc-repairer-item-icon::before { content: ''; position: absolute; inset: 2px; border-radius: 2px; pointer-events: none; }
.npc-repairer-item-icon.item-durability--warning::before { background: rgba(var(--ui-durability-warning-bg), 0.86); }
.npc-repairer-item-icon.item-durability--danger::before { background: rgba(var(--ui-durability-danger-bg), 0.86); }
.npc-repairer-item-icon.item-durability--critical::before { background: rgba(var(--ui-durability-critical-bg), 0.86); }
.npc-repairer-item-icon .npc-vendor-item-icon { position: relative; }
.npc-repairer-item-list { border-top: 0; }
.npc-repairer-section-title { margin: 0 0 var(--space-xs); padding: 0 var(--space-2xs); color: var(--paper); font-size: clamp(14px, 2vh, 17px); font-weight: 700; line-height: 1.15; text-align: center; text-transform: none; }
.npc-repairer-section-title:not(:first-child) { margin-top: var(--space-lg); }
.npc-vendor-item-row:hover { background: var(--wash-light); }
.npc-healer-service-row { width: 100%; border: 0; border-bottom: 1px solid rgba(var(--ui-darker), 0.65); background: transparent; color: inherit; font: inherit; text-align: inherit; }
.npc-healer-service-list { border-bottom: 0; }
.npc-healer-service-list .npc-healer-service-row:last-child { border-bottom: 0; }
.npc-healer-service-row:disabled { cursor: default; opacity: 0.55; }
.npc-healer-service-row:disabled:hover { background: transparent; }
.npc-vendor-item-icon { width: 40px; height: 40px; object-fit: contain; }
.npc-vendor-item-icon--tooltip-active { animation: inventory-tooltip-item-image-pulse 1.2s ease-in-out infinite; }
.npc-vendor-item-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; text-align: left; font-size: 14px; font-weight: 700; }
.npc-vendor-item-owned { margin-left: var(--space-xs); color: rgb(var(--ui-dark)); font-weight: 400; white-space: nowrap; }
.npc-vendor-item-price { display: inline-flex; align-items: center; gap: var(--space-xs); white-space: nowrap; font-size: 15px; }
.npc-vendor-item-price img { width: 19px; height: 19px; object-fit: contain; }
.npc-vendor-catalog-list .npc-vendor-item-row:hover .npc-vendor-item-price,
.npc-healer-service-list .npc-vendor-item-row:hover .npc-vendor-item-price { transform-origin: center; animation: npc-vendor-price-pulse 1.2s ease-in-out infinite; }
.npc-vendor-buy-actions { display: flex; justify-content: flex-end; gap: var(--space-xs); }
.npc-vendor-buy-button, .npc-vendor-quick-buy-button { min-width: 0; white-space: nowrap; }
.npc-vendor-quick-buy-button { min-width: 42px; }

@keyframes npc-vendor-price-pulse {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(1.25); }
}

.npc-use-empty-state { display: flex; flex: 1 1 auto; align-items: center; justify-content: center; color: rgb(var(--ui-dark)); font-size: 14px; }
.npc-vendor-item-overlay { position: fixed; z-index: 2100; width: 270px; box-sizing: border-box; padding: var(--space-md); border: 1px solid rgb(var(--ui-dark)); background: rgba(15, 11, 8, 0.96); color: var(--paper); text-align: left; box-shadow: 0 10px 22px var(--shadow-heavy); }
.npc-vendor-overlay-name { font-size: 12px; font-weight: 700; }
.npc-vendor-overlay-category-row { display: flex; justify-content: flex-end; margin-top: var(--space-compact); }
.npc-vendor-overlay-durability { color: rgb(var(--ui-dark)); font-size: 12px; }
.npc-vendor-overlay-durability strong { color: inherit; }
.npc-vendor-overlay-durability.item-durability--worn { color: rgb(var(--ui-attribute-agility)); }
.npc-vendor-overlay-durability.item-durability--warning { color: rgb(var(--ui-durability-warning)); }
.npc-vendor-overlay-durability.item-durability--danger { color: rgb(var(--ui-durability-danger)); }
.npc-vendor-overlay-durability.item-durability--critical { color: rgb(var(--ui-danger)); }
.npc-vendor-overlay-stats { display: grid; grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr); gap: var(--space-xs) var(--space-md); margin-top: var(--space-sm); font-size: 12px; color: rgb(var(--ui-dark)); }
.npc-vendor-overlay-magic { grid-template-columns: auto auto; }
.npc-vendor-overlay-stats > .weapon-attack { grid-column: 1; }
.npc-vendor-overlay-stats > span { display: flex; justify-content: space-between; gap: var(--space-sm); }
.npc-vendor-overlay-magic > span { gap: var(--space-xs); }
.npc-vendor-overlay-stats strong { color: var(--paper); }
.npc-vendor-weapon-bonus { grid-column: 1 / -1; }
.npc-vendor-overlay-stats > span:not(.npc-vendor-weapon-bonus) + .npc-vendor-weapon-bonus { border-top: var(--edge); padding-top: var(--space-compact); }
.npc-vendor-overlay-stats .npc-vendor-weapon-bonus strong { color: inherit; white-space: nowrap; }
.npc-vendor-overlay-muted { margin-top: var(--space-sm); color: rgb(var(--ui-dark)); font-size: 12px; }
.npc-purchase-effect { position: fixed; z-index: 2101; pointer-events: none; color: #ff6262; font-size: 21px; font-weight: 700; line-height: 1; text-shadow: 0 2px 3px var(--black); animation: npc-purchase-float 750ms ease-out forwards; }
.npc-purchase-effect-error { color: #ff8a63; font-size: 14px; }
@keyframes npc-purchase-float { from { transform: translate(-50%, -50%); opacity: 1; } to { transform: translate(-50%, calc(-50% - 42px)); opacity: 0; } }

@media (min-height: 700px) {
    .npc-vendor-item-row { grid-template-columns: 54px minmax(0, 1fr) max-content auto; min-height: 58px; padding-block: var(--space-xs); }
    .npc-repairer-item-row { grid-template-columns: 54px minmax(0, 1fr) 128px 80px auto; }
    .npc-vendor-item-icon { width: 48px; height: 48px; }
    .npc-vendor-item-frame { width: 48px; height: 48px; }
}
</style>
