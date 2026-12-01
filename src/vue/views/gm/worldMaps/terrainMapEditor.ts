import {cavernTerrainIdFromRgb, cavernTerrainRows, cavernTerrains, isCavernDepths, isCavernWall} from '@game/world/cavernTerrain'

export const TERRAIN_TYPES = [
    {id: 1, label: 'Dirt', color: [128, 64, 32]},
    {id: 2, label: 'Grass', color: [0, 255, 0]},
    {id: 3, label: 'Mountain', color: [128, 128, 128]},
    {id: 4, label: 'Muddy Dirt', color: [110, 90, 60]},
    {id: 5, label: 'Winter Grass', color: [128, 192, 0]},
    {id: 50, label: 'Water', color: [0, 0, 255]},
    {id: 0, label: 'Empty', color: [0, 0, 0]},
]

const cavernTileLabels = {floor: 'Floor', wall: 'Wall', depths: 'Depths', water: 'Water'}
const cavernTerrainTypes = cavernTerrains.map(({id, name, kind, rgb}) => ({
    id, name, label: cavernTileLabels[kind], color: rgb,
    previewColor: kind === 'depths' ? [rgb[0] + 28, rgb[1] + 22, rgb[2] + 34] : rgb,
}))
const cavernDepthsPreviewColors = new Map<number, readonly number[]>(
    cavernTerrainTypes.filter(({id}) => isCavernDepths(id)).map(({id, previewColor}) => [id, previewColor]),
)

export const CAVERN_TERRAIN_GROUPS = [...cavernTerrainRows, {name: 'Water'}].map(({name}) => ({
    name,
    tiles: cavernTerrainTypes.filter(terrain => terrain.name === name),
}))

export const getTerrainColor = (type: number, indoor: boolean) => {
    const terrains = indoor ? cavernTerrainTypes : TERRAIN_TYPES
    return terrains.find(terrain => terrain.id === type)?.color ?? terrains[0].color
}

export const getCavernDepthsPreviewColor = (type: number) => cavernDepthsPreviewColors.get(type)

function getTerrainByColor(red: number, green: number, blue: number, indoor: boolean) {
    const terrains = indoor ? cavernTerrainTypes : TERRAIN_TYPES
    return terrains.find(({color}) => color[0] === red && color[1] === green && color[2] === blue) ?? terrains[0]
}

export const getTerrainTypeByColor = (red: number, green: number, blue: number, indoor: boolean) => getTerrainByColor(red, green, blue, indoor).id
export const getTerrainMapPixelValue = (red: number, green: number, blue: number, indoor: boolean) => {
    const terrain = getTerrainByColor(red, green, blue, indoor)
    return 'name' in terrain && terrain.name !== terrain.label ? `${terrain.name} · ${terrain.label}` : terrain.label
}

export function getCavernMapCenter(pixelContext: CanvasRenderingContext2D, width: number, height: number) {
    const pixels = pixelContext.getImageData(0, 0, width, height).data
    let minX = width, minZ = height, maxX = -1, maxZ = -1
    for (let z = 0; z < height; z++) {
        for (let x = 0; x < width; x++) {
            const index = (z * width + x) * 4
            const type = cavernTerrainIdFromRgb(pixels[index], pixels[index + 1], pixels[index + 2])
            if (type === undefined || isCavernWall(type)) continue
            minX = Math.min(minX, x)
            minZ = Math.min(minZ, z)
            maxX = Math.max(maxX, x)
            maxZ = Math.max(maxZ, z)
        }
    }
    return maxX < 0 ? {x: width / 2, z: height / 2} : {x: (minX + maxX + 1) / 2, z: (minZ + maxZ + 1) / 2}
}

export function createCavernDepthsOverlay(pixelContext: CanvasRenderingContext2D, width: number, height: number) {
    const terrain = pixelContext.getImageData(0, 0, width, height).data
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')!
    const image = context.createImageData(width, height)
    const mask = new Uint8Array(width * height)
    for (let index = 0; index < mask.length; index++) {
        const rgba = index * 4
        const type = cavernTerrainIdFromRgb(terrain[rgba], terrain[rgba + 1], terrain[rgba + 2])
        const color = type === undefined ? undefined : getCavernDepthsPreviewColor(type)
        if (!color) continue
        mask[index] = 1
        image.data.set(color, rgba)
        image.data[rgba + 3] = 255
    }
    context.putImageData(image, 0, 0)
    return {canvas, context, mask}
}

export const getConnectedAreaByTerrain = (pixelContext: CanvasRenderingContext2D, width: number, height: number, start: {x: number; z: number}) => {
    const pixels = pixelContext.getImageData(0, 0, width, height).data
    const startIndex = (start.z * width + start.x) * 4
    const targetRed = pixels[startIndex]
    const targetGreen = pixels[startIndex + 1]
    const targetBlue = pixels[startIndex + 2]
    const visited = new Uint8Array(width * height)
    const queue = new Int32Array(width * height)
    const connected = new Set<number>()
    let readIndex = 0
    let writeIndex = 1
    queue[0] = start.z * width + start.x
    visited[queue[0]] = 1
    while (readIndex < writeIndex) {
        const index = queue[readIndex++]
        connected.add(index)
        const x = index % width
        const z = Math.floor(index / width)
        const tryAdd = (neighborIndex: number) => {
            const pixelIndex = neighborIndex * 4
            if (!visited[neighborIndex]
                && pixels[pixelIndex] === targetRed
                && pixels[pixelIndex + 1] === targetGreen
                && pixels[pixelIndex + 2] === targetBlue) {
                visited[neighborIndex] = 1
                queue[writeIndex++] = neighborIndex
            }
        }
        if (x > 0) tryAdd(index - 1)
        if (x < width - 1) tryAdd(index + 1)
        if (z > 0) tryAdd(index - width)
        if (z < height - 1) tryAdd(index + width)
    }
    return connected
}
