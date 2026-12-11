import { Color3, Mesh, MeshBuilder, VertexBuffer, VertexData, type Scene } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { SPIDER_NEST_THEMES } from '@game/world/statics/spiderNest'
import { terrainNoiseShader } from './terrainNoiseShader'

const eggThemeConstants = SPIDER_NEST_THEMES.map((name, index) => `const float EGG_${name.toUpperCase()} = ${index}.0;`).join('\n')

function eggPoint(x: number, y: number, z: number) {
    const taper = 1 - y * 0.18 + Math.sin(y * 7 + x * 3 + z * 4) * 0.025
    return [x * taper + y * y * 0.045, y, z * taper]
}

export function spiderEggBreakRim(angle: number) {
    return 0.03 + Math.sin(angle * 2 + 0.7) * 0.18 + Math.sin(angle * 5 + 2.8) * 0.105
        + Math.sin(angle * 11 + 0.65) * 0.064 + Math.cos(angle * 15) * 0.052
}

export function createBrokenSpiderEggMesh(source: Mesh) {
    const mesh = new Mesh('spiderNestBrokenEggs', source.getScene())
    const positions: number[] = [], indices: number[] = [], layers: number[] = []
    const segments = 36, rings = 10
    const layerStride = (rings + 1) * segments
    // Both surfaces have a real opening. The last ring is joined to form the thickness of the rim.
    for (let layer = 0; layer < 2; layer++) {
        const thickness = layer === 0 ? 1 : 0.90
        for (let ring = 0; ring <= rings; ring++) for (let column = 0; column < segments; column++) {
            const angle = column / segments * Math.PI * 2
            const top = spiderEggBreakRim(angle)
            const fraction = ring / rings
            const y = Math.cos(Math.PI - fraction * (Math.PI - Math.acos(top)))
            const radial = Math.sqrt(1 - y * y)
            positions.push(...eggPoint(Math.cos(angle) * radial * thickness,
                layer === 0 ? y : y * 0.94 + 0.022, Math.sin(angle) * radial * thickness))
            layers.push(layer)
            if (ring === rings) continue
            const a = layer * layerStride + ring * segments + column
            const b = layer * layerStride + ring * segments + (column + 1) % segments
            const c = a + segments, d = b + segments
            if (layer === 0) indices.push(a, b, c, b, d, c)
            else indices.push(a, c, b, b, c, d)
        }
    }
    const rim = positions.length / 3
    for (let column = 0; column < segments; column++) {
        for (let layer = 0; layer < 2; layer++) {
            const offset = (layer * layerStride + rings * segments + column) * 3
            positions.push(positions[offset], positions[offset + 1], positions[offset + 2])
            layers.push(2)
        }
        const a = rim + column * 2, b = rim + (column + 1) % segments * 2
        indices.push(a, b, a + 1, b, b + 1, a + 1)
    }
    const geometry = new VertexData()
    geometry.positions = positions
    geometry.indices = indices
    geometry.normals = []
    VertexData.ComputeNormals(positions, indices, geometry.normals)
    geometry.applyToMesh(mesh)
    mesh.setVerticesData('eggSurface', layers, false, 1)
    mesh.material = source.material
    mesh.isPickable = false
    mesh.receiveShadows = true
    return mesh
}

