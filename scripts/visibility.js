import {MODES, MODULE_ID} from "./core.js";

const WRAPPED = Symbol("spectral-vision.visibility");

/** A target's spectrum is independent of its own vision mode and token disposition. */
export function targetSpectrum(target) {
    const document = target?.document ?? target;
    const value = document?.flags?.[MODULE_ID]?.spectrum;
    return Object.hasOwn(MODES, value) ? value : null;
}

export function isGMOverview() {
    return game.user.isGM && !(canvas.tokens?.controlled ?? []).some(token => token.hasSight);
}

export function sourceMatchesSpectrum(source, spectrum) {
    return source.active && !source.isBlinded && source.visionMode?.id === MODES[spectrum]?.id;
}

/** Reuse core detection tests, but only from observers with the matching spectrum.
 * Testing "any matching observer AND any visible observer" would leak through walls.
 */
export function testSpectrumVisibility(visibility, point, options, spectrum) {
    const target = options.object;
    if (target && ("detectionFilter" in target)) target.detectionFilter = null;
    const rect = canvas.dimensions.sceneRect;
    const inside = rect.contains(point.x, point.y);
    const sources = [...canvas.effects.visionSources.values()].filter(source =>
        sourceMatchesSpectrum(source, spectrum) && rect.contains(source.x, source.y) === inside);
    if (!sources.length) return false;
    const config = visibility._createVisibilityTestConfig(point, options);
    const modes = CONFIG.Canvas.detectionModes;
    for (const source of sources) {
        for (const id of ["basicSight", "lightPerception"]) {
            const settings = source.object.document.detectionModes.find(mode => mode.id === id);
            if (settings && modes[id]?.testVisibility(source, settings, config)) return true;
        }
    }
    for (const source of sources) {
        for (const settings of source.object.document.detectionModes) {
            if (["basicSight", "lightPerception"].includes(settings.id)) continue;
            const mode = modes[settings.id];
            if (!mode?.testVisibility(source, settings, config)) continue;
            if (target && ("detectionFilter" in target)) {
                target.detectionFilter = mode.constructor.getDetectionFilter();
            }
            return true;
        }
    }
    return false;
}

export function installSpectralVisibility() {
    const visibilityPrototype = CONFIG.Canvas.groups?.visibility?.groupClass?.prototype;
    const originalTest = visibilityPrototype?.testVisibility;
    if (typeof originalTest === "function" && !originalTest[WRAPPED]) {
        const wrapped = function (point, options = {}) {
            const spectrum = targetSpectrum(options.object);
            if (!spectrum || isGMOverview()) return originalTest.call(this, point, options);
            // Respect additional restrictions installed by the system or earlier modules.
            if (!originalTest.call(this, point, options)) return false;
            return testSpectrumVisibility(this, point, options, spectrum);
        };
        Object.defineProperty(wrapped, WRAPPED, {value: true});
        visibilityPrototype.testVisibility = wrapped;
    }

    const tokenPrototype = CONFIG.Token.objectClass?.prototype;
    let owner = tokenPrototype;
    let descriptor;
    while (owner && !(descriptor = Object.getOwnPropertyDescriptor(owner, "isVisible"))) owner = Object.getPrototypeOf(owner);
    if (!descriptor?.get || descriptor.get[WRAPPED]) return;
    const originalGet = descriptor.get;
    const wrappedGet = function () {
        const spectrum = targetSpectrum(this);
        if (!spectrum || isGMOverview() || this.controlled || this.vision?.active) return originalGet.call(this);
        // Core skips all perception tests when token vision is off. Spectral targets
        // still require a matching observer, while the GM can use the overview.
        if (!canvas.visibility.tokenVision) {
            this.detectionFilter = null;
            return false;
        }
        return originalGet.call(this);
    };
    Object.defineProperty(wrappedGet, WRAPPED, {value: true});
    Object.defineProperty(tokenPrototype, "isVisible", {...descriptor, get: wrappedGet});
}

export async function setTargetSpectrum(target, spectrum = null) {
    if (!game.user.isGM) throw new Error(game.i18n.localize("SPECTRAL.Visibility.GMOnly"));
    if (spectrum !== null && spectrum !== "" && !Object.hasOwn(MODES, spectrum)) {
        throw new Error(`Unknown target spectrum: ${spectrum}`);
    }
    const document = target?.document ?? target;
    if (document?.documentName !== "Token") throw new Error(game.i18n.localize("SPECTRAL.NoActor"));
    if (spectrum === null || spectrum === "") {
        return document.update({[`flags.${MODULE_ID}.-=spectrum`]: null});
    }
    return document.update({[`flags.${MODULE_ID}.spectrum`]: spectrum});
}

export function spectrumConfigSection(root) {
    const tab = root?.querySelector('.tab[data-group="main"][data-tab="vision"]')
        ?? root?.querySelector('.tab[data-tab="vision"]');
    if (!tab) return null;
    // V12 nests Basic/Detection/Advanced tabs below the main Vision tab. V13
    // renders those sections as fieldsets directly in the main Vision tab.
    return tab.querySelector('.tab[data-group="vision"][data-tab="basic"]')
        ?? tab.querySelector("fieldset")
        ?? tab;
}

/** Native TokenConfig form persists the flag, also for prototype tokens. */
export function renderSpectrumConfig(app, html) {
    if (!game.user.isGM) return;
    const root = html?.querySelector ? html : html?.[0];
    if (!root || root.querySelector("[data-spectral-vision-spectrum]")) return;
    // Both navigation buttons and tab panels carry data-tab. Restrict the
    // selector to the panel, otherwise the whole field is inserted into a tab
    // button and breaks the TokenConfig layout.
    const section = spectrumConfigSection(root);
    if (!section) return;
    const document = root.ownerDocument;
    const group = document.createElement("div");
    group.className = "form-group";
    group.dataset.spectralVisionSpectrum = "";
    const label = document.createElement("label");
    label.textContent = game.i18n.localize("SPECTRAL.Visibility.Label");
    const fields = document.createElement("div");
    fields.className = "form-fields";
    const select = document.createElement("select");
    select.name = `flags.${MODULE_ID}.spectrum`;
    select.id = `${app.id}-spectral-vision-spectrum`;
    label.htmlFor = select.id;
    for (const [value, key] of [["", "SPECTRAL.Visibility.Normal"], ...Object.entries(MODES).map(([key, mode]) => [key, mode.label])]) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = game.i18n.localize(key);
        select.append(option);
    }
    select.value = targetSpectrum(app.token ?? app.document) ?? "";
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = game.i18n.localize("SPECTRAL.Visibility.Hint");
    fields.append(select);
    group.append(label, fields, hint);
    section.append(group);
}
