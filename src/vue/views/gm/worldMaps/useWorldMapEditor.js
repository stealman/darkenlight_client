import { useWorldMapCanvas } from './useWorldMapCanvas'
import { computed, ref, watch } from 'vue'
import { GMManager } from '@/gm/GM'
import { CAVERN_DEFAULT_HEIGHT } from '@game/world/cavernTerrain'
import { CIRCLE_BRUSH_SIZES, appendAreaPathSegment, getConnectedAreaByHeight, getStoredHeightTool, getTargetBrushHeight, serializeAreaPixels, SQUARE_BRUSH_SIZES } from './heightMapEditor'
import { CAVERN_TERRAIN_GROUPS, getConnectedAreaByTerrain, getTerrainColor, getTerrainTypeByColor, TERRAIN_TYPES } from './terrainMapEditor'
import { BIOME_PRESETS, clampBiomeDensity, getStoredBiomeTool, storeBiomeTool } from './biomeMapEditor'

export function useWorldMapEditor({
    selectedWorldId, worldSettings, selectedTeleportCharacterId, teleportPicking, worldTab,
}) {
    const WORLD_MAP_ZOOM_LS_KEY = 'worlds-map-zoom'
    const WORLD_MAP_VIEW_LS_KEY = 'worlds-map-view'
    const WORLD_MAP_RANDOMIZE_LS_KEY = 'worlds-map-randomize'
    const WORLD_MAP_AREA_HISTORY_LS_KEY = 'worlds-map-area-history'
    const WORLD_MAP_AREA_HISTORY_LS_PREFIX = 'worlds-map-area-history-'

    const getStoredMapZoom = () => {
        const zoom = Number(localStorage.getItem(WORLD_MAP_ZOOM_LS_KEY))
        return Number.isInteger(zoom) ? Math.max(1, Math.min(8, zoom)) : 2
    }

    const getStoredMapView = () => {
        try {
            const view = JSON.parse(localStorage.getItem(WORLD_MAP_VIEW_LS_KEY) || 'null')
            if (!view || !Number.isInteger(view.worldId) || !['height', 'terrain', 'surface', 'biome', 'gathering'].includes(view.mapType)
                || !Number.isFinite(view.panX) || !Number.isFinite(view.panY)) {
                return null
            }
            return view
        } catch {
            return null
        }
    }

    const getStoredRandomizeSettings = () => {
        try {
            const settings = JSON.parse(localStorage.getItem(WORLD_MAP_RANDOMIZE_LS_KEY) || 'null')
            const numericKeys = ['minY', 'maxY', 'largeFeatureSize', 'detailSize', 'detailStrength', 'roughness', 'maxSlope', 'seed']
            if (!settings || numericKeys.some((key) => !Number.isFinite(settings[key]))) {
                return null
            }
            return {...settings, elevationMode: settings.elevationMode === 'overlay' ? 'overlay' : 'exact'}
        } catch {
            return null
        }
    }

    const getStoredAreaHistory = (mapType) => {
        try {
            const storedHistory = localStorage.getItem(`${WORLD_MAP_AREA_HISTORY_LS_PREFIX}${mapType}`)
                ?? (mapType === 'height' ? localStorage.getItem(WORLD_MAP_AREA_HISTORY_LS_KEY) : null)
            const history = JSON.parse(storedHistory || '{}')
            return history && typeof history === 'object' && !Array.isArray(history) ? history : {}
        } catch {
            return {}
        }
    }

    const initialMapView = getStoredMapView()

    const initialHeightTool = getStoredHeightTool()

    const initialRandomizeSettings = getStoredRandomizeSettings()

    const initialBiomeTool = getStoredBiomeTool()

    const allMapTypes = [
        {id: 'height', label: 'Height'},
        {id: 'terrain', label: 'Terrain'},
        {id: 'surface', label: 'Surface'},
        {id: 'biome', label: 'Biome'},
        {id: 'gathering', label: 'Gathering'},
    ]

    const indoorMap = computed(() => worldSettings.value?.environment.type === 'indoor')
    const minimumHeight = computed(() => indoorMap.value ? 0 : 1)
    const mapTypes = computed(() => indoorMap.value
        ? allMapTypes.filter(({id}) => id !== 'surface' && id !== 'biome')
        : allMapTypes.filter(({id}) => id !== 'gathering'))
    const requestedMapType = ref(initialMapView?.mapType ?? 'terrain')
    const selectedMapType = computed({
        get: () => mapTypes.value.some(({id}) => id === requestedMapType.value) ? requestedMapType.value : 'terrain',
        set: (type) => { requestedMapType.value = type },
    })
    const mapZoom = ref(getStoredMapZoom())
    const mapViewportRef = ref(null)
    const mapCanvasRef = ref(null)
    const mapImage = ref(null)
    const mapPanX = ref(initialMapView?.panX ?? 0)
    const mapPanY = ref(initialMapView?.panY ?? 0)
    const needsCavernFrame = ref(false)
    const mapHoverValue = ref('Move over the map')
    const mapHoverCoordinates = ref(null)
    const outdoorHeight = ref(initialHeightTool?.height ?? 1)
    const indoorHeight = ref(initialHeightTool?.indoorHeight ?? CAVERN_DEFAULT_HEIGHT)
    const targetHeight = computed({
        get: () => indoorMap.value ? indoorHeight.value : outdoorHeight.value,
        set: (height) => {
            const target = indoorMap.value ? indoorHeight : outdoorHeight
            target.value = height
        },
    })

    const squareBrushSizes = SQUARE_BRUSH_SIZES

    const circleBrushSizes = CIRCLE_BRUSH_SIZES

    const brushSize = ref(initialHeightTool?.brushSize ?? 1)
    const brushShape = ref(initialHeightTool?.brushShape ?? 'square')
    const heightEditMode = ref(initialHeightTool?.mode ?? 'exact')
    const terrainEditMode = ref('brush')
    const terrainTypes = TERRAIN_TYPES.filter(terrain => terrain.id !== 0)
    const outdoorTerrainType = ref(terrainTypes[0].id)
    const cavernTerrainType = ref(CAVERN_TERRAIN_GROUPS[0].tiles[0].id)
    const selectedTerrainType = computed({
        get: () => indoorMap.value ? cavernTerrainType.value : outdoorTerrainType.value,
        set: (type) => {
            const terrainType = indoorMap.value ? cavernTerrainType : outdoorTerrainType
            terrainType.value = type
        },
    })
    const snowEditMode = ref('brush')
    const snowAction = ref('SNOW')
    const snowAreaPickupMode = ref('terrain')

    const biomePresets = BIOME_PRESETS

    const biomeEditMode = ref(initialBiomeTool.mode)
    const selectedBiomePreset = ref(initialBiomeTool.preset)
    const biomeDensity = ref(initialBiomeTool.density)
    const areaEdgeRandomizeStrength = ref(3)
    const areaEdgeRandomizeDensity = ref(3)
    const highlightImpassable = ref(false)
    const selectedAreaPixels = ref(new Set())
    const originalAreaPixels = ref(new Set())
    const areaAction = ref('')
    const areaHistoryByMapType = ref(Object.fromEntries(allMapTypes.map((mapType) => [mapType.id, getStoredAreaHistory(mapType.id)])))
    const selectedAreaHistoryIndex = ref('')
    const randomizeElevationMode = ref(initialRandomizeSettings?.elevationMode ?? 'exact')
    const randomizeMinY = ref(initialRandomizeSettings?.minY ?? 1)
    const randomizeMaxY = ref(initialRandomizeSettings?.maxY ?? 31)
    const randomizeLargeFeatureSize = ref(initialRandomizeSettings?.largeFeatureSize ?? 48)
    const randomizeDetailSize = ref(initialRandomizeSettings?.detailSize ?? 12)
    const randomizeDetailStrength = ref(initialRandomizeSettings?.detailStrength ?? 2)
    const randomizeRoughness = ref(initialRandomizeSettings?.roughness ?? 3)
    const randomizeMaxSlope = ref(initialRandomizeSettings?.maxSlope ?? 1)
    const randomizeSeed = ref(initialRandomizeSettings?.seed ?? Math.floor(Math.random() * 2147483648))
    const hasRandomizePreview = ref(false)

    const areaDraw = {active: false, path: []}

    const heightPaint = {active: false, lastCoords: null}

    const terrainPaint = {active: false, lastCoords: null}

    const snowPaint = {active: false, lastCoords: null}

    const mapDrag = {active: false, x: 0, y: 0}

    let suppressNextMapClick = false

    const pendingHeightChangesByWorld = new Map()

    const pendingHeightChangeCount = ref(0)

    const pendingTerrainChangesByWorld = new Map()

    const pendingTerrainChangeCount = ref(0)

    const pendingSnowChangesByWorld = new Map()

    const pendingSnowChangeCount = ref(0)
    const savingMapData = ref(false)
    const savingMapWorldId = ref(null)
    const savingMapType = ref(null)
    const selectedMapTypeLabel = computed(() => mapTypes.value.find((mapType) => mapType.id === selectedMapType.value)?.label ?? '')
    const savedAreas = computed(() => Number.isInteger(selectedWorldId.value)
        ? areaHistoryByMapType.value[selectedMapType.value]?.[selectedWorldId.value] ?? [] : [])

    const overlayRandomizeActive = computed(() => areaAction.value === 'randomize' && randomizeElevationMode.value === 'overlay')
    const isSavableMapType = computed(() => ['height', 'terrain', 'surface'].includes(selectedMapType.value))
    const pendingMapChangeCount = computed(() => selectedMapType.value === 'height'
        ? pendingHeightChangeCount.value
        : selectedMapType.value === 'terrain' ? pendingTerrainChangeCount.value
        : selectedMapType.value === 'surface' ? pendingSnowChangeCount.value : 0)

    const selectBrush = (shape, size) => {
        brushShape.value = shape
        brushSize.value = size
    }

    const cycleBrush = (event) => {
        if (!['height', 'terrain', 'surface', 'biome'].includes(selectedMapType.value)) {
            return
        }
        const brushes = [
            ...squareBrushSizes.map((size) => ({shape: 'square', size})),
            ...circleBrushSizes.map((size) => ({shape: 'circle', size})),
        ]
        const currentIndex = brushes.findIndex((brush) => brush.shape === brushShape.value && brush.size === brushSize.value)
        const direction = event.deltaY > 0 ? -1 : 1
        const nextIndex = Math.max(0, Math.min(brushes.length - 1, currentIndex + direction))
        selectBrush(brushes[nextIndex].shape, brushes[nextIndex].size)
    }

    const handleMapWheel = (event) => {
        if (selectedMapType.value === 'height') {
            if (heightEditMode.value === 'area' || event.buttons & 2) {
                changeMapZoom(event.deltaY < 0 ? 1 : -1, event)
                return
            }
            cycleBrush(event)
            return
        }
        if (selectedMapType.value === 'terrain') {
            if (terrainEditMode.value === 'area' || event.buttons & 2) {
                changeMapZoom(event.deltaY < 0 ? 1 : -1, event)
                return
            }
            cycleBrush(event)
            return
        }
        if (selectedMapType.value === 'surface') {
            changeMapZoom(event.deltaY < 0 ? 1 : -1, event)
            return
        }
        if (selectedMapType.value === 'biome') {
            if (biomeEditMode.value === 'area' || event.buttons & 2) {
                changeMapZoom(event.deltaY < 0 ? 1 : -1, event)
                return
            }
            cycleBrush(event)
            return
        }
        cycleBrush(event)
    }

    const startMapDrag = (event) => {
        if (event.button !== 1) {
            return
        }
        mapDrag.active = true
        mapDrag.x = event.clientX
        mapDrag.y = event.clientY
        event.currentTarget.setPointerCapture(event.pointerId)
    }

    const handleMapPointerDown = (event) => {
        if (event.button === 0 && teleportPicking.value) {
            const coords = getMapPixelCoordinates(event)
            if (!coords || !Number.isInteger(selectedWorldId.value) || !Number.isInteger(selectedTeleportCharacterId.value)) {
                return
            }
            suppressNextMapClick = true
            teleportPicking.value = false
            GMManager.teleport(selectedWorldId.value, coords.x, coords.z, selectedTeleportCharacterId.value)
            return
        }
        const isAreaMode = (selectedMapType.value === 'height' && heightEditMode.value === 'area')
            || (selectedMapType.value === 'terrain' && terrainEditMode.value === 'area')
            || (selectedMapType.value === 'surface' && snowEditMode.value === 'area')
            || (selectedMapType.value === 'biome' && biomeEditMode.value === 'area')
        if (event.button === 0 && isAreaMode && !selectedAreaPixels.value.size) {
            const coords = getMapPixelCoordinates(event)
            if (!coords) {
                return
            }
            areaDraw.active = true
            areaDraw.path = [coords]
            event.currentTarget.setPointerCapture(event.pointerId)
            drawMap()
            return
        }
        if (event.button === 0 && selectedMapType.value === 'height' && heightEditMode.value === 'exact') {
            const coords = getMapPixelCoordinates(event)
            if (!coords) {
                return
            }
            heightPaint.active = true
            heightPaint.lastCoords = coords
            event.currentTarget.setPointerCapture(event.pointerId)
            editMapPixelAt(coords)
            return
        }
        if (event.button === 0 && selectedMapType.value === 'terrain' && terrainEditMode.value === 'brush') {
            const coords = getMapPixelCoordinates(event)
            if (!coords) {
                return
            }
            terrainPaint.active = true
            terrainPaint.lastCoords = coords
            event.currentTarget.setPointerCapture(event.pointerId)
            editTerrainPixelAt(coords)
            return
        }
        if (event.button === 0 && selectedMapType.value === 'surface' && snowEditMode.value === 'brush') {
            const coords = getMapPixelCoordinates(event)
            if (!coords) {
                return
            }
            snowPaint.active = true
            snowPaint.lastCoords = coords
            event.currentTarget.setPointerCapture(event.pointerId)
            editSnowPixelAt(coords)
            return
        }
        if (event.button === 2 && selectedMapType.value === 'height') {
            event.preventDefault()
            const coords = getMapPixelCoordinates(event)
            if (!coords || !mapLayers.mapPixelContext || isHeightDepths(coords)) {
                return
            }
            if (heightEditMode.value === 'area' && mapLayers.mapPixelCanvas) {
                selectArea(getConnectedAreaByHeight(mapLayers.mapPixelContext, mapLayers.mapPixelCanvas.width, mapLayers.mapPixelCanvas.height, coords, mapLayers.heightDepths), event.shiftKey)
                drawMap()
                return
            }
            const [r] = mapLayers.mapPixelContext.getImageData(coords.x, coords.z, 1, 1).data
            targetHeight.value = Math.max(minimumHeight.value, Math.min(31, Math.floor(r / 8)))
            return
        }
        if (event.button === 2 && selectedMapType.value === 'terrain') {
            event.preventDefault()
            const coords = getMapPixelCoordinates(event)
            if (!coords || !mapLayers.mapPixelContext) {
                return
            }
            if (terrainEditMode.value === 'area' && mapLayers.mapPixelCanvas) {
                selectArea(getConnectedAreaByTerrain(mapLayers.mapPixelContext, mapLayers.mapPixelCanvas.width, mapLayers.mapPixelCanvas.height, coords), event.shiftKey)
                drawMap()
                return
            }
            const [red, green, blue] = mapLayers.mapPixelContext.getImageData(coords.x, coords.z, 1, 1).data
            selectedTerrainType.value = getTerrainTypeByColor(red, green, blue, indoorMap.value)
            return
        }
        if (event.button === 2 && selectedMapType.value === 'surface') {
            event.preventDefault()
            const coords = getMapPixelCoordinates(event)
            if (!coords || !mapLayers.mapPixelContext) {
                return
            }
            if (snowEditMode.value === 'area' && mapLayers.mapPixelCanvas) {
                const pickupCanvas = snowAreaPickupMode.value === 'height' ? mapLayers.snowHeightPixelCanvas : mapLayers.snowTerrainPixelCanvas
                const pickupContext = snowAreaPickupMode.value === 'height' ? mapLayers.snowHeightPixelContext : mapLayers.snowTerrainPixelContext
                if (!pickupCanvas || !pickupContext) {
                    return
                }
                const area = snowAreaPickupMode.value === 'height'
                    ? getConnectedAreaByHeight(pickupContext, pickupCanvas.width, pickupCanvas.height, coords)
                    : getConnectedAreaByTerrain(pickupContext, pickupCanvas.width, pickupCanvas.height, coords)
                selectArea(area, event.shiftKey)
                drawMap()
                return
            }
            const [red, green, blue] = mapLayers.mapPixelContext.getImageData(coords.x, coords.z, 1, 1).data
            snowAction.value = red === 255 && green === 255 && blue === 255
                ? 'SNOW'
                : red === 128 && green === 128 && blue === 128 ? 'STONE_PATH'
                    : red === 192 && green === 160 && blue === 112 ? 'BEIGE_STONE_PATH' : 'NONE'
            return
        }
        if (event.button === 2 && selectedMapType.value === 'biome' && biomeEditMode.value === 'area') {
            event.preventDefault()
            const coords = getMapPixelCoordinates(event)
            if (!coords || !mapLayers.mapPixelCanvas || !mapLayers.mapPixelContext) {
                return
            }
            selectArea(getConnectedAreaByTerrain(mapLayers.mapPixelContext, mapLayers.mapPixelCanvas.width, mapLayers.mapPixelCanvas.height, coords), event.shiftKey)
            drawMap()
            return
        }
        startMapDrag(event)
    }

    const dragMap = (event) => {
        if (!mapDrag.active) {
            return
        }
        mapPanX.value += event.clientX - mapDrag.x
        mapPanY.value += event.clientY - mapDrag.y
        mapDrag.x = event.clientX
        mapDrag.y = event.clientY
        clampMapPan()
        drawMap()
    }

    const handleMapPointerMove = (event) => {
        inspectMapPixel(event)
        drawAreaSelection(event)
        paintAlongPath(event, heightPaint, editMapPixelAt)
        paintAlongPath(event, terrainPaint, editTerrainPixelAt)
        paintAlongPath(event, snowPaint, editSnowPixelAt)
        dragMap(event)
    }

    const paintAlongPath = (event, stroke, editPixel) => {
        if (!stroke.active) {
            return
        }
        const coords = getMapPixelCoordinates(event)
        if (!coords) {
            stroke.lastCoords = null
            return
        }
        if (!stroke.lastCoords) {
            stroke.lastCoords = coords
            editPixel(coords)
            return
        }
        const path = appendAreaPathSegment([stroke.lastCoords], stroke.lastCoords, coords)
        for (let index = 1; index < path.length; index++) {
            editPixel(path[index])
        }
        stroke.lastCoords = coords
    }

    const inspectMapPixel = (event) => {
        const coords = getMapPixelCoordinates(event)
        if (!coords || !mapLayers.mapPixelContext) {
            return
        }
        const [r, g, b] = mapLayers.mapPixelContext.getImageData(coords.x, coords.z, 1, 1).data
        mapHoverCoordinates.value = coords
        mapHoverValue.value = `X ${coords.x}, Z ${coords.z} — ${getMapPixelValue(r, g, b, coords)}`
        drawMap()
    }

    const editMapPixel = (event) => {
        if (suppressNextMapClick) {
            suppressNextMapClick = false
            return
        }
        if (event.button !== 0) {
            return
        }
        const coords = getMapPixelCoordinates(event)
        if (!coords) {
            return
        }
        if (selectedMapType.value === 'height' && ['up', 'down'].includes(heightEditMode.value)) {
            editMapPixelAt(coords)
        }
        if (selectedMapType.value === 'biome' && biomeEditMode.value === 'brush' && mapLayers.mapPixelCanvas) {
            applyBiomePixels(new Set(getBrushPixelCoordinates(coords).map((pixel) => pixel.z * mapLayers.mapPixelCanvas.width + pixel.x)))
        }
    }

    const editMapPixelAt = (coords) => {
        if (selectedMapType.value !== 'height' || heightEditMode.value === 'area' || savingMapData.value || !Number.isInteger(selectedWorldId.value) || !mapLayers.mapPixelContext) {
            return
        }
        const brushPixels = getHeightBrushPixels(coords).map((pixel) => {
            const [red] = mapLayers.mapPixelContext.getImageData(pixel.x, pixel.z, 1, 1).data
            return {...pixel, height: Math.floor(red / 8)}
        })
        if (brushPixels.length === 0) return

        let changes = pendingHeightChangesByWorld.get(selectedWorldId.value)
        if (!changes) {
            changes = new Map()
            pendingHeightChangesByWorld.set(selectedWorldId.value, changes)
        }
        const exactHeight = Math.max(minimumHeight.value, Math.min(31, Math.round(targetHeight.value)))
        targetHeight.value = exactHeight
        const targetBrushHeight = getTargetBrushHeight(brushPixels, heightEditMode.value, exactHeight, minimumHeight.value)
        const gray = targetBrushHeight * 8
        mapLayers.mapPixelContext.fillStyle = `rgb(${gray}, ${gray}, ${gray})`
        for (const pixel of brushPixels) {
            changes.set(`${pixel.x};${pixel.z}`, {x: pixel.x, z: pixel.z, height: targetBrushHeight})
            mapLayers.mapPixelContext.fillRect(pixel.x, pixel.z, 1, 1)
            updateWaterOverlayPixel(pixel.x, pixel.z, targetBrushHeight)
        }
        pendingHeightChangeCount.value = changes.size
        drawMap()
    }

    const editTerrainPixelAt = (coords) => {
        if (selectedMapType.value !== 'terrain' || terrainEditMode.value !== 'brush' || savingMapData.value || !Number.isInteger(selectedWorldId.value) || !mapLayers.mapPixelContext) {
            return
        }
        let changes = pendingTerrainChangesByWorld.get(selectedWorldId.value)
        if (!changes) {
            changes = new Map()
            pendingTerrainChangesByWorld.set(selectedWorldId.value, changes)
        }
        const [red, green, blue] = getTerrainColor(selectedTerrainType.value, indoorMap.value)
        mapLayers.mapPixelContext.fillStyle = `rgb(${red}, ${green}, ${blue})`
        for (const pixel of getBrushPixelCoordinates(coords)) {
            stageTerrainChange(changes, pixel.x, pixel.z, selectedTerrainType.value)
        }
        pendingTerrainChangeCount.value = changes.size
        drawMap()
    }

    const stageTerrainChange = (changes, x, z, type, resetHeight = false) => {
        const key = `${x};${z}`
        const change = {x, z, type}
        if (resetHeight || changes.get(key)?.resetHeight) change.resetHeight = true
        changes.set(key, change)
        if (!indoorMap.value && type === 0) mapLayers.mapPixelContext.clearRect(x, z, 1, 1)
        else mapLayers.mapPixelContext.fillRect(x, z, 1, 1)
        updateTerrainPreviewPixel(x, z, type)
    }

    const applyTerrainArea = (clear) => {
        if (selectedMapType.value !== 'terrain' || terrainEditMode.value !== 'area' || savingMapData.value || !Number.isInteger(selectedWorldId.value) || !mapLayers.mapPixelContext || !selectedAreaPixels.value.size) {
            return
        }
        let changes = pendingTerrainChangesByWorld.get(selectedWorldId.value)
        if (!changes) {
            changes = new Map()
            pendingTerrainChangesByWorld.set(selectedWorldId.value, changes)
        }
        const type = clear ? 0 : selectedTerrainType.value
        const [red, green, blue] = getTerrainColor(type, indoorMap.value)
        mapLayers.mapPixelContext.fillStyle = `rgb(${red}, ${green}, ${blue})`
        const mapWidth = mapLayers.mapPixelCanvas?.width ?? 0
        const mapHeight = mapLayers.mapPixelCanvas?.height ?? 0
        for (const index of selectedAreaPixels.value) {
            const x = index % mapWidth
            const z = Math.floor(index / mapWidth)
            if (x < 0 || z < 0 || x >= mapWidth || z >= mapHeight) {
                continue
            }
            stageTerrainChange(changes, x, z, type, clear)
        }
        pendingTerrainChangeCount.value = changes.size
        saveSelectedAreaHistory()
        if (clear) createWaterOverlay()
        drawMap()
    }

    const editSnowPixelAt = (coords) => {
        if (selectedMapType.value !== 'surface' || snowEditMode.value !== 'brush' || savingMapData.value || !Number.isInteger(selectedWorldId.value) || !mapLayers.mapPixelContext || !mapLayers.snowSourcePixelContext || !mapLayers.snowTerrainPixelContext) {
            return
        }
        let changes = pendingSnowChangesByWorld.get(selectedWorldId.value)
        if (!changes) {
            changes = new Map()
            pendingSnowChangesByWorld.set(selectedWorldId.value, changes)
        }
        for (const pixel of getBrushPixelCoordinates(coords)) {
            applySnowChange(pixel.x, pixel.z, snowAction.value, changes)
        }
        pendingSnowChangeCount.value = changes.size
        drawMap()
    }

    const applySnowChange = (x, z, surface, changes) => {
        const [terrainRed, terrainGreen, terrainBlue] = mapLayers.snowTerrainPixelContext.getImageData(x, z, 1, 1).data
        const seaWaterLevel = Number(worldSettings.value?.seaWaterLevel)
        const [heightRed] = mapLayers.snowHeightPixelContext?.getImageData(x, z, 1, 1).data ?? []
        const isOcean = Number.isFinite(seaWaterLevel) && Math.floor(heightRed / 8) < seaWaterLevel
        if (isOcean || terrainRed === 0 && terrainGreen === 0 && terrainBlue === 255) {
            return
        }
        const surfaceColor = surface === 'SNOW' ? 'rgb(255, 255, 255)'
            : surface === 'STONE_PATH' ? 'rgb(128, 128, 128)'
                : surface === 'BEIGE_STONE_PATH' ? 'rgb(192, 160, 112)' : 'rgb(0, 0, 0)'
        mapLayers.snowSourcePixelContext.fillStyle = surfaceColor
        mapLayers.snowSourcePixelContext.fillRect(x, z, 1, 1)
        mapLayers.mapPixelContext.fillStyle = surface === 'SNOW' ? 'rgb(255, 255, 255)'
            : surface === 'STONE_PATH' ? 'rgb(128, 128, 128)'
                : surface === 'BEIGE_STONE_PATH' ? 'rgb(192, 160, 112)' : `rgb(${terrainRed}, ${terrainGreen}, ${terrainBlue})`
        mapLayers.mapPixelContext.fillRect(x, z, 1, 1)
        changes.set(`${x};${z}`, {x, z, surface})
    }

    const applySnowArea = () => {
        if (selectedMapType.value !== 'surface' || snowEditMode.value !== 'area' || savingMapData.value || !Number.isInteger(selectedWorldId.value) || !selectedAreaPixels.value.size) {
            return
        }
        let changes = pendingSnowChangesByWorld.get(selectedWorldId.value)
        if (!changes) {
            changes = new Map()
            pendingSnowChangesByWorld.set(selectedWorldId.value, changes)
        }
        const mapWidth = mapLayers.mapPixelCanvas?.width ?? 0
        const mapHeight = mapLayers.mapPixelCanvas?.height ?? 0
        for (const index of selectedAreaPixels.value) {
            const x = index % mapWidth
            const z = Math.floor(index / mapWidth)
            if (x >= 0 && z >= 0 && x < mapWidth && z < mapHeight) {
                applySnowChange(x, z, snowAction.value, changes)
            }
        }
        pendingSnowChangeCount.value = changes.size
        saveSelectedAreaHistory()
        drawMap()
    }

    const applyBiomePixels = (pixels) => {
        if (selectedMapType.value !== 'biome' || !Number.isInteger(selectedWorldId.value) || !mapLayers.mapPixelCanvas || !pixels.size) {
            return
        }
        const density = clampBiomeDensity(biomeDensity.value)
        biomeDensity.value = density
        GMManager.generateBiome(
            selectedWorldId.value,
            selectedBiomePreset.value,
            density,
            serializeAreaPixels(pixels, mapLayers.mapPixelCanvas.width),
        )
    }

    const applyBiomeArea = () => {
        if (biomeEditMode.value !== 'area' || !selectedAreaPixels.value.size) {
            return
        }
        applyBiomePixels(selectedAreaPixels.value)
        saveSelectedAreaHistory()
    }

    const deforestBiomeArea = () => {
        if (selectedMapType.value !== 'biome' || biomeEditMode.value !== 'area' || !Number.isInteger(selectedWorldId.value)
            || !mapLayers.mapPixelCanvas || !selectedAreaPixels.value.size) {
            return
        }
        GMManager.deforestBiome(
            selectedWorldId.value,
            serializeAreaPixels(selectedAreaPixels.value, mapLayers.mapPixelCanvas.width),
        )
        saveSelectedAreaHistory()
    }

    const saveMapData = () => {
        if (!Number.isInteger(selectedWorldId.value) || savingMapData.value || !isSavableMapType.value) {
            return
        }
        const changes = selectedMapType.value === 'height'
            ? pendingHeightChangesByWorld.get(selectedWorldId.value)
            : selectedMapType.value === 'terrain'
                ? pendingTerrainChangesByWorld.get(selectedWorldId.value)
                : pendingSnowChangesByWorld.get(selectedWorldId.value)
        if (!changes || changes.size === 0) {
            return
        }
        savingMapData.value = true
        savingMapWorldId.value = selectedWorldId.value
        savingMapType.value = selectedMapType.value
        if (selectedMapType.value === 'height') {
            GMManager.saveWorldMapHeightChanges(selectedWorldId.value, Array.from(changes.values()))
        } else if (selectedMapType.value === 'terrain') {
            GMManager.saveWorldMapTerrainChanges(selectedWorldId.value, Array.from(changes.values()))
        } else {
            GMManager.saveWorldMapSurfaceChanges(selectedWorldId.value, Array.from(changes.values()))
        }
    }

    const discardMapChanges = () => {
        if (!Number.isInteger(selectedWorldId.value) || savingMapData.value || !isSavableMapType.value) {
            return
        }
        if (selectedMapType.value === 'height') {
            pendingHeightChangesByWorld.delete(selectedWorldId.value)
            pendingHeightChangeCount.value = 0
        } else if (selectedMapType.value === 'terrain') {
            pendingTerrainChangesByWorld.delete(selectedWorldId.value)
            pendingTerrainChangeCount.value = 0
        } else {
            pendingSnowChangesByWorld.delete(selectedWorldId.value)
            pendingSnowChangeCount.value = 0
        }
        cancelAreaSelection()
        loadMapImage()
    }

    const stopMapDrag = (event) => {
        if (!mapDrag.active) {
            return
        }
        mapDrag.active = false
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId)
        }
    }

    const handleMapPointerUp = (event) => {
        if (heightPaint.active) {
            heightPaint.active = false
            heightPaint.lastCoords = null
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId)
            }
            return
        }
        if (terrainPaint.active) {
            terrainPaint.active = false
            terrainPaint.lastCoords = null
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId)
            }
            return
        }
        if (snowPaint.active) {
            snowPaint.active = false
            snowPaint.lastCoords = null
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId)
            }
            return
        }
        if (areaDraw.active) {
            areaDraw.active = false
            areaDraw.path = []
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId)
            }
            drawMap()
            return
        }
        stopMapDrag(event)
    }

    const {
        loadMapImage, clampMapPan, changeMapZoom, drawMap, createWaterOverlay, updateWaterOverlayPixel, updateTerrainPreviewPixel,
        getBrushPixelCoordinates, getHeightBrushPixels, isHeightDepths, drawAreaSelection, getMapPixelCoordinates, clearRandomizePreview,
        getMapPixelValue, cancelAreaSelection, selectArea, saveSelectedAreaHistory, mapLayers, watchMapImages,
        applyAreaAction, loadSavedArea, previewRandomizeOverlay, randomizeSelectedAreaEdges, rerollRandomizeSeed,
    } = useWorldMapCanvas({
        WORLD_MAP_AREA_HISTORY_LS_PREFIX, worldTab, selectedWorldId, worldSettings, selectedMapType, mapZoom,
        mapViewportRef, mapCanvasRef, mapImage, mapPanX, mapPanY, needsCavernFrame, mapHoverValue, mapHoverCoordinates, targetHeight,
        brushSize, brushShape, heightEditMode, terrainEditMode, selectedTerrainType, snowEditMode, snowAction,
        biomeEditMode, areaEdgeRandomizeStrength, areaEdgeRandomizeDensity, highlightImpassable, selectedAreaPixels,
        originalAreaPixels, areaAction, areaHistoryByMapType, selectedAreaHistoryIndex, randomizeElevationMode,
        randomizeMinY, randomizeMaxY, randomizeLargeFeatureSize, randomizeDetailSize, randomizeDetailStrength,
        randomizeRoughness, randomizeMaxSlope, randomizeSeed, hasRandomizePreview, areaDraw, heightPaint,
        terrainPaint, snowPaint, pendingHeightChangesByWorld, pendingHeightChangeCount,
        pendingTerrainChangesByWorld, pendingTerrainChangeCount, pendingSnowChangesByWorld, pendingSnowChangeCount,
        savingMapData, savingMapWorldId, savingMapType, savedAreas, overlayRandomizeActive, indoorMap, minimumHeight,
    })

    watch(selectedWorldId, (worldId) => {
        if (Number.isInteger(worldId)) {
            GMManager.worldSettings.value = null
            GMManager.loadWorldSettings(worldId)
            const storedMapView = getStoredMapView()
            const hasStoredView = worldId === storedMapView?.worldId
            mapPanX.value = hasStoredView ? storedMapView.panX : 0
            mapPanY.value = hasStoredView ? storedMapView.panY : 0
            needsCavernFrame.value = !hasStoredView || (storedMapView.panX === 0 && storedMapView.panY === 0)
            pendingHeightChangeCount.value = pendingHeightChangesByWorld.get(worldId)?.size ?? 0
            pendingTerrainChangeCount.value = pendingTerrainChangesByWorld.get(worldId)?.size ?? 0
            pendingSnowChangeCount.value = pendingSnowChangesByWorld.get(worldId)?.size ?? 0
            loadMapImage()
        }
    })

    watch([() => worldSettings.value?.id, selectedMapType], ([worldId], [previousWorldId]) => {
        if (worldId !== undefined) loadMapImage(worldId === previousWorldId)
    })

    watch(mapZoom, (zoom) => {
        localStorage.setItem(WORLD_MAP_ZOOM_LS_KEY, String(zoom))
        drawMap()
    })

    watch([brushSize, brushShape], drawMap)

    watch(highlightImpassable, drawMap)

    watch([terrainEditMode, selectedTerrainType], drawMap)

    watch([snowEditMode, snowAction], drawMap)

    watch([selectedBiomePreset, biomeDensity, biomeEditMode], ([preset, density, mode]) => {
        const safeDensity = clampBiomeDensity(density)
        if (safeDensity !== biomeDensity.value) {
            biomeDensity.value = safeDensity
            return
        }
        storeBiomeTool(preset, safeDensity, mode)
        drawMap()
    })

    watch([targetHeight, brushSize, brushShape, heightEditMode, worldSettings], ([height, size, shape, mode, settings]) => {
        if (!settings) return
        const safeHeight = Math.max(minimumHeight.value, Math.min(31, Math.round(height)))
        if (safeHeight !== targetHeight.value) {
            targetHeight.value = safeHeight
            return
        }
        localStorage.setItem('worlds-map-height-tool', JSON.stringify({
            height: outdoorHeight.value, indoorHeight: indoorHeight.value, brushSize: size, brushShape: shape, mode,
        }))
        drawMap()
    })

    watch([randomizeElevationMode, randomizeMinY, randomizeMaxY, randomizeLargeFeatureSize, randomizeDetailSize, randomizeDetailStrength, randomizeRoughness, randomizeMaxSlope, randomizeSeed], ([elevationMode, minY, maxY, largeFeatureSize, detailSize, detailStrength, roughness, maxSlope, seed]) => {
        clearRandomizePreview()
        localStorage.setItem(WORLD_MAP_RANDOMIZE_LS_KEY, JSON.stringify({elevationMode, minY, maxY, largeFeatureSize, detailSize, detailStrength, roughness, maxSlope, seed}))
    })

    watch([areaAction, heightEditMode], () => clearRandomizePreview())

    watch([selectedWorldId, selectedMapType, mapPanX, mapPanY], ([worldId, mapType, panX, panY]) => {
        if (!Number.isInteger(worldId)) {
            return
        }
        localStorage.setItem(WORLD_MAP_VIEW_LS_KEY, JSON.stringify({worldId, mapType, panX, panY}))
    })

    watchMapImages()

    return {
        applyAreaAction, applyBiomeArea, applySnowArea, applyTerrainArea, areaAction, areaEdgeRandomizeDensity,
        areaEdgeRandomizeStrength, biomeDensity, biomeEditMode, biomePresets, brushShape, brushSize,
        cancelAreaSelection, changeMapZoom, circleBrushSizes, createWaterOverlay, deforestBiomeArea,
        discardMapChanges, drawMap, editMapPixel, getStoredMapView, handleMapPointerDown, handleMapPointerMove,
        handleMapPointerUp, handleMapWheel, hasRandomizePreview, heightEditMode, highlightImpassable,
        indoorMap, isSavableMapType, loadMapImage, loadSavedArea, mapCanvasRef, mapHoverValue, mapPanX, mapPanY, mapTypes,
        mapViewportRef, mapZoom, minimumHeight, overlayRandomizeActive, pendingMapChangeCount, previewRandomizeOverlay,
        randomizeDetailSize, randomizeDetailStrength, randomizeElevationMode, randomizeLargeFeatureSize,
        randomizeMaxSlope, randomizeMaxY, randomizeMinY, randomizeRoughness, randomizeSeed,
        randomizeSelectedAreaEdges, rerollRandomizeSeed, saveMapData, savedAreas, savingMapData, selectBrush,
        selectedAreaHistoryIndex, selectedAreaPixels, selectedBiomePreset, selectedMapType, selectedMapTypeLabel,
        selectedTerrainType, snowAction, snowAreaPickupMode, snowEditMode, squareBrushSizes, targetHeight,
        terrainEditMode, terrainTypes,
    }
}
