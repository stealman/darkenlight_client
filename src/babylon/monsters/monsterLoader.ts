import type { IdlePreparation } from '@/babylon/scene/idlePreparation'
import { AssetContainer, Color3, Mesh, PBRMaterial, Texture } from '@babylonjs/core'
import { loadActorTemplate } from '@/babylon/loadActorTemplate'
import { Materials } from '@/babylon/materials'
import { addPartyLighting } from '@/babylon/scene/lighting/partyLighting'
import { addImpactLighting } from '@/babylon/scene/lighting/impactLighting'
import { addStaticShaderLighting } from '@/babylon/scene/lighting/staticShaderLighting'
import type { MonsterType } from '@/babylon/monsters/codebook/monsterCodebook'
import { MonsterTemplate, MonsterTemplates } from '@/babylon/monsters/codebook/monsterTemplates'
import { Renderer } from '@/babylon/scene/renderer'
import { Lights } from '@/babylon/scene/lights'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'
import { Settings } from '@/settings/settings'
import { MonsterIdleSunShadow } from './monsterIdleSunShadow'
import { MonsterIdleModel } from './monsterIdleModel'
import { MonsterGroundBlend } from './monsterGroundBlend'

// Independent A/B switches for idle bodies and sun shadow animation.
const SHARED_MONSTER_IDLE_MODELS_ENABLED = true
const ANIMATED_MONSTER_IDLE_SUN_SHADOWS_ENABLED = true
const DISTANCE_LOD_FOLDERS = new Set(['arachnids', 'bats', 'deers', 'kobolds', 'rodents', 'sheeps', 'skeletons', 'wolves', 'zombies'])
const SHORN_SHEEP_MODEL_PATH = 'sheeps/sheep-shaved.gltf'

const bodyMeshes = (container: AssetContainer) => container.meshes.filter(
    (mesh): mesh is Mesh => mesh instanceof Mesh && mesh.geometry !== null,
)

function prepareBodyMaterial(material: PBRMaterial) {
    addPartyLighting(material)
    addImpactLighting(material)
    addStaticShaderLighting(material)
    new MonsterGroundBlend(material)
}

