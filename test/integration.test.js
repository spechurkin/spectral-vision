import test from "node:test";
import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import {createEffectData} from "../scripts/core.js";

const hooks = new Map();
globalThis.Hooks = {
    once: (name, fn) => hooks.set(name, [...(hooks.get(name) ?? []), fn]),
    on: (name, fn) => hooks.set(name, [...(hooks.get(name) ?? []), fn])
};
const fire = name => {
    for (const fn of hooks.get(name) ?? []) fn();
};
const settings = new Map();
const module = {};
globalThis.game = {
    settings: {register: (id, key, data) => settings.set(key, data.default), get: (id, key) => settings.get(key)},
    i18n: {localize: key => key},
    modules: new Map([["spectral-vision", module]])
};

class LegacyVisionMode {
    static LIGHTING_VISIBILITY = {REQUIRED: 2, DISABLED: 0};
    static LIGHTING_LEVELS = {DIM: 1, BRIGHT: 2};

    constructor(data) {
        Object.assign(this, data);
    }
}

// Foundry V12 exposes this class as a legacy global, before the V13 canvas namespace.
globalThis.VisionMode = LegacyVisionMode;
globalThis.foundry = {canvas: {}};

class TokenDocument {
    constructor(actor) {
        this.actor = actor;
        this._source = {
            sight: {enabled: true, range: 7, visionMode: "basic", angle: 90},
            detectionModes: [{id: "basicSight", enabled: true, range: 7}]
        };
        this.reset();
    }

    reset() {
        Object.assign(this, structuredClone(this._source));
        this.prepareData();
    }

    prepareData() {
        this.prepareDerivedData();
    }

    prepareDerivedData() {
        this.systemWasCalled = true;
    }
}

globalThis.CONFIG = {Token: {documentClass: TokenDocument}, statusEffects: [{id: "blind"}], Canvas: {visionModes: {}}};
globalThis.canvas = {
    ready: true, tokens: {placeables: []}, perception: {
        update() {
        }
    }
};
await import("../scripts/main.js");
fire("init");
fire("setup");

function makeActor() {
    let id = 0;
    const actor = {
        documentName: "Actor", isOwner: true, effects: [],
        get appliedEffects() {
            return this.effects.filter(effect => effect.active);
        },
        async createEmbeddedDocuments(type, data) {
            const created = data.map(source => ({
                ...structuredClone(source), id: String(++id),
                get active() {
                    return !this.disabled && !this.isSuppressed;
                },
                async update(update) {
                    if ("disabled" in update) this.disabled = update.disabled;
                    if (update["flags.spectral-vision"]) Object.assign(this.flags["spectral-vision"], update["flags.spectral-vision"]);
                    if ("flags.spectral-vision.-=range" in update) delete this.flags["spectral-vision"].range;
                }
            }));
            this.effects.push(...created);
            return created;
        },
        async deleteEmbeddedDocuments(type, ids) {
            this.effects = this.effects.filter(effect => !ids.includes(effect.id));
        }
    };
    return actor;
}

test("initialization adds three statuses without removing core statuses", () => {
    assert.equal(CONFIG.statusEffects.length, 4);
    assert.equal(Object.keys(CONFIG.Canvas.visionModes).length, 3);
    assert.equal(settings.get("greenRange"), 18);
    for (const mode of Object.values(CONFIG.Canvas.visionModes)) {
        assert.equal(mode.tokenConfig, false);
        assert.equal(mode.canvas, undefined, "no palette below the uncolored vision overlays");
    }
});

test("world mode priorities select vision in prepared tokens and the API", async () => {
    const actor = makeActor();
    await actor.createEmbeddedDocuments("ActiveEffect", [
        createEffectData("infrared", undefined, {priority: 10}), createEffectData("green")
    ]);
    const token = new TokenDocument(actor);
    assert.equal(token.sight.visionMode, "spectral-vision-ir");
    try {
        settings.set("greenPriority", 1);
        token.reset();
        assert.equal(token.sight.visionMode, "spectral-vision-green");
        assert.equal(module.api.getVision(actor).mode, "green");
        actor.effects[1].disabled = true;
        token.reset();
        assert.equal(token.sight.visionMode, "spectral-vision-ir");
    } finally {
        settings.set("greenPriority", 0);
    }
});

test("statuses survive a system replacing its status list after init", () => {
    const original = CONFIG.statusEffects;
    try {
        CONFIG.statusEffects = [{id: "blind"}, {id: "system-condition"}];
        fire("ready");
        assert.deepEqual(CONFIG.statusEffects.map(status => status.id), [
            "blind", "system-condition", "spectral-vision-ir", "spectral-vision-green", "spectral-vision-uv"
        ]);
        fire("ready");
        assert.equal(CONFIG.statusEffects.length, 5, "repeated registration must not duplicate statuses");
    } finally {
        CONFIG.statusEffects = original;
    }
});

