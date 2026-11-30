import { Color3, Mesh, PBRMaterial, PBRMaterialDefines, ShaderMaterial, Texture, TransformNode, VertexData } from '@babylonjs/core'
import type { Scene, Vector4 } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { buildRockyCavern, type CavernDetail, type CavernLayout } from './rockyCavernSurface'
import { terrainNoiseShader } from './terrainNoiseShader'

export function createCavernRockMaterial(scene: Scene, reveal?: {screen: Vector4; plane: Vector4}) {
    const material = new PBRCustomMaterial(reveal ? 'rockyCavernReveal' : 'rockyCavern', scene)
    material.albedoColor = Color3.White()
    material.metallic = 0
    material.roughness = 0.94
    material.directIntensity = 0.93
    material.usePhysicalLightFalloff = false
    material.maxSimultaneousLights = 6
    const color = new Texture('/images/indoor/rocky-cavern-albedo.png', scene, false, false)
    const normal = new Texture('/images/indoor/rocky-cavern-normal.png', scene, false, false)
    normal.gammaSpace = false
    for (const texture of [color, normal]) {
        texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE
        texture.anisotropicFilteringLevel = 8
    }
    material.AddUniform('rockyColorAtlas', 'sampler2D', color)
    material.AddUniform('rockyNormalAtlas', 'sampler2D', normal)
    material.AddUniform('rockyDetail', 'float', 2)
    if (reveal) {
        // Keep the opaque lighting calculation and blend the final colour like the house cutout.
        material.customShaderNameResolve = (...args) => {
            const defines = args[4]
            if (defines instanceof PBRMaterialDefines) defines.ALPHABLEND = false
            return material.Builder(...args)
        }
        material.useSpecularOverAlpha = false
        material.useRadianceOverAlpha = false
        material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND
        material.alpha = 0.999
        material.forceDepthWrite = true
        material.AddUniform('cavernReveal', 'vec4', reveal.screen)
        material.AddUniform('cavernRevealPlane', 'vec4', reveal.plane)
        material.AddUniform('cavernRevealStrength', 'float', 0)
    } else {
        material.AddUniform('cavernDecorationFade', 'float', 1)
    }
    material.AddAttribute('cavernSurface')
    material.Vertex_Definitions('attribute vec4 cavernSurface; varying vec4 vCavernSurface;')
    material.Vertex_MainBegin('vCavernSurface = cavernSurface;')
    material.Fragment_Definitions(`
        ${terrainNoiseShader}
        varying vec4 vCavernSurface;
        float cavernWet;
        vec3 rockySample(sampler2D atlas, vec2 p, vec2 cell) {
            // The opposite edges are copied into each cell's gutters.
            const vec2 grid = vec2(0.25, 0.5);
            const float gutter = 12.0 / 512.0;
            const vec2 scale = (1.0 - 2.0 * gutter) * grid;
            vec2 uv = (cell + gutter) * grid + fract(p) * scale;
            #if __VERSION__ >= 300
                return textureGrad(atlas, uv, dFdx(p) * scale, dFdy(p) * scale).rgb;
            #else
                return texture2D(atlas, uv).rgb;
            #endif
        }
        vec2 rockySlope(vec2 p, vec2 cell) {
            vec3 normal = rockySample(rockyNormalAtlas, p, cell) * 2.0 - 1.0;
            return normal.xy / max(normal.z, 0.3);
        }
        vec2 rockyWorldSlope(vec2 slope, mat2 rotation) {
            return vec2(dot(slope, rotation[0]), dot(slope, rotation[1]));
        }
    `)
    material.Fragment_Before_Lights(`
        vec3 p = vPositionW;
        vec3 weights = pow(abs(geometricNormalW), vec3(4.0));
        weights /= max(dot(weights, vec3(1.0)), 0.001);
        vec2 grain = vec2(p.x + p.z * 0.57, p.z - p.x * 0.48);
        float broad = terrainProceduralNoise(grain * 0.27);
        float mottling = terrainProceduralNoise(grain * 0.47 + vec2(17.1, -8.5));
        float faults = terrainProceduralNoise(p.xz * 0.96 + p.y * vec2(0.34, -0.44));
        float exposed = 1.0 - weights.y;
        bool slab = vCavernSurface.z > 1.5;
        bool loose = vCavernSurface.z > 0.5 && !slab;
        vec2 wall = loose ? vec2(3.0, 1.0) : vec2(0.0, 1.0);
        vec2 floorCell = slab ? vec2(2.0, 1.0) : loose ? wall : vec2(0.0);
        float rockScale = slab ? 1.64 : 1.0;
        vec2 uvX = p.zy * vec2(0.29, 0.38) * rockScale;
        vec2 uvZ = p.xy * vec2(0.31, 0.35) * rockScale + 0.28;
        vec2 uvFloor = p.xz * 0.182 * rockScale;
        const mat2 slateRotation = mat2(0.68, -0.73, 0.73, 0.68);
        const mat2 ochreRotation = mat2(0.83, 0.56, -0.56, 0.83);
        const mat2 screeRotation = mat2(-0.24, 0.97, -0.97, -0.24);
        vec2 uvSlate = slateRotation * p.xz * 0.199 + vec2(0.31, 0.71);
        vec2 uvOchre = ochreRotation * p.xz * 0.154 - vec2(0.41, 0.28);
        vec2 uvScree = screeRotation * p.xz * 0.215 + vec2(0.76, 0.42);
        float bedrock = smoothstep(0.40, 0.76, broad + (mottling - 0.5) * 0.26);
        float dust = smoothstep(0.38, 0.75, mottling * 0.74 + (1.0 - broad) * 0.40);
        float scree = smoothstep(0.62, 0.94, faults * 0.70 + vCavernSurface.w * 0.44) * 0.81;
        vec4 floorLayers = vec4(1.0, 0.0, 0.0, 0.0);
        if (!loose && !slab) floorLayers = vec4((1.0 - bedrock) * (1.0 - dust), bedrock * (1.0 - dust), dust, 0.0)
            * (1.0 - scree) + vec4(0.0, 0.0, 0.0, scree);
        vec3 floorColor = rockySample(rockyColorAtlas, uvFloor, floorCell) * floorLayers.x
            + rockySample(rockyColorAtlas, uvSlate, vec2(1.0, 0.0)) * floorLayers.y
            + rockySample(rockyColorAtlas, uvOchre, vec2(2.0, 0.0)) * floorLayers.z
            + rockySample(rockyColorAtlas, uvScree, vec2(3.0, 0.0)) * floorLayers.w;
        vec3 rock = rockySample(rockyColorAtlas, uvX, wall) * weights.x + floorColor * weights.y
            + rockySample(rockyColorAtlas, uvZ, wall) * weights.z;
        vec2 split = vec2((p.x + p.z * 0.69) * 0.24, p.y * 0.36 + p.x * 0.11) * rockScale;
        vec2 mantle = vec2((p.z - p.x * 0.56) * 0.21, p.y * 0.27 - p.z * 0.07) * rockScale;
        float cracksMask = (loose ? 0.0 : 0.64) * smoothstep(0.40, 0.76, faults) * exposed;
        float weathering = (loose ? 0.0 : 0.55) * smoothstep(0.39, 0.78, mottling - broad * 0.23 + 0.12) * exposed;
        if (rockyDetail > 0.5) rock = mix(rock, rockySample(rockyColorAtlas, split, vec2(1.0, 1.0)), cracksMask);
        if (rockyDetail > 1.5) rock = mix(rock, rockySample(rockyColorAtlas, mantle, vec2(2.0, 1.0)), weathering);
        float trickles = terrainProceduralNoise(vec2((p.x - p.z * 0.78) * 3.1, p.y * 0.58));
        cavernWet = step(0.5, rockyDetail) * smoothstep(0.56, 0.91,
            vCavernSurface.y * 0.74 + trickles * 0.33) * mix(0.27, 1.0, exposed);
        float contact = vCavernSurface.w * mix(0.16, 0.46, broad);
        float shading = mix(0.87 + broad * 0.24 + mottling * 0.07, 0.82 + broad * 0.30, exposed);
        surfaceAlbedo *= toLinearSpace(rock) * (shading - contact)
            * mix(vec3(1.0), vec3(0.64, 0.76, 0.80), cavernWet);
        if (rockyDetail > 0.5) {
            vec2 sx = rockySlope(uvX, wall), sz = rockySlope(uvZ, wall);
            vec2 sy = rockySlope(uvFloor, floorCell) * floorLayers.x
                + rockyWorldSlope(rockySlope(uvSlate, vec2(1.0, 0.0)), slateRotation) * floorLayers.y
                + rockyWorldSlope(rockySlope(uvOchre, vec2(2.0, 0.0)), ochreRotation) * floorLayers.z
                + rockyWorldSlope(rockySlope(uvScree, vec2(3.0, 0.0)), screeRotation) * floorLayers.w;
            float wallStrength = mix(1.29, 1.88, step(1.5, rockyDetail));
            vec3 relief = (vec3(0.0, sx.y, sx.x) * weights.x + vec3(sz.x, sz.y, 0.0) * weights.z) * wallStrength
                + vec3(sy.x, 0.0, sy.y) * weights.y * (loose || slab ? 1.24 : 0.77);
            vec2 fracture = rockySlope(split, vec2(1.0, 1.0));
            relief = mix(relief, vec3(fracture.x * 0.82 + fracture.y * 0.31, fracture.y, fracture.x * 0.56) * wallStrength, cracksMask);
            if (rockyDetail > 1.5) {
                vec2 weather = rockySlope(mantle, vec2(2.0, 1.0));
                relief = mix(relief, vec3(-weather.x * 0.49, weather.y, weather.x * 0.87 - weather.y * 0.26) * wallStrength, weathering);
            }
            relief -= normalW * dot(relief, normalW);
            relief /= max(1.0, length(relief) / 1.12);
            normalW = normalize(normalW + relief * (slab ? 0.89 : 1.0) * mix(1.0, 0.65, cavernWet));
        }
    `)
    material.Fragment_Custom_MetallicRoughness('metallicRoughness.g = mix(metallicRoughness.g, 0.36, cavernWet);')
    material.Fragment_Before_FragColor(`
        ${reveal ? `
            finalColor.a = 1.0;
            if (cavernReveal.z > 0.0) {
                vec2 offset = gl_FragCoord.xy - cavernReveal.xy;
                float radiusSquared = dot(offset, offset) * cavernReveal.z;
                float towardCamera = dot(cavernRevealPlane.xy, vPositionW.xz) + cavernRevealPlane.z;
                float aboveFloor = vPositionW.y - cavernRevealPlane.w;
                float foreground = smoothstep(0.0, 0.82, towardCamera) * smoothstep(0.0, 0.56, aboveFloor);
                finalColor.a -= cavernRevealStrength * foreground * (1.0 - smoothstep(0.47, 1.0, radiusSquared));
            }
        ` : `if (cavernDecorationFade < 1.0 && terrainHash(floor(gl_FragCoord.xy)) >= cavernDecorationFade) discard;`}
        finalColor.rgb = mix(finalColor.rgb, vec3(0.014, 0.013, 0.014),
            smoothstep(0.02, 0.97, vCavernSurface.x));
    `)
    material.onDisposeObservable.addOnce(() => { color.dispose(); normal.dispose() })
    return material
}

