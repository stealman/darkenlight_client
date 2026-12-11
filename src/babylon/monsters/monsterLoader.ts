import { AssetContainer, Color3, Mesh, PBRMaterial, SceneLoader, Texture } from '@babylonjs/core'
import { Materials } from '@/babylon/materials'
import type { MonsterType } from '@/babylon/monsters/codebook/monsterCodebook'
import { MonsterTemplate, MonsterTemplates } from '@/babylon/monsters/codebook/monsterTemplates'
import { Renderer } from '@/babylon/scene/renderer'
import { Lights } from '@/babylon/scene/lights'
import { modelAssetUrl } from '@/babylon/modelAssetUrl'
import { Settings } from '@/settings/settings'
import { MonsterIdleSunShadow } from './monsterIdleSunShadow'
import { MonsterIdleModel } from './monsterIdleModel'

// Independent A/B switches for idle bodies and sun shadow animation.
const SHARED_MONSTER_IDLE_MODELS_ENABLED = true
const ANIMATED_MONSTER_IDLE_SUN_SHADOWS_ENABLED = true
const DISTANCE_LOD_FOLDERS = new Set(['arachnids', 'bats', 'kobolds', 'rodents', 'skeletons', 'zombies'])

export const MonsterLoader = {
    monstersMeshes: [] as Mesh[],
    monsterTemplates: new Map<number, MonsterTemplate>(),
    modelContainers: new Map<string, AssetContainer>(),
    idleSunShadows: new Map<number, MonsterIdleSunShadow>(),
    idleModels: new Map<number, MonsterIdleModel>(),
    shavedSheepMaterial: null as PBRMaterial | null,
    selectedShavedSheepMaterial: null as PBRMaterial | null,

    async initialize () {
        this.monstersMeshes = []
        this.monsterTemplates.clear()
        this.modelContainers.clear()
        this.idleSunShadows.clear()
        this.idleModels.clear()
        if (Settings.isShadowsEnabled()) {
            this.idleSunShadows.set(MonsterTemplates.KOBOLD.id, new MonsterIdleSunShadow('kobold', Renderer.scene, Lights.shadow))
            this.idleSunShadows.set(MonsterTemplates.KOBOLD_PACK_LEADER.id, new MonsterIdleSunShadow('kobold-leader', Renderer.scene, Lights.shadow))
        }
        this.shavedSheepMaterial = null
        this.selectedShavedSheepMaterial = null
        for (const key in MonsterTemplates) {
            console.log("Loading monster mesh: " + key)
            await this.loadMonsterMesh(MonsterTemplates[key])
        }
    },

    async getModelContainer(url: string) {
        let container = this.modelContainers.get(url)
        if (!container) {
            container = await SceneLoader.LoadAssetContainerAsync('', url, Renderer.scene)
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
            const bodyMeshes = (container: AssetContainer) => container.meshes.filter(
                (mesh): mesh is Mesh => mesh instanceof Mesh && mesh.geometry !== null,
            )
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

    async loadMonsterMesh (mobType: MonsterTemplate) {
        const directory = `/models/monsters/${mobType.assetFolder}/`
        const path = directory + mobType.meshName
        const assetContainer = await this.getModelContainer(modelAssetUrl(path, Renderer.scene))

        const albedoPath = mobType.textureName ? directory + mobType.textureName : null
        const material = Materials.getPBRMaterial(Renderer.scene, mobType.getMaterialName(), albedoPath, true, false, {
            metallic: mobType.metallicRoughnessTextureName ? 1 : 0,
            roughness: 1,
            directIntensity: 1,
            environmentIntensity: mobType.environmentIntensity,
        }, mobType.emissiveTextureName ? directory + mobType.emissiveTextureName : null)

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
        // Kobold meshes have inconsistent winding and the bat's wing membranes
        // are single-sided, so these models need both sides rendered.
        if ([MonsterTemplates.KOBOLD_PACK_LEADER.meshName, MonsterTemplates.GREAT_BAT.meshName].includes(mobType.meshName)) {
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
            selectedMaterial.emissiveColor = (material.albedoTexture ? Color3.White() : material.albedoColor).scale(
                mobType.selectedEmissiveStrength,
            )
        }

        mobType.setAssetContainer(assetContainer)
        await this.prepareDistanceLod(mobType, assetContainer, path)
        mobType.setMaterials(material, selectedMaterial)
        const idleShadow = this.idleSunShadows.get(mobType.id)
        if (idleShadow) {
            const useSharedIdleBody = SHARED_MONSTER_IDLE_MODELS_ENABLED && Renderer.scene.getEngine().getCaps().instancedArrays
            if (useSharedIdleBody || ANIMATED_MONSTER_IDLE_SUN_SHADOWS_ENABLED) {
                const idleModel = new MonsterIdleModel(mobType, () => idleShadow.needsAnimatedPose)
                if (useSharedIdleBody) this.idleModels.set(mobType.id, idleModel)
                if (ANIMATED_MONSTER_IDLE_SUN_SHADOWS_ENABLED) idleShadow.setIdleModel(idleModel)
            }
        }
        if (mobType.id === 1201) {
            const texture = new Texture(directory + 'sheep_shaved.png', Renderer.scene, {invertY: false})
            texture.hasAlpha = true
            texture.gammaSpace = true
            this.shavedSheepMaterial = material.clone('sheep_shaved')
            this.shavedSheepMaterial.albedoTexture = texture
            this.selectedShavedSheepMaterial = selectedMaterial.clone('sheep_shaved_selected')
            this.selectedShavedSheepMaterial.albedoTexture = texture
            this.selectedShavedSheepMaterial.emissiveTexture = texture
        }
        this.monsterTemplates.set(mobType.id, mobType)
    },

    getMonsterClone (mobType: MonsterType): MonsterTemplate {
        const template = this.monsterTemplates.get(mobType.templateId)!.clone()
        return template
    },

    async prepareRuntimeClones(clonesPerTemplate = MonsterTemplate.PREWARM_CLONES) {
        for (const template of this.monsterTemplates.values()) {
            const clones: MonsterTemplate[] = []
            try {
                for (let index = 0; index < clonesPerTemplate; index++) {
                    clones.push(template.clone())
                }

                const warmupClone = clones[0]
                if (warmupClone != null && template.material != null) {
                    warmupClone.mesh.material = template.material
                    await Lights.compileActorLightVariants(warmupClone.mesh, template.material)
                }
                if (warmupClone != null && template.selectedMaterial != null) {
                    warmupClone.mesh.material = template.selectedMaterial
                    await Lights.compileActorLightVariants(warmupClone.mesh, template.selectedMaterial)
                    warmupClone.mesh.material = template.material ?? null
                }
                if (warmupClone != null && template.id === 1201) {
                    for (const material of [this.shavedSheepMaterial, this.selectedShavedSheepMaterial]) {
                        if (!material) continue
                        warmupClone.mesh.material = material
                        await Lights.compileActorLightVariants(warmupClone.mesh, material)
                    }
                    warmupClone.mesh.material = template.material ?? null
                }
            } catch (error) {
                console.warn(`Monster runtime warm-up failed for template ${template.id}`, error)
            } finally {
                clones.forEach(clone => {
                    clone.node.setEnabled(false)
                    clone.mesh.setEnabled(false)
                    template.freeClone(clone)
                })
            }
        }
    },
}