test("effect lifecycle restores current source; linked tokens share effects; unlinked stay independent", async () => {
    const actor = makeActor();
    const linkedA = new TokenDocument(actor);
    const linkedB = new TokenDocument(actor);
    const unlinked = new TokenDocument(makeActor());
    const before = structuredClone(linkedA._source);
    await module.api.setVision(actor, "infrared", {range: 25});
    for (const token of [linkedA, linkedB, unlinked]) token.reset();
    assert.equal(linkedA.sight.visionMode, "spectral-vision-ir");
    assert.equal(linkedB.sight.range, 25);
    assert.equal(unlinked.sight.visionMode, "basic");
    assert.deepEqual(linkedA._source, before);
    assert.equal(linkedA.systemWasCalled, true);
    actor.effects[0].disabled = true;
    linkedA.reset();
    assert.equal(linkedA.sight.visionMode, "basic");
    actor.effects[0].disabled = false;
    linkedA.reset();
    assert.equal(linkedA.sight.visionMode, "spectral-vision-ir");
    linkedA._source.sight.range = 11;
    linkedA._source.sight.visionMode = "darkvision";
    await module.api.clearVision(actor);
    linkedA.reset();
    assert.equal(linkedA.sight.range, 11);
    assert.equal(linkedA.sight.visionMode, "darkvision");
});

test("setVision chooses one effect, reenables disabled effects and clears old range overrides", async () => {
    const actor = makeActor();
    await module.api.setVision(actor, "infrared", {range: 30});
    actor.effects[0].disabled = true;
    await module.api.setVision(actor, "infrared");
    assert.equal(actor.effects.length, 1);
    assert.equal(actor.effects[0].disabled, false);
    assert.equal(actor.effects[0].flags["spectral-vision"].range, undefined);
    await actor.createEmbeddedDocuments("ActiveEffect", [createEffectData("ultraviolet")]);
    await module.api.setVision(actor, "green");
    assert.equal(actor.effects.length, 1);
    assert.equal(module.api.getVision(actor).mode, "green");
});

test("rapid toggles are serialized; unrelated effects remain", async () => {
    const actor = makeActor();
    await actor.createEmbeddedDocuments("ActiveEffect", [{name: "Poisoned", flags: {}}]);
    await Promise.all([module.api.toggleVision(actor, "green"), module.api.toggleVision(actor, "green")]);
    assert.equal(module.api.getVision(actor), null);
    assert.equal(actor.effects.length, 1);
    assert.equal(actor.effects[0].name, "Poisoned");
});

test("failed creation leaves current effect intact and queue recovers", async () => {
    const actor = makeActor();
    await module.api.setVision(actor, "green");
    const create = actor.createEmbeddedDocuments;
    actor.createEmbeddedDocuments = async () => {
        throw new Error("Server rejected creation");
    };
    await assert.rejects(module.api.setVision(actor, "infrared"));
    assert.equal(module.api.getVision(actor).mode, "green");
    actor.createEmbeddedDocuments = create;
    await module.api.setVision(actor, "ultraviolet");
    assert.equal(module.api.getVision(actor).mode, "ultraviolet");
});

test("permissions and invalid input cause no actor writes", () => {
    const actor = makeActor();
    actor.isOwner = false;
    assert.throws(() => module.api.setVision(actor, "green"));
    assert.throws(() => module.api.clearVision(actor));
    assert.throws(() => module.api.setVision(null, "green"));
    actor.isOwner = true;
    assert.throws(() => module.api.setVision(actor, "green", {range: -2}));
    assert.equal(actor.effects.length, 0);
});

test("effect hooks refresh sources on this client after data preparation", async () => {
    const actor = makeActor();
    const document = new TokenDocument(actor);
    const seen = [];
    canvas.tokens.placeables = [{
        document, initializeVisionSource() {
            seen.push(document.sight.visionMode);
        }
    }];
    await module.api.setVision(actor, "green");
    fire("createActiveEffect");
    await new Promise(resolve => setTimeout(resolve, 15));
    await module.api.clearVision(actor);
    fire("deleteActiveEffect");
    await new Promise(resolve => setTimeout(resolve, 15));
    assert.deepEqual(seen, ["spectral-vision-green", "basic"]);
    canvas.tokens.placeables = [];
});

test("manifest resources exist and English/Russian localization keys match", () => {
    const manifest = JSON.parse(readFileSync(new URL("../module.json", import.meta.url)));
    const packageData = JSON.parse(readFileSync(new URL("../package.json", import.meta.url)));
    assert.deepEqual(manifest.compatibility, {minimum: "12", verified: "13.351", maximum: "13"});
    assert.ok(["[version]", packageData.version].includes(manifest.version));
    for (const path of [...manifest.esmodules, ...manifest.languages.map(lang => lang.path), manifest.license]) {
        assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), path);
    }
    const keys = (object, prefix = "") => Object.entries(object).flatMap(([key, value]) =>
        typeof value === "object" ? keys(value, `${prefix}${key}.`) : [`${prefix}${key}`]);
    const en = keys(JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url))));
    const ru = keys(JSON.parse(readFileSync(new URL("../lang/ru.json", import.meta.url))));
    assert.deepEqual(en.sort(), ru.sort());
    for (const status of CONFIG.statusEffects.slice(1)) {
        assert.ok(en.includes(status.name));
        assert.ok(existsSync(new URL(`../${status.img.replace("modules/spectral-vision/", "")}`, import.meta.url)));
    }
});
