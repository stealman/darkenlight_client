import { Vector3 } from '@babylonjs/core'
import type { CharacterModel } from '@/babylon/character/characterModel'
import type { EquipModelModifier } from '@/babylon/item/equipManager'
import { ARMOR_WEATHERING_DEFAULT_STRENGTH, ARMOR_WEATHERING_PRESETS } from '@/babylon/item/armorWeathering'
import { type PreviewSlot, type MaterialFamily, type ModifierComponent, type ModifierAxis, type PauldronSide, type AtlasMaterialParameter } from './adminUtils'
import { MODIFIER_COMPONENTS, MODIFIER_AXES, slotSelections, populateMaterialSelect, slotOptions, slotLabels, atlasMaterialSettingsByFamily } from './previewEquipmentOptions'
import { normalizeAtlasParameter } from './generatedEquipmentAtlases'

export function createShell(root: HTMLElement) {
    root.innerHTML = `
        <main class="admin-utils">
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
                    </nav>
                    <p class="admin-utils__intro">Offline laboratoř modelů. Nepřipojuje se k hernímu serveru.</p>
                </div>
                <label class="admin-utils__field">
                    <span>Model postavy</span>
                    <select id="adminUtilsBodyVariant" disabled>
                        <option value="male">Male</option>
                        <option value="female">Female</option>
                    </select>
                </label>
                <section aria-label="Povrch brnění">
                    <label class="admin-utils__field">
                        <span>Povrch brnění</span>
                        <select id="adminUtilsArmorWeathering" disabled>
                            ${ARMOR_WEATHERING_PRESETS.map(({ id, label }) => `<option value="${id}">${label}</option>`).join('')}
                        </select>
                    </label>
                    <label class="admin-utils__field">
                        <span>Intenzita efektu · <output id="adminUtilsArmorWeatheringValue" for="adminUtilsArmorWeatheringStrength">${ARMOR_WEATHERING_DEFAULT_STRENGTH * 100} %</output></span>
                        <input id="adminUtilsArmorWeatheringStrength" type="range" min="0" max="100" step="1" value="${ARMOR_WEATHERING_DEFAULT_STRENGTH * 100}" disabled>
                    </label>
                </section>
                <details id="adminUtilsMaterialAtlasSection" class="admin-utils__section" open>
                    <summary><h2>Materiál Brnění</h2></summary>
                    <div id="adminUtilsMaterialAtlas" class="admin-utils__atlas-materials"></div>
                </details>
                <details id="adminUtilsLeatherMaterialAtlasSection" class="admin-utils__section" open>
                    <summary><h2>Materiály kožené zbroje</h2></summary>
                    <div id="adminUtilsLeatherMaterialAtlas" class="admin-utils__atlas-materials"></div>
                </details>
                <details id="adminUtilsWeaponMaterialAtlasSection" class="admin-utils__section" open>
                    <summary><h2>Materiál Zbraní</h2></summary>
                    <div id="adminUtilsWeaponMaterialAtlas" class="admin-utils__atlas-materials"></div>
                </details>
                <details id="adminUtilsBowMaterialAtlasSection" class="admin-utils__section" open>
                    <summary><h2>Materiály luků a hůlek</h2></summary>
                    <div id="adminUtilsBowMaterialAtlas" class="admin-utils__atlas-materials"></div>
                </details>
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
                    <label class="admin-utils__checkbox"><input id="adminUtilsAnimationLoop" type="checkbox" checked disabled> Loop</label>
                </section>
                <a class="admin-utils__back" href="./">← Zpět do hry</a>
            </aside>
        </main>
    `
}

