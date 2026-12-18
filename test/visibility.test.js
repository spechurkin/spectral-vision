import test from "node:test";
import assert from "node:assert/strict";
import {
    installSpectralVisibility,
    setTargetSpectrum,
    sourceMatchesSpectrum,
    spectrumConfigSection,
    targetSpectrum
} from "../scripts/visibility.js";
import {MODES} from "../scripts/core.js";

function fixture() {
    const tested = [];

    class Visibility {
        testVisibility(point, {object} = {}) {
            return object?.coreVisible !== false;
        }

        _createVisibilityTestConfig(point, {object}) {
            return {object, tests: [{point, los: new Map()}]};
        }
    }

    class Token {
        constructor(spectrum) {
            this.document = {flags: {"spectral-vision": {spectrum}}, hidden: false, documentName: "Token"};
            this.mesh = {};
            this.coreVisible = true;
            this.center = {x: 10, y: 10};
        }

        get isVisible() {
            this.detectionFilter = null;
            if (this.document.hidden && !game.user.isGM) return false;
            if (!canvas.visibility.tokenVision || this.controlled || this.vision?.active) return true;
            return canvas.visibility.testVisibility(this.center, {object: this});
        }

        _refreshVisibility() {
            this.visible = this.isVisible;
            this.mesh.visible = this.visible;
        }
    }

    class Detector {
        static getDetectionFilter() {
            return "special-outline";
        }

        testVisibility(source, settings) {
            tested.push(source);
            return settings.enabled && source.lineOfSight && source.inRange;
        }
    }

    globalThis.game = {user: {isGM: false}, i18n: {localize: key => key}};
    globalThis.CONFIG = {
        Token: {objectClass: Token}, Canvas: {
            groups: {visibility: {groupClass: Visibility}},
            detectionModes: {basicSight: new Detector(), lightPerception: new Detector(), special: new Detector()}
        }
    };
    globalThis.canvas = {
        visibility: new Visibility(), tokens: {controlled: []},
        effects: {visionSources: new Map()}, dimensions: {sceneRect: {contains: (x, y) => x >= 0 && y >= 0}}
    };
    canvas.visibility.tokenVision = true;
    installSpectralVisibility();
    const add = (mode, extra = {}) => {
        const source = {
            active: true, isBlinded: false, visionMode: {id: MODES[mode]?.id ?? "basic"},
            x: 1, y: 1, lineOfSight: true, inRange: true,
            object: {document: {detectionModes: [{id: "basicSight", enabled: true, range: 18}]}}, ...extra
        };
        canvas.effects.visionSources.set(String(canvas.effects.visionSources.size), source);
        return source;
    };
    return {Token, add, tested};
}

test("all spectrum combinations: only a matching observer sees marked targets", () => {
    for (const observer of [null, ...Object.keys(MODES)]) {
        for (const spectrum of [null, ...Object.keys(MODES)]) {
            const {Token, add} = fixture();
            add(observer);
            const token = new Token(spectrum);
            token._refreshVisibility();
            const expected = spectrum === null || spectrum === observer;
            assert.equal(token.visible, expected, `${observer} looking at ${spectrum}`);
            assert.equal(token.mesh.visible, expected, "both display container and primary mesh are hidden");
        }
    }
});

test("matching spectrum behind a wall cannot borrow another observer's line of sight", () => {
    const {Token, add, tested} = fixture();
    const ir = add("infrared", {lineOfSight: false});
    const uv = add("ultraviolet");
    const token = new Token("infrared");
    assert.equal(token.isVisible, false);
    assert.ok(tested.includes(ir));
    assert.ok(!tested.includes(uv), "wrong-spectrum observer never enters the restricted detection pass");
    ir.lineOfSight = true;
    assert.equal(token.isVisible, true);
});

test("range, blindness, inactive sources and core invisibility restrictions are respected", () => {
    const {Token, add} = fixture();
    const source = add("green");
    const token = new Token("green");
    for (const [key, value] of [["inRange", false], ["isBlinded", true], ["active", false]]) {
        const previous = source[key];
        source[key] = value;
        assert.equal(token.isVisible, false, key);
        source[key] = previous;
    }
    token.coreVisible = false;
    assert.equal(token.isVisible, false);
    token.coreVisible = true;
    token.document.hidden = true;
    assert.equal(token.isVisible, false);
});

test("spectrum also gates special detection and clears stale detection outlines", () => {
    const {Token, add} = fixture();
    const source = add("ultraviolet", {object: {document: {detectionModes: [{id: "special", enabled: true}]}}});
    const token = new Token("green");
    token.detectionFilter = "stale";
    assert.equal(token.isVisible, false);
    assert.equal(token.detectionFilter, null);
    source.visionMode.id = MODES.green.id;
    assert.equal(token.isVisible, true);
    assert.equal(token.detectionFilter, "special-outline");
});

test("GM overview sees targets, GM token POV obeys spectra, and controlled self stays visible", () => {
    const {Token, add} = fixture();
    game.user.isGM = true;
    const token = new Token("infrared");
    assert.equal(token.isVisible, true);
    canvas.tokens.controlled.push({hasSight: true});
    add("ultraviolet");
    assert.equal(token.isVisible, false);
    token.controlled = true;
    assert.equal(token.isVisible, true);
});

test("no matching observer or scene without token vision does not reveal marked targets", () => {
    const {Token} = fixture();
    assert.equal(new Token("green").isVisible, false);
    canvas.visibility.tokenVision = false;
    assert.equal(new Token("green").isVisible, false);
    assert.equal(new Token(null).isVisible, true);
    game.user.isGM = true;
    assert.equal(new Token("green").isVisible, true);
});

test("outside-scene sources cannot reveal an inside-scene target; repeated installation is safe", () => {
    const {Token, add} = fixture();
    add("green", {x: -5});
    installSpectralVisibility();
    assert.equal(new Token("green").isVisible, false);
});

test("target flag is independent of target vision and API validates writes", async () => {
    const {Token} = fixture();
    const token = new Token("green");
    token.document.sight = {visionMode: MODES.ultraviolet.id};
    assert.equal(targetSpectrum(token), "green");
    await assert.rejects(setTargetSpectrum(token, "infrared"));
    game.user.isGM = true;
    await assert.rejects(setTargetSpectrum(token, "unknown"));
    const writes = [];
    token.document.update = async data => writes.push(data);
    await setTargetSpectrum(token, "infrared");
    await setTargetSpectrum(token, null);
    assert.deepEqual(writes, [{"flags.spectral-vision.spectrum": "infrared"}, {"flags.spectral-vision.-=spectrum": null}]);
    assert.equal(token.document.sight.visionMode, MODES.ultraviolet.id);
    assert.equal(sourceMatchesSpectrum({active: true, visionMode: {id: "basic"}}, "green"), false);
});

test("spectrum config targets the V12 basic subtab and the V13 primary fieldset", () => {
    const basic = {};
    const disabledDetectionFieldset = {};
    const v12Tab = {querySelector: selector => selector.includes('data-tab="basic"') ? basic : disabledDetectionFieldset};
    const v12Root = {querySelector: selector => selector.includes('data-group="main"') ? v12Tab : null};
    assert.equal(spectrumConfigSection(v12Root), basic);

    const primaryFieldset = {};
    const v13Tab = {querySelector: selector => selector === "fieldset" ? primaryFieldset : null};
    const v13Root = {querySelector: selector => selector === '.tab[data-tab="vision"]' ? v13Tab : null};
    assert.equal(spectrumConfigSection(v13Root), primaryFieldset);
    assert.equal(spectrumConfigSection({querySelector: () => null}), null);
});
