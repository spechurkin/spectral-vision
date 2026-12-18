import test from "node:test";
import assert from "node:assert/strict";
import {applyVision, createEffectData, effectMode, MODES, resolveVision} from "../scripts/core.js";

function effect(mode, options = {}) {
    return {...createEffectData(mode), active: true, ...options};
}

test("all three effects resolve via flags and standard HUD statuses", () => {
    for (const [mode, config] of Object.entries(MODES)) {
        assert.equal(effectMode(effect(mode)), mode);
        assert.equal(effectMode({statuses: new Set([config.id])}), mode);
        assert.equal(effectMode({statuses: [config.id]}), mode);
    }
    assert.equal(effectMode({flags: {"spectral-vision": {mode: "toString"}}}), null);
    assert.equal(effectMode({statuses: new Set(["blind"])}), null);
});

test("disabled, suppressed and inactive effects never provide vision", () => {
    const actor = {
        appliedEffects: [effect("infrared", {disabled: true}),
            effect("green", {isSuppressed: true}), effect("ultraviolet", {active: false})]
    };
    assert.equal(resolveVision(actor), null);
    assert.equal(resolveVision(null), null);
});

test("appliedEffects wins over raw effects, including transferred item effects", () => {
    assert.equal(resolveVision({effects: [effect("infrared")], appliedEffects: []}), null);
    assert.equal(resolveVision({effects: [], appliedEffects: [effect("green")]}).mode, "green");
});

test("stacking has deterministic priority and fallback when winner is disabled", () => {
    const uv = effect("ultraviolet", {flags: {"spectral-vision": {mode: "ultraviolet", priority: 10, range: 24}}});
    const ir = effect("infrared");
    const green = effect("green");
    const actor = {appliedEffects: [green, uv, ir]};
    assert.equal(resolveVision(actor).mode, "ultraviolet");
    assert.equal(resolveVision(actor).range, 24);
    uv.disabled = true;
    assert.equal(resolveVision(actor).mode, "infrared");
    actor.appliedEffects.reverse();
    assert.equal(resolveVision(actor).mode, "infrared");
});

test("invalid effect ranges fall back and zero remains a valid explicit radius", () => {
    for (const range of [NaN, Infinity, -1, "24", null]) {
        const actor = {appliedEffects: [effect("green", {flags: {"spectral-vision": {mode: "green", range}}})]};
        assert.equal(resolveVision(actor).range, null);
    }
    const actor = {appliedEffects: [effect("green", {flags: {"spectral-vision": {mode: "green", range: 0}}})]};
    assert.equal(resolveVision(actor).range, 0);
});

test("sight and basic detection range agree while angle and other detectors survive", () => {
    const document = {
        sight: {enabled: true, range: 5, visionMode: "basic", angle: 120},
        detectionModes: [{id: "basicSight", range: 5, enabled: false}, {id: "seeAll", range: 42, enabled: true}]
    };
    applyVision(document, {mode: "green", range: 30}, 18);
    assert.equal(document.sight.range, 30);
    assert.equal(document.sight.visionMode, MODES.green.id);
    assert.equal(document.sight.angle, 120);
    assert.deepEqual(document.detectionModes, [{id: "basicSight", range: 30, enabled: false},
        {id: "seeAll", range: 42, enabled: true}]);
});

test("disabled sight remains disabled and a zero range is not replaced by default", () => {
    const document = {sight: {enabled: false, range: 0}, detectionModes: []};
    const original = structuredClone(document);
    assert.equal(applyVision(document, {mode: "infrared", range: 20}, 18), false);
    assert.deepEqual(document, original);
    document.sight.enabled = true;
    applyVision(document, {mode: "infrared", range: 0}, 18);
    assert.equal(document.sight.range, 0);
    assert.deepEqual(document.detectionModes, [{id: "basicSight", enabled: true, range: 0}]);
});

test("no selection does not modify prepared data", () => {
    const document = {sight: {enabled: true, range: 120}, detectionModes: []};
    const original = structuredClone(document);
    assert.equal(applyVision(document, null, 18), false);
    assert.deepEqual(document, original);
});

test("effect API validates values and does not share mutable data", () => {
    assert.throws(() => createEffectData("unknown"));
    assert.throws(() => createEffectData("constructor"));
    for (const range of [-1, Infinity, NaN, "18"]) assert.throws(() => createEffectData("green", undefined, {range}));
    assert.throws(() => createEffectData("green", undefined, {priority: Infinity}));
    const first = createEffectData("green", key => `translated:${key}`, {range: 0});
    assert.equal(first.name, "translated:SPECTRAL.Green");
    first.flags["spectral-vision"].mode = "infrared";
    assert.equal(createEffectData("green").flags["spectral-vision"].mode, "green");
});
