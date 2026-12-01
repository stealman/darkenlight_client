import { watch } from 'vue'
import { GMManager } from '@/gm/GM'
import { MyPlayer } from '@/data/myPlayer'
import { appendAreaPathSegment, createAreaOverlay as createHeightAreaOverlay, createRandomizedAreaHeights, createWaterOverlay as createHeightWaterOverlay, drawAreaOverlay as drawHeightAreaOverlay, drawBrushPreview as drawHeightBrushPreview, drawImpassableBoundaries as drawHeightImpassableBoundaries, deserializeAreaPixels, getBrushBounds as getHeightBrushBounds, getBrushPixelCoordinates as getHeightBrushPixelCoordinates, getBrushTargetHeight as getHeightBrushTargetHeight, getAreaSelection, getAreaClosingTolerance, getHeightMapPixelValue, limitAreaSlope, randomizeAreaEdges, serializeAreaPixels, updateWaterOverlayPixel as updateHeightWaterOverlayPixel } from './heightMapEditor'
import { getTerrainColor, getTerrainMapPixelValue } from './terrainMapEditor'
import { getSurfaceMapPixelValue } from './surfaceMapEditor'
import { getGatheringMapPixelValue } from './gatheringMapEditor'

function loadMapPng(encodedImage, onLoad) {
    const image = new Image()
    image.onload = () => {
        const canvas = document.createElement('canvas')
        canvas.width = image.naturalWidth
        canvas.height = image.naturalHeight
        const context = canvas.getContext('2d', {willReadFrequently: true})
        context.drawImage(image, 0, 0)
        onLoad({image, canvas, context})
    }
    image.src = `data:image/png;base64,${encodedImage}`
}