export function createMaterialAtlasControls(
    container: HTMLElement,
    options: Array<{ label: string, value: number, atlasTile: number }>,
    families: MaterialFamily[],
) {
    options.forEach((material) => {
        const materialGroup = document.createElement('div')
        materialGroup.className = 'admin-utils__atlas-material-group'

        families.forEach((family) => {
            const group = document.createElement('fieldset')
            group.className = 'admin-utils__atlas-material'
            group.dataset.atlasFamily = family

            const legend = document.createElement('legend')
            legend.textContent = family === 'plate' || family === 'chain'
                ? `${material.label} – ${family === 'plate' ? 'Plate' : 'Chain'}`
                : material.label
            group.append(legend)

            const createParameterInput = (parameter: AtlasMaterialParameter) => {
                const input = document.createElement('input')
                input.type = 'number'
                input.min = '-100'
                input.max = '100'
                input.step = '1'
                input.value = String(atlasMaterialSettingsByFamily[family][String(material.value)][parameter])
                input.dataset.atlasMaterial = String(material.value)
                input.dataset.atlasParameter = parameter
                return input
            }

            const parameters: Array<{ key: AtlasMaterialParameter, label: string }> = [
                { key: 'brightness', label: 'Brightness' },
                { key: 'contrast', label: 'Contrast' },
            ]
            parameters.forEach((parameter) => {
                const label = document.createElement('label')
                label.className = 'admin-utils__atlas-parameter'

                const title = document.createElement('span')
                title.textContent = parameter.label
                label.append(title, createParameterInput(parameter.key))
                group.append(label)
            })

            const hueGroup = document.createElement('div')
            hueGroup.className = 'admin-utils__atlas-hue'
            const hueTitle = document.createElement('span')
            hueTitle.textContent = 'Hue (RGB)'
            hueGroup.append(hueTitle)

            const hueFields = document.createElement('div')
            hueFields.className = 'admin-utils__atlas-hue-fields'
            const hueParameters: Array<{ key: AtlasMaterialParameter, label: string }> = [
                { key: 'hueR', label: 'R' },
                { key: 'hueG', label: 'G' },
                { key: 'hueB', label: 'B' },
            ]
            hueParameters.forEach((parameter) => {
                const label = document.createElement('label')
                const title = document.createElement('span')
                title.textContent = parameter.label
                label.append(title, createParameterInput(parameter.key))
                hueFields.append(label)
            })
            hueGroup.append(hueFields)
            group.append(hueGroup)

            const confirmButton = document.createElement('button')
            confirmButton.type = 'button'
            confirmButton.className = 'admin-utils__atlas-confirm'
            confirmButton.dataset.confirmAtlasMaterial = String(material.value)
            confirmButton.textContent = 'potvrdit'
            confirmButton.disabled = true
            group.append(confirmButton)
            materialGroup.append(group)
        })
        container.append(materialGroup)
    })
}

export function readMaterialAtlasControls(root: HTMLElement) {
    const family = root.dataset.atlasFamily as MaterialFamily
    const materialSettings = atlasMaterialSettingsByFamily[family]
    root.querySelectorAll<HTMLInputElement>('[data-atlas-material][data-atlas-parameter]').forEach((input) => {
        const materialId = input.dataset.atlasMaterial!
        const parameter = input.dataset.atlasParameter as AtlasMaterialParameter
        const value = normalizeAtlasParameter(input.value)
        input.value = String(value)
        materialSettings[materialId][parameter] = value
    })
}

function appendModifierControls(container: HTMLElement) {
    const header = document.createElement('div')
    header.className = 'admin-utils__modifier-row admin-utils__modifier-row--header'
    header.append(document.createElement('span'))
    MODIFIER_AXES.forEach((axis) => {
        const axisLabel = document.createElement('span')
        axisLabel.textContent = axis.toUpperCase()
        header.append(axisLabel)
    })
    container.append(header)

    MODIFIER_COMPONENTS.forEach((component) => {
        const row = document.createElement('label')
        row.className = 'admin-utils__modifier-row'

        const componentLabel = document.createElement('span')
        componentLabel.textContent = component
        row.append(componentLabel)

        MODIFIER_AXES.forEach((axis) => {
            const input = document.createElement('input')
            input.type = 'number'
            input.step = '0.01'
            input.dataset.modifierComponent = component
            input.dataset.modifierAxis = axis
            input.setAttribute('aria-label', `${component} ${axis}`)
            row.append(input)
        })
        container.append(row)
    })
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
        materialLabel.className = 'admin-utils__field admin-utils__material-field'

        const materialTitle = document.createElement('span')
        materialTitle.textContent = 'Materiál'
        materialLabel.append(materialTitle)

        const materialSelect = document.createElement('select')
        materialSelect.dataset.materialSlot = slot
        materialSelect.disabled = true
        populateMaterialSelect(materialSelect, slot)
        materialLabel.append(materialSelect)

        const toggle = document.createElement('button')
        toggle.type = 'button'
        toggle.className = 'admin-utils__modifier-toggle'
        toggle.dataset.modifierToggle = slot
        toggle.textContent = 'Editovat proporce'
        toggle.disabled = true

        const exportLink = document.createElement('a')
        exportLink.href = '#'
        exportLink.className = 'admin-utils__atlas-export'
        exportLink.dataset.exportAtlas = slot
        exportLink.textContent = 'Exportovat JPG'
        exportLink.setAttribute('aria-disabled', 'true')
        exportLink.tabIndex = -1

        const actions = document.createElement('div')
        actions.className = 'admin-utils__equipment-actions'
        actions.append(toggle, exportLink)

        const editor = document.createElement('div')
        editor.className = 'admin-utils__modifier-editor'
        editor.dataset.modifierEditor = slot
        editor.hidden = true

        if (slot === 'pauldrons' || slot === 'legs') {
            ;(['left', 'right'] as PauldronSide[]).forEach((side) => {
                const sideEditor = document.createElement('div')
                sideEditor.className = 'admin-utils__modifier-side'
                sideEditor.dataset.modifierSide = side
                const sideTitle = document.createElement('strong')
                sideTitle.textContent = slot === 'legs'
                    ? (side === 'left' ? 'Levá nohavice' : 'Pravá nohavice')
                    : (side === 'left' ? 'Levý pauldron' : 'Pravý pauldron')
                sideEditor.append(sideTitle)
                appendModifierControls(sideEditor)
                editor.append(sideEditor)
            })
        } else {
            appendModifierControls(editor)
        }

        group.append(label, materialLabel, actions, editor)
        container.append(group)
    })
}

