import {Constants, GlowLayer, Mesh, Scene} from '@babylonjs/core'
import type {Camera, Color3} from '@babylonjs/core'

class SpellGlowLayer extends GlowLayer {
    private declare spellMeshes: Mesh[]

    protected override _createMainTexture() {
        super._createMainTexture()
        // Babylon creates the texture during construction and recreates it on resize.
        this._mainTexture.renderList = this.spellMeshes ??= []
        this._mainTexture.forceLayerMaskCheck = true
    }

    track(mesh: Mesh, emissiveOnly: boolean) {
        this.spellMeshes.push(mesh)
        if (!emissiveOnly) this.referenceMeshToUseItsOwnMaterial(mesh)
    }

    untrack(mesh: Mesh) {
        const index = this.spellMeshes.indexOf(mesh)
        if (index === -1) return
        this.spellMeshes.splice(index, 1)
        this.unReferenceMeshFromUsingItsOwnMaterial(mesh)
    }
}

class SceneSpellGlow {
    readonly meshes = new Map<Mesh, Color3 | undefined>()
    layer: SpellGlowLayer | null = null
    enabled = false
    previewCamera: Camera | null = null

    constructor(private readonly scene: Scene) {}

    refresh() {
        if (this.scene.isDisposed) return
        const enabled = this.enabled && this.meshes.size > 0
        if (enabled && !this.layer) {
            // Keep thin filaments at full resolution on the small transparent character canvas.
            const preview = this.previewCamera !== null
            const layer = new SpellGlowLayer('spellGlow', this.scene, {
                camera: this.previewCamera,
                mainTextureRatio: preview ? 1 : 0.5, blurKernelSize: preview ? 38 : 32,
                alphaBlendingMode: preview ? Constants.ALPHA_SCREENMODE : Constants.ALPHA_ADD,
            })
            if (preview) layer.neutralColor.a = 0
            layer.intensity = preview ? 1 : 0.75
            layer.customEmissiveColorSelector = (mesh, _subMesh, _material, result) => {
                const color = this.meshes.get(mesh)
                if (color) result.set(color.r, color.g, color.b, 1)
                else result.set(0, 0, 0, 0)
            }
            for (const [mesh, color] of this.meshes) layer.track(mesh, color !== undefined)
            this.layer = layer
        }
        if (this.layer) this.layer.isEnabled = enabled
    }
}

const stateByScene = new WeakMap<Scene, SceneSpellGlow>()

function getState(scene: Scene) {
    let state = stateByScene.get(scene)
    if (!state) {
        state = new SceneSpellGlow(scene)
        stateByScene.set(scene, state)
    }
    return state
}

export function configureSpellGlowLayer(scene: Scene, enabled: boolean, previewCamera: Camera | null = null) {
    const state = getState(scene)
    if (state.previewCamera !== previewCamera) {
        state.previewCamera = previewCamera
        state.layer?.dispose()
        state.layer = null
    }
    state.enabled = enabled
    state.refresh()
}

export function trackSpellGlowMesh(mesh: Mesh, emissiveColor?: Color3) {
    const state = getState(mesh.getScene())
    if (!state.meshes.has(mesh)) {
        state.meshes.set(mesh, emissiveColor)
        state.layer?.track(mesh, emissiveColor !== undefined)
        state.refresh()
    }
}

export function untrackSpellGlowMesh(mesh: Mesh) {
    const scene = mesh.getScene()
    const state = stateByScene.get(scene)
    if (state?.meshes.delete(mesh) && !scene.isDisposed) {
        state.layer?.untrack(mesh)
        state.refresh()
    }
}
