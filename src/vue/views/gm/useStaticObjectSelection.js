import { watch } from 'vue'
import { GMManager } from '@/gm/GM'

export function useStaticObjectSelection(objects, selectedObject, selectedObjectType, availableObjects = () => objects) {
    const editingStatic = GMManager.editingStatic
    const selectObjectType = (type) => {
        GMManager.clearStaticSelection()
        selectedObjectType.value = type

        const firstObject = availableObjects().find(s => s.type === type)
        selectedObject.value = firstObject?.id ?? 0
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
        if (id === 0 && selectedObjectType.value && !availableObjects().some(s => s.type === selectedObjectType.value)) return
        selectedObjectType.value = objects.find((obj) => obj.id === id)?.type ?? ""
    })

    return {selectObjectType, selectObject, selectNone}
}
