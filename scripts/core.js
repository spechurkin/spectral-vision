export const MODULE_ID = "spectral-vision";
export const MODES = Object.freeze({
    infrared: Object.freeze({id: "spectral-vision-ir", label: "SPECTRAL.Infrared", palette: 0}),
    green: Object.freeze({id: "spectral-vision-green", label: "SPECTRAL.Green", palette: 1}),
    ultraviolet: Object.freeze({id: "spectral-vision-uv", label: "SPECTRAL.Ultraviolet", palette: 2})
});

export function effectMode(effect) {
    const explicit = effect.flags?.[MODULE_ID]?.mode;
    if (Object.hasOwn(MODES, explicit)) return explicit;
    return Object.keys(MODES).find(key => effect.statuses?.has?.(MODES[key].id)
        || effect.statuses?.includes?.(MODES[key].id)) ?? null;
}

/** Resolve without writes. Priority, then a stable mode order settle stacked effects. */
export function resolveVision(actor, modePriorities = {}) {
    if (!actor) return null;
    const effects = actor.appliedEffects ?? actor.effects ?? [];
    const candidates = [];
    for (const effect of effects) {
        if (effect.disabled || effect.isSuppressed || effect.active === false) continue;
        const mode = effectMode(effect);
        if (!mode) continue;
        const flags = effect.flags?.[MODULE_ID] ?? {};
        candidates.push({
            mode,
            modePriority: Number.isFinite(modePriorities[mode]) ? modePriorities[mode] : 0,
            priority: Number.isFinite(Number(flags.priority)) ? Number(flags.priority) : 0,
            range: typeof flags.range === "number" && Number.isFinite(flags.range) && flags.range >= 0
                ? flags.range : null,
            id: effect.uuid ?? effect.id ?? ""
        });
    }
    candidates.sort((a, b) => b.modePriority - a.modePriority
        || b.priority - a.priority
        || Object.keys(MODES).indexOf(a.mode) - Object.keys(MODES).indexOf(b.mode)
        || a.id.localeCompare(b.id));
    return candidates[0] ?? null;
}

/** Only modify prepared data. Never write _source or persist a snapshot. */
export function applyVision(document, selection, defaultRange) {
    if (!selection || !document.sight?.enabled) return false;
    const configuredRange = Number.isFinite(defaultRange) && defaultRange >= 0 ? defaultRange : 18;
    const range = selection.range ?? configuredRange;
    Object.assign(document.sight, {
        visionMode: MODES[selection.mode].id,
        range,
        color: null,
        attenuation: 0.1,
        brightness: 1,
        contrast: 0,
        saturation: 0
    });
    // Keep unrelated detection modes, including their enabled state.
    // Basic sight must match the new radius or tokens disappear inside the visible map.
    const basic = document.detectionModes.find(mode => mode.id === "basicSight");
    if (basic) basic.range = range;
    else document.detectionModes.push({id: "basicSight", enabled: true, range});
    return true;
}

export function createEffectData(mode, localize = key => key, {range, priority = 0} = {}) {
    if (!Object.hasOwn(MODES, mode)) throw new Error(`Unknown spectral vision mode: ${mode}`);
    if (range !== undefined && (!Number.isFinite(range) || range < 0)) {
        throw new Error("Vision range must be a finite non-negative number.");
    }
    if (!Number.isFinite(priority)) throw new Error("Vision priority must be finite.");
    return {
        name: localize(MODES[mode].label),
        img: `modules/${MODULE_ID}/icons/${mode}.svg`,
        statuses: [MODES[mode].id],
        disabled: false,
        transfer: false,
        changes: [],
        flags: {[MODULE_ID]: {mode, priority, ...(range === undefined ? {} : {range})}}
    };
}