export function populateModifierEditor(editor: HTMLElement, modifier: EquipModelModifier | null) {
    const values: EquipModelModifier = modifier ?? {
        scale: Vector3.One(),
        position: Vector3.Zero(),
        rotation: Vector3.Zero(),
    }

    editor.querySelectorAll<HTMLInputElement>('[data-modifier-component]').forEach((input) => {
        const component = input.dataset.modifierComponent as ModifierComponent
        const axis = input.dataset.modifierAxis as ModifierAxis
        input.value = String(values[component][axis])
    })
}

export function readModifierEditor(editor: HTMLElement): EquipModelModifier | null {
    const readVector = (component: ModifierComponent): Vector3 | null => {
        const values = MODIFIER_AXES.map((axis) => {
            const input = editor.querySelector<HTMLInputElement>(`[data-modifier-component="${component}"][data-modifier-axis="${axis}"]`)
            return input?.value.trim() ? Number(input.value) : NaN
        })
        if (!values.every(Number.isFinite)) return null
        return new Vector3(values[0], values[1], values[2])
    }

    const scale = readVector('scale')
    const position = readVector('position')
    const rotation = readVector('rotation')
    if (scale == null || position == null || rotation == null) return null
    return { scale, position, rotation }
}

export async function installHeadControls(root: HTMLElement, model: CharacterModel) {
    // Load runtime dependencies only after mountAdminUtils initializes Renderer.
    const { characterHeadMatrix, getCharacterHeadType } = await import('@/babylon/character/characterHead')
    const gender = model.parent.gender
    const head = getCharacterHeadType(model.parent.headTypeId, gender)
    const constantName = gender === 'F' ? 'HUMAN_FEMALE_HEAD_FITTING' : 'HUMAN_HEAD_FITTING'
    const panel = document.createElement('details')
    panel.className = 'admin-utils__equipment-group'
    panel.dataset.headGender = gender
    const title = document.createElement('summary')
    title.textContent = `Hlava · ${head.file} (offsety)`
    const editor = document.createElement('div')
    editor.className = 'admin-utils__modifier-editor'
    appendModifierControls(editor)
    const note = document.createElement('small')
    note.textContent = `Lokální transformace vůči hlavové kosti. Rotace v radiánech. Hodnoty přenes do ${constantName} v characterHead.ts.`
    const output = document.createElement('textarea')
    output.readOnly = true
    output.rows = 6
    output.setAttribute('aria-label', 'Hodnoty hlavy pro kód')
    const reset = document.createElement('button')
    reset.type = 'button'
    reset.textContent = 'Obnovit hodnoty z kódu'
    const storageKey = `adminUtils.${head.file}.fitting`
    const apply = (save = true) => {
        const fitting = readModifierEditor(editor)
        if (!fitting) return
        model.equipSet.get('FACE')?.attachUsingFullBoneTransform(characterHeadMatrix(fitting))
        output.value = `export const ${constantName}: EquipModelModifier = {\n`
            + MODIFIER_COMPONENTS.map(component => `    ${component}: new Vector3(${MODIFIER_AXES.map(axis => fitting[component][axis]).join(', ')}),`).join('\n')
            + '\n}'
        if (save) {
            const stored = Object.fromEntries(MODIFIER_COMPONENTS.map(component => [component, {
                x: fitting[component].x, y: fitting[component].y, z: fitting[component].z,
            }]))
            try { localStorage.setItem(storageKey, JSON.stringify(stored)) } catch { /* Storage may be unavailable. */ }
        }
    }
    populateModifierEditor(editor, head.fitting)
    try {
        const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
        if (saved && MODIFIER_COMPONENTS.every(component => MODIFIER_AXES.every(axis => typeof saved[component]?.[axis] === 'number' && Number.isFinite(saved[component][axis])))) {
            populateModifierEditor(editor, saved)
        }
    } catch { /* Use code defaults if storage is unavailable or invalid. */ }
    apply(false)
    editor.addEventListener('input', () => apply())
    reset.addEventListener('click', () => {
        populateModifierEditor(editor, head.fitting)
        apply()
    })
    output.addEventListener('click', () => output.select())
    panel.append(title, editor, note, output, reset)
    root.querySelector('#adminUtilsEquipment')!.prepend(panel)
}

