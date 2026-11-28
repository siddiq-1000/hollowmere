/**
 * PUZZLES — Phase 2 (not built yet).
 *
 * Planned contents, all driven by STORY and CONFIG:
 *  - the 5-key chain (STORY.keyChain): rusted chain key -> bridge gate -> brass key -> fountain
 *    gate -> iron key -> house door -> cemetery key -> graveyard gate -> bell key -> church doors
 *    and the church-side sewer grate;
 *  - the mooring-chain puzzle at the lake (anchors: `lakeAnchors.post`, `lakeAnchors.boat`);
 *  - the crypt chime / latch puzzle (anchors: `graveyardAnchors.cryptDoor`);
 *  - gold coins (3 in the fountain, 2 in the cellar chest) and the Elemental Coins with their
 *    keys 1-5 powers, cooldowns (CONFIG.coins.cooldownsSeconds) and clue repairs;
 *  - Elias's bottle letter and the map reveal.
 *
 * Phase 1 already exposes the hooks: world anchors, `Interactions.register`, the HUD gold / key /
 * coin slots, the bridge gate (`world.gate.setOpen`) and the map screen.
 */
export const PUZZLES_PHASE = 2
export {}
