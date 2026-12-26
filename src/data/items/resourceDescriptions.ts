import {t} from '@/i18n'
import {gemstones} from '@game/character/items/codebook/jewelsCodebook'

const descriptionKeys: Record<number, string> = {
    1: 'bandages',
    51: 'purity', 52: 'purity', 53: 'purity',
    119: 'coal',
    201: 'wood', 202: 'wood', 203: 'wood', 204: 'wood', 205: 'wood', 206: 'wood',
    231: 'coarseBowstring', 232: 'fineBowstring', 233: 'superiorBowstring',
    234: 'spiderSilkBowstring', 235: 'unicornManeBowstring', 236: 'demonicBowstring',
    311: 'hide', 312: 'hide', 313: 'hide', 314: 'hide', 315: 'hide',
    301: 'meat', 302: 'wool', 303: 'cloth', 351: 'meal', 352: 'meal', 353: 'meal', 354: 'meal',
    361: 'cookingIngredient', 362: 'cookingIngredient', 363: 'cookingIngredient',
    364: 'cookingIngredient', 365: 'cookingIngredient', 366: 'cookingIngredient', 367: 'cookingIngredient', 368: 'cookingIngredient',
    1031: 'emptyPotion', 1032: 'emptyPotion', 1033: 'emptyPotion',
}

export const getResourceDescription = (codebookId: number): string | null => {
    if (gemstones.has(codebookId)) return t('items.jewelry.hint')
    if (codebookId >= 401 && codebookId <= 410) return t('items.resourceDescriptions.ingredient')
    if (codebookId >= 101 && codebookId <= 112) {
        return t('items.resourceDescriptions.ore')
    }
    for (const [firstId, key] of [[1001, 'healingPotion'], [1011, 'manaPotion'], [1021, 'staminaPotion']] as const) {
        if (codebookId >= firstId && codebookId <= firstId + 2) {
            return t(`items.resourceDescriptions.${key}`, {amount: (codebookId - firstId + 1) * 25})
        }
    }
    const key = descriptionKeys[codebookId]
    return key ? t(`items.resourceDescriptions.${key}`) : null
}
