import { ARMOR_WEATHERING_PRESETS } from '@/babylon/item/armorWeathering'
import type { CharacterModel } from '@/babylon/character/characterModel'
import type { PreviewSlot } from './adminUtils'
import { slotSelections, slotOptions, slotLabels } from './previewEquipmentOptions'

export function createShell(root: HTMLElement) {
    root.innerHTML = `
        <main class="admin-utils admin-utils--assets">
            <section class="admin-utils__viewport">
                <canvas id="adminUtilsCanvas" aria-label="3D náhled postavy"></canvas>
                <div class="admin-utils__hint">Tažením otáčej · kolečkem přibližuj</div>
                <div id="adminUtilsStatus" class="admin-utils__status">Načítám modely…</div>
            </section>
            <aside class="admin-utils__panel">
                <div>
                    <p class="admin-utils__eyebrow">Darkenlight</p>
                    <h1>Admin Utils</h1>
                    <nav class="admin-utils__nav" aria-label="Admin Utils">
                        <a href="adminUtils" aria-current="page">Výbava</a>
                        <a href="adminUtils/gui">GUI</a>
                        <a href="adminUtils/spells">Kouzla</a>
                        <a href="adminUtils/cinematics">Scény</a>
                    </nav>
                </div>
                <label class="admin-utils__field">
                    <span>Model postavy</span>
                    <select id="adminUtilsBodyVariant" disabled>
                        <option value="male">Muž</option>
                        <option value="female">Žena</option>
                    </select>
                </label>
                <div class="admin-utils__equipment-group">
                    <label class="admin-utils__field">
                        <span>Celá zbroj</span>
                        <select id="adminUtilsArmorSet" disabled>
                            <option value="" disabled>Vlastní sestava</option>
                            <option value="plate">Plátová</option>
                            <option value="chain">Kroužková</option>
                            <option value="leather">Kožená</option>
                            <option value="none">Bez zbroje</option>
                        </select>
                    </label>
                    <label class="admin-utils__field">
                        <span>Materiál sady</span>
                        <select id="adminUtilsArmorMaterial" disabled></select>
                    </label>
                </div>
                <details id="adminUtilsEquipmentSection" class="admin-utils__section" open>
                    <summary><h2>Výbava postavy</h2></summary>
                    <div id="adminUtilsEquipment" class="admin-utils__controls"></div>
                </details>
                <section>
                    <h2>Animace</h2>
                    <label class="admin-utils__field">
                        <span>Přehrávaná animace</span>
                        <select id="adminUtilsAnimation" disabled>
                            <option value="idle">Idle</option>
                            <option value="walk">Chůze</option>
                            <option value="run">Běh</option>
                            <option value="combatIdle">Combat idle</option>
                            <option value="combatIdleTwoHanded">Combat idle – two handed</option>
                            <option value="slash">Útok – slash</option>
                            <option value="jab">Útok – jab</option>
                            <option value="leftSlash">Útok – left slash</option>
                            <option value="rightSlash">Útok – right slash</option>
                            <option value="highJab">Útok – high jab</option>
                            <option value="slash2">Útok – slash 2</option>
                            <option value="bowAim">Luk – bow aim</option>
                            <option value="greatAxeAttack">Útok – great axe attack</option>
                            <option value="oreMining">Těžba / kácení</option>
                            <option value="twoHandedSwordAttack">Útok – two handed sword attack</option>
                            <option value="twoHandedSwordAttack2">Útok – two handed sword attack 2</option>
                            <option value="death">Smrt</option>
                            <option value="getUp">Vstávání ze země</option>
                            <option value="groundSitDown">Sednutí na zem</option>
                            <option value="groundStandUp">Vstávání ze sedu</option>
                        </select>
                    </label>
                    <label class="admin-utils__checkbox"><input id="adminUtilsAnimationLoop" type="checkbox" checked disabled> Opakovat</label>
                </section>
                <details class="admin-utils__section">
                    <summary><h2>Povrch zbroje</h2></summary>
                    <label class="admin-utils__field">
                        <span>Efekt</span>
                        <select id="adminUtilsArmorWeathering" disabled>
                            ${ARMOR_WEATHERING_PRESETS.map(({ id, label }) => `<option value="${id}">${label}</option>`).join('')}
                        </select>
                    </label>
                    <label class="admin-utils__field">
                        <span>Intenzita · <output id="adminUtilsArmorWeatheringValue" for="adminUtilsArmorWeatheringStrength"></output></span>
                        <input id="adminUtilsArmorWeatheringStrength" type="range" min="0" max="100" step="1" disabled>
                    </label>
                </details>
                <div id="adminUtilsHair"></div>
                <a class="admin-utils__back" href="./">← Zpět do hry</a>
            </aside>
        </main>
    `
}