export function createCavernMistMaterial(scene: Scene) {
    const material = new ShaderMaterial('rockyCavernMist', scene, {
        vertexSource: `
            precision highp float;
            attribute vec3 position;
            attribute vec2 uv;
            uniform mat4 worldViewProjection;
            varying vec2 vUV, vFloor;
            void main() {
                vUV = uv;
                vFloor = position.xz;
                gl_Position = worldViewProjection * vec4(position, 1.0);
            }
        `,
        fragmentSource: `
            precision highp float;
            uniform float time;
            uniform float cavernDecorationFade;
            varying vec2 vUV, vFloor;
            ${terrainNoiseShader}
            void main() {
                float edge = 1.0 - smoothstep(0.02, 1.0, length(vUV * 2.0 - 1.0));
                vec2 flow = vFloor * vec2(0.87, 1.42) + time * vec2(0.095, -0.074);
                float bands = terrainProceduralNoise(flow * 0.64 + 15.0);
                float wisps = terrainProceduralNoise(flow + bands * 0.82 - time * 0.017);
                float alpha = edge * smoothstep(0.18, 0.87, wisps * 0.75 + bands * 0.25);
                gl_FragColor = vec4(0.22, 0.33, 0.40, alpha * 0.36 * cavernDecorationFade);
            }
        `,
    }, {attributes: ['position', 'uv'], uniforms: ['worldViewProjection', 'time', 'cavernDecorationFade'], needAlphaBlending: true})
    material.backFaceCulling = false
    material.disableDepthWrite = true
    material.setFloat('cavernDecorationFade', 1)
    material.onBindObservable.add(() => material.getEffect()?.setFloat('time', performance.now() * 0.001))
    return material
}

