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
    vec2 decorationFinish;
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
        decorationFinish = vec2(cover, mix(.33, .85, crust * .72 + flecks * .28));
    }
`

// Both the textured skeletons and the procedural animal bones use the same deposits.
export const boneWeatherShader = /* glsl */ `
    void snowOnBone(inout vec3 albedo, vec3 p, inout vec3 n, float gap, float strength) {
        if (strength <= 0.) return;
        // A bank at the foot and broken patches of powder caught on the upward-facing ridges.
        vec2 uv = p.xz + p.y * vec2(.37, -.62);
        float patches = terrainNoise(uv * 6.7);
        float grit = terrainNoise(uv * 34. + vec2(5.3, 1.8));
        float side = 1. - smoothstep(.08, .9, n.y);
        float edge = .003 + .034 * patches + .026 * (grit - .5) + .023 * side;
        float bank = 1. - smoothstep(edge - .02, edge + .04, gap);
        float dust = smoothstep(.36, .72, patches * .7 + grit * .3) * (1. - side);
        float cover = strength * max(.92 * bank, .59 * dust);
        float value = dot(albedo, vec3(.24, .64, .12));
        vec3 powder = vec3(.52, .57, .64) * (.90 + .19 * grit);
        powder *= mix(.54, 1., smoothstep(.015, .18, value));
        vec3 weathered = mix(albedo, value * vec3(.83,.88,.94), .31 * strength);
        albedo = mix(weathered, powder, cover);
        n = normalize(mix(n, vec3(0., 1., 0.), cover * .87));
        decorationFinish = vec2(cover, .79);
    }

    void weatherBone(inout vec3 albedo, vec3 p, vec3 n, float gap, float weather) {
        if (weather > 0.) {
            freezeDecoration(albedo, p, n, gap, weather, 1.);
            return;
        }
        bool limestone = weather < -2.5;
        bool dark = weather < -1.5 && !limestone;
        vec2 uv = p.xz + p.y * vec2(.53, -.83);
        float patchiness = terrainNoise(uv * 4.8 + vec2(7.1, 3.2));
        float flecks = terrainNoise(uv * 17.4);
        float grit = terrainNoise(uv * 59.);
        float broken = flecks * .64 + grit * .36;
        float up = smoothstep(.08, .92, n.y);
        float foot = 1. - smoothstep(.005, mix(.065, .20, broken), gap);
        float stain = smoothstep(.42, .69, patchiness * .68 + broken * .32 + .09 * foot);
        float wet = foot * (.56 + .44 * stain) * (1. - .32 * up);
        float colony = .42 * (1. - patchiness) + .38 * flecks + .20 * grit + .12 * foot;
        float moss = smoothstep(.535, .695, colony + (dark ? .035 : 0.));
        // Retain texture and cavity shadows even under the pale mineral film.
        float value = dot(albedo, vec3(.24, .64, .12));
        if (limestone) {
            float powder = smoothstep(.30, .81, .48 * up + .32 * patchiness + .20 * broken);
            vec3 chalk = vec3(.86, .79, .66) * sqrt(value) * (.67 + .60 * grit);
            albedo = mix(albedo, chalk, .18 + .62 * powder) * (1. - .19 * foot);
            moss *= .54;
            decorationFinish = vec2(.38 + .48 * powder, .96);
        } else {
            albedo *= mix(vec3(1.), vec3(.63, .42, .26), stain * .83);
            albedo *= 1. - wet * (dark ? .56 : .44);
            decorationFinish = vec2(.68 * wet, .53);
        }
        vec3 growth = mix(vec3(.055, .10, .036), vec3(.31, .46, .155), broken);
        albedo = mix(albedo, growth * value * (1. - .36 * wet), moss * .92);
        decorationFinish = mix(decorationFinish, vec2(.94, .94), moss);
    }
`

export const decorationSurfaceFinish = /* glsl */ `
    metallicRoughness = mix(metallicRoughness, vec2(.015, decorationFinish.y), decorationFinish.x);
`
