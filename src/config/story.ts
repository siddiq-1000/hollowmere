/**
 * STORY — every story line, dialogue, letter line, map note, key name, elemental coin
 * description and ending lives here. Verbatim from the updated Hollowmere master prompt
 * (includes the opening prologue, coin active powers and Holy Ray / assault-wave text).
 * Non-story interface chrome lives in ui-text.ts.
 */
export const STORY = {
  title: "Hollowmere",
  startPrompt: "Click to begin",

  prologue: {
    title: "THE LOOPING ROAD",
    font: "Special Elite",
    lines: [
      "It started as a late drive home—just a boy or a girl trying to beat the midnight fog down an unmarked forest road.",
      "At 11:58 PM, the dashboard clock froze. Cell bars vanished. Headlights caught a weathered wooden sign: HOLLOWMERE — NO THROUGH ROAD.",
      "You turned around, drove ten minutes back the way you came—and passed the exact same sign again. And again. Until the engine died beside a wall of black reeds.",
      "Stepping out into the freezing mist, the road behind you had vanished into trees. Only a black lake lay ahead... and across the water, a telephone began to ring.",
    ],
  },

  premise: {
    summary:
      "The player (a boy or girl, never named or shown) wakes on wet reeds beside a black lake in an abandoned village called Hollowmere, at night, after being trapped by a road that looped endlessly back on itself. Their phone is dead. Far away, a telephone is ringing. By gathering the five Elemental Coins, using their cooldown abilities to repair broken clues and survive escalating monster attacks, and slotting all five coins into the hidden church booth to call down the Holy Ray shield, they can call their parents/family or a friend for rescue.",
    survivor:
      "A previous survivor, ELIAS CRANE, tried and failed. He locked every gate behind him and left each key where the next lock would lead the next person. He reached the church, could not find the phone, was chased back to the haunted house, and died hiding in a chest in the cellar. His keys, his letter and his marked map are the player's guide.",
  },

  hud: {
    defaultObjective: "Find the phone. Call for help.",
    interactPrompt: "Press E",
    useCoinPrompt: "Press [1-5] to invoke Elemental Coin",
    coinCooldownTemplate: "{coinName} recharging ({seconds}s)...",
    clueRepairedTemplate: "Clue restored: {clueResult}",
    monsterIncomingWarning: "Something heard the coin awaken — HIDE!",
    holyRayWarning: "THE HOLY RAY PIERCES THE DARK — THEY ARE COMING ONE BY ONE!",
    lockedGateTemplate: "Locked. You need the {keyName} key.",
    boothSocketPrompt: "Attach all 5 Elemental Coins to awaken the Holy Ray & shield the booth.",
    boothDialPrompt: "Dial for rescue (1 Gold Coin per attempt):",
    boothShieldActiveText: "Holy Ray & Elemental Ward Active — Safe inside the booth.",
    dialOptions: {
      family: "FAMILY (Parents)",
      friend: "FRIEND",
    },
  },

  acts: [
    {
      id: "act_1_lake",
      actNumber: 1,
      title: "THE LAKE",
      openingSubtitle: "No road. No signal. Only a ringing phone, somewhere far away.",
      objective: "Find the phone. Call for help.",
      beats: [
        "Play Prologue text ('THE LOOPING ROAD') fading in line by line before waking on the wet reeds facing the bridge.",
        "Show opening subtitle in Special Elite font fading in.",
        "Rowboat drifts nearby with a rusted chain key hanging from its chain; ground around it is scratched as if by a frightened hand.",
        "Solve the mooring chain puzzle to take the Rusted Chain Key and Coin of Still Water.",
        "Taking the coin triggers Attack Wave 1 (The Mire Lurker / distant gravel footsteps): use the Coin of Still Water (cooldown ability) to wash away mud obscuring the lakebank clue and silence your steps while hiding in the reeds or boat.",
      ],
    },
    {
      id: "act_2_bridge_fountain",
      actNumber: 2,
      title: "THE BRIDGE AND THE FOUNTAIN",
      objective: "Cross the bridge, repair the clues, and follow the path to the haunted house.",
      beats: [
        "Rusted chain key opens the iron gate on the stone bridge.",
        "Halfway across, something heavy walks behind the player; hide under the arch until the Caretaker crosses.",
        "Find the Brass Key hidden under the arch (opens the fountain plaza gate) and claim the Coin of Ash & Stone—triggering a heavy patrol ambush on the bridge exit.",
        "Use the Coin of Ash & Stone (cooldown ability) to mend the cracked stone slab at the fountain and steady yourself against ground tremors.",
        "At the fountain in the village centre, take the Iron Key at the statue's feet, 3 gold coins glinting in the water, and the Coin of Gleaming Ember—which draws a stalking shadow toward the plaza.",
        "Use the Coin of Gleaming Ember to burn away black soot over Elias's scratched arrow pointing toward the haunted house.",
      ],
      playerLines: {
        onTakeCoins: "Someone wanted me to have these.",
      },
    },
    {
      id: "act_3_haunted_house",
      actNumber: 3,
      title: "THE HAUNTED HOUSE",
      objective: "Search the haunted house and cellar chest for clues, keys, and coins.",
      beats: [
        "Iron key opens the front door. Inside: wardrobe hiding spot, creaking floors, Coin of Whispering Wind, and a torn, faded page on the floor.",
        "Use the Coin of Whispering Wind (cooldown ability) to clear dust and reveal the full torn page text: 'The Confessor's door has two sides.'",
        "In the cellar is an old chest containing a skeleton in a rotting coat holding a glass bottle with a rolled letter and hand-drawn map, plus the cemetery key and 2 more gold coins.",
        "Opening the bottle displays the letter as a parchment overlay fading in line by line, then reveals Elias's marks on the in-game map screen.",
        "As the player leaves the cellar, heavy footsteps crash upstairs; the Caretaker hunts room by room while you hide in the wardrobe or slip past.",
      ],
      tornPageText: "The Confessor's door has two sides.",
      playerLines: {
        afterReadingBottle: "He left every key for me. He never made it out.",
      },
    },
    {
      id: "act_4_graveyard",
      actNumber: 4,
      title: "THE GRAVEYARD",
      objective: "Enter the crypt for the Bell Key without opening the third grave.",
      beats: [
        "Cemetery key opens the iron graveyard gate.",
        "Tombstones, fog, and a crypt with a heavy door; Caretaker patrols here (hide in crypt or behind tombstones).",
        "Solve the crypt chime/latch puzzle to claim the bell-shaped Bell Key and Coin of Hollow Iron—awakening the Crypt Sentinel to hunt the yard while you escape.",
        "Use the Coin of Hollow Iron (cooldown ability) to resonate with the church gate and reveal the true path back home on your map.",
        "The third grave from the gate is a trap; trying to open it displays the warning in Creepster font and triggers the secret ending.",
      ],
      warnings: {
        thirdGrave: "I TOLD YOU.",
      },
    },
    {
      id: "act_5_church",
      actNumber: 5,
      title: "THE CHURCH",
      objective: "Find the hidden booth behind the confessional, awaken the Holy Ray, and call your parents.",
      beats: [
        "Bell key opens the church doors and loads the church interior (nave, pews, altar, confessional, bell tower stairs).",
        "Phone rings louder near the north wall; flickering light shows under the confessional curtain; step into the confessional and press E on the false back panel.",
        "Attach all 5 Elemental Coins to the booth altar/lock: a vertical beam of HOLY RAY light pierces the church roof, sealing the booth in an elemental sanctuary shield.",
        "Attracted by the Holy Ray and the five united coins, the village monsters converge on the church and attack ONE BY ONE in escalating waves.",
        "Inside the shielded booth, spend 1 gold coin to dial FAMILY (Parents) or FRIEND, and survive the countdown until rescue headlights break through the church windows.",
      ],
    },
  ],

  letter: {
    font: "Special Elite",
    lines: [
      "To whoever finds this,",
      "",
      "My name is Elias Crane. If you are reading this, you followed my keys, which means you are still alive. I am sorry for what you are about to learn.",
      "",
      "There is no road out of Hollowmere. I walked it for two days and it brought me back to the lake every time. The only way out is the telephone in the church. I heard it ringing every night. I never found it.",
      "",
      "The Caretaker keeps this village. He hears footsteps on gravel and breathing in the dark. He will not follow you into deep water. Hide. Wait. Move when he turns away.",
      "",
      "I locked every gate behind me and left each key where the last lock would lead you to it. Follow the marks on the map in order: the boat, the bridge, the fountain, this house, the crypt, the church. Take the coins from the fountain. The phone will want them.",
      "",
      "I reached the church. I searched the pews, the tower, the walls. I could not find the phone. He found me instead. I crawled back here and into this chest. I can hear him upstairs.",
      "",
      "Do not trust the sewers until you hold the bell key. Do not open the third grave.",
      "",
      "Find it, and call someone who loves you.",
      "",
      "- E. C.",
    ],
  },

  mapMarks: [
    { id: 1, place: "Lake", note: "Chain on the boat. Start here." },
    { id: 2, place: "Bridge", note: "Gate. Hide under the arch when he crosses." },
    { id: 3, place: "Fountain", note: "Key at the statue's feet. Take the coins." },
    { id: 4, place: "Haunted house", note: "Cellar. Chest. I am here." },
    { id: 5, place: "Graveyard", note: "Crypt. Bell key. Do not open the third grave." },
    { id: 6, place: "Church", note: "? (the phone was never found)" },
    {
      id: "sewage_dashed",
      place: "Sewage",
      note: "Fountain to church grate. Locked from the church side. Escape route only, with the bell key.",
    },
  ],

  keyChain: [
    { id: "rusted_chain_key", name: "rusted chain", foundAt: "Lake", opens: "Bridge iron gate" },
    { id: "brass_key", name: "brass", foundAt: "Bridge", opens: "Fountain plaza gate" },
    { id: "iron_key", name: "iron", foundAt: "Fountain", opens: "Haunted house front door" },
    { id: "cemetery_key", name: "cemetery", foundAt: "Haunted house", opens: "Graveyard iron gate" },
    { id: "bell_key", name: "bell", foundAt: "Graveyard", opens: "Church doors and church-side sewer grate" },
  ],

  elementalCoins: [
    {
      id: "coin_water",
      slotKey: "1",
      location: "lake",
      name: "Coin of Still Water",
      element: "Water",
      cooldownSeconds: 18,
      activeAbility: "Silences footsteps in water/reeds for 6s and washes away mud obscuring shoreline clues.",
      clueFixRole: "Reveals drowned markings and restores the Lake-to-Bridge path clue.",
      boothWard: "Seals the booth floor against creeping mire and calms breathing.",
      attackTriggeredOnPickup: "Wave 1: The Mire Lurker stirs along the water's edge; heavy footsteps echo on gravel.",
    },
    {
      id: "coin_earth",
      slotKey: "2",
      location: "bridge",
      name: "Coin of Ash & Stone",
      element: "Earth",
      cooldownSeconds: 22,
      activeAbility: "Steadies camera shake for 7s and reassembles fractured stone runes & broken clue tablets.",
      clueFixRole: "Mends the broken stone direction marker at the Bridge and Fountain.",
      boothWard: "Fortifies the booth frame like stone against heavy strikes.",
      attackTriggeredOnPickup: "Wave 2: Heavy footsteps thunder across the bridge span—hide beneath the arch.",
    },
    {
      id: "coin_ember",
      slotKey: "3",
      location: "fountain",
      name: "Coin of Gleaming Ember",
      element: "Light / Ember",
      cooldownSeconds: 20,
      activeAbility: "Parts dense fog for 6s without alerting the monster like a flashlight beam.",
      clueFixRole: "Burns away soot and shadow covering Elias's carved directional arrows.",
      boothWard: "Illuminates the dial and wards off encroaching darkness.",
      attackTriggeredOnPickup: "Wave 3: A Hollow Stalker rushes the fountain plaza from the east treeline.",
    },
    {
      id: "coin_air",
      slotKey: "4",
      location: "haunted_house",
      name: "Coin of Whispering Wind",
      element: "Air / Echo",
      cooldownSeconds: 16,
      activeAbility: "Mutes player breathing and wardrobe/floor creaks for 5s.",
      clueFixRole: "Clears dust and whispers back missing words on torn notes and the hidden confessional seam.",
      boothWard: "Keeps air clear inside the booth while speaking to your parents.",
      attackTriggeredOnPickup: "Wave 4: The Caretaker breaches the haunted house front door and searches upstairs.",
    },
    {
      id: "coin_bell",
      slotKey: "5",
      location: "graveyard",
      name: "Coin of Hollow Iron",
      element: "Grave / Bell",
      cooldownSeconds: 25,
      activeAbility: "Sends a silent pulse revealing nearby threats and aligning the route home for 5s.",
      clueFixRole: "Unlocks the spiritual resonance of the church booth and maps the safe escape line.",
      boothWard: "Binds the booth threshold so no monster can breach it mid-call.",
      attackTriggeredOnPickup: "Wave 5: The Crypt Sentinel awakens; once all 5 coins unite in the booth, the Holy Ray draws every monster one by one.",
    },
  ],

  endings: {
    rescued: {
      id: "rescued",
      title: "RESCUED",
      finalLine: "Somebody came.",
      retryLabel: "Retry",
    },
    rescuedNotAlone: {
      id: "rescued_not_alone",
      title: "RESCUED, BUT NOT ALONE",
      finalLine: "Who did I really call?",
      retryLabel: "Retry",
    },
    caught: {
      id: "caught",
      title: "CAUGHT",
      finalLine: "He kept me here too.",
      retryLabel: "Retry",
    },
    badCall: {
      id: "bad_call",
      title: "BAD CALL",
      finalLine: "No one picked up.",
      retryLabel: "Retry",
    },
    secret: {
      id: "secret",
      title: "SECRET",
      finalLine: "Every visitor becomes a keeper.",
      retryLabel: "Retry",
    },
  },

  // ───────────────────────────────────────────────────────────────────────────
  // PHASE 2 ADDITIONS. Everything above this line is the master-prompt STORY.
  // ───────────────────────────────────────────────────────────────────────────
  /** Environmental clues. `coin` repairs it; `result` is the text shown with hud.clueRepairedTemplate. */
  clues: [
    { id: "shore_markings", coin: "coin_water", place: "Lake", result: "drowned markings show the path from the lake to the bridge." },
    { id: "bridge_runes", coin: "coin_earth", place: "Bridge", result: "the bridge rune stone is whole and points to the fountain." },
    { id: "fountain_slab", coin: "coin_earth", place: "Fountain", result: "the cracked slab is mended and points to the graveyard." },
    { id: "fountain_arrow", coin: "coin_ember", place: "Fountain", result: "Elias's arrow, scratched in stone, points to the haunted house." },
    { id: "house_page", coin: "coin_air", place: "Haunted house", result: "The Confessor's door has two sides." },
    { id: "house_seam", coin: "coin_air", place: "Haunted house", result: "a hidden seam in the wall, drawn like a confessional door." },
    { id: "church_resonance", coin: "coin_bell", place: "Church", result: "the church gate hums, and the route home is aligned on the map." },
  ],

  pickups: {
    keyTaken: "Taken: the {keyName} key.",
    coinTaken: "Taken: {coinName}. Press [{slot}] to use it.",
    goldTaken: "Gold coin.",
    goldTakenMany: "Gold coins x{count}.",
    bottleTaken: "A glass bottle with a rolled letter inside.",
    gateOpened: "The {gate} opens.",
  },

  gates: {
    bridge_gate: { name: "bridge gate", prompt: "Open the bridge gate" },
    fountain_gate: { name: "plaza gate", prompt: "Open the plaza gate" },
    house_door: { name: "front door", prompt: "Open the front door" },
    graveyard_gate: { name: "graveyard gate", prompt: "Open the graveyard gate" },
    church_doors: { name: "church doors", prompt: "Open the church doors" },
    crypt_door: { name: "crypt door", prompt: "Push the crypt door" },
  },

  lakePuzzle: {
    prompt: "Haul the mooring chain",
    gaugeHint: "Pull when the mark crosses the green. Do not let the chain slip.",
    slipped: "The chain slips.",
    pulled: "The boat grinds closer.",
    done: "The boat scrapes the shore. Something glints in the bow.",
    keyPrompt: "Take the key from the chain",
    coinPrompt: "Take the coin from the boat",
  },

  houseLines: {
    cellarPrompt: "Open the cellar hatch",
    stairsUpPrompt: "Climb the stairs",
    pageDustyPrompt: "Read the torn page",
    chestPrompt: "Open the old chest",
    bottlePrompt: "Take the glass bottle",
    pageRead: "Dust hides most of the words.",
    creakNote: "The boards groan under you.",
  },

  bridgeLines: {
    ropePrompt: "Climb down under the arch",
    climbUpPrompt: "Climb up to the bridge",
    hollowNote: "Cold stone, hidden from the bridge.",
  },

  cryptLines: {
    enterPrompt: "Enter the crypt",
    leavePrompt: "Leave the crypt",
    tollPrompt: "Pull the bell rope",
    bellPrompt: "Strike the bell",
    wrong: "The bells fall silent. The latch stays shut.",
    solved: "A latch clicks deep in the stone.",
    hint: "The rope sets the toll. Answer it in the same order.",
    nichePrompt: "Take from the niche",
  },

  churchLines: {
    darkInside: "The dark inside swallows the light. It is not time to go in yet.",
  },
  // ───────────────────────────────────────────────────────────────────────────
  // PHASE 3 ADDITIONS. Hiding, monsters and the CAUGHT ending text.
  // ───────────────────────────────────────────────────────────────────────────
  hiding: {
    prompts: {
      lake_reeds: "Crouch in the tall reeds",
      lake_boat: "Lie down in the rowboat",
      fountain_statue: "Hide behind the statue",
      house_wardrobe: "Hide in the wardrobe",
      house_bed: "Hide under the bed",
      graveyard_tomb_a: "Crouch behind the great tombstone",
      graveyard_tomb_b: "Crouch behind the great tombstone",
    } as Record<string, string>,
    leavePrompt: "Come out of hiding",
    hiddenNote: "Hidden. Keep still and listen.",
    witnessed: "It saw where you went.",
    stairsUpPrompt: "Climb the stairs",
    stairsDownPrompt: "Go back downstairs",
    houseStairsNote: "The stairs creak under your weight.",
    upstairsNote: "A bedroom. A wardrobe. A bed with a deep, dark gap beneath it.",
    foundYou: "He found you.",
  },
  monsters: {
    caretaker: { name: "The Caretaker" },
    lurker: { name: "The Mire Lurker" },
    stalker: { name: "The Hollow Stalker" },
    sentinel: { name: "The Crypt Sentinel" },
  },
  /** One beat per Elemental Coin: shown under the warning, and the sound/animation it triggers. */
  threatBeats: {
    coin_water: { monster: "lurker", note: "Gravel crunches along the water's edge. Something wet drags itself closer." },
    coin_earth: { monster: "caretaker", note: "Heavy footsteps thunder across the bridge. Get under the arch." },
    coin_ember: { monster: "stalker", note: "Branches snap to the east. Something is running at the plaza." },
    coin_air: { monster: "caretaker", note: "The front door slams. Heavy steps crash up the stairs." },
    coin_bell: { monster: "sentinel", note: "Iron scrapes on stone. The crypt's guardian is awake among the tombstones." },
  } as Record<string, { monster: string; note: string }>,
  caughtLines: {
    sting: "He kept me here too.",
  },
  // ───────────────────────────────────────────────────────────────────────────
  // PHASE 4 ADDITIONS. The church interior, the hidden booth, the call.
  // ───────────────────────────────────────────────────────────────────────────
  churchInterior: {
    enterPrompt: "Step inside the church",
    enterNote: "Pews. An altar. And the ringing, louder, from the north wall.",
    leavePrompt: "Leave the church",
    curtainNote: "A thin light flickers under the confessional curtain.",
    panelPrompt: "Press on the back panel",
    panelLocked: "Just old wood. It sounds hollow.",
    panelRevealed: "The back panel swings away. Behind it: a wooden phone booth, ringing.",
    panelClue: "The Confessor's door has two sides.",
    socketMissing: "{count} of 5 sockets filled. The others wait for their coins.",
    socketAdded: "{coinName} settles into its socket.",
    holyRayCharging: "The five coins blaze. Light gathers above the booth...",
    phoneDead: "The receiver is cold and silent. Five empty sockets ring the dial.",
    dialPrompt: "Pick up the receiver",
    dialMenuKeys: "Press 1 or 2 — E to hang up",
    dialMenuTouch: "Tap a number",
    goldLeft: "Gold coins: {gold}",
    dialing: "The coin drops. The line rings...",
    answeredFamily: "\"Hello? ...Is that you? Stay where you are. We're coming.\"",
    answeredFriend: "\"Yeah, I know the road. Don't move. I'm on my way.\"",
    wrongVoice: "It sounds like them. Almost.",
    noAnswer: "No answer. The coin is gone.",
    noGold: "No gold left to drop in the slot.",
    countdown: "Rescue in {seconds}s",
    lineOpen: "The line is open. Hold on.",
    outsideWard: "You stepped out of the ward. Something noticed.",
    strike: "The ward shudders.",
    headlights: "Headlights. Through the windows.",
    waveTitle: "THEY ARE COMING ONE BY ONE",
    waveNote: "{name} at the doors. Wave {n}.",
    boothPrompt: "Step into the booth",
  },
  churchHiding: {
    church_confessional: "Hide behind the confessional curtain",
    church_pew: "Crouch between the pews",
    church_tower: "Hide on the bell tower stairs",
  } as Record<string, string>,
  // ───────────────────────────────────────────────────────────────────────────
  // PHASE 5 ADDITIONS. The sewage escape tunnel and the third-grave trap.
  // ───────────────────────────────────────────────────────────────────────────
  sewerLines: {
    manholePrompt: "Lift the manhole cover",
    manholeSealed: "The cover will not lift. \"Do not trust the sewers until you hold the bell key.\"",
    manholeOpen: "The Bell Key fits the bolt beneath the rim. The cover scrapes aside.",
    gratePrompt: "Open the sewer grate",
    grateLocked: "Locked from the church side. The padlock is shaped like a bell.",
    grateUnlocked: "The Bell Key turns. The grate groans open onto the dark.",
    descendPrompt: "Climb down into the sewer",
    climbFountain: "Climb up to the fountain",
    climbChurch: "Climb up to the church grate",
    enterNote: "Cold water to the ankles. Something drips. Keep moving.",
    tunnelWhispers: [
      "Footsteps overhead.",
      "Something shifted in the water behind you.",
      "The pipes knock. Three times.",
    ],
  },
  graveTrapLines: {
    prompt: "Open the third grave",
    note: "The slab shifts under your hands...",
  },
  // ───────────────────────────────────────────────────────────────────────────
  // PHASE 6 ADDITIONS. Survivor selection, the bus stop, and the survivor's voice.
  // ───────────────────────────────────────────────────────────────────────────
  survivors: {
    title: "CHOOSE YOUR SURVIVOR",
    hint: "\u2190 \u2192 to choose \u00b7 Enter or click to begin",
    male: {
      label: "MALE",
      name: "The Commuter",
      blurb: "Dark tailored suit, black tie. Missed the last train. The last bus is late.",
    },
    female: {
      label: "FEMALE",
      name: "The Night-Shift Traveler",
      blurb: "Long golden hair, dark emerald coat. Twelve hours on her feet. The last bus is late.",
    },
  },
  busStop: {
    captions: {
      busstop: "11:52 PM. The shift is over. The last bus is late.",
      signal: "One bar. Then none.",
      stalk: "The streetlamp buzzes. Something stands behind the glass.",
      lunge: "",
      headlights: "",
    },
    clock: "11:52",
    noService: "NO SERVICE",
    skipHint: "Space \u2014 fast-forward \u00b7 again to skip",
    fastForward: "Fast-forward \u203a\u203a",
  },
  voiceLines: {
    pain: {
      hit: "Ouch!",
      jolt: "Ooh\u2014!",
      stumble: "Ngh!",
    },
    panic: [
      "Why am I here?",
      "I have to go home...",
      "Is there any way to get out of this place?",
    ],
  },
};
