export const HOUSE_GROUND_HEIGHT_STEPS = 256
export const HOUSE_ATLAS_ROW_STRIDE = 16

export const houseGroundWeatheringShader = `
    vec3 houseGroundWeathering(vec3 color, vec3 p, vec3 normal, float groundY) {
        float height = max(0.0, p.y - groundY);
        if (height >= 1.28 || abs(normal.y) > 0.52 || min(normal.x, normal.z) >= -0.28) return color;

        float north = smoothstep(0.28, 0.90, -normal.x);
        float shadeZ = smoothstep(0.28, 0.90, -normal.z);
        vec2 groundUV = mod(p.xz, 64.0) + height * vec2(0.61, -0.47);
        float patches = terrainNoise(groundUV * 3.6 + vec2(19.3, 2.1));
        float grain = terrainNoise(groundUV * 22.0);
        float dampReach = mix(0.71, 1.21, patches);
        float damp = (1.0 - smoothstep(0.04, dampReach, height)) * max(north, shadeZ * 0.82);
        color *= 1.0 - damp * mix(0.29, 0.51, grain);

        float mossExposure = max(north, shadeZ * 0.56);
        float mossReach = mix(0.46, 1.22, patches) * mix(0.80, 1.0, north);
        float moss = (1.0 - smoothstep(0.06, mossReach, height)) * mossExposure;
        moss *= smoothstep(0.41, 0.76, patches * 0.78 + grain * 0.22 + north * 0.08);
        return mix(color, terrainContactMossColor(grain), moss * 0.86);
    }
`
