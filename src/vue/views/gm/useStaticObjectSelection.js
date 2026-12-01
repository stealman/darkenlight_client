import { watch } from 'vue'
import { GMManager } from '@/gm/GM'

export function useStaticObjectSelection(objects, selectedObject, selectedObjectType) {
    const editingStatic = GMManager.editingStatic
    const selectObjectType = (type) => {
        GMManager.clearStaticSelection()
        selectedObjectType.value = type

        const firstObject = objects.find(s => s.type === type)
        if (firstObject) {
            selectedObject.value = firstObject.id
        }
    }

    const selectObject = (id) => {
        if (editingStatic.value) return
        selectedObject.value = parseInt(id)
    }

    const selectNone = () => {
        GMManager.clearStaticSelection()
        selectedObject.value = 0
        selectedObjectType.value = ""
    }

    watch(selectedObject, (id) => {
        selectedObjectType.value = objects.find((obj) => obj.id === id)?.type ?? ""
    })

    return {selectObjectType, selectObject, selectNone}
}
