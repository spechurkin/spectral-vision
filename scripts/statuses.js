import {MODES, MODULE_ID} from "./core.js";

const HUD_WRAPPER = Symbol("spectral-vision.statusChoices");

/** Systems may replace CONFIG.statusEffects during init/setup or from settings. */
export function registerStatusEffects() {
    const existing = new Set(CONFIG.statusEffects.map(status => status.id));
    for (const [key, mode] of Object.entries(MODES)) {
        if (existing.has(mode.id)) continue;
        CONFIG.statusEffects.push({
            id: mode.id,
            name: mode.label,
            img: `modules/${MODULE_ID}/icons/${key}.svg`,
            hud: true,
            flags: {[MODULE_ID]: {mode: key}}
        });
    }
}

/** Restore registrations before v13 reads the list, not after its HTML is rendered. */
export function installStatusHUD() {
    const prototype = CONFIG.Token.hudClass?.prototype;
    const original = prototype?._getStatusEffectChoices;
    if (typeof original !== "function" || original[HUD_WRAPPER]) return;
    const wrapped = function (...args) {
        registerStatusEffects();
        return original.apply(this, args);
    };
    Object.defineProperty(wrapped, HUD_WRAPPER, {value: true});
    prototype._getStatusEffectChoices = wrapped;
}
