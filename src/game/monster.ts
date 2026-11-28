/**
 * MONSTER — Phase 3 (not built yet).
 *
 * Planned contents: the Caretaker state machine (PATROL / INVESTIGATE / CHASE / SEARCH, tuned by
 * CONFIG.caretaker), hiding spots, fog glimpses, the coin-triggered attack waves and the CAUGHT
 * ending. He never enters deep water (`world.isDeepWater`).
 *
 * Phase 1 already exposes what he needs: `player.noiseRadius` (10 walking, 28 running),
 * `player.stamina`, collision (`world.colliders`), the hiding anchors (`bridgeAnchors.hollow`,
 * `fountainAnchors.hideBehindStatue`, `houseAnchors.wardrobeFrame`, `graveyardAnchors.crypt`) and the
 * audio engine's heartbeat input.
 */
export const MONSTER_PHASE = 3
export {}