export const MonsterLoader = {
    monstersMeshes: [] as Mesh[],
    monsterTemplates: new Map<number, MonsterTemplate>(),
    modelContainers: new Map<string, AssetContainer>(),
    idleSunShadows: new Map<number, MonsterIdleSunShadow>(),
    idleModels: new Map<number, MonsterIdleModel>(),
    shornIdleSunShadow: undefined as MonsterIdleSunShadow | undefined,

    async initialize () {
        this.monstersMeshes = []
        this.monsterTemplates.clear()
        this.modelContainers.clear()
        this.idleSunShadows.clear()
        this.idleModels.clear()
        this.shornIdleSunShadow = undefined
        const shadowsEnabled = Settings.isShadowsEnabled()
        const useSharedIdleBody = SHARED_MONSTER_IDLE_MODELS_ENABLED && Renderer.scene.getEngine().getCaps().instancedArrays
        for (const [key, template] of Object.entries(MonsterTemplates)) {
            console.log("Loading monster mesh: " + key)
            await this.loadMonsterMesh(template)

            const idleShadow = shadowsEnabled ? new MonsterIdleSunShadow(template.modelPath, Renderer.scene, Lights.shadow) : undefined
            const shornShadow = shadowsEnabled && template.shornAppearance
                ? new MonsterIdleSunShadow(SHORN_SHEEP_MODEL_PATH, Renderer.scene, Lights.shadow) : undefined
            if (idleShadow) this.idleSunShadows.set(template.id, idleShadow)
            if (shornShadow) this.shornIdleSunShadow = shornShadow
            if (useSharedIdleBody || (idleShadow && ANIMATED_MONSTER_IDLE_SUN_SHADOWS_ENABLED)) {
                const idleModel = new MonsterIdleModel(template, () => !!(idleShadow?.needsAnimatedPose || shornShadow?.needsAnimatedPose))
                if (useSharedIdleBody) this.idleModels.set(template.id, idleModel)
                if (ANIMATED_MONSTER_IDLE_SUN_SHADOWS_ENABLED) {
                    idleShadow?.setIdleModel(idleModel)
                    shornShadow?.setIdleModel(idleModel)
                }
            }
        }
    },

    async getModelContainer(url: string) {
        let container = this.modelContainers.get(url)
        if (!container) {
            container = await loadActorTemplate(url, Renderer.scene)
            this.modelContainers.set(url, container)
        }
        return container
    },

    async prepareDistanceLod(template: MonsterTemplate, base: AssetContainer, path: string) {
        const lod = Settings.detailLevel.modelLod
        if (lod === 3 || !DISTANCE_LOD_FOLDERS.has(template.assetFolder)) return
        const variant = __MODEL_ASSET_URLS__[path.replace(/\.gltf$/, `_lod${lod + 1}.gltf`)]
        if (!variant) return
        try {
            const distant = await this.getModelContainer(variant)
            const nearMeshes = bodyMeshes(base), farMeshes = bodyMeshes(distant)
            if (nearMeshes.length !== 1 || farMeshes.length !== 1) return
            const near = nearMeshes[0], far = farMeshes[0]
            const nearBones = near.skeleton?.bones, farBones = far.skeleton?.bones
            if (!near.geometry || !far.geometry || near.subMeshes.length !== 1 || far.subMeshes.length !== 1
                || near.numBoneInfluencers !== far.numBoneInfluencers
                || far.getTotalIndices() >= near.getTotalIndices() || !nearBones || !farBones || nearBones.length !== farBones.length
                || nearBones.some((bone, i) => bone.name !== farBones[i].name || bone.getIndex() !== farBones[i].getIndex())) return
            const nearMorphTargets = near.morphTargetManager, farMorphTargets = far.morphTargetManager
            if (nearMorphTargets || farMorphTargets) {
                // Vertex-attribute morphs write into shared geometry and cannot be swapped independently per clone.
                if (!nearMorphTargets?.isUsingTextureForTargets || !farMorphTargets?.isUsingTextureForTargets
                    || nearMorphTargets.numTargets !== farMorphTargets.numTargets) return
                for (let i = 0; i < nearMorphTargets.numTargets; i++) {
                    if (nearMorphTargets.getTarget(i).name !== farMorphTargets.getTarget(i).name) return
                }
            }
            template.distanceLod = {near: near.geometry, far: far.geometry, farMorphTargets}
        } catch (error) {
            console.warn(`Distance LOD unavailable for ${template.meshName}`, error)
        }
    },

    async prepareShornAppearance(template: MonsterTemplate, woolly: AssetContainer) {
        const path = '/models/monsters/' + SHORN_SHEEP_MODEL_PATH
        if (!__MODEL_ASSET_URLS__[path]) return

        const [woollyBody] = bodyMeshes(woolly)
        const bones = woollyBody.skeleton!.bones
        const compatibleBody = async (url: string) => {
            const meshes = bodyMeshes(await this.getModelContainer(url))
            const [body] = meshes
            const otherBones = body?.skeleton?.bones
            if (meshes.length !== 1 || !body.geometry || body.subMeshes.length !== 1 || body.morphTargetManager
                || body.numBoneInfluencers !== woollyBody.numBoneInfluencers || !otherBones || otherBones.length !== bones.length
                || !body.computeWorldMatrix(true).equalsWithEpsilon(woollyBody.computeWorldMatrix(true), 0.0001)
                || bones.some((bone, i) => bone.name !== otherBones[i].name || bone.getIndex() !== otherBones[i].getIndex()
                    || !bone.getAbsoluteInverseBindMatrix().equalsWithEpsilon(otherBones[i].getAbsoluteInverseBindMatrix(), 0.0001))) {
                throw new Error('Shorn sheep must use the sheep rig and bind pose')
            }
            return {geometry: body.geometry, material: body.material}
        }

        try {
            const near = await compatibleBody(modelAssetUrl(path, Renderer.scene))
            if (!(near.material instanceof PBRMaterial)) throw new Error('Shorn sheep needs a PBR material')
            const lod = Settings.detailLevel.modelLod
            const farUrl = lod < 3 ? __MODEL_ASSET_URLS__[path.replace(/\.gltf$/, `_lod${lod + 1}.gltf`)] : undefined
            let far = near.geometry
            if (farUrl) {
                try {
                    far = (await compatibleBody(farUrl)).geometry
                } catch (error) {
                    console.warn('Distance LOD unavailable for shorn sheep', error)
                }
            }
            const material = near.material.clone('sheep-shorn')
            material.environmentIntensity = template.environmentIntensity
            material.twoSidedLighting = true
            material.usePhysicalLightFalloff = false
            const selectedMaterial = material.clone('sheep-shorn-selected')
            selectedMaterial.emissiveTexture = material.albedoTexture
            selectedMaterial.emissiveColor = (material.albedoTexture ? Color3.White() : material.albedoColor).scale(template.selectedEmissiveStrength)
            template.shornAppearance = {
                woollyLod: template.distanceLod ?? {near: woollyBody.geometry!, far: woollyBody.geometry!, farMorphTargets: null},
                lod: {near: near.geometry, far, farMorphTargets: null}, material, selectedMaterial,
            }
            prepareBodyMaterial(material)
            prepareBodyMaterial(selectedMaterial)
        } catch (error) {
            console.warn('Shorn sheep model unavailable', error)
        }
    },

    async loadMonsterMesh (mobType: MonsterTemplate) {
        const directory = `/models/monsters/${mobType.assetFolder}/`
        const path = directory + mobType.meshName
        const assetContainer = await this.getModelContainer(modelAssetUrl(path, Renderer.scene))

        const albedoPath = mobType.textureName ? directory + mobType.textureName : null
        const hasCutout = mobType === MonsterTemplates.CAT
        const material = Materials.getPBRMaterial(Renderer.scene, mobType.getMaterialName(), albedoPath, hasCutout, false, {
            metallic: mobType.metallicRoughnessTextureName ? 1 : 0,
            roughness: 1,
            directIntensity: 1,
            environmentIntensity: mobType.environmentIntensity,
        }, mobType.emissiveTextureName ? directory + mobType.emissiveTextureName : null)

        if (mobType === MonsterTemplates.BLACK_WOLF) {
            // Cool the warm grey fur while keeping its light and dark markings.
            material.albedoColor.set(0.085, 0.1, 0.125)
        } else if (mobType === MonsterTemplates.WINTER_SPIDER) {
            material.albedoColor.set(1.45, 1.85, 2.35)
        } else if (mobType === MonsterTemplates.FROST_SPIDER) {
            material.albedoColor.set(1.2, 1.4, 1.55)
            material.roughness = .57
        } else if (mobType === MonsterTemplates.ICE_SPIDER) {
            material.albedoColor.set(1.6, 1.95, 2.25)
            material.roughness = .32
            material.emissiveIntensity = 1.35
        }

        if (mobType.normalTextureName) {
            const normalTexture = new Texture(
                directory + mobType.normalTextureName,
                Renderer.scene,
                { invertY: false },
            )
            normalTexture.gammaSpace = false
            material.bumpTexture = normalTexture
        }
        if (mobType.metallicRoughnessTextureName) {
            const metallicRoughnessTexture = new Texture(
                directory + mobType.metallicRoughnessTextureName,
                Renderer.scene,
                { invertY: false },
            )
            metallicRoughnessTexture.gammaSpace = false
            material.metallicTexture = metallicRoughnessTexture
            material.useRoughnessFromMetallicTextureAlpha = false
            material.useRoughnessFromMetallicTextureGreen = true
            material.useMetallnessFromMetallicTextureBlue = true
        }

        // Monster meshes share the regular PBR material, while equipment uses
        // a two-sided lighting setup. Keep back-facing body polygons from
        // becoming unnaturally black under the close, downward indoor light.
        material.twoSidedLighting = true
        // Thin surfaces such as the bat's membranes and the wolf's fur need both sides rendered.
        if ([MonsterTemplates.KOBOLD_PACK_LEADER.meshName, MonsterTemplates.GREAT_BAT.meshName,
            MonsterTemplates.GRAY_WOLF.meshName, 'wight-new.gltf'].includes(mobType.meshName)) {
            material.backFaceCulling = false
        }
        // Match the equipment materials' range-based attenuation. Babylon's
        // physical inverse-square falloff makes this short local light fade
        // too aggressively on otherwise nearby monster bodies.
        material.usePhysicalLightFalloff = false

        const selectedMaterial = material.clone(`${mobType.getMaterialName()}_selected`) as PBRMaterial
        selectedMaterial.albedoTexture = material.albedoTexture
        if (mobType.emissiveTextureName) {
            // Preserve the authored emissive map and add the selection lift as
            // a separate lightmap. A cloned texture keeps its own intensity
            // without duplicating the underlying image data.
            const selectedLightmapTexture = material.albedoTexture?.clone()
            if (selectedLightmapTexture) {
                selectedLightmapTexture.level = mobType.selectedEmissiveStrength
                selectedMaterial.lightmapTexture = selectedLightmapTexture
                selectedMaterial.useLightmapAsShadowmap = false
            }
        } else {
            // Use the surface colour for the selection lift.
            selectedMaterial.emissiveTexture = material.albedoTexture
            selectedMaterial.emissiveColor = material.albedoColor.scale(mobType.selectedEmissiveStrength)
        }

        mobType.setAssetContainer(assetContainer)
        await this.prepareDistanceLod(mobType, assetContainer, path)
        mobType.setMaterials(material, selectedMaterial)
        prepareBodyMaterial(material)
        prepareBodyMaterial(selectedMaterial)
        if (mobType === MonsterTemplates.SHEEP) await this.prepareShornAppearance(mobType, assetContainer)
        this.monsterTemplates.set(mobType.id, mobType)
    },

    getMonsterClone (mobType: MonsterType): MonsterTemplate {
        const template = this.monsterTemplates.get(mobType.templateId)!.clone()
        return template
    },

    queueTemplate(queue: IdlePreparation, id: number) {
        const template = this.monsterTemplates.get(id)
        if (!template) return
        // Idle groups use a separate skinned thin-instance shader. Borrow
        // a disabled body for the layout without starting its animation.
        const idle = this.idleModels.get(id)
        if (idle && Lights.supportsParallelShaderCompilation()) queue.add(idle, () => {
            const clone = template.clone()
            clone.node.setEnabled(false)
            try {
                Lights.updateActorLightMesh(clone.mesh)
                idle.getBatch(clone.mesh)
            } finally {
                template.freeClone(clone)
            }
        })
        for (const material of [template.material, template.selectedMaterial]) {
            if (!material || Lights.actorMaterialWarmups.has(material)) continue
            queue.add(material, async () => {
                if (Lights.actorMaterialWarmups.has(material)) return
                // Keep the probe out of both the view and the reusable pool
                // until Babylon has finished compiling this one variant.
                const clone = template.clone()
                clone.node.setEnabled(false)
                clone.mesh.setEnabled(false)
                clone.mesh.material = material
                try {
                    if (Lights.supportsParallelShaderCompilation()) await Lights.warmActorMaterial(clone.mesh)
                    else await Lights.compileActorLightVariants(clone.mesh, material)
                } finally {
                    if (!clone.node.isDisposed()) template.freeClone(clone)
                }
            })
        }
    },
}
