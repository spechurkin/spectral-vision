# Spectral Vision — IR, Night Vision & UV

[![Foundry-12]][Foundry URL] [![Foundry-13]][Foundry URL]

A Foundry VTT 12–13 module that adds three vision modes controlled by an actor's
Active Effects:

- **Infrared Vision** uses a thermal-style palette, from dark purple through red
  and yellow to white.
  ![infrared](docs/images/infrared.webp)
- **Infra-Green Night Vision** renders the scene in shades of green.
  ![night-vision device](docs/images/night-vision%20device.webp)
- **Ultraviolet Vision** uses a purple palette with pale blue highlights.
  ![ultraviolet](docs/images/ultraviolet.webp)

The colors are derived from image brightness. They simulate spectral vision;
they do not measure temperature, identify living creatures, or reveal invisible
objects or special UV markings automatically.

## Using Vision Effects

1. Use a token with vision enabled.
2. Right-click the token and open its status effects menu.
3. Enable **Infrared Vision**, **Infra-Green Night Vision**, or **Ultraviolet Vision**.
4. Select the token to view the scene through its vision, especially as the GM.
5. Remove the status or disable its Active Effect to return to the token's
   current normal vision settings.

The modes are selected through effects, rather than the token's permanent vision
mode dropdown. They do not enable sight on tokens whose vision is disabled.
Linked tokens share their actor's effects; unlinked tokens use their own actor
copies. Effect changes are synchronized between clients through Foundry.

Each mode has a separate range setting, defaulting to **18 scene units**. On a
scene measured in meters this means 18 meters; on a scene measured in feet it
means 18 feet. An individual effect can override this range.

All three modes provide vision in ordinary darkness within that radius. Walls,
vision angle, blindness, hidden tokens, fog of war, and Foundry's detection rules
still apply. Other configured detection modes remain available. Illuminated
objects beyond the radius may still be visible under Foundry's normal light
perception rules.

## Multiple Effects

Each mode has a world priority setting, defaulting to `0`. If several spectral
effects are active, the mode with the highest setting takes precedence. When
mode priorities are equal, the highest `flags.spectral-vision.priority` wins (default `0`), followed by this mode order:
**infrared, green, ultraviolet**.
Changing a priority refreshes vision for all clients.
Effects of the same mode and priority are ordered by their UUID. Disabled and
suppressed effects are ignored.

Removing the winning effect activates the next eligible one. When no spectral
effects remain, the token uses its current normal vision settings. The module
applies vision changes temporarily without overwriting saved token settings.

Transferred item effects also contribute when the game system exposes them as
applied actor effects. Their activation and suppression remain under the item's
and system's control. Effect expiration is handled by the game system or an
effect manager.

## Visibility Spectrum

The GM can assign a target a **Visibility spectrum** in the **Vision** tab of its
token configuration. This controls who can see the target; it does not change
the target's own vision.

- **Normal — visible in every spectrum** applies no additional spectral
  restriction. Normal Foundry visibility rules still apply.
- **Infrared Vision**, **Infra-Green Night Vision**, or **Ultraviolet Vision**
  requires an observer with the matching active vision mode. Normal sight and
  the other two spectral modes cannot see the target.
- A matching observer must also pass Foundry's normal visibility and detection
  checks. A matching spectrum alone does not grant sight through walls.
- With several observers, one matching observer that can actually detect the
  target is enough.
- A GM with no sight-enabled token selected retains the overview. Selecting a
  token with sight applies its vision restrictions. A controlled token retains
  Foundry's normal self-visibility behavior.

The spectrum is stored on each token. Set it on an actor's prototype token to
apply it to future tokens; existing unlinked tokens can be configured separately.
This affects visibility on the canvas, not access to token documents by macros
or other modules.

## Scene Appearance

The palette is applied to the combined map, tokens, and lighting. Fog of war,
interface controls, character sheets, and chat keep their normal colors.

Foundry chooses one vision source to determine the palette for the whole scene
view. Different spectra are not rendered in separate areas when several tokens
are selected. Select one token for a consistent view of its vision mode.

## Releases

The release workflow publishes version tags to GitHub and Foundry's package
directory. Set the repository secret `FOUNDRY_RELEASE` to the package's Foundry
Package Release Token before creating a release tag.

[Foundry-12]: https://img.shields.io/badge/Foundry-12.343-orange?logo=foundryvirtualtabletop&logosize=auto
[Foundry-13]: https://img.shields.io/badge/Foundry-13.351-orange?logo=foundryvirtualtabletop&logosize=auto

[Foundry URL]: https://foundryvtt.com