export async function installHairControls(root: HTMLElement, model: CharacterModel, config: {
    getHair(): EquipModelModifier
    recordHair(fitting: EquipModelModifier): void
    getHairColorId(): number
    recordHairColorId(id: number): void
}, updateHairFitting: (fitting: EquipModelModifier) => void, changed: () => void) {
    const [{ characterHairPresets }, { default: palette }] = await Promise.all([
        import('@/babylon/character/characterHeadHair'), import('@/babylon/character/hairPalette.json'),
    ])
    const fitting = config.getHair()
    const gender = model.parent.gender
    const storageKey = `darkenlight.adminUtils.hairStyle.${gender}`
    const panel = document.createElement('details')
    panel.className = 'admin-utils__equipment-group'
    panel.dataset.hairGender = gender
    panel.open = true
    const title = document.createElement('summary')
    title.textContent = 'Účes · typ a offsety'
    const label = document.createElement('label')
    label.className = 'admin-utils__field'
    label.textContent = 'Typ účesu'
    const select = document.createElement('select')
    select.append(...characterHairPresets.map(({ id, label }) => new Option(label, id)))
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
    colorPicker.value = String(config.getHairColorId())
    colorLabel.append(colorPicker)
    const editor = document.createElement('div')
    editor.className = 'admin-utils__modifier-editor'
    appendModifierControls(editor)
    populateModifierEditor(editor, fitting)
    const note = document.createElement('small')
    note.textContent = 'Offsety základního modelu platí pro všechny účesy.'
    const removeHeadgear = document.createElement('button')
    removeHeadgear.type = 'button'
    removeHeadgear.textContent = 'Sundat pokrývku hlavy'
    const headgearSelect = root.querySelector<HTMLSelectElement>('[data-slot="head"]')!
    removeHeadgear.addEventListener('click', () => {
        if (headgearSelect.disabled) return
        headgearSelect.value = ''
        headgearSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    panel.append(title, label, colorLabel, removeHeadgear, editor, note)
    root.querySelector('#adminUtilsEquipment')!.prepend(panel)
    const refresh = () => {
        model.parent.hairTypeId = select.selectedIndex + 1
        model.parent.hairColorId = Number(colorPicker.value)
        const covered = model.refreshHairAppearance()
        removeHeadgear.hidden = !covered
        editor.hidden = note.hidden = covered
    }
    editor.addEventListener('input', () => {
        const fitting = readModifierEditor(editor)
        if (!fitting) return
        updateHairFitting(fitting)
        config.recordHair(fitting)
        changed()
    })
    colorPicker.addEventListener('change', () => {
        config.recordHairColorId(Number(colorPicker.value))
        refresh()
        changed()
    })
    select.addEventListener('change', () => {
        refresh()
        try { localStorage.setItem(storageKey, select.value) } catch { /* The preview also works without storage. */ }
    })
    refresh()
    return refresh
}
