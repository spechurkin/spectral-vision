import {applyVision, createEffectData, effectMode, MODES, MODULE_ID, resolveVision} from "./core.js";
import {clearSpectralFilter, registerVisionModes, syncSpectralFilter} from "./vision.js";
import {installStatusHUD, registerStatusEffects} from "./statuses.js";
import {installSpectralVisibility, renderSpectrumConfig, setTargetSpectrum, targetSpectrum} from "./visibility.js";

let refreshTimer;
const actorQueues = new WeakMap();

/** All clients recalculate locally from replicated effects, including synthetic actors. */
export function refreshVision() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
        if (!canvas?.ready) return;
        for (const token of canvas.tokens.placeables) {
            // In v13 prepareData() alone does not restore fields from _source.
            // reset() reinitializes them and invokes the full preparation lifecycle.
            token.document.reset();
            token.initializeVisionSource();
        }
        canvas.perception.update({initializeVisionModes: true, refreshVision: true, refreshLighting: true});
    }, 0);
}

function actorFrom(target) {
    const actor = target?.documentName === "Actor" ? target : (target?.actor ?? target?.document?.actor);
    if (!actor) throw new Error(game.i18n.localize("SPECTRAL.NoActor"));
    if (!actor.isOwner) throw new Error(game.i18n.localize("SPECTRAL.NoPermission"));
    return actor;
}

function enqueue(actor, operation) {
    const next = (actorQueues.get(actor) ?? Promise.resolve()).catch(() => {
    }).then(operation);
    actorQueues.set(actor, next);
    void next.finally(() => {
        if (actorQueues.get(actor) === next) actorQueues.delete(actor);
    }).catch(() => {
    });
    return next;
}

/** API toggles Actor-owned effects; transferred item effects stay under item control. */
function setVision(target, mode, options = {}) {
    const actor = actorFrom(target);
    const data = mode === null ? null : createEffectData(mode, key => game.i18n.localize(key), options);
    return enqueue(actor, async () => {
        const effects = [...actor.effects].filter(effect => effectMode(effect));
        if (data) {
            const existing = effects.find(effect => effectMode(effect) === mode);
            // Create/enable first: a failed creation cannot silently remove current vision.
            if (existing) await existing.update({
                disabled: false, [`flags.${MODULE_ID}`]: data.flags[MODULE_ID],
                ...(options.range === undefined ? {[`flags.${MODULE_ID}.-=range`]: null} : {})
            });
            else await actor.createEmbeddedDocuments("ActiveEffect", [data]);
            const otherIds = effects.filter(effect => effect !== existing).map(effect => effect.id);
            if (otherIds.length) await actor.deleteEmbeddedDocuments("ActiveEffect", otherIds);
        } else if (effects.length) {
            await actor.deleteEmbeddedDocuments("ActiveEffect", effects.map(effect => effect.id));
        }
    });
}

function toggleVision(target, mode, options = {}) {
    const actor = actorFrom(target);
    if (!Object.hasOwn(MODES, mode)) throw new Error(`Unknown spectral vision mode: ${mode}`);
    // Resolve inside the same actor queue so rapid repeated clicks are serialized.
    return enqueue(actor, async () => {
        const active = [...actor.effects].filter(effect => effectMode(effect) === mode && effect.active);
        if (active.length) return actor.deleteEmbeddedDocuments("ActiveEffect", active.map(effect => effect.id));
        return actor.createEmbeddedDocuments("ActiveEffect", [createEffectData(mode, key => game.i18n.localize(key), options)]);
    });
}

function configuredVision(actor) {
    const priorities = Object.fromEntries(Object.keys(MODES).map(key =>
        [key, game.settings.get(MODULE_ID, `${key}Priority`)]));
    return resolveVision(actor, priorities);
}

Hooks.once("init", () => {
    for (const key of Object.keys(MODES)) {
        game.settings.register(MODULE_ID, `${key}Priority`, {
            name: `SPECTRAL.Settings.${key}Priority`,
            hint: "SPECTRAL.Settings.PriorityHint",
            scope: "world", config: true, type: Number, default: 0, onChange: refreshVision
        });
        game.settings.register(MODULE_ID, `${key}Range`, {
            name: `SPECTRAL.Settings.${key}Range`,
            hint: "SPECTRAL.Settings.RangeHint",
            scope: "world", config: true, type: Number, default: 18,
            range: {min: 0, max: 1000, step: 1}, onChange: refreshVision
        });
    }
    registerStatusEffects();
    registerVisionModes();
    game.modules.get(MODULE_ID).api = Object.freeze({
        modes: MODES, setVision, toggleVision, setTargetSpectrum, getTargetSpectrum: targetSpectrum,
        clearVision: target => setVision(target, null),
        createEffectData: (mode, options) => createEffectData(mode, key => game.i18n.localize(key), options),
        getVision: target => configuredVision(target?.documentName === "Actor" ? target : target?.actor ?? target?.document?.actor),
        refresh: refreshVision
    });
});

Hooks.once("setup", () => {
    installSpectralVisibility();
    registerStatusEffects();
    installStatusHUD();
    const prototype = CONFIG.Token.documentClass.prototype;
    const original = prototype.prepareDerivedData;
    prototype.prepareDerivedData = function (...args) {
        const result = original.apply(this, args);
        const selection = configuredVision(this.actor);
        if (selection) applyVision(this, selection, game.settings.get(MODULE_ID, `${selection.mode}Range`));
        return result;
    };
});

Hooks.once("ready", () => {
    installSpectralVisibility();
    registerStatusEffects();
    installStatusHUD();
});

for (const event of ["initializeVisionMode", "lightingRefresh", "sightRefresh", "canvasReady"]) {
    Hooks.on(event, syncSpectralFilter);
}
Hooks.on("canvasTearDown", clearSpectralFilter);
Hooks.on("canvasReady", installSpectralVisibility);
Hooks.on("renderTokenConfig", renderSpectrumConfig);
Hooks.on("renderPrototypeTokenConfig", renderSpectrumConfig);

// Deferred refresh runs after document preparation and embedded-document propagation.
for (const event of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect",
    "updateActor", "createItem", "updateItem", "deleteItem", "updateToken", "canvasReady"]) {
    Hooks.on(event, refreshVision);
}
