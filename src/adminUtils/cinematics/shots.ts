import {
    Color3,
    Color4,
    DirectionalLight,
    Engine,
    FreeCamera,
    HemisphericLight,
    RenderTargetTexture,
    Scene,
    ShadowGenerator,
    Vector3,
} from '@babylonjs/core'
import { court, square } from './capital'
import { Point, Scenery } from './scenery'

type Track = [Point, Point, Point, Point]
interface Shot {
    id: string
    title: string
    duration: number
    eye: Track
    target: Track
    hour: number
    fov: number
    fog: number
}

export const shots: Shot[] = [
    {
        id: 'square',
        title: 'Královské náměstí',
        duration: 16,
        hour: 15.5,
        fov: 53,
        fog: 12,
        eye: [
            [-13, 17, -16],
            [-6, 14, -17],
            [11, 8, -11],
            [8, 5, -4],
        ],
        target: [
            [2, 1, 1],
            [4, 1, 5],
            [-3, 1, 6],
            [0, 3.8, 14],
        ],
    },
    {
        id: 'court',
        title: 'Soudní síň',
        duration: 13,
        hour: 16,
        fov: 54,
        fog: 16,
        eye: [
            [-3.4, 4.4, -10],
            [-1.3, 3.7, -6],
            [0.7, 2.1, -3],
            [0, 2.85, 0.2],
        ],
        target: [
            [1, 3.2, 6],
            [0, 3.1, 7],
            [0, 3.3, 8],
            [0, 3.7, 9],
        ],
    },
    {
        id: 'greyvein',
        title: 'Frostmere · Greyvein',
        duration: 20,
        hour: 22,
        fov: 48,
        fog: 24,
        eye: [
            [3.9, 5.9, -19],
            [1, 4.6, -15],
            [-1, 2.45, -10],
            [0, 1.87, -7.2],
        ],
        target: [
            [0.6, 1.15, -9],
            [0, 0.5, -6],
            [-0.2, 1.4, -2],
            [0, 1.24, 0],
        ],
    },
]

function curve(points: Track) {
    const [a, b, c, d] = points.map((v) => Vector3.FromArray(v))
    return (t: number, out: Vector3) => {
        const u = 1 - t
        out.copyFrom(a).scaleInPlace(u * u * u)
        b.scaleAndAddToRef(3 * u * u * t, out)
        c.scaleAndAddToRef(3 * u * t * t, out)
        d.scaleAndAddToRef(t * t * t, out)
    }
}

export interface Settings {
    hour: number
    light: number
    fog: number
    speed: number
    fov: number
}
export function defaults(shot: Shot): Settings {
    return { hour: shot.hour, light: 100, fog: shot.fog, speed: 1, fov: shot.fov }
}

export async function makeShot(engine: Engine, shot: Shot) {
    const scene = new Scene(engine)
    try {
        const indoor = shot.id === 'court'
        const camera = new FreeCamera('director', new Vector3(0, 3, -8), scene)
        camera.minZ = 0.08
        camera.maxZ = 160
        camera.speed = 0.34
        camera.keysUp = [87]
        camera.keysLeft = [65]
        camera.keysDown = [83]
        camera.keysRight = [68]
        camera.keysUpward = [69]
        camera.keysDownward = [81]
        const { origin, light } =
            shot.id === 'greyvein'
                ? await (await import('./frostmere')).frostmere(engine, scene, camera)
                : capitalLighting(scene, camera, indoor)
        const position = curve(shot.eye),
            target = curve(shot.target),
            look = Vector3.Zero()
        const frame = (fraction: number) => {
            // Ease to rest at the end so the last frame can be held for recording.
            const t = fraction * (1 + fraction * (1 - fraction))
            position(t, camera.position)
            target(t, look)
            camera.position.addInPlace(origin)
            camera.setTarget(look.addInPlace(origin))
        }
        frame(0)
        light(defaults(shot))
        await scene.whenReadyAsync()
        return { scene, camera, frame, light }
    } catch (error) {
        scene.dispose()
        throw error
    }
}

function capitalLighting(scene: Scene, camera: FreeCamera, indoor: boolean) {
    const sun = new DirectionalLight('sun', new Vector3(0, -1, 0), scene)
    sun.shadowFrustumSize = indoor ? 36 : 66
    sun.shadowMinZ = 0.1
    sun.shadowMaxZ = 135
    const sky = new HemisphericLight('sky', Vector3.Up(), scene)
    sky.groundColor.set(0.51, 0.42, 0.39)
    const set = new Scenery(scene)
    const shadows = new ShadowGenerator(2048, sun)
    shadows.usePercentageCloserFiltering = true
    shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM
    shadows.bias = 0.00045
    shadows.normalBias = 0.026
    const map = shadows.getShadowMap()!
    map.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE
    if (indoor) {
        const shell = new Scenery(scene)
        court(set, shell)
        shell.build()
    } else square(set)
    shadows.addShadowCaster(set.build(), false)
    scene.fogMode = Scene.FOGMODE_EXP2
    const light = ({ hour, light, fog, fov }: Settings) => {
        const angle = ((hour - 6) * Math.PI) / 12
        const day = Math.max(0, Math.sin(angle))
        const dusk = Math.min(1, day * 3)
        const strength = light / 100
        sun.direction.set(0.91 * Math.cos(angle), -Math.max(0.26, day) * (indoor ? 0.71 : 1), 0.48).normalize()
        sun.position.copyFrom(sun.direction).scaleInPlace(-63)
        map.resetRefreshCounter()
        sun.diffuse = Color3.Lerp(new Color3(0.51, 0.62, 1), new Color3(1, 0.6 + 0.36 * day, 0.33 + 0.58 * day), dusk)
        sun.intensity = strength * (0.22 + 0.78 * Math.sqrt(day)) * (indoor ? 0.93 : 1)
        sky.diffuse = Color3.Lerp(new Color3(0.4, 0.55, 0.88), new Color3(0.87, 0.91, 1), dusk)
        sky.intensity = strength * (0.29 + day * 0.41)
        const haze = Color3.Lerp(new Color3(0.07, 0.1, 0.18), new Color3(0.97, 0.56, 0.37), dusk)
        scene.fogColor = Color3.Lerp(haze, new Color3(0.71, 0.81, 0.9), Math.sqrt(day)).scale(indoor ? 0.31 : 1)
        scene.fogDensity = fog / 1000
        scene.clearColor = Color4.FromColor3(scene.fogColor)
        camera.fov = (fov * Math.PI) / 180
    }
    return { origin: Vector3.Zero(), light }
}
