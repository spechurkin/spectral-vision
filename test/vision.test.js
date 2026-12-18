import test from "node:test";
import assert from "node:assert/strict";
import {clearSpectralFilter, getVisionModeClass, registerVisionModes, syncSpectralFilter} from "../scripts/vision.js";

test("vision mode registration supports V12 globals and V13 namespaces", () => {
    const LegacyVisionMode = class {
        static LIGHTING_VISIBILITY = {REQUIRED: 2, DISABLED: 0};
        static LIGHTING_LEVELS = {DIM: 1, BRIGHT: 2};

        constructor(data) {
            Object.assign(this, data);
        }
    };
    const NamespacedVisionMode = class extends LegacyVisionMode {
    };
    const previousFoundry = globalThis.foundry;
    const previousVisionMode = globalThis.VisionMode;
    const previousConfig = globalThis.CONFIG;
    try {
        globalThis.VisionMode = LegacyVisionMode;
        globalThis.foundry = {canvas: {}};
        globalThis.CONFIG = {Canvas: {visionModes: {}}};
        assert.equal(getVisionModeClass(), LegacyVisionMode);
        registerVisionModes();
        assert.equal(Object.keys(CONFIG.Canvas.visionModes).length, 3);
        assert.ok(Object.values(CONFIG.Canvas.visionModes).every(mode => mode instanceof LegacyVisionMode));

        foundry.canvas.perception = {VisionMode: NamespacedVisionMode};
        CONFIG.Canvas.visionModes = {};
        assert.equal(getVisionModeClass(), NamespacedVisionMode);
        registerVisionModes();
        assert.ok(Object.values(CONFIG.Canvas.visionModes).every(mode => mode instanceof NamespacedVisionMode));
    } finally {
        globalThis.foundry = previousFoundry;
        globalThis.VisionMode = previousVisionMode;
        globalThis.CONFIG = previousConfig;
    }
});

function fixture() {
    clearSpectralFilter();
    globalThis.PIXI = {
        Filter: class {
            constructor(vertex, fragment, uniforms) {
                this.uniforms = uniforms;
            }

            destroy() {
                this.destroyed = true;
            }
        }
    };
    const existingFilter = {};
    globalThis.canvas = {
        environment: {filters: [existingFilter], filterArea: {original: true}},
        visibility: {
            tokenVision: true,
            visionModeData: {source: {active: true, visionMode: {id: "spectral-vision-green"}}}
        },
        interface: {filters: []},
        app: {renderer: {screen: {width: 800, height: 600}}}
    };
    return {existingFilter, source: canvas.visibility.visionModeData.source};
}

test("palette applies once to the composed environment, leaving visibility and UI alone", () => {
    const {existingFilter} = fixture();
    syncSpectralFilter();
    const filter = canvas.environment.filters[1];
    syncSpectralFilter();
    assert.deepEqual(canvas.environment.filters, [existingFilter, filter]);
    assert.equal(filter.uniforms.palette, 1);
    assert.equal(canvas.environment.filterArea, canvas.app.renderer.screen);
    assert.deepEqual(canvas.interface.filters, []);
    assert.equal(canvas.visibility.filters, undefined);
    clearSpectralFilter();
});

test("changing mode reuses filter; normal or blinded vision removes it and restores filter area", () => {
    const {source, existingFilter} = fixture();
    const area = canvas.environment.filterArea;
    syncSpectralFilter();
    const filter = canvas.environment.filters[1];
    source.visionMode.id = "spectral-vision-uv";
    syncSpectralFilter();
    assert.equal(canvas.environment.filters[1], filter);
    assert.equal(filter.uniforms.palette, 2);
    source.visionMode.id = "blindness";
    syncSpectralFilter();
    assert.deepEqual(canvas.environment.filters, [existingFilter]);
    assert.equal(canvas.environment.filterArea, area);
    assert.equal(filter.destroyed, true);
});

test("inactive source and disabled token vision never color the GM overview", () => {
    const {source} = fixture();
    source.active = false;
    syncSpectralFilter();
    assert.equal(canvas.environment.filters.length, 1);
    source.active = true;
    canvas.visibility.tokenVision = false;
    syncSpectralFilter();
    assert.equal(canvas.environment.filters.length, 1);
});

test("scene change releases old filter without removing another module's filter or area", () => {
    fixture();
    syncSpectralFilter();
    const previous = canvas.environment;
    const filter = previous.filters[1];
    const externalArea = {changed: true};
    previous.filterArea = externalArea;
    canvas.environment = {filters: []};
    syncSpectralFilter();
    assert.equal(previous.filters.length, 1);
    assert.equal(previous.filterArea, externalArea);
    assert.equal(filter.destroyed, true);
    assert.equal(canvas.environment.filters.length, 1);
    clearSpectralFilter();
});
