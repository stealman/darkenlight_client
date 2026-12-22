import { cavernBiomes } from '../babylon/world/cavernBiomes'
import { stoneAtlasRow } from '../babylon/world/stoneAtlas'
import { terrainTextureUrls } from '../babylon/world/terrainTextureUrls'
import { cavernMapColors, outdoorMapColors, type MapColor, type MinimapCavernPalette, type MinimapOutdoorPalette } from './minimapTerrain'

type AtlasRegion = readonly [x: number, y: number, width: number, height: number]

async function sampleAtlas(url: string, samples: AtlasRegion[][]): Promise<(MapColor | undefined)[]> {
    try {
        const image = new Image()
        image.src = url
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 16
        const context = canvas.getContext('2d', {willReadFrequently: true})
        if (!context) return []

        return samples.map(regions => {
            const sum = [0, 0, 0]
            let weight = 0
            for (const [x, y, width, height] of regions) {
                context.clearRect(0, 0, 16, 16)
                context.drawImage(image, x * image.naturalWidth, y * image.naturalHeight,
                    width * image.naturalWidth, height * image.naturalHeight, 0, 0, 16, 16)
                const pixels = context.getImageData(0, 0, 16, 16).data
                for (let i = 0; i < pixels.length; i += 4) {
                    const alpha = pixels[i + 3] / 255
                    weight += alpha
                    for (let channel = 0; channel < 3; channel++) {
                        sum[channel] += pixels[i + channel] * alpha
                    }
                }
            }
            return weight ? [sum[0] / weight, sum[1] / weight, sum[2] / weight] : undefined
        })
    } catch {
        return []
    }
}

function mapTone(base: MapColor, sampled?: MapColor): MapColor {
    if (!sampled) return base
    // Keep the material hue visible while reserving contrast for contours and markers.
    const luminance = sampled[0] * 0.21 + sampled[1] * 0.72 + sampled[2] * 0.07
    const tone = (channel: number) => base[channel] * 0.45 + (sampled[channel] * 0.72 + (140 - luminance) * 0.4) * 0.55 + 21
    return [tone(0), tone(1), tone(2)]
}

let outdoorPalette: Promise<MinimapOutdoorPalette> | undefined
let cavernPalette: Promise<MinimapCavernPalette> | undefined

export function loadOutdoorMinimapPalette() {
    return outdoorPalette ??= (async () => {
        const surfaces = ['dirt', 'grass', 'winterGrass', 'rock', 'snow'] as const
        const colors = {...outdoorMapColors}
        const pavingRegions = (beige: boolean): AtlasRegion[] => {
            return [0, 0.5, 0.9].map(seed => [1 / 128, stoneAtlasRow(beige, seed) / 8 + 1 / 128, 63 / 64, 7 / 64])
        }
        await Promise.all([
            ...surfaces.map(async key => {
                const [color] = await sampleAtlas(terrainTextureUrls[key], [[[0.04, 0.04, 0.92, 0.92]]])
                colors[key] = mapTone(colors[key], color)
            }),
            sampleAtlas(terrainTextureUrls.stonePath, [pavingRegions(false), pavingRegions(true)]).then(([gray, beige]) => {
                colors.stonePath = mapTone(colors.stonePath, gray)
                colors.beigePath = mapTone(colors.beigePath, beige)
            }),
        ])
        return colors
    })()
}

export function loadCavernMinimapPalette() {
    return cavernPalette ??= Promise.all(cavernBiomes.map(async ({atlas}, i) => {
        const url = '/images/indoor/' + atlas + '-albedo.png'
        const floor: AtlasRegion = [0.02, 0.025, 0.96, 0.45]
        const wall: AtlasRegion = [0.02, 0.525, 0.96, 0.45]
        const [floorColor, wallColor] = await sampleAtlas(url, [[floor], [wall]])
        return {floor: mapTone(cavernMapColors[i].floor, floorColor), wall: mapTone(cavernMapColors[i].wall, wallColor)}
    }))
}