export function createSpiderEggMesh(scene: Scene) {
    const egg = MeshBuilder.CreateSphere('spiderNestEggs', {diameter: 2, segments: 18}, scene)
    const positions = egg.getVerticesData(VertexBuffer.PositionKind)!
    const normals = egg.getVerticesData(VertexBuffer.NormalKind)!
    for (let i = 0; i < positions.length; i += 3) {
        const [x, , z] = eggPoint(positions[i], positions[i + 1], positions[i + 2])
        positions[i] = x
        positions[i + 2] = z
    }
    VertexData.ComputeNormals(positions, egg.getIndices()!, normals)
    egg.setVerticesData(VertexBuffer.PositionKind, positions)
    egg.setVerticesData(VertexBuffer.NormalKind, normals)
    egg.setVerticesData('eggSurface', new Float32Array(positions.length / 3), false, 1)

    const material = new PBRCustomMaterial('spiderEggShell', scene)
    material.albedoColor = Color3.White()
    material.metallic = 0
    material.roughness = 0.98
    material.specularIntensity = 0.28
    material.directIntensity = 0.93
    material.usePhysicalLightFalloff = false
    material.maxSimultaneousLights = 6
    material.AddAttribute('eggStyle')
    material.AddAttribute('eggDust')
    material.AddAttribute('eggSurface')
    material.Vertex_Definitions(`
        attribute vec4 eggStyle;
        attribute vec4 eggDust;
        attribute float eggSurface;
        varying vec4 vEggStyle;
        varying vec4 vEggDust;
        varying vec3 vEggLocal;
        varying float vEggSurface;
    `)
    material.Vertex_MainBegin('vEggStyle = eggStyle; vEggDust = eggDust; vEggLocal = position; vEggSurface = eggSurface;')
    material.Fragment_Definitions(`
        ${terrainNoiseShader}
        ${eggThemeConstants}
        varying vec4 vEggStyle;
        varying vec4 vEggDust;
        varying vec3 vEggLocal;
        varying float vEggSurface;

        float shellSeed() {
            return vEggStyle.a < 0.0 ? -1.0 - vEggStyle.a : vEggStyle.a;
        }

        float slimeCoverage() {
            if (vEggStyle.a >= 0.0) return 0.0;
            vec3 p = vEggLocal;
            float seed = shellSeed() * 27.0;
            vec2 streak = vec2(p.x + p.z * 0.65, p.z - p.x * 0.29) * 4.1 + seed;
            float flow = terrainProceduralNoise(streak);
            if (vEggSurface > 1.5) return mix(0.52, 0.96, flow);
            if (vEggSurface > 0.5) return mix(0.76, 1.0, flow);
            return smoothstep(0.39, 0.63, flow) * smoothstep(-0.88, 0.03, p.y + (flow - 0.5) * 0.86);
        }

        vec2 shellCell(vec2 p) {
            return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
        }

        float shellFissure(vec2 p) {
            vec2 cell = floor(p);
            vec2 at = fract(p);
            float first = 8.0, second = 8.0;
            for (int j = -1; j <= 1; ++j) for (int i = -1; i <= 1; ++i) {
                vec2 offset = vec2(float(i), float(j));
                vec2 r = offset + shellCell(cell + offset) * 0.85 + 0.075 - at;
                float d = dot(r, r);
                second = min(second, max(first, d));
                first = min(first, d);
            }
            return second - first;
        }
    `)
    material.Fragment_Custom_MetallicRoughness(`
        if (vEggDust.w == EGG_ICE) {
            float frost = terrainProceduralNoise(vEggLocal.xy * 5.2 + shellSeed() * 19.0);
            metallicRoughness.g = mix(0.25, 0.68, frost);
        } else if (vEggDust.w == EGG_DARK) {
            metallicRoughness.g = 0.76;
        }
        metallicRoughness.g = mix(metallicRoughness.g, 0.28, slimeCoverage());
    `)
    material.Fragment_Before_Lights(`
        vec3 p = vEggLocal;
        float eggTheme = vEggDust.w;
        vec3 eggEmission = vec3(0.0);
        vec3 dustColor = vEggDust.rgb;
        float styleSeed = shellSeed();
        float seed = styleSeed * 69.0;
        vec2 shell = vec2(p.x + p.z * 0.37 + p.y * 0.15, p.y - p.z * 0.63) + vec2(seed, seed * 0.73);
        float stain = terrainProceduralNoise(shell * 2.8);
        float dust = terrainProceduralNoise(shell * 12.5);
        float grit = terrainProceduralNoise(shell * 63.0);
        vec2 warp = vec2(dust, terrainProceduralNoise(shell.yx * 9.0 + 1.3));
        float edge = shellFissure(shell * 3.8 + warp * 0.37);
        float fracture = (1.0 - smoothstep(0.012, 0.085, edge)) * smoothstep(0.39, 0.65, stain);
        float lip = (1.0 - smoothstep(0.09, 0.16, edge)) * smoothstep(0.024, 0.074, edge);
        float deposit = terrainProceduralNoise(shell * 1.85 + warp * 0.57 + vec2(5.2, 9.7));
        float base = 1.0 - smoothstep(-0.71, 0.09, p.y + (deposit - 0.5) * 0.85);
        float dustPatch = smoothstep(0.29, 0.77, deposit * 0.48 + dust * 0.34 + grit * 0.18);
        float grime = smoothstep(0.40, 0.69, deposit * 0.58 + stain * 0.31 + dust * 0.11);
        float soil = clamp(base * (0.38 + dustPatch * 0.45) + grime * (0.33 + 0.37 * styleSeed), 0.0, 0.96);
        vec3 shellColor = vEggStyle.rgb * (0.44 + stain * 0.53 + dust * 0.24 + grit * 0.18);
        vec3 sediment = dustColor * mix(0.28 + 0.50 * dustPatch, 0.18 + 0.35 * grit, grime);
        shellColor = mix(shellColor, sediment, soil);
        shellColor *= 1.0 - grime * (0.15 + 0.16 * (1.0 - grit));
        shellColor *= 1.0 - fracture * 0.73;
        shellColor += lip * smoothstep(0.42, 0.69, stain) * 0.037;

        vec3 rimTint = vec3(0.52, 0.42, 0.31);
        vec3 silkTint = vec3(0.59, 0.53, 0.43);
        if (eggTheme == EGG_ICE) {
            float frost = smoothstep(0.38, 0.78, deposit * 0.52 + dust * 0.36 + grit * 0.12 + base * 0.18);
            float frostVeins = (1.0 - smoothstep(0.02, 0.15, edge)) * smoothstep(0.28, 0.72, dust);
            vec3 ice = vEggStyle.rgb * (0.50 + stain * 0.60) * mix(0.74, 1.16, dust);
            shellColor = mix(ice, vec3(0.54, 0.76, 0.88), frost * 0.68 + frostVeins * 0.22);
            dustColor = mix(dustColor, vec3(0.32, 0.54, 0.65), 0.74);
            rimTint = vec3(0.50, 0.76, 0.88);
            silkTint = vec3(0.58, 0.69, 0.76);
        } else if (eggTheme == EGG_DARK) {
            float mineralBands = terrainProceduralNoise(shell * vec2(3.0, 9.0) + warp * 1.6);
            float shale = smoothstep(0.36, 0.77, mineralBands * 0.61 + deposit * 0.39);
            shellColor = shellColor * (0.56 + mineralBands * 0.37) + vec3(0.049, 0.036, 0.063) * shale;
            dustColor = mix(dustColor, vec3(0.14, 0.12, 0.17), 0.69);
            rimTint = vec3(0.20, 0.17, 0.24);
            silkTint = vec3(0.28, 0.25, 0.30);
        } else if (eggTheme == EGG_VERDANT) {
            float veinPhase = dot(shell, vec2(10.9, 6.4)) + 6.8 * deposit + 4.0 * stain + 1.7 * dust;
            float veins = (1.0 - smoothstep(0.045, 0.29, abs(sin(veinPhase)))) * smoothstep(0.25, 0.56, stain);
            float nodules = smoothstep(0.74, 0.94, dust) * smoothstep(0.41, 0.76, deposit);
            shellColor += vec3(0.045, 0.15, 0.022) * (veins + nodules);
            eggEmission = vec3(0.13, 0.97, 0.060) * (veins * 0.38 + nodules * 0.59);
            rimTint = vec3(0.35, 0.50, 0.15);
            silkTint = vec3(0.51, 0.54, 0.34);
        } else if (eggTheme == EGG_LAVA) {
            float seam = shellFissure(shell * 2.45 + warp * 0.48);
            float fissure = (1.0 - smoothstep(0.045, 0.17, seam)) * smoothstep(0.23, 0.56, deposit);
            float core = (1.0 - smoothstep(0.015, 0.077, seam)) * smoothstep(0.41, 0.73, stain);
            shellColor *= 0.59 + dust * 0.24;
            shellColor += vec3(0.19, 0.031, 0.006) * fissure;
            eggEmission = vec3(0.98, 0.085, 0.011) * fissure * 0.83 + vec3(1.0, 0.53, 0.065) * core * 0.81;
            dustColor = mix(dustColor, vec3(0.14, 0.10, 0.093), 0.72);
            rimTint = vec3(0.14, 0.072, 0.047);
            silkTint = vec3(0.27, 0.22, 0.20);
        }

        // Tangled silk crossing at different pitches, with dusty patches and broken threads.
        float fiberA = abs(sin(29.0 * p.y + 17.0 * p.x + 14.0 * p.z + dust * 4.9 + seed));
        float fiberB = abs(sin(22.0 * p.y - 21.0 * p.x + 17.0 * p.z + stain * 7.0 - seed));
        float fibers = (1.0 - smoothstep(0.04, 0.35, fiberA)) * smoothstep(0.21, 0.68, dust);
        fibers += (1.0 - smoothstep(0.05, 0.33, fiberB)) * smoothstep(0.33, 0.71, stain);
        float tangled = abs(sin(53.0 * p.y + 32.0 * p.z - 15.0 * p.x + stain * 8.0 + dust * 4.1 + seed));
        fibers += (1.0 - smoothstep(0.055, 0.41, tangled)) * base * (0.35 + dust * 0.55);
        float cocoon = smoothstep(0.22, 0.74, dustPatch + base * 0.38);
        vec3 dustySilk = mix(silkTint, dustColor, 0.54 + 0.38 * grime);
        float silkCover = clamp(cocoon * (0.46 + base * 0.28) + fibers * 0.74, 0.0, 0.95);
        surfaceAlbedo = mix(shellColor, dustySilk * (0.57 + dust * 0.48 + grit * 0.16 - grime * 0.25),
            silkCover);
        eggEmission *= (1.0 - silkCover * 0.70) * (1.0 - base * 0.64);
        if (vEggSurface > 1.5) {
            surfaceAlbedo = mix(vEggStyle.rgb, rimTint, 0.42) * (0.58 + dust * 0.36);
            eggEmission *= 0.40;
        } else if (vEggSurface > 0.5) {
            float cavity = smoothstep(-0.88, 0.25, p.y);
            surfaceAlbedo = mix(vEggStyle.rgb * 0.42, dustColor * 0.31, dust * 0.62)
                * (0.21 + cavity * 0.57 + grit * 0.12);
            eggEmission *= cavity * 0.14;
        }
        float slime = slimeCoverage();
        vec3 slimeColor = mix(vec3(0.033, 0.16, 0.009), vec3(0.24, 0.47, 0.031),
            smoothstep(0.19, 0.85, stain * 0.48 + dust * 0.52));
        surfaceAlbedo = mix(surfaceAlbedo, slimeColor, slime);
        eggEmission = mix(eggEmission, slimeColor * 0.14, slime);
    `)
    material.Fragment_Before_FinalColorComposition('finalEmissive += eggEmission;')
    egg.material = material
    egg.isPickable = false
    egg.receiveShadows = true
    return egg
}