export class RockyCavern {
    readonly rock: Mesh
    private readonly material: PBRMaterial
    private readonly mist: Mesh
    private detail = 2

    constructor(parent: TransformNode) {
        this.rock = new Mesh('rockyCavernSurface', parent.getScene())
        this.rock.parent = parent
        this.rock.receiveShadows = true
        this.rock.material = this.material = createCavernRockMaterial(parent.getScene())
        this.material.onBindObservable.add(mesh => mesh.subMeshes[0]?.effect?.setFloat('rockyDetail', this.detail))
        this.mist = new Mesh('rockyCavernMist', parent.getScene())
        this.mist.parent = parent
        this.mist.isPickable = false
        this.mist.alphaIndex = 10
        this.mist.material = createCavernMistMaterial(parent.getScene())
        this.mist.setEnabled(false)
    }

    render(layout: CavernLayout, detail: CavernDetail) {
        return this.applySurface(buildRockyCavern(layout, detail), detail)
    }

    hide() {
        this.rock.setEnabled(false)
        this.mist.setEnabled(false)
    }

    applySurface(surfaceData: ReturnType<typeof buildRockyCavern>, detail: CavernDetail) {
        this.detail = detail === 'HIGH' ? 2 : detail === 'MEDIUM' ? 1 : 0
        const {positions, indices, surface, mistPositions, mistUvs, mistIndices, heightAt, walkHeightAt} = surfaceData
        const data = new VertexData()
        data.positions = positions
        data.indices = indices
        const normals: number[] = []
        VertexData.ComputeNormals(positions, indices, normals)
        data.normals = normals
        data.applyToMesh(this.rock)
        this.rock.setVerticesData('cavernSurface', surface, false, 4)
        this.rock.setEnabled(indices.length > 0)
        this.mist.setEnabled(mistIndices.length > 0)
        if (mistIndices.length) {
            const mist = new VertexData()
            mist.positions = mistPositions
            mist.uvs = mistUvs
            mist.indices = mistIndices
            mist.applyToMesh(this.mist)
        }
        return {heightAt, walkHeightAt}
    }
}
