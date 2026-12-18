import {MODES} from "./core.js";

/** Palette the composited environment, including vision and light overlays. */
export const SPECTRAL_FRAGMENT = `
      precision mediump float;
      uniform sampler2D uSampler;
      uniform float palette;
      uniform float gain;
      varying vec2 vTextureCoord;

      vec3 thermal(float value) {
        vec3 cold = vec3(0.025, 0.015, 0.15);
        vec3 purple = vec3(0.32, 0.035, 0.55);
        vec3 red = vec3(0.93, 0.08, 0.06);
        vec3 yellow = vec3(1.0, 0.8, 0.06);
        vec3 hot = vec3(1.0, 0.98, 0.85);
        if (value < 0.25) return mix(cold, purple, value * 4.0);
        if (value < 0.5) return mix(purple, red, (value - 0.25) * 4.0);
        if (value < 0.75) return mix(red, yellow, (value - 0.5) * 4.0);
        return mix(yellow, hot, (value - 0.75) * 4.0);
      }

      void main() {
        vec4 sampleColor = texture2D(uSampler, vTextureCoord);
        if (sampleColor.a <= 0.0) { gl_FragColor = vec4(0.0); return; }
        vec3 rgb = sampleColor.rgb / sampleColor.a;
        float luminance = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
        float value = clamp(pow(max(luminance, 0.0), 0.72) * gain, 0.0, 1.0);
        vec3 result;
        if (palette < 0.5) result = thermal(value);
        else if (palette < 1.5) {
          result = mix(vec3(0.005, 0.025, 0.008), vec3(0.3, 1.0, 0.38), value);
        }
        else {
          float fluorescence = smoothstep(0.48, 1.0, value);
          result = mix(vec3(0.055, 0.01, 0.14), vec3(0.49, 0.12, 0.9), value);
          result = mix(result, vec3(0.55, 0.95, 1.0), fluorescence);
        }
        gl_FragColor = vec4(result * sampleColor.a, sampleColor.a);
      }
    `;

/** V12 exposes VisionMode globally; V13 moved it into the foundry namespace. */
export function getVisionModeClass() {
    const namespaced = globalThis.foundry?.canvas?.perception?.VisionMode;
    if (namespaced) return namespaced;
    if (typeof VisionMode !== "undefined") return VisionMode;
    throw new Error("Foundry VisionMode API is unavailable.");
}

export function registerVisionModes() {
    const VisionMode = getVisionModeClass();
    for (const mode of Object.values(MODES)) {
        CONFIG.Canvas.visionModes[mode.id] = new VisionMode({
            id: mode.id,
            label: mode.label,
            tokenConfig: false,
            lighting: {
                background: {visibility: VisionMode.LIGHTING_VISIBILITY.REQUIRED},
                coloration: {visibility: VisionMode.LIGHTING_VISIBILITY.DISABLED},
                levels: {[VisionMode.LIGHTING_LEVELS.DIM]: VisionMode.LIGHTING_LEVELS.BRIGHT}
            },
            vision: {
                preferred: true,
                darkness: {adaptive: false},
                defaults: {attenuation: 0.1, brightness: 1, contrast: 0, saturation: 0}
            }
        });
    }
}

let filteredEnvironment;
let spectralFilter;
let previousFilterArea;
let appliedFilterArea;

export function clearSpectralFilter() {
    if (filteredEnvironment && !filteredEnvironment.destroyed) {
        filteredEnvironment.filters = (filteredEnvironment.filters ?? []).filter(filter => filter !== spectralFilter);
        if (filteredEnvironment.filterArea === appliedFilterArea) {
            filteredEnvironment.filterArea = previousFilterArea;
        }
    }
    spectralFilter?.destroy();
    spectralFilter = filteredEnvironment = previousFilterArea = appliedFilterArea = undefined;
}

/** Foundry places environment below visibility/fog and interface in v13. */
export function syncSpectralFilter() {
    const sceneCanvas = globalThis.canvas;
    const source = sceneCanvas?.visibility?.visionModeData?.source;
    const mode = source?.active && sceneCanvas.visibility.tokenVision
        ? Object.values(MODES).find(mode => mode.id === source.visionMode?.id) : null;
    const environment = sceneCanvas?.environment;
    if (!mode || !environment || environment.destroyed) {
        clearSpectralFilter();
        return;
    }
    if (filteredEnvironment !== environment) {
        clearSpectralFilter();
        filteredEnvironment = environment;
        previousFilterArea = environment.filterArea;
        appliedFilterArea = sceneCanvas.app.renderer.screen;
        environment.filterArea = appliedFilterArea;
        spectralFilter = new PIXI.Filter(undefined, SPECTRAL_FRAGMENT, {palette: mode.palette, gain: 1.25});
    }
    spectralFilter.uniforms.palette = mode.palette;
    // Keep other filters, place our palette last, and never stack our own filter.
    environment.filters = [...(environment.filters ?? []).filter(filter => filter !== spectralFilter), spectralFilter];
}
