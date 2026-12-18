import test from "node:test";
import assert from "node:assert/strict";
import {installStatusHUD, registerStatusEffects} from "../scripts/statuses.js";

test("HUD registration runs before choices are read and preserves original context", () => {
    class HUD {
        _getStatusEffectChoices(argument) {
            assert.equal(argument, "forwarded");
            assert.equal(this.marker, "this");
            return CONFIG.statusEffects.map(status => status.id);
        }
    }

    globalThis.CONFIG = {statusEffects: [], Token: {hudClass: HUD}};
    registerStatusEffects();
    installStatusHUD();
    const wrapped = HUD.prototype._getStatusEffectChoices;
    installStatusHUD();
    assert.equal(HUD.prototype._getStatusEffectChoices, wrapped);
    CONFIG.statusEffects = [{id: "system-condition"}];
    const hud = new HUD();
    hud.marker = "this";
    assert.deepEqual(hud._getStatusEffectChoices("forwarded"), [
        "system-condition", "spectral-vision-ir", "spectral-vision-green", "spectral-vision-uv"
    ]);
    assert.equal(CONFIG.statusEffects.length, 4);
    assert.ok(CONFIG.statusEffects.slice(1).every(status => status.hud === true));
});

test("late HUD replacement can be installed and absent HUD is tolerated", () => {
    globalThis.CONFIG = {statusEffects: [], Token: {}};
    assert.doesNotThrow(installStatusHUD);

    class HUD {
        _getStatusEffectChoices() {
            return CONFIG.statusEffects.length;
        }
    }

    CONFIG.Token.hudClass = HUD;
    installStatusHUD();
    assert.equal(new HUD()._getStatusEffectChoices(), 3);
});
