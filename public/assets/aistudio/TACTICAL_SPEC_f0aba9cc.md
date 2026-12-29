# Prism Arena: Tactical Breach spec

## Instructions for the agent
- Build a deep attack-vs-defence destruction shooter. Genre mechanics follow tactical siege shooters.
- All names, operators, maps, models, animations, UI art, icons, text and sounds must be original. Do not use or imitate another game's assets or screens.
- Work one phase at a time. First list what already exists, then plan, build, test, and stop for review.
- Server-authoritative. `npm run lint`, `npm test` and `npm run build` must pass. Classic mode must not change.
- A feature is done only when it works for players and bots, syncs to all clients, has HUD feedback, sound, animation and a test.

## Phase 0: multiplayer foundation
- Validate every message; bad input never crashes the server.
- Enforce speed, height, rappel range, fire rate, ammo and line of sight.
- Send hidden information only to players entitled to it.
- Rooms, private lobbies with a code, host controls, reconnect to the same slot, lag compensation.

## Phase 1: match flow
- 5v5, first to 4, overtime at 3-3, side swap after 3 rounds.
- Lobby, map vote, operator ban, operator and loadout pick, site pick (defence), spawn pick (attack).
- 45s prep, 180s action, 7s plant, 7s defuse, 45s fuse.
- Hidden bomb sites in pairs, defuser carrier, drop and pickup.
- Round end reason, match summary, MVP, rematch.

## Phase 2: destruction
- Soft walls, floors, ceilings and hatches; hard structure; glass; barricades.
- Bullets penetrate soft surfaces with damage falloff and leave see-through holes.
- Melee, shotguns and explosives make different shaped openings.
- Defenders reinforce walls and hatches from a shared pool of 10; attackers need hard breach tools.
- Rotation holes, vertical play, debris and dust.

## Phase 3: movement and gunplay
- Walk, silent walk, sprint, crouch, prone, lean, vault, rappel (up, down, inverted, window entry).
- Sprint-to-fire delay, aim-down-sights time, per-weapon recoil pattern, spread, range falloff.
- Head, body and limb damage; magazines with a chambered round; tactical and empty reload.
- Attachments: sights, barrel, grip. Primary and sidearm.
- Down but not out, bleed-out, revive; friendly fire with penalties.

## Phase 4: intel
- Attacker drones: drivable, jumping, visible, shootable, usable in prep and action.
- Fixed cameras and placeable defender cameras, all destructible.
- Scanning needs a real line of sight. Pings, compass callouts, room names.
- Directional footsteps by surface, occlusion through walls, gadget audio cues.

## Phase 5: gadgets and operators
- Attack roles: hard breach, soft breach, anti-gadget, intel, flank watch, smoke and cover.
- Defence roles: traps, wall denial, projectile interception, jamming, intel, anchoring, healing.
- Common: frag, flash, smoke, breach charge, claymore, barbed wire, deployable shield, impact grenade.
- At least 10 original operators per side, each with speed and armour trade-offs and a counter.
- Every gadget: placement preview, limited count, destructible or counterable, line-of-sight checks.

## Phase 6: interface
- Own visual style. Screens: menu, lobby, bans, loadout, site and spawn pick, HUD, scoreboard, round end, match end, settings, shooting range, tutorial.
- HUD: health, ammo, gadgets, team status, timer, score, compass, objective, hit and damage direction, kill feed, contextual prompts.
- Spectate teammates and cameras after death, killcam, match replay.
- Settings: sensitivity (hip, ADS, drone), FOV, keybinds, volume sliders, colour-blind options, touch layout.
- Text and team voice chat with mute and report.

## Phase 7: animation and models
- Skinned first and third person rigs, original style.
- Idle, move, stance changes, lean, vault, rappel, aim, fire, reload, weapon swap, melee, throw, deploy, reinforce, barricade, plant, defuse, down, revive, death.
- Visible hitboxes must match hitboxes. Readable silhouettes per operator. Levels of detail and compressed assets.

## Phase 8: maps and bots
- Original maps with multiple floors, two or more site pairs, several attack entries and rotation routes.
- Bots drone, breach, reinforce, plant, defuse and retake.
- Headless balance report per map: win side, end reason, plants, duration.

## Phase 9: progression
- Player profile, stats, unlocks, ranked rating, leaderboard, custom match rules. Needs accounts and a database.

## Additions A: rules and combat (merge into phases 1-3)
- No respawns. Headshots are lethal. A player already down can be finished.
- Round win by elimination, defuser detonation, defuser disabled or time out. Attackers eliminated after planting still win unless the defuser is disabled.
- Plant and defuse can be interrupted; no progress is saved.
- Defenders leaving the building early are revealed. Spawn-peek risk and attacker spawn choice are part of map design.
- Operator and role swap during prep. Speed and armour ratings from 1 to 3, inversely linked.
- Injured movement, hit reactions, suppression of aim while reviving or using a tool, weapon holstered during gadget use.
- Destructible lights and small props; barbed wire slows and makes noise; electrified and jammed surfaces.
- Gadgets interact: electricity destroys breaching tools, jammers stop drones and remote charges, interceptors stop projectiles.

## Additions B: information and team play
- Prep-phase intel: identified enemy operators and objective location shown to the team.
- Dead players keep helping through cameras and drones, with pings.
- Ping the operator type when scanned. Callouts change with the room and floor.
- Sound cues for reload, weapon swap, rappel, barricade, reinforce, plant and each gadget.

## Additions C: modes and match types (phase 9)
- Quick match, unranked, ranked, custom, versus bots, training grounds.
- Secondary objective modes: hold an area, rescue or protect a hostage. Short arcade variants.
- Ranked placement, rank tiers, seasons, leave and abandon penalties, surrender and rematch votes.

## Additions D: onboarding, safety, presentation
- Tutorial, per-operator trials, loadout presets, shooting range with damage numbers and recoil practice.
- Difficulty levels for bots.
- Report, block, mute, reputation, anti-cheat logging, inactivity kick.
- Observer mode for hosts with free camera and player views.
- Original cosmetics, unlocks, daily challenges and a season track.
- Menu music, round stings, announcer lines, operator barks, all original.
- Controller support, subtitles, remappable touch controls, frame-rate and quality settings.
