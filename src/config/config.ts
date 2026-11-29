/**
 * CONFIG — every tunable number in Hollowmere. The block down to the "PHASE 1 ADDITIONS"
 * marker is the exact (updated) master-prompt CONFIG; the sections after it tune the build.
 */
export const CONFIG = {
  world: {
    width: 320,
    depth: 180,
    eyeHeight: 1.7,
    walkSpeed: 4.0,
    runSpeed: 7.0,
    runStaminaSeconds: 5.0,
    staminaRecoverySeconds: 2.5,
    maxPixelRatio: 2,
    fogDensity: 0.024,
  },
  landmarks: {
    lake: { xPct: 15, yPct: 83, x: -112, z: 59 },
    bridge: { xPct: 33, yPct: 70, x: -54, z: 36 },
    fountain: { xPct: 45, yPct: 50, x: -16, z: 0 },
    hauntedHouse: { xPct: 24, yPct: 22, x: -83, z: -50 },
    graveyard: { xPct: 69, yPct: 46, x: 61, z: -7 },
    church: { xPct: 85, yPct: 20, x: 112, z: -54 },
    sewageGrate: { xPct: 65, yPct: 64, x: 48, z: 25 },
  },
  audio: {
    walkHearRadius: 10,
    runHearRadius: 28,
    heartbeatNearRadius: 22,
  },
  caretaker: {
    patrolSpeed: 2.2,
    chaseSpeed: 5.5,
    searchDurationSeconds: 8.0,
    sightRange: 18,
    closeRange: 3.5,
  },
  coins: {
    totalGoldCoins: 5, // 3 at fountain + 2 in haunted house cellar chest
    fountainGoldCoins: 3,
    houseGoldCoins: 2,
    costPerCallAttempt: 1,
    totalElementalCoins: 5,
    cooldownsSeconds: {
      coin_water: 18,
      coin_earth: 22,
      coin_ember: 20,
      coin_air: 16,
      coin_bell: 25,
    },
    activeDurationSeconds: {
      coin_water: 6,
      coin_earth: 7,
      coin_ember: 6,
      coin_air: 5,
      coin_bell: 5,
    },
  },
  holyRay: {
    chargeDurationSeconds: 4.0,
    waveIntervalSeconds: 6.0, // Monsters attack one by one after Holy Ray / Coin pickup
  },
  call: {
    familyAnswerChance: 1.0,
    familyArrivalSeconds: 50,
    friendAnswerChance: 0.65,
    friendArrivalSeconds: 35,
    boothShieldActiveDuringCall: true,
  },
  ui: {
    fonts: {
      displayWarning: "Creepster",
      bodyTypewriter: "Special Elite",
    },
    typewriterLineDelayMs: 450,
    subtitleFadeMs: 600,
  },

  // ───────────────────────────────────────────────────────────────────────────
  // PHASE 1 ADDITIONS. Everything above this line is the exact master-prompt
  // CONFIG and must not be altered. Everything below tunes the Phase 1 build.
  // ───────────────────────────────────────────────────────────────────────────
  player: {
    radius: 0.4,
    acceleration: 34,
    deceleration: 44,
    exhaustedResumeFraction: 0.3, // stamina fraction needed again after running dry
    wadeSpeedMultiplier: 0.62,
    strideWalk: 1.9, // metres per footstep
    strideRun: 1.45,
    bobWalk: 0.035,
    bobRun: 0.065,
    pitchLimit: 1.35,
    mouseSensitivity: 0.0022,
    gamepadLookSpeed: 2.7, // radians per second at full stick
    touchLookSensitivity: 0.0052,
    gamepadDeadzone: 0.18,
    stepHz: 60,
  },
  camera: { fov: 72, near: 0.08, far: 125 },
  intro: {
    seconds: 5.2, // wake-up animation length
    frozenSeconds: 2.8, // controls locked while the player wakes
    startEyeHeight: 0.42,
    startPitch: -0.55,
    subtitleDelaySeconds: 2.2,
    subtitleHoldSeconds: 6.5,
    actCardDelaySeconds: 0.4,
    actCardSeconds: 3.6,
    objectiveDelaySeconds: 8.5,
  },
  flashlight: {
    intensity: 150,
    distance: 44,
    angle: 0.46,
    penumbra: 0.6,
    decay: 1.5,
    color: 0xffe3b0,
    lag: 11, // higher = beam follows the camera more tightly
    flickerChancePerSecond: 0.05,
    flickerSeconds: 0.22,
    shadowMapSize: 1024,
    batteryDrainSeconds: 420, // full charge lasts this long with the light on
    batteryRechargeSeconds: 700, // slow trickle back while it is switched off (no battery pickups in Phase 1)
    lowBatteryFraction: 0.2, // light starts to stutter below this
    batteryReenableFraction: 0.08, // after running dry it needs this much before it works again
  },
  lighting: {
    fogColor: 0x070b12,
    hemiSky: 0x2b3d66,
    hemiGround: 0x0b0e12,
    hemiIntensity: 0.85,
    moonColor: 0x8397cf,
    moonIntensity: 0.9,
    exposure: 1.12,
    lampColor: 0xffb25e,
    lampIntensity: 26,
    lampDistance: 15,
    starCount: 700,
  },
  terrain: {
    seed: 1337,
    margin: 48, // terrain and forest extend this far beyond the world rectangle
    cell: 2, // terrain grid cell size in world units
    landBase: 0.32,
    landAmplitude: 1.0,
    landBump: 0.12,
    waterLevel: 0,
    floorDepth: -2.3,
    deepBlockHeight: -0.55, // terrain lower than this is deep water and blocks the player
    riverPct: [[-2, 38], [8, 44], [17, 50], [25, 57], [30, 64], [33, 70], [37, 75], [43, 83], [52, 91], [58, 102]],
    riverDeepHalfWidth: 3.5,
    riverBankOuter: 8,
    lake: { cx: -112, cz: 74, rx: 46, rz: 14, deepN: 0.72, shoreN: 1.06, wobble: 0.22 },
    channelPct: [[22, 86], [30, 83], [36, 80], [40, 79]],
    channelDeepHalfWidth: 2.6,
    channelBankOuter: 6.5,
    pathWidth: 3.2,
    plazaRadius: 8.5,
    pathsPct: {
      houseToFountain: [[24, 27], [28, 34], [35, 41], [42, 47], [45, 50]],
      fountainToBridge: [[45, 52], [41, 58], [37, 64], [34, 69]],
      fountainToGraveyard: [[47, 50], [55, 48], [62, 46.5]],
      fountainToChurch: [[48, 47], [54, 40], [62, 33], [72, 30], [80, 27], [85, 24]],
    },
    flatten: {
      fountain: { inner: 11, outer: 18 },
      hauntedHouse: { inner: 18, outer: 28 },
      graveyard: { inner: 26, outer: 36 },
      church: { inner: 22, outer: 32 },
    },
    flatHeight: 0.3,
  },
  bridge: {
    length: 24,
    deckHalfWidth: 1.7,
    parapetWidth: 0.6,
    baseY: 0.3,
    hump: 2.3,
    thickness: 0.6,
    archRx: 5,
    archRy: 4.0,
    archCy: -2.2,
  },
  forest: {
    seed: 9021,
    cell: 3.4,
    chunk: 48,
    edgeFull: 14, // within this distance of the world edge the forest is solid
    edgeFade: 46, // forest thins out to the interior density by this distance
    edgeChance: 0.82,
    interiorChance: 0.06,
    trunkRadius: 0.5,
    deadTreeChance: 0.1,
    clampInset: 12, // invisible limit inside the forest band
    scaleMin: 0.85,
    scaleMax: 1.7,
    swayAmount: 0.05,
  },
  soundscape: {
    masterVolume: 0.9,
    windGain: 0.5,
    droneGain: 0.16,
    waterGain: 0.32,
    footstepGain: 0.5,
    ringGain: 0.85,
    ringRefDistance: 7,
    ringRolloff: 0.9,
    ringCycleSeconds: 3.4, // one double-ring every N seconds
    heartbeatBaseBpm: 62,
    heartbeatMaxBpm: 150,
    breathStaminaFraction: 0.28, // laboured breathing below this stamina
    eventMinSeconds: 14,
    eventMaxSeconds: 38,
  },
  interaction: { range: 2.6, facingDot: 0.55 },
  prologue: {
    fadeInMs: 1400, // each line fades in
    secondsPerCharacter: 0.038, // reading time added to every line
    minHoldSeconds: 1.8,
    titleSeconds: 2.6,
    endHoldSeconds: 1.6,
    skipAfterSeconds: 1.0,
  },
  atmosphere: {
    mistCount: 110,
    mistRadius: 46,
    mistOpacity: 0.16,
    leafCount: 90,
    leafRadius: 34,
    leafFallSpeed: 0.9,
    rippleCount: 14,
  },
  hud: { locationTitleSeconds: 3.2, staminaHideDelaySeconds: 1.4 },
  render: {
    dynamicResolution: true,
    slowFrameMs: 22,
    fastFrameMs: 15.5,
    minPixelRatio: 1,
    adjustWindowSeconds: 2,
  },
  // ───────────────────────────────────────────────────────────────────────────
  // PHASE 2 ADDITIONS. Keys, gates, pickups, clues, coin powers and the interiors.
  // ───────────────────────────────────────────────────────────────────────────
  quest: {
    gateSwingSeconds: 1.1,
    fadeSeconds: 0.45, // each half of the screen fade used for stairs and the hollow
    pickupRange: 2.6,
    // Mooring chain: a marker sweeps the gauge; press interact while it is inside the green zone.
    chain: { pullsNeeded: 3, sweepSeconds: 1.25, zoneCentre: 0.5, zoneHalfWidth: 0.13, slipPenalty: 1, cancelDistance: 5.5, haulSeconds: 1.4 },
    // Crypt bells: the toll plays this order (0 = low, 1 = mid, 2 = high); repeat it with interact.
    chimes: { sequence: [1, 2, 0, 1], frequencies: [196, 262, 330], stepSeconds: 0.7, resetSeconds: 6 },
    letter: { lineSeconds: 0.9, blankLineSeconds: 0.35 },
    /** Elias's dashed sewage route on the map image, in percent: fountain to the church-side grate. */
    sewagePathPct: [[45.3, 58.4], [52.2, 63.5], [61.8, 65], [72.1, 63.5], [81, 57.4], [86.5, 48.8], [89.6, 40.3], [90.5, 34.8]],
    plazaFenceRadius: 9.7,
    plazaGateHalfWidth: 1.45,
    houseFloorY: 0.82, // interior floor height above the house site
    creakChancePerStep: 0.55,
    hollowCrouchEye: 1.15,
  },
  powers: {
    // Still Water
    waterFootstepScale: 0.12,
    waterReedStepScale: 0.4,
    waterNoiseScale: 0.3,
    // Ash & Stone
    shakeDamp: 0.15,
    fearShakeAmount: 0.012, // radians of roll at full fear
    tremorSeconds: 2.4,
    tremorAmount: 0.03,
    ambientTremorMinSeconds: 26,
    ambientTremorMaxSeconds: 52,
    // Gleaming Ember
    emberFogScale: 0.28,
    emberFogFade: 2.2, // per second
    // Hollow Iron
    pulseRadius: 70,
    // clue restoration reach (metres) per coin id
    clueRange: { coin_water: 26, coin_earth: 20, coin_ember: 16, coin_air: 14, coin_bell: 60 },
  },
  // ───────────────────────────────────────────────────────────────────────────
  // PHASE 3 ADDITIONS. Hiding, the Caretaker and the other monsters, coin-triggered threats.
  // (CONFIG.caretaker and CONFIG.audio above are the master numbers; these refine them.)
  // ───────────────────────────────────────────────────────────────────────────
  stealth: {
    enterSeconds: 0.28, // blink while slipping into cover
    lookYawRange: 1.05, // how far you may turn your head while hidden (radians each way)
    lookPitchRange: 0.5,
    muffleHz: 620, // everything outside is heard through this low-pass while hidden
    muffleSeconds: 0.35,
    waterEntryNoise: 15, // radius at which stepping into reeds or the boat can be heard
    tellMinSeconds: 4.5, // while hidden you breathe or the wood creaks every few seconds
    tellMaxSeconds: 8,
    tellRadius: 7, // ...and a Caretaker this close hears it (Whispering Wind silences it)
    witnessRange: 11, // slipping into cover while a hunter sees you is a mistake
    airExposureScale: 0.45, // Whispering Wind makes a close search much less likely to find you
    bellWarnRadius: 18, // Hollow Iron chimes when a monster is this close to your cover
    bellChimeSeconds: 1.5,
    interactRadius: 2.1,
    hideEye: { reeds: 0.95, boat: 0.72, statue: 1.12, wardrobe: 1.5, bed: 0.38, tomb: 0.98, crypt: 1.55, hollow: 1.15 },
    /** Chance that a close search finds someone hiding in each spot. */
    exposure: {
      lake_reeds: 0.3,
      lake_boat: 0.25,
      bridge_hollow: 0.12,
      fountain_statue: 0.4,
      house_wardrobe: 0.3,
      house_bed: 0.48,
      graveyard_crypt: 0.18,
      graveyard_tomb_a: 0.38,
      graveyard_tomb_b: 0.38,
      house_cellar: 0.3,
    },
  },
  monsters: {
    radius: 0.5,
    catchRadius: 1.2,
    turnRate: 5.5, // radians per second
    investigateSpeed: 3.4,
    searchSpeed: 3.0,
    viewHalfAngle: 1.2, // field of view of a hunter (radians each side)
    loseSightSeconds: 1.8,
    investigateGiveUpSeconds: 14,
    waterGiveUpSeconds: 2.5,
    deepWaterHeight: -0.1, // terrain lower than this is deep water for a monster (the player may wade deeper)
    wadeSpeedScale: 0.7,
    searchSpotRadius: 18,
    searchInspectSeconds: 1.8,
    searchMaxSpots: 3,
    patrolPauseSeconds: 1.4,
    emberSightScale: 0.3, // Gleaming Ember: the beam is "masked" and only reaches this fraction of the sight range
    stuckSeconds: 1.4,
    arriveRadius: 1.1,
    /** Per kind: patrol speed, chase speed, sight, close range, body scale. */
    kinds: {
      caretaker: { patrolSpeed: 2.2, chaseSpeed: 5.5, sightRange: 18, closeRange: 3.5, scale: 1.0, leash: 0 },
      lurker: { patrolSpeed: 2.4, chaseSpeed: 4.6, sightRange: 14, closeRange: 3.0, scale: 0.92, leash: 0 },
      stalker: { patrolSpeed: 3.2, chaseSpeed: 6.0, sightRange: 22, closeRange: 4.0, scale: 0.95, leash: 0 },
      sentinel: { patrolSpeed: 1.8, chaseSpeed: 4.4, sightRange: 16, closeRange: 3.5, scale: 1.1, leash: 30 },
    },
  },
  threats: {
    warningSeconds: 4.4,
    startDelaySeconds: 3.0, // after the warning, the beat begins
    lurkerLingerSeconds: 20,
    stalkerLingerSeconds: 14,
    bridgeTurnWaitSeconds: 2.0,
    houseUpstairsSeconds: 11, // the Caretaker searches the rooms above
    houseSearchOpensDoor: true,
    sentinelPatrolRadius: 13,
    spawnDistance: { lake: 36, bridge: 30, fountain: 28, house: 26 },
    footstepRange: 42, // metres at which monster footsteps can be heard
    breathRange: 12,
    despawnFarSeconds: 2.5,
  },
  caught: {
    lungeSeconds: 0.75,
    fadeSeconds: 0.9,
    stingSeconds: 1.6,
    retryFadeSeconds: 0.7,
  },
  // ───────────────────────────────────────────────────────────────────────────
  // PHASE 4 ADDITIONS. The church interior, the hidden booth, the Holy Ray, the call
  // and the one-by-one church assault. (CONFIG.holyRay, CONFIG.call and
  // CONFIG.coins.costPerCallAttempt above are the master numbers; these refine them.)
  // ───────────────────────────────────────────────────────────────────────────
  church: {
    /** Interior half extents (x across the nave, z along it) and the roof height. */
    halfX: 6.5,
    halfZ: 12.5,
    ceilY: 8.6,
    /** Seconds the dial rings out before somebody answers (or nobody does). */
    dialSeconds: 3.2,
    /** A connected FRIEND call: the chance that the voice on the line is not quite theirs. */
    friendWrongVoiceChance: 0.4,
    /** After a call fails with no gold left, the line hums this long before BAD CALL. */
    badCallDelaySeconds: 2.6,
    /** The rescue headlights sweep through the windows this long before the ending card. */
    headlightSeconds: 3.4,
    /** Escalation per wave: speed scale added, strikes on the ward, first wave delay. */
    waveSpeedStep: 0.14,
    waveMaxSpeedScale: 1.9,
    firstStrikes: 2,
    maxStrikes: 5,
    strikeSeconds: 1.1,
    /** Order the village monsters come through the doors, then they repeat, faster. */
    waveOrder: ["lurker", "caretaker", "stalker", "sentinel"],
    /** The ring inside the church: much steeper than outdoors, so the north wall is unmistakable. */
    ringRefDistance: 1.6,
    ringRolloff: 1.5,
    ringNearRange: 26,
    /** The confessional light: flicker speed and how dim it may go. */
    flickerSpeed: 7.5,
    flickerFloor: 0.25,
    /** Hiding exposure for the church spots (merged with CONFIG.stealth.exposure). */
    exposure: { church_confessional: 0.32, church_pew: 0.42, church_tower: 0.28 },
    hideEye: { confessional: 1.45, pew: 0.62, tower: 2.35 },
  },
  // ───────────────────────────────────────────────────────────────────────────
  // PHASE 5 ADDITIONS. The sewage escape tunnel, the third-grave trap, rare scripted
  // scares, the settings menu and graphics quality profiles.
  // ───────────────────────────────────────────────────────────────────────────
  sewer: {
    /** The fountain-side manhole: angle (radians from +x towards +z) and radius inside the plaza. */
    manholeAngle: 1.25,
    manholeRing: 7.0,
    /** Use radius of the manhole and of the church-side grate (CONFIG.landmarks.sewageGrate). */
    useRadius: 2.4,
    /** The tunnel pocket: half length (west = fountain, east = church grate), half width, roof. */
    halfLength: 22,
    halfWidth: 1.5,
    ceilY: 2.5,
    /** Ankle-deep water slows nobody, but every step splashes (heard above at this fraction). */
    noiseAboveFraction: 0.35,
    /** Ambient drips and distant knocks (seconds between, random in range). */
    dripMinSeconds: 1.4,
    dripMaxSeconds: 3.8,
    knockMinSeconds: 8,
    knockMaxSeconds: 16,
    /** Once a run: a figure stands under the far ladder when you reach this fraction of the tunnel. */
    figureAtFraction: 0.45,
    figureSeconds: 0.7,
  },
  graveTrap: {
    /** E radius around the third grave's mound. */
    radius: 2.1,
    /** Glitch + shake + sting, the warning holds, then the SECRET ending card. */
    shakeStrength: 1.6,
    shakeSeconds: 1.1,
    warningSeconds: 2.2,
    endingDelaySeconds: 2.6,
  },
  scares: {
    /** Brief Creepster text glitch on warnings (seconds). */
    warningGlitchSeconds: 0.65,
    /** Pre-scare dip: the ambience falls to this fraction for this long, then the sting lands. */
    dipLevel: 0.18,
    dipSeconds: 0.75,
    /** The haunted house candle window: a shadow passes behind the glass. Rare. */
    windowCheckSeconds: 4,
    windowChance: 0.16,
    windowCooldownSeconds: 100,
    windowMaxPerRun: 2,
    windowMinDistance: 8,
    windowMaxDistance: 36,
    /** How squarely you must be looking at the window (dot of view and direction). */
    windowFacingDot: 0.82,
    glimpseSeconds: 1.2,
  },
  rayFlicker: {
    /** The Holy Ray and the church lamps stutter while the ray charges and burns. */
    speed: 13,
    depth: 0.28,
    dropoutChance: 0.035,
    lampDepth: 0.45,
  },
  settings: {
    storageKey: "hollowmere.settings.v1",
    sensitivityMin: 0.3,
    sensitivityMax: 2.5,
    defaultQuality: "high",
    /** Renderer pixel ratio is capped at min(pixelRatio, CONFIG.world.maxPixelRatio, devicePixelRatio). */
    qualities: {
      low: { pixelRatio: 1, shadows: false, shadowMapSize: 512, mistDensity: 0.35 },
      medium: { pixelRatio: 1.5, shadows: true, shadowMapSize: 512, mistDensity: 0.7 },
      high: { pixelRatio: 2, shadows: true, shadowMapSize: 1024, mistDensity: 1 },
    },
  },
  // ───────────────────────────────────────────────────────────────────────────
  // PHASE 6 ADDITIONS. Survivor selection, the bus-stop intro cutscene and the
  // survivor's synthesised voice (pain cues, breath, repeating panic lines).
  // ───────────────────────────────────────────────────────────────────────────
  survivor: {
    storageKey: "hollowmere.survivor.v1",
    defaultGender: "male",
    /** Turntable sway of the two previews (radians, radians/second). */
    previewSway: 0.42,
    previewSwaySpeed: 0.45,
  },
  cutscene: {
    /** Beat start times (seconds of cutscene time). */
    beats: {
      busstop: 0,
      signal: 3.6,
      stalk: 7.2,
      lunge: 9.6,
      headlights: 10.4,
      black: 11.6,
      done: 13.0,
    },
    /** First Space/Enter/E/click: fast-forward at this rate; a second press skips to black. */
    fastForwardRate: 4,
    /** How long the screen stays black after a skip before the prologue takes over. */
    skipBlackSeconds: 0.35,
    lampBuzzHz: 120,
    /** The lamp drops out just before the figure is revealed (seconds into the stalk beat). */
    lampDropoutAt: 0.45,
    lampDropoutSeconds: 0.5,
  },
  voice: {
    /** Glottal pitch, breathiness and loudness per survivor. */
    profiles: {
      male: { f0: 108, breathiness: 0.22, gain: 0.5, tiltHz: 3000, vibratoHz: 5.2 },
      female: { f0: 218, breathiness: 0.34, gain: 0.46, tiltHz: 4200, vibratoHz: 5.8 },
    },
    /** First three formants (Hz) per vowel (Peterson & Barney style averages). */
    formants: {
      male: {
        a: [730, 1090, 2440],
        o: [570, 840, 2410],
        u: [300, 870, 2240],
        uh: [640, 1190, 2390],
        i: [270, 2290, 3010],
        ng: [280, 1150, 2350],
      },
      female: {
        a: [850, 1220, 2810],
        o: [590, 920, 2710],
        u: [370, 950, 2670],
        uh: [760, 1400, 2780],
        i: [310, 2790, 3310],
        ng: [330, 1350, 2750],
      },
    },
    formantBandwidths: [90, 110, 160],
    formantGains: [1, 0.55, 0.28],
    /** While the survivor speaks the rest of the mix ducks to this level. */
    duckLevel: 0.6,
    painCooldownSeconds: 1.4,
    painSubtitleSeconds: 1.2,
    /** "Injury" is a short-lived shock level (0..1); it never kills, it only frightens. */
    injury: { hit: 0.45, jolt: 0.25, stumble: 0.18, decayPerSecond: 0.012, injuredAt: 0.3 },
    panic: {
      firstDelaySeconds: 6,
      minIntervalSeconds: 26,
      maxIntervalSeconds: 38,
      subtitleSeconds: 3.4,
      lowStamina: 0.18,
      stalkedFear: 0.45,
    },
    murmur: { syllableSeconds: 0.17, gain: 0.2, lowpassHz: 1700 },
    breath: { minSeconds: 5, maxSeconds: 9, gain: 0.16 },
    /** A hunter that closes to this range while chasing "grazes" you (pain, no damage). */
    grazeRange: 2.4,
    grazeCooldownSeconds: 8,
  },
};