export function createEquipmentControls(container: HTMLElement) {
    (Object.keys(slotOptions) as PreviewSlot[]).forEach((slot) => {
        const group = document.createElement('div')
        group.className = 'admin-utils__equipment-group'

        const label = document.createElement('label')
        label.className = 'admin-utils__field'

        const title = document.createElement('span')
        title.textContent = slotLabels[slot]
        label.append(title)

        const select = document.createElement('select')
        select.dataset.slot = slot
        select.disabled = true
        slotOptions[slot].forEach((option) => {
            const element = document.createElement('option')
            element.value = option.value?.toString() ?? ''
            element.textContent = option.label
            element.selected = option.value === slotSelections[slot]
            select.append(element)
        })
        label.append(select)

        const materialLabel = document.createElement('label')
        materialLabel.className = 'admin-utils__field'

        const materialTitle = document.createElement('span')
        materialTitle.textContent = 'Materiál'
        materialLabel.append(materialTitle)

        const materialSelect = document.createElement('select')
        materialSelect.setAttribute('aria-label', `Materiál · ${slotLabels[slot]}`)
        materialSelect.dataset.materialSlot = slot
        materialSelect.disabled = true
        materialLabel.append(materialSelect)

        group.append(label, materialLabel)
        container.append(group)
    })
}

export async function installAppearanceControls(root: HTMLElement, model: CharacterModel) {
    const [{ characterHairPresets }, { default: palette }] = await Promise.all([
        import('@/babylon/character/characterHeadHair'), import('@/babylon/character/hairPalette.json'),
    ])
    const gender = model.parent.gender
    const storageKey = `darkenlight.adminUtils.hairStyle.${gender}`
    const panel = document.createElement('details')
    panel.className = 'admin-utils__section'
    panel.dataset.appearanceGender = gender
    panel.open = true
    const title = document.createElement('summary')
    title.innerHTML = '<h2>Vlasy</h2>'
    const label = document.createElement('label')
    label.className = 'admin-utils__field'
    label.textContent = 'Typ účesu'
    const select = document.createElement('select')
    select.append(...characterHairPresets.map(({ id, label, maleLabel }) => new Option(gender === 'F' ? label : maleLabel, id)))
    try {
        const saved = localStorage.getItem(storageKey)
        if (characterHairPresets.some(({ id }) => id === saved)) select.value = saved!
    } catch { /* Use the default style if storage is unavailable. */ }
    label.append(select)
    const colorLabel = document.createElement('label')
    colorLabel.className = 'admin-utils__field'
    colorLabel.textContent = 'Barva vlasů'
    const colorPicker = document.createElement('select')
    palette.forEach(({name, color}, index) => {
        const option = new Option(name, String(index + 1))
        option.style.backgroundColor = color
        colorPicker.append(option)
    })
    const colorKey = `darkenlight.adminUtils.hairColor.${gender}`
    try {
        const color = localStorage.getItem(colorKey)
        if (color && Array.from(colorPicker.options).some(option => option.value === color)) colorPicker.value = color
    } catch { /* Use the default colour if storage is unavailable. */ }
    colorLabel.append(colorPicker)
    const removeHeadgear = document.createElement('button')
    removeHeadgear.type = 'button'
    removeHeadgear.textContent = 'Sundat pokrývku hlavy'
    const headgearSelect = root.querySelector<HTMLSelectElement>('[data-slot="head"]')!
    removeHeadgear.addEventListener('click', () => {
        if (headgearSelect.disabled) return
        headgearSelect.value = ''
        headgearSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    panel.append(title, label, colorLabel, removeHeadgear)
    root.querySelector('#adminUtilsHair')!.append(panel)
    const refresh = () => {
        model.parent.hairTypeId = select.selectedIndex + 1
        model.parent.hairColorId = Number(colorPicker.value)
        const covered = model.refreshHairAppearance()
        removeHeadgear.hidden = !covered
    }
    colorPicker.addEventListener('change', () => {
        refresh()
        try { localStorage.setItem(colorKey, colorPicker.value) } catch { /* Storage may be unavailable. */ }
    })
    select.addEventListener('change', () => {
        refresh()
        try { localStorage.setItem(storageKey, select.value) } catch { /* The preview also works without storage. */ }
    })
    panel.after(await clothingPanel(model))
    refresh()
    return refresh
}

async function clothingPanel(model: CharacterModel) {
    const { defaultClothing } = await import('@/babylon/character/characterMaterial')
    const gender = model.parent.gender
    const cloth = document.createElement('details')
    cloth.className = 'admin-utils__section'
    cloth.dataset.appearanceGender = gender
    cloth.open = true
    cloth.innerHTML = '<summary><h2>Základní oblečení</h2></summary>'
    const clothing = {...defaultClothing}
    for (const part of ['shirt', 'trousers'] as const) {
        const key = `darkenlight.adminUtils.${part}.${gender}`
        const field = document.createElement('label')
        field.className = 'admin-utils__field'
        field.textContent = part === 'shirt' ? 'Košile' : 'Kalhoty'
        const picker = document.createElement('input')
        picker.type = 'color'
        picker.dataset.clothing = part
        picker.value = defaultClothing[part]
        try { picker.value = localStorage.getItem(key) || picker.value } catch { /* Optional preview preference. */ }
        clothing[part] = picker.value
        picker.oninput = () => {
            clothing[part] = picker.value
            model.outfit?.setClothing(clothing)
            try { localStorage.setItem(key, picker.value) } catch { /* Optional preview preference. */ }
        }
        field.append(picker)
        cloth.append(field)
    }
    const reset = document.createElement('button')
    reset.type = 'button'
    reset.textContent = 'Výchozí barvy'
    reset.onclick = () => {
        for (const picker of cloth.querySelectorAll('input')) {
            picker.value = defaultClothing[picker.dataset.clothing as keyof typeof clothing]
            picker.dispatchEvent(new Event('input'))
        }
    }
    cloth.append(reset)
    model.outfit?.setClothing(clothing)
    return cloth
}
