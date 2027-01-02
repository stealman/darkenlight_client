export const LOCAL_TRANSITION_NOISE_PERIOD = 48
export const NOISE_QUARTER_PERIOD = LOCAL_TRANSITION_NOISE_PERIOD / 4

export const terrainTransitionNoiseShader = `
    struct TransitionNoise {
        float shape;
        float grain;
        float halfWidth;
    };

    // Sample the continuous world plane, including across tile and region boundaries.
    // Turn each octave and bend the smaller scallops around the larger drifts.
    TransitionNoise sampleSnowNoise(vec2 worldXZ) {
        const mat2 turn = mat2(.8, .6, -.6, .8);
        vec2 p = turn * worldXZ;
        float drift = terrainNoise(p * vec2(.78, 1.06)) - .5;
        vec2 q = turn * p + drift * vec2(.32, -.21);
        float lobe = terrainNoise(q * vec2(1.93, 2.54) + vec2(7.1, 3.8)) - .5;
        vec2 bend = vec2(drift, lobe);
        float shape = 1.68 * drift + 1.08 * lobe;
        float grain = (terrainNoise((turn * q + bend * .21) * 5.7) - .5) * .53;
        #ifndef TERRAIN_LOW_DETAIL_TRANSITIONS
        grain += .23 * (terrainNoise(p * 14.3 + bend + grain * 1.44) - .5);
        #endif
        return TransitionNoise(shape, grain, .31 + .19 * lobe);
    }

    TransitionNoise sampleTransitionNoise(vec2 p, bool localGrass) {
        float clumps = terrainNoise(p * vec2(1.35, 1.95));
        float shape = (clumps - 0.5) * 1.65;
        #ifdef TERRAIN_LOW_DETAIL_TRANSITIONS
        float grain = 0.0;
        #else
        if (localGrass) {
            shape += (terrainNoise(p * vec2(2.8, 2.3) + vec2(3.0, 7.0)) - 0.5) * 1.5;
        } else {
            shape += sin(p.y * 1.45 + 0.4) * 0.58 + sin(p.y * 3.1) * 0.24;
        }
        float grain = (terrainNoise(p * 6.8) - 0.5) * 0.58;
        #endif
        shape -= sign(shape) * max(abs(shape) - 0.65, 0.0) * 0.32;
        return TransitionNoise(shape, grain, mix(0.26, 0.68, clumps));
    }

    float boundaryDistance(vec4 corners, vec2 tileUV) {
        vec2 uv = clamp(tileUV, 0.0, 1.0);
        return mix(mix(corners.x, corners.y, uv.x), mix(corners.z, corners.w, uv.x), uv.y);
    }

    float localTerrainCoverDistance(float distance, TransitionNoise noise, bool soften, bool rock) {
        float shape = rock ? noise.shape * 0.64 + noise.grain * 0.78 : noise.shape + noise.grain;
        return distance + shape * (soften ? 1.0 - smoothstep(0.75, 1.75, abs(distance)) : 1.0);
    }

    vec2 localSnowContour(float distance, vec2 worldXZ) {
        if (abs(distance) >= 1.75) return vec2(distance, 0.68);
        TransitionNoise noise = sampleSnowNoise(worldXZ);
        return vec2(localTerrainCoverDistance(distance, noise, true, false), noise.halfWidth);
    }
`
