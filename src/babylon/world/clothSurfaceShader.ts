import { terrainNoiseShader } from './terrainNoiseShader'

export const clothSurfaceShader = /* glsl */ `
    ${terrainNoiseShader}

    float clothStrands(vec2 p) {
        float fade = 1.0 - smoothstep(0.55, 1.85, length(fwidth(p)));
        return (terrainProceduralNoise(p) - 0.5) * fade;
    }

    vec3 clothReliefNormal(vec3 p, vec3 normal, float relief) {
        vec3 dx = dFdx(p), dy = dFdy(p);
        vec3 crossX = cross(dy, normal), crossY = cross(normal, dx);
        float det = dot(dx, crossX);
        vec3 slope = sign(det) * (dFdx(relief) * crossX + dFdy(relief) * crossY) / max(abs(det), 1e-8);
        return normalize(normal - slope / max(1.0, length(slope) * 1.7));
    }
`