export function useWorldMapCanvas({
    WORLD_MAP_AREA_HISTORY_LS_PREFIX, worldTab, selectedWorldId, worldSettings, selectedMapType, mapZoom,
    mapViewportRef, mapCanvasRef, mapImage, mapPanX, mapPanY, mapHoverValue, mapHoverCoordinates, targetHeight,
    brushSize, brushShape, heightEditMode, terrainEditMode, selectedTerrainType, snowEditMode, snowAction,
    biomeEditMode, areaEdgeRandomizeStrength, areaEdgeRandomizeDensity, highlightImpassable, selectedAreaPixels,
    originalAreaPixels, areaAction, areaHistoryByMapType, selectedAreaHistoryIndex, randomizeElevationMode,
    randomizeMinY, randomizeMaxY, randomizeLargeFeatureSize, randomizeDetailSize, randomizeDetailStrength,
    randomizeRoughness, randomizeMaxSlope, randomizeSeed, hasRandomizePreview, areaDraw, heightPaint,
    terrainPaint, snowPaint, pendingHeightChangesByWorld, pendingHeightChangeCount,
    pendingTerrainChangesByWorld, pendingTerrainChangeCount, pendingSnowChangesByWorld, pendingSnowChangeCount,
    savingMapData, savingMapWorldId, savingMapType, savedAreas, overlayRandomizeActive, indoorMap,
}) {
    const mapLayers = {
        mapPixelContext: null, mapPixelCanvas: null, snowSourcePixelContext: null, snowTerrainPixelCanvas: null,
        snowTerrainPixelContext: null, snowHeightPixelCanvas: null, snowHeightPixelContext: null,
    }

    let waterOverlayCanvas = null
    let waterOverlayContext = null
    let biomeTreeOverlayCanvas = null
    const biomeTreePixels = new Set()
    let terrainHeightPixelCanvas = null
    let terrainHeightPixelContext = null
    let terrainHeightMapRequestedForWorld = null
    let snowSourcePixelCanvas = null
    let snowTerrainMapRequestedForWorld = null
    let snowHeightMapRequestedForWorld = null
    let areaOverlayCanvas = null
    let randomizePreviewCanvas = null
    let randomizePreviewHeights = null

    const loadMapImage = (preserveArea = false) => {
        if (worldTab.value === 'areas') return
        if (!Number.isInteger(selectedWorldId.value)) {
            return
        }
        mapImage.value = null
        mapLayers.mapPixelContext = null
        mapLayers.mapPixelCanvas = null
        waterOverlayCanvas = null
        waterOverlayContext = null
        biomeTreeOverlayCanvas = null
        biomeTreePixels.clear()
        terrainHeightPixelCanvas = null
        terrainHeightPixelContext = null
        terrainHeightMapRequestedForWorld = null
        snowSourcePixelCanvas = null
        mapLayers.snowSourcePixelContext = null
        mapLayers.snowTerrainPixelCanvas = null
        mapLayers.snowTerrainPixelContext = null
        mapLayers.snowHeightPixelCanvas = null
        mapLayers.snowHeightPixelContext = null
        snowTerrainMapRequestedForWorld = null
        snowHeightMapRequestedForWorld = null
        areaOverlayCanvas = null
        randomizePreviewCanvas = null
        randomizePreviewHeights = null
        hasRandomizePreview.value = false
        heightPaint.active = false
        heightPaint.lastCoords = null
        terrainPaint.active = false
        terrainPaint.lastCoords = null
        snowPaint.active = false
        snowPaint.lastCoords = null
        if (preserveArea) {
            areaDraw.active = false
            areaDraw.path = []
        } else {
            cancelAreaSelection()
        }
        mapHoverValue.value = 'Loading map...'
        GMManager.loadWorldMapImage(selectedWorldId.value, selectedMapType.value)
        drawMap()
    }

    const clampMapPan = () => {
        const viewport = mapViewportRef.value
        if (!viewport || !mapImage.value) {
            return
        }
        const mapWidth = mapImage.value.naturalWidth * mapZoom.value
        const mapHeight = mapImage.value.naturalHeight * mapZoom.value
        const clampAxis = (offset, mapSize, viewportSize) => mapSize <= viewportSize
            ? (viewportSize - mapSize) / 2
            : Math.max(viewportSize - mapSize, Math.min(0, offset))
        mapPanX.value = clampAxis(mapPanX.value, mapWidth, viewport.clientWidth)
        mapPanY.value = clampAxis(mapPanY.value, mapHeight, viewport.clientHeight)
    }

    const changeMapZoom = (delta, event = null) => {
        if (!mapImage.value) {
            return
        }
        const nextZoom = Math.max(1, Math.min(8, mapZoom.value + delta))
        if (nextZoom === mapZoom.value) {
            return
        }
        const viewport = mapViewportRef.value
        const canvas = mapCanvasRef.value
        let anchorX = viewport?.clientWidth / 2 ?? 0
        let anchorY = viewport?.clientHeight / 2 ?? 0
        if (event && canvas) {
            const rect = canvas.getBoundingClientRect()
            anchorX = event.clientX - rect.left
            anchorY = event.clientY - rect.top
        }
        const mapX = (mapPanY.value + mapImage.value.naturalHeight * mapZoom.value - anchorY) / mapZoom.value
        const mapY = (mapPanX.value + mapImage.value.naturalWidth * mapZoom.value - anchorX) / mapZoom.value
        mapZoom.value = nextZoom
        mapPanX.value = anchorX - mapImage.value.naturalWidth * nextZoom + mapY * nextZoom
        mapPanY.value = anchorY - mapImage.value.naturalHeight * nextZoom + mapX * nextZoom
        clampMapPan()
    }

    const drawMap = () => {
        const viewport = mapViewportRef.value
        const canvas = mapCanvasRef.value
        if (!viewport || !canvas) {
            return
        }
        const dpr = window.devicePixelRatio || 1
        const width = viewport.clientWidth
        const height = viewport.clientHeight
        canvas.width = Math.max(1, Math.round(width * dpr))
        canvas.height = Math.max(1, Math.round(height * dpr))
        const ctx = canvas.getContext('2d')
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.clearRect(0, 0, width, height)
        if (!mapImage.value) {
            return
        }
        clampMapPan()
        ctx.imageSmoothingEnabled = false
        const mapWidth = mapImage.value.naturalWidth * mapZoom.value
        const mapHeight = mapImage.value.naturalHeight * mapZoom.value
        ctx.save()
        ctx.translate(mapPanX.value + mapPanY.value + mapWidth, mapPanX.value + mapPanY.value + mapHeight)
        ctx.transform(0, -1, -1, 0, 0, 0)
        ctx.drawImage(
            mapLayers.mapPixelCanvas || mapImage.value,
            mapPanX.value,
            mapPanY.value,
            mapWidth,
            mapHeight,
        )
        if (waterOverlayCanvas) {
            ctx.drawImage(
                waterOverlayCanvas,
                mapPanX.value,
                mapPanY.value,
                mapImage.value.naturalWidth * mapZoom.value,
                mapImage.value.naturalHeight * mapZoom.value,
            )
        }
        if (selectedMapType.value === 'biome' && biomeTreeOverlayCanvas) {
            ctx.drawImage(
                biomeTreeOverlayCanvas,
                mapPanX.value,
                mapPanY.value,
                biomeTreeOverlayCanvas.width * mapZoom.value,
                biomeTreeOverlayCanvas.height * mapZoom.value,
            )
        }
        drawSelectedArea(ctx)
        drawRandomizePreview(ctx)
        drawBrushPreview(ctx)
        drawImpassableBoundaries(ctx, width, height)
        drawPlayerMapMarker(ctx)
        ctx.restore()
    }

    const drawPlayerMapMarker = (ctx) => {
        if (!MyPlayer.myChar || selectedWorldId.value !== MyPlayer.worldId || !mapImage.value) {
            return
        }
        const x = Math.floor(MyPlayer.myChar.pos.x)
        const z = Math.floor(MyPlayer.myChar.pos.z)
        if (x < 0 || z < 0 || x >= mapImage.value.naturalWidth || z >= mapImage.value.naturalHeight) {
            return
        }
        const centerX = mapPanX.value + (x + 0.5) * mapZoom.value
        const centerY = mapPanY.value + (z + 0.5) * mapZoom.value
        const armSize = Math.max(13, mapZoom.value * 5)
        const thickness = Math.max(3, mapZoom.value)
        ctx.fillStyle = 'rgba(36, 229, 210, 0.9)'
        ctx.fillRect(centerX - thickness / 2, centerY - armSize / 2, thickness, armSize)
        ctx.fillRect(centerX - armSize / 2, centerY - thickness / 2, armSize, thickness)
        ctx.strokeStyle = '#063f3b'
        ctx.lineWidth = 1
        ctx.strokeRect(centerX - thickness / 2 + 0.5, centerY - armSize / 2 + 0.5, thickness - 1, armSize - 1)
        ctx.strokeRect(centerX - armSize / 2 + 0.5, centerY - thickness / 2 + 0.5, armSize - 1, thickness - 1)
    }

    const drawRandomizePreview = (ctx) => {
        if (!randomizePreviewCanvas || !overlayRandomizeActive.value || heightEditMode.value !== 'area') {
            return
        }
        ctx.drawImage(
            randomizePreviewCanvas,
            mapPanX.value,
            mapPanY.value,
            randomizePreviewCanvas.width * mapZoom.value,
            randomizePreviewCanvas.height * mapZoom.value,
        )
    }

    const drawSelectedArea = (ctx) => {
        const isHeightArea = selectedMapType.value === 'height' && heightEditMode.value === 'area'
        const isTerrainArea = selectedMapType.value === 'terrain' && terrainEditMode.value === 'area'
        const isSnowArea = selectedMapType.value === 'surface' && snowEditMode.value === 'area'
        const isBiomeArea = selectedMapType.value === 'biome' && biomeEditMode.value === 'area'
        if (!isHeightArea && !isTerrainArea && !isSnowArea && !isBiomeArea) {
            return
        }
        if (areaOverlayCanvas) {
            ctx.drawImage(areaOverlayCanvas, mapPanX.value, mapPanY.value, areaOverlayCanvas.width * mapZoom.value, areaOverlayCanvas.height * mapZoom.value)
            return
        }
        const mapWidth = mapLayers.mapPixelCanvas?.width ?? mapImage.value?.naturalWidth
        if (!mapWidth) {
            return
        }
        drawHeightAreaOverlay(ctx, new Set(areaDraw.path.map((pixel) => pixel.z * mapWidth + pixel.x)), mapWidth, mapPanX.value, mapPanY.value, mapZoom.value)
    }

    const drawImpassableBoundaries = (ctx, viewportWidth, viewportHeight) => {
        if (!highlightImpassable.value || selectedMapType.value !== 'height' || !mapLayers.mapPixelCanvas || !mapLayers.mapPixelContext) {
            return
        }
        drawHeightImpassableBoundaries(ctx, {
            pixelCanvas: mapLayers.mapPixelCanvas,
            pixelContext: mapLayers.mapPixelContext,
            panX: mapPanX.value,
            panY: mapPanY.value,
            zoom: mapZoom.value,
            viewportWidth,
            viewportHeight,
            rotate180: true,
            swapAxes: true,
        })
    }

    const createWaterOverlay = () => {
        waterOverlayCanvas = null
        waterOverlayContext = null
        const seaWaterLevel = worldSettings.value?.seaWaterLevel
        const waterLevel = Number(seaWaterLevel)
        const isHeightMap = selectedMapType.value === 'height'
        const isTerrainMap = selectedMapType.value === 'terrain' || selectedMapType.value === 'biome'
        const isSnowMap = selectedMapType.value === 'surface'
        const heightCanvas = isHeightMap ? mapLayers.mapPixelCanvas : isTerrainMap ? terrainHeightPixelCanvas : mapLayers.snowHeightPixelCanvas
        const heightContext = isHeightMap ? mapLayers.mapPixelContext : isTerrainMap ? terrainHeightPixelContext : mapLayers.snowHeightPixelContext
        if ((!isHeightMap && !isTerrainMap && !isSnowMap) || !heightCanvas || !heightContext || seaWaterLevel === null || seaWaterLevel === undefined || !Number.isFinite(waterLevel)) {
            return
        }
        const overlay = createHeightWaterOverlay(heightCanvas, heightContext, waterLevel)
        waterOverlayCanvas = overlay?.canvas ?? null
        waterOverlayContext = overlay?.context ?? null
    }

    const rebuildSnowMapDisplay = () => {
        if (!snowSourcePixelCanvas || !mapLayers.snowSourcePixelContext || !mapLayers.snowTerrainPixelCanvas || !mapLayers.snowTerrainPixelContext) {
            return
        }
        const canvas = document.createElement('canvas')
        canvas.width = snowSourcePixelCanvas.width
        canvas.height = snowSourcePixelCanvas.height
        const context = canvas.getContext('2d', {willReadFrequently: true})
        context.drawImage(mapLayers.snowTerrainPixelCanvas, 0, 0)
        const snowPixels = mapLayers.snowSourcePixelContext.getImageData(0, 0, canvas.width, canvas.height)
        const terrainPixels = mapLayers.snowTerrainPixelContext.getImageData(0, 0, canvas.width, canvas.height)
        const heightPixels = mapLayers.snowHeightPixelContext?.getImageData(0, 0, canvas.width, canvas.height).data ?? null
        const displayPixels = context.getImageData(0, 0, canvas.width, canvas.height)
        for (let index = 0; index < displayPixels.data.length; index += 4) {
            const isWater = terrainPixels.data[index] === 0 && terrainPixels.data[index + 1] === 0 && terrainPixels.data[index + 2] === 255
            const isSnow = snowPixels.data[index] === 255 && snowPixels.data[index + 1] === 255 && snowPixels.data[index + 2] === 255
            const isStonePath = snowPixels.data[index] === 128 && snowPixels.data[index + 1] === 128 && snowPixels.data[index + 2] === 128
            const isBeigeStonePath = snowPixels.data[index] === 192 && snowPixels.data[index + 1] === 160 && snowPixels.data[index + 2] === 112
            if (!isWater && isSnow) {
                const mapHeight = heightPixels ? Math.max(0, Math.min(31, Math.floor(heightPixels[index] / 8))) : 31
                const snowShade = 128 + Math.round(mapHeight / 31 * 127)
                displayPixels.data[index] = snowShade
                displayPixels.data[index + 1] = snowShade
                displayPixels.data[index + 2] = snowShade
            } else if (!isWater && isStonePath) {
                displayPixels.data[index] = 128
                displayPixels.data[index + 1] = 128
                displayPixels.data[index + 2] = 128
            } else if (!isWater && isBeigeStonePath) {
                displayPixels.data[index] = 192
                displayPixels.data[index + 1] = 160
                displayPixels.data[index + 2] = 112
            }
        }
        context.putImageData(displayPixels, 0, 0)
        mapLayers.mapPixelCanvas = canvas
        mapLayers.mapPixelContext = context
        createWaterOverlay()
    }

    const updateWaterOverlayPixel = (x, z, height) => {
        const seaWaterLevel = worldSettings.value?.seaWaterLevel
        updateHeightWaterOverlayPixel(waterOverlayContext, seaWaterLevel, x, z, height)
    }

    const rebuildBiomeTreeOverlay = () => {
        biomeTreeOverlayCanvas = null
        if (!mapLayers.mapPixelCanvas || selectedMapType.value !== 'biome') {
            return
        }
        const canvas = document.createElement('canvas')
        canvas.width = mapLayers.mapPixelCanvas.width
        canvas.height = mapLayers.mapPixelCanvas.height
        const context = canvas.getContext('2d')
        context.fillStyle = 'rgb(5, 72, 31)'
        for (const key of biomeTreePixels) {
            const [x, z] = key.split(';').map(Number)
            if (x >= 0 && z >= 0 && x < canvas.width && z < canvas.height) {
                context.fillRect(x, z, 1, 1)
            }
        }
        biomeTreeOverlayCanvas = canvas
    }

    const drawBrushPreview = (ctx) => {
        const isHeightBrush = selectedMapType.value === 'height' && heightEditMode.value !== 'area'
        const isTerrainBrush = selectedMapType.value === 'terrain' && terrainEditMode.value === 'brush'
        const isSnowBrush = selectedMapType.value === 'surface' && snowEditMode.value === 'brush'
        const isBiomeBrush = selectedMapType.value === 'biome' && biomeEditMode.value === 'brush'
        if ((!isHeightBrush && !isTerrainBrush && !isSnowBrush && !isBiomeBrush) || !mapHoverCoordinates.value || !mapImage.value) {
            return
        }
        const bounds = getBrushBounds(mapHoverCoordinates.value)
        const brushPixels = getBrushPixelCoordinates(mapHoverCoordinates.value)
        const previewHeight = isHeightBrush ? getBrushTargetHeight(brushPixels) : null
        drawHeightBrushPreview(ctx, {
            bounds,
            brushPixels,
            brushShape: brushShape.value,
            previewHeight,
            previewColor: isTerrainBrush ? `rgb(${getTerrainColor(selectedTerrainType.value).join(', ')})` : isSnowBrush ? (snowAction.value === 'SNOW' ? 'rgb(255, 255, 255)' : snowAction.value === 'STONE_PATH' ? 'rgb(128, 128, 128)' : snowAction.value === 'BEIGE_STONE_PATH' ? 'rgb(192, 160, 112)' : 'rgba(255, 255, 255, 0.25)') : isBiomeBrush ? 'rgba(70, 190, 105, 0.55)' : null,
            panX: mapPanX.value,
            panY: mapPanY.value,
            zoom: mapZoom.value,
        })
    }

    const getBrushTargetHeight = (brushPixels) => {
        const exactHeight = Math.max(1, Math.min(31, Math.round(targetHeight.value)))
        return getHeightBrushTargetHeight(
            brushPixels,
            heightEditMode.value,
            exactHeight,
            (x, z) => Math.floor(mapLayers.mapPixelContext.getImageData(x, z, 1, 1).data[0] / 8),
        )
    }

    const getBrushBounds = (center) => {
        if (!mapImage.value) {
            return null
        }
        const mapSize = worldSettings.value?.size ?? mapImage.value.naturalWidth
        return getHeightBrushBounds(center, brushSize.value, mapSize)
    }

    const getBrushPixelCoordinates = (center) => {
        if (!mapImage.value) {
            return []
        }
        return getHeightBrushPixelCoordinates(center, brushSize.value, brushShape.value, worldSettings.value?.size ?? mapImage.value.naturalWidth)
    }

    const drawAreaSelection = (event) => {
        if (!areaDraw.active || !mapImage.value) {
            return
        }
        const coords = getMapPixelCoordinates(event)
        if (!coords) {
            return
        }
        const previous = areaDraw.path[areaDraw.path.length - 1]
        if (previous.x === coords.x && previous.z === coords.z) {
            return
        }
        const path = appendAreaPathSegment(areaDraw.path, previous, coords)
        const start = path[0]
        const closeTolerance = getAreaClosingTolerance(path)
        const closesArea = (coords.x === start.x && coords.z === start.z)
            || (closeTolerance > 0 && Math.hypot(coords.x - start.x, coords.z - start.z) <= closeTolerance)
        if (closesArea && path.length >= 4) {
            const mapSize = mapLayers.mapPixelCanvas?.width ?? mapImage.value.naturalWidth
            selectArea(getAreaSelection(appendAreaPathSegment(path, coords, start), mapSize))
            areaDraw.active = false
            areaDraw.path = []
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId)
            }
        } else {
            areaDraw.path = path
        }
        drawMap()
    }

    const getMapPixelCoordinates = (event) => {
        const canvas = mapCanvasRef.value
        if (!canvas || !mapImage.value) {
            return null
        }
        const rect = canvas.getBoundingClientRect()
        const x = Math.floor((mapPanY.value + mapImage.value.naturalHeight * mapZoom.value - (event.clientY - rect.top)) / mapZoom.value)
        const z = Math.floor((mapPanX.value + mapImage.value.naturalWidth * mapZoom.value - (event.clientX - rect.left)) / mapZoom.value)
        if (x < 0 || z < 0 || x >= mapImage.value.naturalWidth || z >= mapImage.value.naturalHeight) {
            mapHoverValue.value = 'Outside map'
            mapHoverCoordinates.value = null
            drawMap()
            return null
        }
        return {x, z}
    }

    const getRandomizeSettings = (mapSize) => {
        const clampInteger = (value, min, max, fallback) => Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback
        const elevationMode = randomizeElevationMode.value === 'overlay' ? 'overlay' : 'exact'
        const randomizeMinimum = elevationMode === 'overlay' ? -31 : 1
        const minY = clampInteger(randomizeMinY.value, randomizeMinimum, 31, randomizeMinimum)
        const maxY = Math.max(minY, clampInteger(randomizeMaxY.value, randomizeMinimum, 31, 31))
        return {
            elevationMode,
            minY,
            maxY,
            largeFeatureSize: clampInteger(randomizeLargeFeatureSize.value, 1, mapSize, 48),
            detailSize: clampInteger(randomizeDetailSize.value, 1, mapSize, 12),
            detailStrength: clampInteger(randomizeDetailStrength.value, 0, 31, 2),
            roughness: clampInteger(randomizeRoughness.value, 0, 6, 3),
            maxSlope: clampInteger(randomizeMaxSlope.value, 0, 31, 1),
            seed: clampInteger(randomizeSeed.value, 0, 2147483647, 1),
        }
    }

    const normalizeRandomizeSettings = (settings) => {
        randomizeElevationMode.value = settings.elevationMode
        randomizeMinY.value = settings.minY
        randomizeMaxY.value = settings.maxY
        randomizeLargeFeatureSize.value = settings.largeFeatureSize
        randomizeDetailSize.value = settings.detailSize
        randomizeDetailStrength.value = settings.detailStrength
        randomizeRoughness.value = settings.roughness
        randomizeMaxSlope.value = settings.maxSlope
        randomizeSeed.value = settings.seed
    }

    const createRandomizedAreaResult = (settings) => {
        if (!mapLayers.mapPixelCanvas || !mapLayers.mapPixelContext) {
            return null
        }
        const mapSize = mapLayers.mapPixelCanvas.width
        const mapHeight = mapLayers.mapPixelCanvas.height
        const mapPixels = mapLayers.mapPixelContext.getImageData(0, 0, mapSize, mapHeight)
        const sourceHeights = new Uint8Array(mapSize * mapHeight)
        for (let index = 0; index < sourceHeights.length; index++) {
            sourceHeights[index] = Math.floor(mapPixels.data[index * 4] / 8)
        }
        const randomHeights = createRandomizedAreaHeights(
            selectedAreaPixels.value,
            mapSize,
            settings.elevationMode === 'overlay' ? new Int16Array(sourceHeights.length) : sourceHeights,
            {...settings, maxSlope: settings.elevationMode === 'overlay' ? 31 : settings.maxSlope},
        )
        if (settings.elevationMode !== 'overlay') {
            return {heights: randomHeights, mapSize, mapHeight}
        }
        const overlayHeights = new Int16Array(sourceHeights)
        for (const index of selectedAreaPixels.value) {
            overlayHeights[index] = Math.max(1, Math.min(31, sourceHeights[index] + randomHeights[index]))
        }
        limitAreaSlope(selectedAreaPixels.value, mapSize, overlayHeights, sourceHeights, 1, 31, settings.maxSlope)
        return {heights: overlayHeights, mapSize, mapHeight}
    }

    const clearRandomizePreview = (redraw = true) => {
        randomizePreviewCanvas = null
        randomizePreviewHeights = null
        hasRandomizePreview.value = false
        if (redraw) {
            drawMap()
        }
    }

    const previewRandomizeOverlay = () => {
        if (!overlayRandomizeActive.value || !selectedAreaPixels.value.size || !mapLayers.mapPixelCanvas || !mapLayers.mapPixelContext) {
            return
        }
        const settings = getRandomizeSettings(mapLayers.mapPixelCanvas.width)
        const result = createRandomizedAreaResult(settings)
        if (!result) {
            return
        }
        const canvas = document.createElement('canvas')
        canvas.width = result.mapSize
        canvas.height = result.mapHeight
        const context = canvas.getContext('2d')
        const pixels = context.createImageData(result.mapSize, result.mapHeight)
        for (const index of selectedAreaPixels.value) {
            const gray = result.heights[index] * 8
            pixels.data[index * 4] = gray
            pixels.data[index * 4 + 1] = gray
            pixels.data[index * 4 + 2] = gray
            pixels.data[index * 4 + 3] = 255
        }
        context.putImageData(pixels, 0, 0)
        randomizePreviewCanvas = canvas
        randomizePreviewHeights = result.heights
        hasRandomizePreview.value = true
        drawMap()
    }

    const applyAreaAction = () => {
        if (!['exact', 'up', 'down', 'randomize'].includes(areaAction.value) || !selectedAreaPixels.value.size || !mapLayers.mapPixelContext || !mapLayers.mapPixelCanvas || !Number.isInteger(selectedWorldId.value)) {
            return
        }
        if (overlayRandomizeActive.value && (!hasRandomizePreview.value || !randomizePreviewHeights)) {
            return
        }
        const exactHeight = Math.max(1, Math.min(31, Math.round(targetHeight.value)))
        targetHeight.value = exactHeight
        const mapSize = mapLayers.mapPixelCanvas.width
        const mapHeight = mapLayers.mapPixelCanvas.height
        let randomizedHeights = null
        if (areaAction.value === 'randomize') {
            const settings = getRandomizeSettings(mapSize)
            randomizedHeights = settings.elevationMode === 'overlay'
                ? randomizePreviewHeights
                : createRandomizedAreaResult(settings)?.heights
            normalizeRandomizeSettings(settings)
            if (!randomizedHeights) {
                return
            }
        }
        let changes = pendingHeightChangesByWorld.get(selectedWorldId.value)
        if (!changes) {
            changes = new Map()
            pendingHeightChangesByWorld.set(selectedWorldId.value, changes)
        }
        const mapPixels = mapLayers.mapPixelContext.getImageData(0, 0, mapSize, mapHeight)
        for (const index of selectedAreaPixels.value) {
            const x = index % mapSize
            const z = Math.floor(index / mapSize)
            if (x < 0 || z < 0 || x >= mapSize || z >= mapHeight) {
                continue
            }
            const currentHeight = Math.floor(mapPixels.data[index * 4] / 8)
            const height = areaAction.value === 'randomize'
                ? randomizedHeights[index]
                : areaAction.value === 'up'
                ? Math.min(31, currentHeight + 1)
                : areaAction.value === 'down'
                    ? Math.max(1, currentHeight - 1)
                    : exactHeight
            const gray = height * 8
            mapPixels.data[index * 4] = gray
            mapPixels.data[index * 4 + 1] = gray
            mapPixels.data[index * 4 + 2] = gray
            changes.set(`${x};${z}`, {x, z, height})
        }
        mapLayers.mapPixelContext.putImageData(mapPixels, 0, 0)
        clearRandomizePreview(false)
        createWaterOverlay()
        pendingHeightChangeCount.value = changes.size
        saveSelectedAreaHistory()
        drawMap()
    }

    const rerollRandomizeSeed = () => {
        randomizeSeed.value = Math.floor(Math.random() * 2147483648)
    }

    const getMapPixelValue = (r, g, b) => {
        if (selectedMapType.value === 'height') {
            return getHeightMapPixelValue(r)
        }
        if (selectedMapType.value === 'terrain') {
            return getTerrainMapPixelValue(r, g, b, indoorMap.value)
        }
        if (selectedMapType.value === 'surface') {
            return getSurfaceMapPixelValue(r, g, b)
        }
        if (selectedMapType.value === 'biome') {
            return getTerrainMapPixelValue(r, g, b, indoorMap.value)
        }
        return getGatheringMapPixelValue(r)
    }

    const cancelAreaSelection = () => {
        clearRandomizePreview(false)
        selectedAreaPixels.value = new Set()
        originalAreaPixels.value = new Set()
        areaDraw.active = false
        areaDraw.path = []
        areaAction.value = ''
        selectedAreaHistoryIndex.value = ''
        areaOverlayCanvas = null
        drawMap()
    }

    const selectArea = (areaPixels, append = false) => {
        clearRandomizePreview(false)
        selectedAreaPixels.value = append ? new Set([...selectedAreaPixels.value, ...areaPixels]) : new Set(areaPixels)
        originalAreaPixels.value = new Set(selectedAreaPixels.value)
        areaAction.value = ''
        selectedAreaHistoryIndex.value = ''
        areaOverlayCanvas = mapLayers.mapPixelCanvas ? createHeightAreaOverlay(selectedAreaPixels.value, mapLayers.mapPixelCanvas.width, mapLayers.mapPixelCanvas.height) : null
    }

    const randomizeSelectedAreaEdges = () => {
        if (!selectedAreaPixels.value.size || !mapLayers.mapPixelCanvas || selectedMapType.value === 'height' && areaAction.value) {
            return
        }
        const strength = Math.max(0, Math.min(32, Math.round(areaEdgeRandomizeStrength.value)))
        const density = Math.max(1, Math.min(10, Math.round(areaEdgeRandomizeDensity.value)))
        areaEdgeRandomizeStrength.value = strength
        areaEdgeRandomizeDensity.value = density
        selectedAreaPixels.value = randomizeAreaEdges(originalAreaPixels.value, mapLayers.mapPixelCanvas.width, mapLayers.mapPixelCanvas.height, strength, density)
        areaOverlayCanvas = createHeightAreaOverlay(selectedAreaPixels.value, mapLayers.mapPixelCanvas.width, mapLayers.mapPixelCanvas.height)
        drawMap()
    }

    const saveSelectedAreaHistory = () => {
        if (!Number.isInteger(selectedWorldId.value) || !mapLayers.mapPixelCanvas || !selectedAreaPixels.value.size) {
            return
        }
        const width = mapLayers.mapPixelCanvas.width
        const rows = serializeAreaPixels(selectedAreaPixels.value, width)
        const mapType = selectedMapType.value
        const historyByWorld = areaHistoryByMapType.value[mapType] ?? {}
        const currentAreas = historyByWorld[selectedWorldId.value] ?? []
        const serializedRows = JSON.stringify(rows)
        const areas = [{savedAt: Date.now(), width, rows, pixelCount: selectedAreaPixels.value.size}, ...currentAreas.filter((area) => JSON.stringify(area.rows) !== serializedRows)].slice(0, 10)
        const nextHistoryByWorld = {...historyByWorld, [selectedWorldId.value]: areas}
        areaHistoryByMapType.value = {...areaHistoryByMapType.value, [mapType]: nextHistoryByWorld}
        try {
            localStorage.setItem(`${WORLD_MAP_AREA_HISTORY_LS_PREFIX}${mapType}`, JSON.stringify(nextHistoryByWorld))
        } catch {
            // A very large or fragmented area can exceed the browser localStorage quota.
        }
    }

    const loadSavedArea = (historyIndex) => {
        const index = Number(historyIndex)
        const area = Number.isInteger(index) ? savedAreas.value[index] : null
        if (!area || !mapLayers.mapPixelCanvas || area.width !== mapLayers.mapPixelCanvas.width) {
            return
        }
        const areaPixels = deserializeAreaPixels(area.rows, area.width)
        if (areaPixels.size === 0) {
            return
        }
        selectArea(areaPixels)
        selectedAreaHistoryIndex.value = String(index)
        drawMap()
    }

    const watchMapImages = () => {
        watch(() => GMManager.worldMapImage.value, (data) => {
            if (!data) {
                return
            }
            if (savingMapData.value && data.worldId === savingMapWorldId.value && data.mapType === savingMapType.value) {
                if (data.mapType === 'height') {
                    pendingHeightChangesByWorld.delete(data.worldId)
                } else if (data.mapType === 'terrain') {
                    pendingTerrainChangesByWorld.delete(data.worldId)
                } else if (data.mapType === 'surface') {
                    pendingSnowChangesByWorld.delete(data.worldId)
                }
                savingMapData.value = false
                savingMapWorldId.value = null
                savingMapType.value = null
                if (data.worldId === selectedWorldId.value) {
                    if (data.mapType === 'height') {
                        pendingHeightChangeCount.value = 0
                    } else if (data.mapType === 'terrain') {
                        pendingTerrainChangeCount.value = 0
                    } else if (data.mapType === 'surface') {
                        pendingSnowChangeCount.value = 0
                    }
                }
            }
            if (data.worldId === selectedWorldId.value && ['terrain', 'biome'].includes(selectedMapType.value)
                && data.mapType === 'height' && terrainHeightMapRequestedForWorld === data.worldId) {
                loadMapPng(data.image, ({canvas: pixelCanvas, context}) => {
                    terrainHeightPixelContext = context
                    terrainHeightPixelCanvas = pixelCanvas
                    createWaterOverlay()
                    drawMap()
                })
                return
            }
            if (data.worldId === selectedWorldId.value && selectedMapType.value === 'surface'
                && data.mapType === 'terrain' && snowTerrainMapRequestedForWorld === data.worldId) {
                loadMapPng(data.image, ({canvas: pixelCanvas, context}) => {
                    mapLayers.snowTerrainPixelContext = context
                    mapLayers.snowTerrainPixelCanvas = pixelCanvas
                    rebuildSnowMapDisplay()
                    if (snowHeightMapRequestedForWorld !== data.worldId) {
                        snowHeightMapRequestedForWorld = data.worldId
                        GMManager.loadWorldMapImage(data.worldId, 'height')
                    }
                    drawMap()
                })
                return
            }
            if (data.worldId === selectedWorldId.value && selectedMapType.value === 'surface'
                && data.mapType === 'height' && snowHeightMapRequestedForWorld === data.worldId) {
                loadMapPng(data.image, ({canvas: pixelCanvas, context}) => {
                    mapLayers.snowHeightPixelContext = context
                    mapLayers.snowHeightPixelCanvas = pixelCanvas
                    rebuildSnowMapDisplay()
                    createWaterOverlay()
                    drawMap()
                })
                return
            }
            if (data.worldId !== selectedWorldId.value || data.mapType !== selectedMapType.value) {
                return
            }
            loadMapPng(data.image, ({image, canvas: pixelCanvas, context}) => {
                mapLayers.mapPixelContext = context
                mapLayers.mapPixelCanvas = pixelCanvas
                mapHoverCoordinates.value = null
                if (data.mapType === 'biome') {
                    biomeTreePixels.clear()
                    for (const tree of data.trees ?? []) {
                        biomeTreePixels.add(`${tree.x};${tree.z}`)
                    }
                    rebuildBiomeTreeOverlay()
                }
                if (data.mapType === 'height') {
                    const pendingChanges = pendingHeightChangesByWorld.get(data.worldId)
                    pendingChanges?.forEach((change) => {
                        const gray = change.height * 8
                        mapLayers.mapPixelContext.fillStyle = `rgb(${gray}, ${gray}, ${gray})`
                        mapLayers.mapPixelContext.fillRect(change.x, change.z, 1, 1)
                    })
                } else if (data.mapType === 'terrain') {
                    const pendingChanges = pendingTerrainChangesByWorld.get(data.worldId)
                    pendingChanges?.forEach((change) => {
                        const [red, green, blue] = getTerrainColor(change.type)
                        mapLayers.mapPixelContext.fillStyle = `rgb(${red}, ${green}, ${blue})`
                        mapLayers.mapPixelContext.fillRect(change.x, change.z, 1, 1)
                    })
                } else if (data.mapType === 'surface') {
                    snowSourcePixelCanvas = pixelCanvas
                    mapLayers.snowSourcePixelContext = mapLayers.mapPixelContext
                    const pendingChanges = pendingSnowChangesByWorld.get(data.worldId)
                    pendingChanges?.forEach((change) => {
                        mapLayers.mapPixelContext.fillStyle = change.surface === 'SNOW' ? 'rgb(255, 255, 255)'
                            : change.surface === 'STONE_PATH' ? 'rgb(128, 128, 128)'
                                : change.surface === 'BEIGE_STONE_PATH' ? 'rgb(192, 160, 112)' : 'rgb(0, 0, 0)'
                        mapLayers.mapPixelContext.fillRect(change.x, change.z, 1, 1)
                    })
                    rebuildSnowMapDisplay()
                }
                createWaterOverlay()
                areaOverlayCanvas = selectedAreaPixels.value.size
                    ? createHeightAreaOverlay(selectedAreaPixels.value, pixelCanvas.width, pixelCanvas.height)
                    : null
                mapImage.value = image
                mapHoverValue.value = 'Move over the map'
                if (['terrain', 'biome'].includes(data.mapType) && terrainHeightMapRequestedForWorld !== data.worldId) {
                    terrainHeightMapRequestedForWorld = data.worldId
                    GMManager.loadWorldMapImage(data.worldId, 'height')
                }
                if (data.mapType === 'surface' && snowTerrainMapRequestedForWorld !== data.worldId) {
                    snowTerrainMapRequestedForWorld = data.worldId
                    GMManager.loadWorldMapImage(data.worldId, 'terrain')
                }
                drawMap()
            })
        })

        watch(() => GMManager.worldBiomeTreesChanged.value, (change) => {
            if (!change || change.worldId !== selectedWorldId.value) {
                return
            }
            for (const tree of change.removedTrees) {
                biomeTreePixels.delete(`${tree.x};${tree.z}`)
            }
            for (const tree of change.addedTrees) {
                biomeTreePixels.add(`${tree.x};${tree.z}`)
            }
            rebuildBiomeTreeOverlay()
            drawMap()
        })
    }

    return {
        loadMapImage, clampMapPan, changeMapZoom, drawMap, createWaterOverlay, updateWaterOverlayPixel,
        getBrushPixelCoordinates, drawAreaSelection, getMapPixelCoordinates, clearRandomizePreview,
        getMapPixelValue, cancelAreaSelection, selectArea, saveSelectedAreaHistory, mapLayers, watchMapImages,
        applyAreaAction, loadSavedArea, previewRandomizeOverlay, randomizeSelectedAreaEdges, rerollRandomizeSeed,
    }
}
