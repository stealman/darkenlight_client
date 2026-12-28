import {cavernBiomes} from './cavernBiomes'

// Sample in world space so ice continues across the floor and frozen props.
export const cavernFrostShader = `
    float melt = terrainProceduralNoise(vec2(p.x + p.z * 0.61, p.y + p.z * 0.63) * 0.91);
    float frostMidpoint = 1.0 - ${cavernBiomes[2].iceGloss.toFixed(2)};
    float frost = smoothstep(frostMidpoint - 0.16, frostMidpoint + 0.16,
        melt * 0.66 + broad * 0.25 + trickles * 0.09);
`

// Small props need a much shallower contact band than a body. Keep the same
// melt field, with broken patches across blades and powder trapped along edges.
export const decorationFrostShader = /* glsl */ `
    vec2 frostFinish;
    void freezeDecoration(inout vec3 albedo, vec3 p, vec3 n, float gap, float strength, float bone) {
        vec2 grain = vec2(p.x + p.z * .57, p.z - p.x * .48);
        float broad = terrainProceduralNoise(grain * .27);
        float trickles = terrainProceduralNoise(vec2((p.x - p.z * .78) * 3.1, p.y * .58));
        ${cavernFrostShader}

        vec2 uv = grain + p.y * vec2(.37, .82);
        float patches = terrainProceduralNoise(uv * 4.7);
        float chips = terrainProceduralNoise(uv * 19.);
        float dust = terrainProceduralNoise(uv * 74.);
        float flecks = chips * .64 + dust * .36;
        float contact = 1. - smoothstep(.004, mix(.032, .10, flecks), gap);
        float upward = smoothstep(.18, .92, n.y);
        float drift = patches * .52 + flecks * .34 + frost * .14 + upward * .04 + contact * .13;
        // Rime climbs the sides of bones and builds up on exposed ridges.
        float rise = 1. - smoothstep(.015, mix(.11, .26, flecks), gap);
        drift += bone * (.065 + .095 * upward + .10 * rise);
        float crust = smoothstep(.555, .735, drift);
        float edge = 1. - smoothstep(.0, .065, abs(drift - .615));
        float cover = strength * min(.94, .78 * crust + .23 * contact + .14 * edge);
        // Keep the shadows in eye sockets and the pattern of the original bone.
        float value = dot(albedo, vec3(.24, .64, .12));
        vec3 aged = mix(albedo, value * vec3(.63, .76, .86), strength * (.16 + .53 * bone));
        vec3 ice = mix(vec3(.095, .20, .31), vec3(.49, .69, .83), .14 + .54 * flecks + .32 * upward);
        float crystals = smoothstep(.34, .78, dust * .65 + chips * .35);
        ice += bone * vec3(.16, .37, .52) * (.44 * crust + .56 * crystals);
        ice *= mix(.72, 1.18, flecks) * mix(1., .55 + .45 * smoothstep(.0, .28, value), bone);
        albedo = mix(aged, ice, cover) * (1. - contact * strength * .33);
        frostFinish = vec2(cover, mix(.33, .85, crust * .72 + flecks * .28));
    }
`

export const decorationFrostFinish = /* glsl */ `
    metallicRoughness = mix(metallicRoughness, vec2(.015, frostFinish.y), frostFinish.x);
`
