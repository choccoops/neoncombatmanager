# Changelog

## 1.92.10

More fixes from live tests on Foundry 13.

- **One Darkness, not two.** Someone could end up with the same automatic condition twice (Darkness at -4 counted as
  -8). Doubles of what the module places by itself are now taken off as soon as they appear, and on load.
- **The GM can call as an NPC with no number.** The NPC calls as its directory contact; without one, you're asked
  whether to give it a number, and its calls show as an unknown caller.
- **A Holocall that isn't made always says why**, on screen and in the console: first of all when the person called has
  no number.
- **Broken Ribs and Foreign Object** still reopen at the end of the Turn when the GM's page was reloaded during it.
- **The City Map** no longer fails when a place is selected while it's opening, and opening it twice at once gives one map.

## 1.92.9

Fixes from live tests on Foundry 13.

- **Scopes work again.** TeleOptics, binoculars and a gun's own scope failed with "range: must be a finite number": the
  token's sight never changed and *Look across* kept asking for a scope. They now raise the token's sight and put it
  back as it was. If Foundry refuses the change, nothing says the scope is up.
- **Switching from one scope to another** no longer keeps the first one's distance for *Look across*.
- **A ricochet leaves the cover out.** The attack card says what the shot went around, and the damage card no longer
  offers to hit that cover. The bulletproof glass of the seat a target sits in still counts.
- **Next round** now shows for the Sovereign, Igla, Cleaver and Triple Threat too, whose cards word it differently.
- **Never mention to others** changes to *Mention to others again* as soon as it's clicked, without reopening the sheet.
- **The Action HUD** shows a new layout as soon as it's saved.
- The README now says what the module does: heat shows in Infrared; UV shows blood and *Visible only in UV* marks.

## 1.92.8

Neon Chat formats like Discord across several lines, and the stage handles a full cast.

- **Multi-line formatting works.** Lists with several items and nested items, numbered lists, quotes over several
  lines, a heading followed by text, and fenced code blocks now come out as typed. Before, only the first line of a
  block was read.
- **Links are left alone.** Formatting characters inside a web address no longer break the link.
- **More of Discord's rules:** formatted link labels, `<https://…>`, lists that start at another number, and blocks
  inside quotes. `>` needs a space after it, so `>:(` is not a quote.
- **Emotes and rolls follow `/as`.** `/em`, `/me` and `/r` after `/as Name` now come from that character, also for a GM
  with no token selected.
- **Speaking as someone with no token on the scene** stays in character and shows on stage.
- **Editing a message** shows the text as typed, formats it once on saving, keeps line breaks, and keeps the results
  of inline rolls.
- **The stage:** the highlight moves to whoever spoke last, system cards no longer appear as speech, spoilers stay
  hidden until clicked, two quick lines no longer garble each other, and `/narrate` shows on an empty stage.
- Masked links can no longer carry anything but an http or https address.

## 1.92.7

What follows a private roll stays private.

- **Second Chance, Close Call and a granted Opportunity or Complication follow the roll.** On a blind roll these cards,
  and the cards from spending the result, go to the GM only; on a self or whispered roll, to the same people.
- **So do the other cards that come from a roll's card.** The Tarot Critical offer and draw, a weapon's own table, the
  Equalizer die, the Improved Smart retry, a net round, the Shock Tip and its Resist roll, damage to cover, a blast's
  Scatter and Apply cards, Second Heart and the Synaptic Accelerator reroll.
- A private follow-up that rolls dice posts as a card without 3D dice, so nobody else sees that something was rolled.

## 1.92.6

Owner rulings after the live tests, and a chase that wouldn't start.

- **WILL against a Netrunner is at least 2.** A mook written with WILL 0 now resists Jack In, a rattled port, being kicked
  out and Neuro-Spike with 2, and the card shows it. Penalties still apply on top and can take it lower.
- **A hidden security device shows itself when it goes off.** A hidden trap, turret or blade is revealed to everyone the
  moment it triggers or attacks. A camera that only notices someone stays hidden.
- **A Chain Reaction is as private as its roll.** On a blind roll the chain card, its Opportunities and Complications,
  its bonus damage and its 3D dice go to the GM only; on a self or whispered roll, to the same people.
- **A chase starts when the drivers have no token of their own.** On a chase map only the vehicles are on the scene, and
  rolling Initiative for the people inside threw an error. Their Initiative is now rolled with the system's own formula.
  The carousel's roll buttons, the Action HUD's Initiative and the Synaptic Accelerator reroll are covered too.

## 1.92.5

Found live testing every module on a GM and a player client.

- **A blind attack keeps its outcome with the GM.** The defender's automatic Evasion roll and the hit-or-dodge card were
  public even when the attack was a blind or GM roll, so the player learned the result. They now go to the GM only, and so
  do the follow-up cards of a blind roll (blast, quality, Blind Box).
- **No more "ActiveEffect does not exist!" warnings.** Everything that puts a condition on or takes one off (the API, linked
  conditions, turn triggers, the Triggler, weather, alerts, security, chrome switches) now goes through one queue per
  actor, so two changes at once can't ask for the same effect to be deleted twice or leave conditions behind.
- **The Action HUD keeps up with the scene.** It redraws when a security device is revealed, taken, switched or removed,
  when a piloted unit or a hacked target changes, after the character finishes moving, and when the vehicle they ride
  changes. A player who took a Control Node had to reselect their token to get the device's buttons.
- **The Sleep condition has its icon** (it pointed at a file that didn't exist).
- **`/narrate` no longer trips Automated Animations.** A bare line of text as a whole message made it log a selector error.
- **Calling the alert response with no combat running does nothing** instead of throwing.

## 1.92.4

Found running the player checks live with two clients.

- **Apply Damage on someone else's character says who applies it.** A player pressing the damage card's button on an NPC got
  Foundry's raw permission error. They're now told the GM, or whoever plays the target, applies it.

## 1.92.3

**Checked from the player's chair.** Everything a player can click was traced on a player's own client, and what they
ask of the GM's is now held to what their character can do. Tested with stand-ins that refuse what Foundry refuses; it
still wants a table with two people at it.

- **Ending your Turn in Sandevistan Time works for players.** Foundry refused it with a permission error and the Turn stayed put.
- **A card you've answered stays answered.** On a card the GM posted (damage, a Death Save, a defense, a Neuro-Spike,
  Humanity Loss, an Opportunity), a player's answer never went on the card: after a reload, or on another screen, it could be
  answered again. An Opportunity with more than one pick stopped with an error after the first.
- **Players can no longer touch characters that aren't theirs.** A player who knew how could have the GM's client put any
  condition on anyone, damage them, grab them from across the map, move them, or drive another vehicle in a chase. Now an
  attack's effect goes by that player's own attack card, a quickhack by their deck and their link, a grab by who's in reach, a
  chase by who has the wheel. Anything else is turned down: the player is told, and the GM's console says who asked for what.
- **Drivers whose car belongs to the GM** can use its NOS, spike strips, locks, trailer, flight and Optical Camo. They were
  told it wasn't theirs.
- **No GM connected?** You're told before you roll, not after the roll and the Cooldown are spent: quickhacks, Eject and
  Reboot, climbing, security devices and chases. An attack that couldn't put its effect on someone says so.
- **Turret cameras** you hold open from another scene, as their button offered.
- **NPC health set to Hidden** is hidden on the carousel: its colours and the Death Save badge gave it away. A concealed
  driver's vehicle and seat no longer show there either.
- **Blind rolls stay blind:** no hit or miss mark, no impact sound and no smart retry on the screen of whoever rolled.
- The climbing gauge no longer names a climber you can't see, and the chase button is in the GM's scene controls only.
- Double Down and Force Fate in the Plot Die window say what went wrong, if something did.

## 1.92.2

**Checked against Foundry 13.351's and Cyberpunk RED 0.93.3's own source** before its first live table.
What was wrong is fixed below. Tested with stand-ins that behave as the source does; most of it still wants a look at a table.

- **Looking through a camera with no token of your own on the map broke sight there.** With *Security:
  tokens to attack* off, or a camera with no HP, Foundry failed each time it worked out what you could see. It works now.
- **Walls stopped moves this module makes.** Foundry v13 holds them to walls, where v12 didn't. Someone held in a Grapple
  was left behind at a corner, and letting go of a climb or going off a ledge could leave the token where it was, still up
  high. Carried, thrown, falling and chased tokens now get where they should.
- **More listeners that could stop other features.** As with No Signal in 1.92.1: a setting that was off, or nothing to do,
  could end a Foundry step for every module after it (a map loading, a token or an Item changing). Each is fixed, and
  the release checks now look for them.
- **Players' requests go by who really sent them.** A player who knew how could have sent one in the GM's name. Repairing
  and tagging cover is now the GM's alone.
- **Chat:** Up in an empty box opens your last message to edit again (it stopped after the first thing you sent). The
  speak-as controls come back when the chat box moves between the sidebar and the map. Merged messages lose their
  repeated header again, and narration has its look back.
- **Visual novel stage:** the chat box and notifications no longer disappear with the rest of the screen.
- **An Item dropped on a character's token** is picked up once, and nothing else also takes the drop.
- **Initiative carousel:** *Under the scene tabs* could put it at the bottom of the screen. v13's tabs are down the side, so it
  stays at the top.
- **The Neon look** reaches v13's chat, sidebar tabs, scene controls, scene tabs and hotbar again.
- The Humanity Loss window shows its hint in the *what happened* box again.
- Camera and far-sight views no longer leave pictures behind in memory. An animation that fails stops, instead of failing
  every frame.
- **Quieter console:** no more warnings from here about a message's `user`, a table result's `text`, a token's `target` or the
  sidebar's `activateTab`. `api.lights.flash(token)` takes a token by itself.

## 1.92.1

**Lights, checked against Foundry 13.351's own source.** 1.92.0 was written from memory of it. What was wrong is fixed
below. Tested with stand-ins that now behave as the source does, still not run at a live table.

- **Fixed, found in a live run: No Signal stopped other features when a map loaded.** On every map that isn't a dead zone, its
  map-ready step ended Foundry's `canvasReady` hook for everything after it: 38 of 51 handlers in a world with all the Neon
  modules, ours and other modules'. Placed-light animations never started, and anything that sets itself up when a map
  loads could be skipped. Seen and fixed in Foundry 13.351; after the fix, animated lights play on load at 60 fps there.
- **The animation stopped while the light's own window was open**, and so did the editor's view of your changes when you
  opened it from there. Both play now. Saving with that window open no longer puts the plain light under the animated one.
- **Lights that grow or shrink beside walls** (and muzzle flashes) could twitch: for a frame, a new outline showed at the old size.
- **Brightness changes were only partly drawn** on a light left at Foundry's usual luminosity.
- **A light with an animation of Foundry's own** could get the wrong look, if it was off as ours began, or switched off as ours was
  removed.
- Dragging a light during a dark moment of its animation takes its old place off the map.
- A light with a priority moves the edge of the darkness it holds back.
- **Darkness penalties in scenes with global illumination.** Where it was too dark for the global light, it still counted as a
  lamp everywhere: characters got the Low Light penalty for Darkness, or none.
- Foundry's console no longer fills with warnings about `isDarkness`.
- Foundry v13's lights can't be selected. Copy, paste and edit go by the light under the pointer, or ask.

## 1.92.0

**Lights on the map can be animated.** Tested with stand-ins, not yet at a live table. Most in need of a look: that
colours and brightness really change on the map, that a turning beam is cut by walls, and the button in the light's
own window (docs/V13.md has the list).

- **Animate any placed light** with keyframes: colour, strength, brightness, reach, beam width, direction, on and off.
  It's saved on the light, everyone sees it in step, and the light's own settings are never changed. *Remove
  animation*, or turning this module off, leaves the plain light.
- **An editor** from the light's own window, the Lighting controls or the *Animate a Light* macro. The map shows your
  changes as you make them, to you alone, until you save.
- **Eleven presets**, from a neon sign to a lighthouse, and your own, kept in the world. **Copy and paste** between lights,
  all in step or one after another.
- **Photosensitivity.** Animated lights keep to three flashes a second together with the muzzle flashes. *Flashing
  lights* softens or stops them for each player, and so does Foundry's own *Light Source Animation* setting.
- The visibility penalties go by an animated light's own settings, so a flicker doesn't switch them on and off.
- 24 animated lights play at once on a scene. Darkness sources can't be animated.
- Animations from DF Active Lights aren't read. The editor says when a light has one, and leaves it alone.
- Lighting and sight that change all the time no longer hold up X-ray, heat, security and visibility updates.
- For other modules: `ncm.lights.placed` (docs/API.md).

## 1.91.1

Checked against Cyberpunk RED 0.93.3 and Night City Messenger 2.6.4. Tested with stand-ins, not yet at a live table.

- **Autofire damage with a rule of ours on it rolls the right dice.** On Cyberpunk RED 0.93.2, a Heavy Barrel, a Linked
  Attack, or a weapon whose 5s count as 6s (or that makes no Critical Injuries) could roll the weapon's own damage times
  the multiplier (5d6 for an assault rifle) in place of Autofire's 2d6. It's 2d6 on 0.93.2 and 0.93.3 now.
- **Fumble Recovery spares attacks** stays on by default: 0.93.3 doesn't fix that bug.
- Night City Messenger 2.6.4 needs no change here.

## 1.91.0

- **Neon Vehicles is the vehicle sheet this module works with now.** Chases, quickhacks, cover, the Action HUD, the
  portraits and hover info read seats, crews, guns and glass from it, and follow as they change. Vehicles made on an
  older vehicle sheet are still read, with or without it.
- **An empty driver's seat means nobody's driving.** Before, whoever sat first took the wheel. A driverless vehicle keeps
  its square in a chase, and the GM is told: at the start, when a driver leaves the wheel, at an obstacle and at the end
  of the Round. Jacking in to one with people aboard needs no roll, and says why.
- **Leaping** to another vehicle takes its first free seat that doesn't drive, and a full one refuses you. Before, you
  landed in its last seat, full or not. A move that's refused says why, and posts no card.
- The Action HUD updates for whoever's aboard when seats change, not only for the vehicle.
- Hover info shows a vehicle's mounted guns.
- Mounted guns fire through Neon Vehicles when it's on, so the damage button on their card works.

## 1.90.0

- **Hover info.** Point at a token: how far it is, its health, armor, weapons and conditions, and what your weapons need
  to hit it. Owners and the GM see everything. Everyone else sees what their character's Weaponstech and Basic Tech
  tell them, and never SP or ammo. Hidden, secret, unseen and cloaked tokens tell players nothing. Each player sets the
  parts, size, delay and colors.
- **DVs show in the hover info** now, not as labels on the map. *Where DVs show* brings the labels back, or shows both.
  The labels no longer show on a token its player may not be told about.
- **Pin it** with a key (unassigned: *Show or hide info on my target*).
- **Never mention an item**: a list of words or names, or a weapon or armor sheet's header menu.
- **MMuton's Hover Info isn't needed any more.** While it's on, its parts show in place of ours. Turned off, its settings
  come over once.
- **Fumble Recovery spares attacks** is now on by default: a temporary fix for a Cyberpunk RED 0.93.2 bug. A world that
  never changed the setting gets it. Turn it off once a system update fixes the bug.
- For other modules: `ncm.hover`; DV reports say what the distance goes by, and which weapons are empty (docs/API.md).

## 1.89.0

**Diwako's Core Additions and DF Active Lights aren't needed any more: turn them off.** What they did is part of this
module now. Your settings for the DV display, poor weapons, hit sounds and cover come over by themselves, once.

- **Neon Lights.** Muzzle flashes are animated lights drawn on each player's own screen: nothing is added to the scene,
  nothing can be left behind in it, and no GM has to be online. Each gun has its own, by fire mode and ammo; silenced
  guns barely flash, and launchers have a backblast. Shots flash without Automated Animations too.
- **Blasts light the scene**, and leave embers glowing, longer from Incendiary ammo (two settings).
- **Photosensitivity.** Never more than three flashes a second on a screen, all lights together, with brightness
  capped. Each player can soften them or turn them off (*Flashing lights*).
- **The DV display is our own**, with its settings for each player: Autofire on each gun's own table, underbarrels,
  height, and an unlinked token's own weapons.
- **Poor weapons** jam or break on a natural 1, read from the roll itself: a 10 that explodes into a 1 doesn't count.
- **Fumble Recovery.** Cyberpunk RED 0.93.2 takes the second d10 off a Solo's attack all the same. An optional setting,
  off by default, works around it.
- **Create Cover**, a **square area** tool, **your own hit sounds** and **MISS** on the map.
- An area attack from an unlinked token's own weapon faces that weapon's DV.
- For other modules: `ncm.dv` and `ncm.lights` (docs/API.md). Three new macros.

## 1.88.0

- **Looks like trouble.** With Night City: Style Over All active, a Facedown rolled from the Action HUD carries its +1 for
  a look that reads as a high or extreme threat, as a named modifier in the roll. Nothing changes without that module, and
  a Facedown rolled from the character sheet doesn't have it.
- Night City: Style Over All and Neon Style 2070 are in the recommended modules.

## 1.87.0

**For Foundry v13 and Cyberpunk RED - CORE 0.93.** This version needs both; on Foundry v12, stay on 1.86.1. Your
world's settings and flags are read as they are: nothing to convert.

- **Damage rolls.** Cyberpunk RED 0.93 makes its rolls a new way, and a changed formula was ignored without a word. Short
  bursts, extra Aimed Shot dice, drop-the-lowest, Heavy Barrel, Linked Attacks, rerolled 1s and the shells of an
  Autofire shotgun change the dice again. A Heavy Barrel's die and a Linked Attack's bonus are still multiplied with
  Autofire's 2d6.
- **Weapons whose 5s count as 6s** show the Critical Injury on the damage card itself, with its Bonus Damage added.
- **Damage and Death Save cards of ours** show their dice and work with Dice So Nice. A roll kept secret sends no
  dice, so nobody sees that something was rolled.
- **After the dice land.** With Dice So Nice, an attack's animation, sounds, areas, defence prompt, Chain Reaction and
  Tarot offer wait for the dice instead of giving the result away.
- **Fumbles.** Close Call, Second Chance and Chain Reactions read 0.93's fumbles (a negative second die) correctly.
- **The movement ruler is Foundry's own**, coloured by Move, Run and out of reach, on the squares, the line and the
  waypoint labels. A path with corners is measured along them, for the bands, the hold and the distance walked. The
  v12 ruler, its waypoint keys and the Drag Ruler hand-over are gone, with their settings.
- **Stairs, ladders and doorways** displace a token instead of walking it, so walls and the movement hold don't
  interfere. Pushes and dodges still glide.
- **Cover pieces** can be dragged through their own walls under v13's movement.
- **Muzzle flashes are Neon Arsenal's own light.** DF Active Lights has no v13 release, and Diwako's flashes need it.
  Same setting, for the GM's and the players' shots; Tech guns flash blue. A flash doesn't lift a darkness penalty.
- **Automated Animations 6.8** (it supports Cyberpunk RED itself). Neon Arsenal no longer writes over the entry AA
  found, reads the fire mode off the card (a hotbar macro has already put the sheet's back), and follows an unlinked
  token's own copy.
- **Diwako's DV display** lists an underbarrel's DV again, and sits beside the token.
- **Picked-up items** dropped on Cyberpunk RED's new sheet are Carried again; the sheet notes, the effects check and the
  combat tracker follow the new windows.
- The chat's completion popup no longer restyles Night City Messenger's cards.
- Gone, since v13 has its own: the roll privacy buttons.

## 1.86.1

- **Biomon Link: characters can be dragged in.** The Biomon window took no drops, and its "Link up" list only offered characters a player owns, so a GM with no player-owned characters had no way to set a link up. Now: drag a character from the Actors sidebar onto a link to join it, or anywhere else in the window to start one; or select tokens on the map and press **Link selected tokens** (a link's header has the same button for that link). The GM can link and unlink any character of the world. The implant rule still applies when its setting is on.

## 1.86.0

- **Control Nodes held after the dive.** Neon At Home 1.30 lets a runner keep their Control Nodes past Jacking Out:
  a Virus left in an architecture's root node (its bottom-most Control Node) while they hold it keeps the nodes they
  hold there, or across the whole fortress from its root architecture. Security now reads that record as well as live
  dives. A runner on it switches and reprograms the node's devices and looks through its cameras from anywhere, as a
  live holder does (the cards, the Deep Dive screen, Neon At Home's list of nodes they still hold), and pilots the
  tokens tied to it. Since they're no longer in a dive, a piloted token's rolls and moves come off their NET Actions
  for the Round as in the field. Diving back in, the dive's Turn counts again.
- **The record decides.** When a live dive and the record name different runners for one node, the record's holder
  has it: Neon At Home settles who took it over. Neon Combat Manager never writes the record.
- **Taken back.** When the GM's sysadmins take a node back in Neon At Home (a Watcher's roll against the Virus, or
  the GM's override), its devices and piloted tokens are let go at once, with the usual line to the runner and the GM.
- Without Neon At Home, before its 1.30, or if its API fails, everything works as before. A world where no runner
  keeps a node this way sees no change.

## 1.85.1

- **Piloting from a Control Node counts NET Actions in the field too.** In an encounter, each roll for a piloted
  token and its first move each Turn comes off the runner's NET Actions for the Round (2 / 3 / 4 / 5 by Interface),
  with what's left said on the card. With none left, the player's next roll for the unit and its next Turn's move
  wait for the next Round. NET Actions spent on anything else are still counted at the table, and outside an
  encounter nothing is counted. A Deep Dive is counted as before.

## 1.85.0

- **Drones on a Control Node.** The GM can tie any NPC token (a drone, an android, a guard bot) to a Control Node of a NET
  Architecture, from the Security systems window or the token's HUD. It uses the same architecture and floor list as a
  device. Whoever holds that node pilots the token: a runner who takes that floor in a Neon At Home Deep Dive, or one
  who takes it in the field with a deck. The Action HUD offers **Take its Control Node** (Interface against its DV, 10
  unless the GM sets one) on a token within 20 m/yds, and taking a device on the same node counts too. Several tokens
  can share a node. The first runner to hold it keeps it (2070 Core Rules ch.10, Hacking Things).
- **Theirs to pilot.** The runner's player gets that one token, not the actor's other tokens: they move it and use its
  attacks and skills from the Action HUD, with Cyberpunk RED's roll cards and damage from the card's button. A linked
  token (a named android) lends its actor instead. The runner's player and the GM each get one line when control starts
  and when it ends.
- **Its NET Actions.** Each roll, and the token's first move in a Turn, is one of the runner's NET Actions. From a Deep
  Dive it comes off the dive's Turn and goes in its log, as Neon At Home's Operate does, and with none left the next one
  waits. In the field the line says what it costs and the table counts. The token keeps its own place in Initiative.
- **Its eyes.** The runner's player sees what the token sees while they pilot it, the way a camera is looked through.
  On Neon At Home's Deep Dive screen the token is listed under its node, with no change needed there: **Look** and the
  switch take the controls.
- **Handed back** when they lose the node, let go, the GM takes it back, the token is destroyed or deleted, the players
  move to another scene, or the new setting *Security: tokens piloted from a Control Node* is turned off. It's checked
  again on every load. A world that ties no token works as before.

## 1.84.3

- **The Night City map is sharp when you zoom in.** The map kept itself on one GPU layer for good, and a layer like that
  is drawn once at the zoom it was made at, then stretched: opened on the whole city and zoomed in, the streets, labels
  and the Notable Places' markers went soft. It now takes that layer only while it moves and is drawn again at its new
  zoom a moment after it stops. Pan and zoom stay smooth.
- **Markers grow a little when you're close**: up to half again their size at the closest zoom, so place numbers and
  names read easily. They still sit on the same spots.
- **The closest zoom follows the picture**: half again past its own pixels, so 6x on the city and threat zones as
  before, 4.5x on the NCART poster (it went to 6x, past what the poster could show). The map pictures are unchanged.

## 1.84.2

- **Suppressed**: the condition's hint now says who doesn't roll against Suppressive Fire: anyone in cover, a
  Bulletproof Shield's holder and the one adjacent ally they shelter included (Core Rules, Chapter 07).

## 1.84.1

Rulings from the Item Compendium's full-entry pass. With Neon Hub 1.41.1.

- **Cooldowns, Operating System or not.** With an Operating System fitted, a Sandevistan's or Berserk's cooldown still
  counts from when it stops; a bare Sandevistan or Berserk now counts its hour from when it started (Item Compendium,
  Chapter 05). The start card says which. Timed chrome (an Adrenaline Convertor, a Reflex Tuner) counts its cooldown
  from when it was switched on too.
- **A Kerenzikov is Speedware**, with or without a Kerenzikov Boost System, which only adds its +2 Initiative. Neon
  Hub's Boost System now carries that +2 itself: the Kerenzikov condition leaves it out then, so it isn't counted twice.
- **Kirama Entry and Advanced Decks.** Kicked out of a Neuroport, or the link lost to range, is a safe Jack Out with one
  of these: no 60-minute lockout. The card says so.
- **Partition Wall** covers every quickhack with a Needs entry: Poison Pointers and Q-KRASH (which need the target's
  deck) are +2 DV against its owner too.

## 1.84.0

With Neon Hub 1.41.0, whose Item Compendium has the Corpochrome models.

- **Corpochrome counts as its base piece.** Wherever a rule here knows chrome by name, a brand-name model goes by the
  piece it's built on (Neon Hub marks it so; nothing changes for other chrome, and it works without Neon Hub):
  - a **Fenghuang Hu Shén-II** is an Adrenaline Convertor: its two Rounds (four with an Adreno-Trigger), the half
    hour before it works again, and the reminder as a fight starts;
  - a **Dynalar PX-12 Coolant** is a Newton Module: set on a piece from the Action HUD, it halves that piece's
    cooldown, and it's the Newton Module a Quantum Tuner needs;
  - a **Biodyne WR-098 Infiniti** is a pair of Skydrivers: a fall 4 m/yds shorter, and two cyberlegs that take a
    fall's damage; **Jinguji Superlegs** are Romanova Cyberlegs for falls too;
  - a **Kendachi Opti-Blade** takes a Knee Mounting as a Popup Melee Weapon does, and an Enhancement on any model
    counts as one on its base piece;
  - the Cyberarm models (Arasaka Kohama MZ, Jinguji Superarm, Militech Cannonade) are cyberarms for Limb Seize, and
    a quickhack's Needs read the base piece's name everywhere;
  - gear the settings list by name (breathing, vision and so on) matches a model by its base piece too.
- For other modules: `countsAs(item)` in `scripts/util.js` reads the flag (`flags["cpr-neon-hub"].countsAs`).

## 1.83.0

For other modules. Nothing changes at the table.

- **Hooks for the Alert.** `alertRaised` (combat, alert) when the Ladder reaches Alert, `alertResponse` (combat, alert)
  when the countdown runs out, and `alertCleared` (combat, { called }) when it ends, on every client.
- **Hooks for chases.** `chaseStarted` (combat, chase) and `chaseEnded` (combat, chase, { over }), on every client.
  A chase already running when the world loads is not a start. The names are in `api.hooks`.

## 1.82.1

- **Losing a connection to range is an unsafe Jack Out.** A link that drops because its target went out of range, or
  because a direct connection came out, locks the Netrunner out of that target for 60 minutes, the same as being
  ejected. A link to someone who died just ends.

## 1.82.0

- **Quickhacks have a range and need a line of sight.** A hand-held deck reaches 6 m (8 m with a Range Upgrade), a
  deck in a Cybersuite 50 m, plus 10 m for each Sigbooster. Distance is measured to the target's token, or to their
  vehicle's when they ride with no token of their own; riding the same vehicle is always in range. Jack In, Breach
  and every quickhack check it as they're used: too far, or a wall in the way, gets a card saying by how much, with no
  roll and no Cooldown. The Jack In entry shows the distance against your reach.
  - **Out of range, the connection drops**, as the rules say, when either side moves away; so does a link to someone
    who has died, and a direct connection when one of you leaves the vehicle. Losing sight doesn't drop a link you
    hold; it stops you using it until you can see them again.
  - A world setting, **Quickhack range and line of sight**: enforce (default), warn only, or off. The GM can run a
    refused Jack In anyway.
- **A concealed occupant stays unnamed on their own rolls.** When someone in a vehicle is concealed from you, their
  WILL, Evasion and Resist cards reach you with the same dice under "Vehicle · Seat"; their owners and the GM get the
  real card. The module's own cards and labels use the same name. (Foundry sends whispers to every client, so this
  keeps the name off the screen, not out of a determined player's reach.)

## 1.81.0

- **Who's in the car.** Hover a vehicle (or select or target it) and a row of small portraits shows everyone aboard,
  the driver first; a suit shows its pilot. **Click a portrait to target that person.** If they have a token on the
  scene it's targeted as usual; if not, no token is made: your pick is kept, ringed on the portrait, and shown to the
  others as a pip. Right-click opens their sheet.
  - **Quickhacks** run on a picked occupant: Jack In, Breach, quickhacks, Eject. So the way in through a driver on
    the Personal Link now works: their portrait, their Passwalls, then the vehicle.
  - **Attacks** on a picked occupant use their dodge, armor and HP, with the DV measured to the vehicle. The vehicle
    isn't their cover; only Bulletproof Glass at their seat is, and the card says so.
  - **Who sees them** is a world setting (Occupants shown: everyone, silhouettes for those not aboard, or GM only),
    and the GM can conceal one vehicle with the eye at the end of its row. A silhouette shows the seat only and can
    still be picked. Owners and anyone riding along always see who's inside.
  - Area attacks don't reach occupants yet, and one occupant can be picked at a time.
- **Neuro-Spike needs the wire.** It only runs on a vehicle whose driver is driving by Personal Link (or on a powered
  suit, whose pilot is always plugged in). Someone at the wheel with their hands on it isn't a target.
- **Powered suits are recognised properly**, so their pilot gets the NewDash gauge. A suit is, in order: what the GM
  says (`api.rides.setSuit(vehicle, true)`, `false`, or `null` to work it out again); one of Neon Hub's suits; or a
  hand-made one-seat ride that has built-in chrome or is called a suit (ACPA, power armor, exo-suit, mech). A ride
  with more seats needs both the name and the chrome. Neon Hub's vehicles never count.

## 1.80.0

- **The NewDash.** Every vehicle has one unless its entry says "No NewDash".
  - **Drive by Personal Link**, a switch on the driver's At the wheel entry, for a driver with a Neuroport.
  - **A linked driver is in the way.** A Netrunner who isn't aboard can't Jack In to a vehicle whose driver is on the
    link until they are jacked into that driver with every Passwall down. The card says so, and no NET Action is spent.
  - **No NewDash:** the vehicle can't be jacked into or quickhacked, can't be driven by link, and whoever is at the
    wheel has −2 to Drive Land Vehicle.
  - **The dash**, a line for the driver and anyone aboard with a Neuroport: SDP, SP and MOVE, and on a click the
    rounds in each onboard weapon, NOS and spike strips left, the chase speed, and any Netrunner known to be in its
    systems. `api.rides.hasNewDash(vehicle)`; a GM can set `flags.cpr-neon-combat-manager.newDash` either way.
  - **The gauge on screen.** While you drive or pilot, or ride linked by a Neuroport, a small panel at the right edge
    shows the vehicle's SDP as a bar (Sound, Worn, Damaged, Critical, Destroyed), its SP against its full value, MOVE,
    the rounds in its onboard weapons, NOS and spike strips, and warns of an intrusion. It updates as things change,
    folds to one line, and its title opens the full dash card. A suit's pilot gets it for the suit. The GM sees it for
    the vehicle selected. Each player can switch it off (Show the NewDash gauge), and the GM can for the world.

## 1.79.0

- **Ganger and Exec come from Neon Hub's Street Cred** (Neon Hub 1.38.0). A member's Role and Rank show with their
  other Roles, and the HUD's Role group gains **Call Backup** for a Ganger and **Role Perks** for both. An old Exec
  or Lawman Role item on the sheet no longer counts while Neon Hub tracks the Role.

## 1.78.0

- **Twin-Linked is a real attack.** With two or more Twin-Linked guns in hand, a **Linked Attack** switch appears on
  each. Fire from the biggest gun: the roll is that gun's own attack roll, with the wielder's lowest Skill among them
  applied as a named modifier and the highest DV among them used for the hit. Every linked gun spends its rounds, and
  the damage roll adds 1 for each d6 the others would have rolled. The cards say who fired along, whose DV and which
  Skill were used. The attack is refused, with the reason, when a linked gun is short of rounds, the guns mix
  explosive and non-explosive, one can't do the fire mode, or it's fired from a smaller gun.
- **Blazing Fury Cyberhands roll their damage.** The margin over the defender's Evasion is taken from the defence
  result, so the damage roll from the card shows the dice, halves them and multiplies by the margin (capped at half
  the Skill), with the sum spelled out. With no defence roll to read, the card asks for the margin. A miss puts a
  Recovering condition on the attacker through their next Turn.

## 1.77.0

The six entries 1.76.0 left out. With Neon Hub 1.36.0. Untested at a live table.

- **Launch Capacity Override.** With the Combat Software chip set to it, a Popup Grenade Launcher or Projectile Launch
  System holding 5 has a **Full Launch** switch: the next shot empties the magazine over a 14 m by 14 m area, at −2 to
  dodge, and the cards say to roll damage per target. Reloading takes one Action more.
- **RangeGuard.** A ranged hit ablates the skin armor it's fitted to by 1 less. Like ProxiShield, this needs the
  attack, so it applies to damage applied from a damage card or an area.
- **ThermaSkin.** Below SP12, damage from Incendiary ammo or a flamethrower and the On Fire burn are halved; from
  SP12 the wearer can't be set On Fire. Fire damage applied with no card behind it isn't recognised.
- **Popup weapon mounts.** A weapon stowed in a Popup Melee or Ranged Weapon mount is in the HUD's weapon list with a
  Popup tag, and each mount is a Chrome entry that opens Neon Hub's "which weapon goes in it" picker.

## 1.76.0

Fitted gear does what its entry says. An audit of the Item Compendium's attachments, upgrades, cyberware and
enhancements found 232 that were left to the table; this release, with Neon Hub 1.35.0 and Neon At Home 1.19.0,
automates most of them. Everything here is new and untested at a live table: expect rough edges, and tell us.

- **Attachments feed the weapon's rules.** What is fitted to a weapon (also inside a Variable Scope Mount or Magrail
  Kit) now adds to the rules read from the weapon's own card: attack and Autofire modifiers, Aimed Shot dice,
  Critical Injury bonus damage, extra ablation, reload changes, reminders on the right card. Bleedout, Headtoll,
  Zenith, Foregrip, Auto-Compensator, Haemocide, Firecracker, K.O., Match Trigger, Supercharger and some thirty more.
- **Switches on the weapon's HUD entry.** Bipod deployed, Cocking Lever, Heavy Barrel, Airburst, Airstrike, Recoil
  Padding, Pax, Folded, Held Action for the Kanetsugu and Saika scopes, Burst for Burst Mod Internals, and the Combat
  Software charges. One-shot switches clear after the roll.
- **Scopes and sights add their +1 by distance.** Short Scope and Glow Sights to 12 m, Long Scope 13 to 50 m, Sniping
  Scope and TeleOptics from 51 m; two of the same band don't add. Sawn Off, Chainsaw Grip and Steadied Scope use the
  same bands.
- **In hand:** Race Build, Reflex Sight and Low Latency give their Initiative while the weapon is held. Gambiteer and
  Panorama change the Smart retry. Angled Foregrip and Rubber Grip take back part of a penalty. Clutch Padding and
  Isometric Stabilizer count toward a weapon's BODY requirement.
- **Underbarrels and popup guns are weapons**: they get a DV, their rules and their area like any other.
- **Variants:** Weapon Tuning, Bladesmith, Burst Mod Internals, Modified Plating, Nanoweave Rebuild and the tires
  follow the option Neon Hub asks for when they're fitted.
- **Defences:** Critical Injury immunity (Advanced Neural Link, RacerBracer, Reinforced Cyberlimb, Titanium Bones,
  Countershell, Crumple Shell); ProxiShield, Peripheral Inverse and Ablative Grid against hits from within 6 m;
  ThreatEvac; Scar Coalescer; the first-loss-each-Round rules of Armored Hide, Tower Style, Nanoweave and Reactive
  Armor Panels; Anti-Blast Layer; Blast Resistance Kit; Dragon Skin; Mag Boots; Sealed Environment; Climate Control.
  The close-range cuts need the attacker, so they only apply to damage applied from a damage card or an area.
- **Actions on the HUD:** Dazzle (Flashbulb, Sparkle-ize, Laser Pointer) against Anti-Dazzle and OptiShield; Second
  Heart and Cardiac Surge on a failed Death Save; Shock Tip; Gang Jazzler; Synaptic Accelerator's reroll; Detox Cycle;
  Kairos 6-M; Scarab, Trauma Response Nanomatrix and Fleshweave's repair on skin armor; Rocket Boosters, Breaching
  Shoulder Armor, thrown shields, Deployable Armor, Assault Style; Porcupine Hands.
- **Timed chrome:** Adrenaline Convertor, Reflex Tuner and Revulsor run for their Rounds and then rest; Adreno-Trigger,
  Axolotl, Newton Module and Quantum Tuner change the times. Chameleon Coating drops when its wearer moves 2 m.
- **Uses are counted**: once a fight, once a day (24 hours of world time) and cooldowns. `api.uses.reset(actor)` clears
  them.
- **Chases:** tires, thrusters, Stunt Frame, a trailer in tow and the AV-4 Engine Upgrade change the driver's rolls;
  Hardwired Locks, Crash Control System, KRASH Barrier and Hardened Circuitry do their part.
- **Quickhacks:** RAM Manager, RAM Reallocator, Feen-X, RAM Recoup, Bioconductor, COX-2 and the Integrated Netstation.
- **Fixes on the way:** SP shown by the module counts armor upgrades and skin armor; the armor penalty is read per
  STAT; "LL/IR/UV" on a card gives all three senses and a cloak's card no longer gives its wearer Infrared and UV;
  Brimstone Coating can't be set On Fire; Level Damper can't be deafened; a Cyber-Mask is breathing gear; a Universal
  Booster adds 5 to Speedheal.

## 1.75.0

- **Active Effects that outlive their cause are found and cleared.** A Critical Injury puts a
  marker effect on the character; if the injury came off the sheet while no GM's client was there
  to tidy up, the marker stayed, and Cyberpunk RED's Effects tab offers no delete button for it
  (it only shows one on effects whose source is the character itself).
  - **When the world loads**, the GM's client removes every effect left behind: an injury's marker
    whose injury is gone, an effect that came along with a condition since removed, and an effect
    whose source no longer exists. It says how many went.
  - **Check effects**, a new GM button at the foot of the sheet's Effects tab, lists every effect
    on the character with its state (applies, switched off, left behind and why, run out, or from
    which item), clears the ones that no longer apply in one click, and has a bin on each of the
    character's own effects.
  - **A delete button for the GM** on every one of the character's own effects in the Effects tab
    that the system gives none. An item's effect still goes when the item does.
  - `api.effects.report(actor)`, `purge(actor)`, `remove(actor, effectId)` and `open(actor)`.

## 1.74.1

- **Fixed: tokens beside the Initiative carousel couldn't be hovered or clicked.** The carousel is
  as wide as its top bar, and the whole row its cards sit in took the pointer, so a token on the
  map level with the cards but off to their side was out of reach. Only the bar and the cards
  take the pointer now; the rest is the map's.

## 1.74.0

- **A scope's view needs a scope.** A Sniper Rifle with no scope used to get the Scope action at
  800 m, by a setting that was on by default. How far a gun shoots isn't how far its owner sees:
  the setting *A Sniper Rifle is scoped* is gone, and a weapon gives the Scope action only when it
  has a scope, out to what that scope sees (a Long Scope 100 m, a Sniping Scope or TeleOptics
  800 m, a scope that names its own distance that far).
- **A scope the gun comes with counts.** A named weapon's attachments are printed on its card, not
  fitted as items, so a rifle that ships with a Sniping Scope had none as far as the Scope action
  knew. The weapon's own *Built-in* line is now read: 42 weapons in the Item Compendium get their
  scope this way, the three Militech Stalkers (Neon Hub 1.33.0) among them.

## 1.73.1

- **Spike strips are counted.** Each Deployable Spike Strip install is one strip: dropping it uses
  it up, the button says how many are left and greys out at none, and *Reload the spike strips*
  (10eb each, with the vehicle stopped) brings them back. Until now the driver could drop them
  without limit.

## 1.73.0

- **Fixed: the Sight range haze stayed over a scope's view.** Through a scope the clear part is a
  cone plus a small circle round the viewer's feet. They were cut out of the haze as two shapes,
  they overlap, and overlapping cuts cancel: the haze lay over the whole cone. The clear part is
  now cut as one outline.
- **Aboard a vehicle, the Action HUD gives your seat's actions, chase or not** (Turn group).
  - **At the wheel:** *Fire the NOS* (an extra Move Action; a tank is spent and counted, once a
    day each), *Ram the target* (6d6 to each side from a Roll damage button, soaked by armor; a
    Combat Plow spares the rammer and hits for 8d6 when the NOS fired this Round), *Drop a spike
    strip* (DV17 for whoever's tailing, or 4d6 from the card), and *Seal / Open the locks* of a
    Security Upgrade, with its bypass DV by grade (15, 17 or 21).
  - **A seat with a gun on it** fires it with the rider's own Skill: Attack, Autofire, Suppressive
    Fire, Damage. With Neon Hub 1.31.0 an Onboard Machine Gun and a Rocket Pod are such guns, on
    the driver's seat.
  - **A suit's pilot** (an ACPA on the vehicle sheet) gets the weapons built into its installed
    cyberware the same way.
  - Everyone aboard gets a button to open the vehicle's sheet.
  - Selecting a vehicle's token gives the HUD of its driver (or the first of yours aboard), as it
    already did in a chase.

## 1.72.1

- **Fixed: the map could still go black at 50 m after 1.72.0.** A token that carried the old range
  on its light perception kept it until a GM's client put it back, and only the client Foundry
  calls the active GM did that. Now any GM's client does it, as a scene opens and when that GM
  selects the token; and until then every client reads past the old limit, so the map shows at
  once. A limit you set on a token yourself is left alone.
- `api.sight.status()` says more: the module and Foundry versions, the token's own sight settings,
  how far its light perception reaches, and whether the scene has global light.

## 1.72.0

- **Sight range keeps the map in view.** Past the naked eye's range the map used to go black:
  the range was set on each token's light perception, and Foundry stops drawing the map where
  that ends. Now the map stays visible as far as the token's sight runs, with the haze over the
  part past the range, and only the **people** out there are hidden until they come closer or a
  scope is on them. Walls block as always.
  - How: nothing is written on tokens any more. Foundry's light perception is asked one more
    question, for tokens only: is that token within the range this one makes people out at (50 m
    by default, or a scope's reach while it's up)?
  - A scope still narrows vision to its cone and reaches as far as its card says; binoculars
    multiply the naked-eye range.
  - Tokens the old way had changed are put back as they were, by themselves, as each scene opens.
  - `api.sight.status()` now also says whether the detection check is in place.

## 1.71.3

- **Fixed: the Sight range haze darkened what the character could see.** The clear area is cut out
  of the haze, and that cut was lost whenever the area reached past the edge of the map (a token
  near a border, or a narrow map such as the Badlands test range), leaving the haze over
  everything in view. The haze is now drawn large enough to hold the clear area wherever the token
  stands.

## 1.71.2

- **Fixed: the Sight range haze didn't appear.** As a world loads, the first scene is drawn before
  the game knows who its active GM is, so the pass that gives each character token the naked-eye
  range found no GM and did nothing: tokens kept unlimited sight and there was no haze to draw
  until the scene was changed or the setting toggled. That pass now runs again once the world is
  up. Two more things so it can't stay missing: the haze is drawn at the naked-eye range for a
  character's token even before its range has been set, and selecting such a token as GM sets it.
- `api.sight.status()` says, for the token you have selected, whether the feature and your haze
  are on, the range found and whether the haze is drawn; `api.sight.sweep()` sets the scene's
  tokens now and `api.sight.redraw()` draws the haze again.

## 1.71.1

- **Sight range is on by default.** Characters make out other people to 50 m with the naked eye;
  past that the map is hazed and nobody on it shows until they're closer or looked at through a
  scope (a Long Scope to 100 m, a Sniping Scope to 800 m). A world that never touched the setting
  switches on with this update: the GM's client sets each character token's light perception as a
  scene opens, keeping what the token had. Switch it off again under *Configure Settings →
  Neon Combat Manager → Neon Arsenal → Sight range*, and every token goes back as it was.

## 1.71.0

- **The highway runs up the map.** Vehicle tokens are drawn nose up, so the road now runs bottom to
  top (36 by 128 m) in both highway scenes and the *Chase Highway (new scene)* macro, and it slides
  down under the tokens.
- **A calmer road.** It streamed past fast enough to be hard to look at. The speeds are about a
  eighth of what they were: at *chase* the map's length now takes about 17 seconds to go by, where
  it took 2; *cruising* is half that pace and *flat out* twice it.
- **Chases run up the map too.** Forward is toward the top on any scene: the pursuers start lower
  down, the last vehicle stands near the bottom edge, the GM drags a vehicle up or down the road to
  move it a square, and left and right is free for lanes. The range bands are drawn across the
  road, labelled down the left edge.
- **A Badlands test range** in the Maps compendium (*Test Ranges*): a straight desert road in
  daylight, 72 m wide and 768 m long, for trying scopes and how far tokens see. Token vision is on
  with daylight everywhere, so what a token sees is down to its own sight and its scope. A firing
  line sits 10 m from the bottom, with lines and labels at 25, 50, 100, 150, 200, 300, 400, 500,
  600 and 700 m from it.
- A highway scene you already imported or made keeps its old sideways road: import it again, or run
  the macro for a new one.

## 1.70.0

- **Guns that come apart, on the Action HUD** (Neon Hub 1.29.0's Militech Stalker). A modular gun
  in pieces shows in the Weapons group with *In pieces: put it together*; clicking it asks which
  Rebuild you're carrying to fit, and Neon Hub installs it. One in your hands gets a *Break it
  down* button with its other weapon buttons. A Stalker with a Power, Smart or Tech Rebuild fitted
  is read as that type, like any gun with a Rebuild installed. Nothing shows without Neon Hub.

## 1.69.0

- **Four more theater of the mind maps** in the *Neon Combat Manager: Maps* compendium: **Night
  Market, Rooftop, Nightclub** and **NCART Station**. That makes twelve backdrops, each a
  full-screen picture with no grid.

## 1.68.0

- **Theater of the mind maps.** The *Neon Combat Manager: Maps* compendium gets eight backdrops for
  a scene nobody planned: **Back Street, Dive Bar, Corporate Lobby, Megabuilding Floor, Combat
  Zone, Badlands Roadside, Ripperdoc Clinic** and **Dockside Warehouse**. Each is a full-screen
  picture with no grid and no vision or fog to set up: import it, drop the tokens on, play. They
  are in a *Theater of the Mind* folder; the highway scenes moved into *Vehicles & Chases*.

## 1.67.0

- **A Maps compendium.** *Neon Combat Manager: Maps* holds ready-made scenes to import. It starts
  with the Night City highway, twice: **chase: the road runs** (the road slides past under the
  tokens with Tile Scroll, as the *Chase Highway (new scene)* macro makes it) and **vehicle
  combat: standing** (the same road, still, for ordinary vehicle combat by the map: 2 m squares,
  128 by 36 m). The *Chase Highway: road speed* macro starts or stops the road on either.

## 1.66.1

- **Trap, turret and fall damage shows its dice.** The damage is still rolled and applied for you,
  and the card now lists every die: "3d6 (4, 2, 5) = 11", where it said "3d6 = 11". The same goes
  for a trap that slows, a turret's poison, damage at the start or end of a Turn (burning,
  bleeding) and weather exposure.
- **In a chase, an attack between two vehicles is at the range band's distance.** A chase square is
  drawn as five map squares whatever its range, so the DV shown for a shot from one vehicle at
  another went by how far apart the tokens stood (10 m a band), not by the band (13–25 m at three
  squares, 401–800 m at eight). Neon Arsenal's DV now reads the band: its far end, or its near end
  when either driver has Pulled in Close. Cyberpunk RED's own ruler still measures the map, so go
  by the DV on the attack card and the bands marked on the road.

## 1.66.0

- **Quickhacking shows its rolls, and the damage is yours to roll.** The cards used to state the
  outcome ("Interface 15 against DV10") with nothing rolled in chat, and damage was rolled and taken
  off HP for you.
  - **Every Interface Check posts Cyberpunk RED's own roll card** (Firewall, Jack In, Ghost Jack
    In, Breach, a quickhack, Stay Ghosted, taking a Control Node's device): the die, the
    modifiers, criticals and LUCK, as a roll from the sheet shows. The outcome card follows it. A
    Ghost's rolls are whispered to the GM and the Netrunner's players, like its cards.
  - **The other side's rolls are in chat too**: the target's WILL (or Interface) against a Jack
    In, a Counterhack Protocol, Gridlock ICE, the Netrunner holding on against an Eject. Each shows
    its die and what was added.
  - **Damage comes from a Roll damage button** on the quickhack's card. It posts Cyberpunk RED's
    damage card with the dice and its own Apply buttons, one for each token the hack reached
    (Contagion and a Spreader are one roll for everyone), straight to HP. Self-ICE: Defender is a
    -4 modifier on the roll, an overclocked deck's extra die and a speedware crash are in the dice,
    and a Byteforce's lowest die is rolled again on the card. Nothing is taken off HP until someone
    applies it. Neuro-Spike's 3d6 works the same way after the driver's Resist roll.
  - Still applied for you: damage to the Netrunner from their own gear (Counter-ICE Feedback,
    Vehicle ICE, a hot Byteforce, an overclocked deck), since nobody at the table rolls it.
- **A chase map: a Night City highway that never ends.** The macro *Neon Combat: Chase Highway (new
  scene)* (or `api.chaseMap.create()`) makes a scene of an elevated six-lane highway at night, 128 by
  36 m, whose road slides past under the tokens with theripper93's **Tile Scroll**, so the vehicles
  hold their places while the city runs by. The picture's ends meet, so it loops for as long as the
  chase lasts. *Chase Highway: road speed* (or `api.chaseMap.speed("stopped" | "cruising" | "chase" |
  "flatOut")`) changes how fast it runs. Vehicles drive toward the right of the map. Without Tile
  Scroll it is the same map standing still.
- **Chases are played on the scene; the Chase Grid window is gone.** In play the window was too busy
  and crowded with several vehicles. The vehicles' own tokens are the chase now (2070 Core Rules
  ch.11, Hot Pursuit).
  - **Starting.** Put the vehicles on the road, pursuers behind (to the left), five map squares
    back for every range band of head start; select them and start from the token controls (the
    car), `/chase` or `api.chase.start()`. Each starts in the square its place along the road says.
  - **The tokens keep the distances.** Every chase square between two vehicles is a band of five
    map squares. When the chase moves, the tokens slide; the last vehicle always stands at the back
    of the map, so the pack never drives off it (on the chase map the road runs past instead). The
    GM drags a vehicle along the road to move it a square; up and down the road is free, so lanes
    are yours. Strung out further than the map is long, the bands draw narrower.
  - **Whose Turn it is.** The vehicle of whoever's Turn it is gets a yellow frame and a tag with
    their name and seat ("Lattice · Passenger Seat"), and the range bands are marked along the road
    from that vehicle (0–6 m, 7–12 m, ...). The Initiative carousel shows each rider's vehicle and
    seat under their name. Under every vehicle: what it chose this Round, out of control, PIT,
    pulled in close, NOS tanks left, an obstacle still to pass.
  - **Actions by seat**, on the Action HUD's Turn group. The wheel: *Positioning* and *Chase
    Maneuver*. A seat with a gun mounted on it (MMuton's vehicle sheet): that gun's Attack,
    Autofire, Suppressive Fire and Damage, rolled with the rider's own Skill. Any other seat: *Help
    the driver*. Everyone: *Change seats* (a Move Action, to a seat with room) and *Leap to another
    vehicle*. A rider with no token of their own gets all this from their character; the GM (or an
    owner) selecting a vehicle's token gets the HUD of whoever's Turn it is aboard it, else its
    driver's.
  - **The GM's menu** replaces the window's buttons (the car in the token controls, `/chase`, or
    *Chase (GM)* on the HUD): start, add the selected vehicles, an obstacle at DV13 or DV17,
    position now, take the selected vehicles out (stopped or crashed), refill their NOS, end.
  - The rules underneath are the ones 1.64.0 and 1.65.0 brought (everyone aboard in Initiative,
    Positioning at the end of the Round, Maneuvers, Losing Control, NOS tanks, leaps, vehicle
    quickhacks biting). `api.chase.open()` is gone; `api.chase.menu()`, `turn()`, `fire()` and
    `changeSeat()` are new.

## 1.65.0

- **Chase Grid: what was left to the table** (2070 Core Rules ch.11).
  - **Leaps between vehicles.** Anyone aboard gets *Leap to another vehicle* (Action HUD, Turn
    group, and their vehicle's row) for every vehicle within their MOVE: measured from the far end
    of the range band, or the near end once their driver has Pulled in Close. They leave their
    seat and land in the other vehicle's last one (MMuton's vehicle sheet); a driver who leaps
    leaves the wheel empty.
  - **Losing Control.** A Maneuver that doesn't beat its DV costs the driver control: no more
    Maneuvers and no Positioning this Round (a Positioning roll already made is void), and the
    card gives the GM Back 1 square, Hits something (6d6 as ramming, applied) and Spins out. An
    obstacle is judged by how badly it was missed: by under 5 the vehicle drops back a square by
    itself, by 5 or more the driver Loses Control. A failed NOS still kicks, out of control.
  - **Ramming damage is applied**: 6d6 to each side, each one's SP stopping its share. A Combat
    Plow takes none, and adds 2d6 when the NOS fired this Round.
  - **NOS tanks are counted**: one for every NOS the vehicle lists (as many as the item's
    amount). Each fires once; a day of world time after the first they're full again, or the GM
    refills them from the vehicle's row. A vehicle that lists nothing isn't counted.
  - **System Override**: the Netrunner in the vehicle's systems has its Positioning and Maneuvers,
    rolling REF + Interface in place of the control Skill, until the hack wears off. Whoever's in
    the driver's seat gets nothing to do with the wheel, and passengers can't help.
  - **Kill Headlights**: -2 to the driver's Checks while the vehicle's token is in dim light or
    darkness.
  - `api.chase.leap()`, `leaps()` and `refill()`; `maneuver()` also returns `cost` (`"back"`,
    `"control"` or `null`).

## 1.64.0

- **Chase Grid** (2070 Core Rules ch.11, Hot Pursuit). The GM starts a chase between vehicle
  tokens from the token controls, `/chase` or `api.chase.start()`: the ones selected, or every
  vehicle on the scene. It opens for everyone as a line of squares with the vehicles on it, and a
  row for each with who's driving, the DV it positions at and the range to the others. The GM sets
  each one's square with its arrows.
  - **Everyone aboard joins Initiative.** Whoever sits in the vehicles (MMuton's vehicle sheet),
    with or without a token on the scene, is added to the encounter and rolls, at the start and
    when someone gets in. Drivers roll like everyone else.
  - **Positioning** on the driver's Action HUD (Turn group) and in the window: Move up rolls REF +
    Drive Land Vehicle, Pilot Air or Sea Vehicle (Athletics on a bicycle) against the DV for the
    vehicle's MOVE, a category lower below half its SDP; Keep pace and Slow down are free. When
    the Round turns, everyone moves at once and a card says who did what. If a driver hasn't
    chosen, the Round waits for them, or the GM presses Position now.
  - **Chase Maneuvers**: Pull in Close, NOS, PIT Maneuver, Pull Ahead and Ramming at their DVs,
    the last three at a vehicle 1 square away. The GM drops an **obstacle** (DV13 or DV17) and
    every driver gets its Maneuver. A failure's card gives the GM a Back 1 square button.
  - **Passengers** get Shout directions (Local Expert) and Spot what's coming (Perception); the GM
    grants the +1 from the card and the driver's next Check of that kind spends it.
  - **It ends by the book**: a vehicle more than 8 squares from every other is gone, one pushed
    below 8 MOVE crashes, the GM can mark one stopped or crashed, and with fewer than two left the
    chase is over.
  - **Vehicle quickhacks bite**: Emergency Brake drops it back a square at the end of the Round
    (once), Engine Kill every Round, Jammed Ignition keeps it from moving up or firing NOS,
    Throttle Surge leaves only Move up, Steering Lock fails any Maneuver with no roll. Engine Fire
    is -2 to the driver's Checks, Hydraulic Leak -2 for what flies or floats.
  - Left to the table: leaps between vehicles, applying ramming damage (the card rolls 6d6 for
    each side), what Losing Control does, and counting NOS tanks. A vehicle with no one at the
    wheel keeps pace.
  - Settings (Table rules): *Chase Grid (Hot Pursuit)*, *A chase puts everyone aboard into Initiative*.

## 1.63.0

- **Drones are their own kind of target.** A token whose name (or folder) says "drone" counts as a
  machine: a Kang Tao Circuit Breaker gets its +2 against it, and Short Circuit does 3d6 straight
  to it in place of the condition. A security device's token counts as a machine too.
- **A Zetatech Byteforce rerolls its lowest damage die** on its built-in quickhacks (Short Circuit,
  Overheat), and keeps the new roll. The card shows both.
- **Needs are checked before the roll.** A quickhack whose Need the target plainly lacks fails
  with no roll and no Cooldown; the GM is warned and can run it anyway. For a vehicle that means
  air or sea (read off its seats' Skills), a Communications Center or onboard weapons (read off
  its upgrades and description), and someone at the wheel for Neuro-Spike. When it can't be told,
  the quickhack runs and the card still names the Need.
- **A Manual System Reboot rolls the right Skill**: Air, Sea or Land Vehicle Tech by what the vehicle is.
- Not in this: what a chase does with a hacked vehicle. There's no Chase Grid to move it on yet.

## 1.62.0

- **Vehicles can be hacked** (2070 Core Rules ch.10, Hacking Vehicles). A vehicle is a token on
  MMuton's vehicle sheet or one of Neon Hub's 2070s vehicles.
  - **Jack In** is against whoever sits in its first occupied seat. Parked, there's no roll and no
    one to notice.
  - Each **Drive-ICE** upgrade on it is a Passwall (three at most). **Vehicle ICE** bites a Breach
    that fails: Zap Feedback, Adaptive ICE (+2 DV too), Neural Shock ICE, Counter-Breach (thrown
    out), Trace Protocol. Gridlock ICE and a Counterhack Protocol answer quickhacks.
  - The 23 **vehicle quickhacks** run on vehicles only, and Neuroport quickhacks on people only.
    Seventeen leave a condition on the vehicle (Engine Kill, Steering Lock, Engine Fire at 1d6 SDP
    a Turn...); the rest print what they do. **Neuro-Spike** gives the driver's player a button:
    Resist Torture/Drugs DV14, or 3d6.
  - **Manual System Reboot**: anyone aboard gets it on their Action HUD, and the driver's player on
    the cards. Vehicle Tech against DV13 clears every quickhack on the vehicle and throws every Netrunner out.
  - A **Drive Link** adds +2 to Breach and to quickhacks against vehicles.
- **Cybersuite perks.** The branded Cybersuite installed in you counts on its own:
  - Militech Tunneler: +1 to Jack In.
  - Kang Tao Circuit Breaker: +2 against vehicles and security devices, -1 against people.
  - NetWatch Data Ranger: +1 to quickhacks against Netrunners.
  - Arasaka Nagamasa: +2 on the first quickhack against a target who hasn't noticed your Ghost.
  - Zetatech Byteforce: a quickhack that beats its DV by 2 or less costs you 1d6.
  - Polska Watchdog (on the target): +2 to notice a Ghost in the port, and to eject.
- Not automated: the Byteforce's reroll of a damage die, drones as their own kind of target, a
  vehicle quickhack's Needs (air, sea, ejector seats), and what a chase does with any of it.

## 1.61.0

- **The quickhacks that were still done by hand.**
  - **Memory Wipe** drops the Awareness Ladder a step when their group is Suspicious or Searching,
    and says so when it changes nothing. A failed Ghost Jack In now climbs the Ladder itself.
  - **Cyberpsychosis** rolls its 2d6 Humanity Loss when its three Rounds run out (not when the
    condition is taken off by hand).
  - **Contagion** asks who else it reaches: up to two tokens within 4m of the target with no
    Self-ICE. One roll, the same to each.
- **Deck Hardware counts.**
  - On your rolls: Kiroshi Backdoor, Rocklin Limb Exploit, Zetatech Ghost Protocol and QKRASH Net
    add their +2 where they apply, shown in the roll dialog and on the card.
  - Militech Overclock adds 1d6 to Overheat (as it lands), Synapse Burnout and Contagion, and
    takes 1 HP from the Netrunner each time. A Spreader lets any quickhack that hits reach one
    more token near the target.
  - On the target: Partition Wall is +2 DV against quickhacks that need their chrome, Counter-ICE
    Feedback is 1d6 to whoever loses a Jack In or fails a Breach, and Trace-Back is called out on the card.
- Not automated: a Spreader's once-a-Turn limit, Drive Link (vehicles), and a Cybersuite's own perk.

## 1.60.0

- **Quickhack cards have their picture back.** The Jack In, Jack Out and quickhack cards pointed at
  an icon file that was never shipped; they now use Cyberpunk RED's Netrunning icon, and a
  quickhack's card shows that quickhack's own.
- **Quickhacks reach the Action HUD more reliably.**
  - A quickhack Program is recognised by its name as well as by Neon At Home's flag, so one made by
    hand or carried over from elsewhere still lists and runs.
  - A Cybersuite's built-in quickhacks list and run, with their own Cooldowns.
  - The deck that's equipped is the one read, ahead of one that's only installed somewhere.
  - With a deck and nothing to run, Netrunning says so ("No quickhacks in the deck") instead of
    showing nothing; before a Jack In, each quickhack says "Jack In first".
  - Cyberpunk RED's sheet still rolls a Program its own way (as a NET Architecture attack). Run
    quickhacks from the Action HUD: that's where the DV, Cooldown, condition and animation are.
- **What each quickhack does, checked one by one.**
  - Scannerz whispers what it finds to the Netrunner and the GM: installed chrome, Self-ICE, a deck.
  - Speedware Crash stops speedware that was running and rolls the 1d6 for the crash.
  - Poison Pointers names the Program the GM is to remove; Whistle refuses a target who knows
    you're in; a deck under Q-KRASH can't run quickhacks.
  - Override Lock stops Puppet and Cyberpsychosis, Heat Diffuser stops Overheat, and a Raven Heat
    Sink in your deck halves Cooldowns.
  - A quickhack with no condition of its own prints what it does on its card, and a Need the
    target's listed chrome doesn't meet is pointed out (the GM's call: a Mook's chrome often isn't listed).
- **More to do with security you hold.**
  - Whoever runs a turret's, blade's or trap's Control Node can **reprogram** it: it then goes for
    everyone but them and the players' characters, pass or no pass, until it's set back or the node is let go.
  - A turret can be looked through like a camera.
  - The card for a Control Node taken in a Deep Dive has a button for each: look through, reprogram,
    switch on or off. The same are on the Action HUD, and (Neon At Home 1.18.0) the Deep Dive screen.
  - `api.security.operate(actor, sceneId, tileId, "toggle" | "turn")`.

## 1.59.0

- **A Control Node taken in a Deep Dive is recognised more reliably.**
  - The Security systems window now offers the architecture's Control Nodes to pick from, instead
    of a floor to type. A floor typed before is read however it was written ("5A", "a5", "5").
  - A device hung off an architecture while someone is already inside it is theirs at once, and
    the dives under way are checked again when the world loads.
  - Taking the node now puts a **pass shard** to its devices in the netrunner's gear, so the
    devices still let them be after they Jack Out (before, control ended at Jack Out and the
    Action HUD went back to asking for the device's own Control Node). New setting, on by
    default: A Control Node taken in a Deep Dive comes with a pass shard.
- For Neon At Home 1.17.0's Deep Dive screen: `api.security.devicesOn(archUuid, floor, actor)`
  lists the devices a Control Node runs.

## 1.58.0

- **Look through a camera from anywhere.** A netrunner who holds a camera from a Deep Dive (or
  anyone carrying its pass) no longer needs a token on its scene. Neon At Home 1.16.0 lists the
  cameras they hold under **Security feeds** on the Deep Dive screen, and the card posted when
  a Control Node is taken has a **Look through** button for each camera. A click takes that
  player to the camera's scene and opens the feed; **Leave the feed** brings them back to where
  they were. The GM's client brings the player over, so a GM has to be online, and only to a
  camera a character of theirs may look through.
- For macros and other modules: `api.security.feeds(actor)` and `api.security.watch(sceneId, tileId)`.

## 1.57.0

- **Map gigs are filed in Neon Hub's Journal.** With Neon Hub 1.27.0 or later, every gig on the
  city map gets an entry under Gigs in the Neon Journal, and the two follow each other.
  - From the map: the entry is made with the gig and takes its name, status, client, place, crew,
    briefing and pay. It is shown to the players once the gig is on the board or handed out.
  - From the Journal: take, complete, fail or reopen it there, change its crew, client, briefing
    or pay, or rename it, and the map follows. Completing or failing it there sends the fixer's
    letters and the pay, as from the map.
  - The pay is one reward row on the Journal's gig, marked paid once the map has paid it, and pay
    settled in the Journal isn't paid again from the map. The Journal's objectives and other
    rewards stay its own.
  - Each gig on the map has an **Open in the Journal** button. New setting: Map gigs are filed
    in Neon Hub's Journal (on).
- **Security answers to a NET Architecture.** A device can be hung off one of the world's NET
  Architectures (Security systems window; name a floor if only that Control Node runs it). A
  netrunner who takes a Control Node there in Neon At Home's Deep Dive holds the device until
  they Jack Out, wherever they sit. A card tells them what they hold, with **Cut a pass shard**:
  one for themself and letters to the crew, without a token on the scene. Shards cut during the
  dive keep working after it. Devices without a Pass tag take the architecture's.
- **The Pass list is gone from the Security systems window**: passes are shards. A device that
  had a list keeps honoring it, and the window offers to clear it.

## 1.56.0

Night City Messenger 2.5.0 (its API 2.3.0) lets other modules put buttons under a letter. This
release uses that, and its key items and shards, for security passes and for gigs on the city map.
Everything still works on an older Messenger or without it, with less to press.

- **Pass shards for security.** A device has a **Pass tag**. Whoever carries an item with that
  tag is let be by the device, can switch it, and can look through it if it's a camera. Give a
  site's devices one tag ("every device on this scene") and one shard covers them all.
  - The GM ticks "make a pass shard" in the Security systems window: the shard lands in the
    Items sidebar, to drag onto a character.
  - A netrunner who has taken a device's Control Node gets **Cut a pass shard** on the Action
    HUD: a shard for themself, and letters to the crew through Night City Messenger. Each letter
    has a **Load onto a shard** button, good once. A letter doesn't reach a dead zone; then the
    shard has to change hands.
  - With Night City Messenger on, the shard is one of its key items (the same tag opens its
    locked shards, terminals and networks) and a data shard with the pass written on it. One of
    its key items with a device's tag works as a pass too.
- **The Pass list in the Security systems window** now lists every character, not only the ones
  a player owns, and the window scrolls when it is taller than the screen (the list sat below
  the bottom edge on smaller screens).
- **Gigs on the city map.** The GM adds gigs to a place: client, fixer, pay (split between the
  crew, or each), a briefing for the players and a note that is never sent. Put one on the board
  or hand it out; mark it completed or failed. Players see the work on the place and on the
  map's front page, and take it there. A place with work is ringed on the map, and work at a
  place the players haven't found puts it on their map.
  - With Night City Messenger, the gig's fixer (one of its directory contacts, put in the
    character's contacts first) writes to the crew: the offer, the confirmation, and how it
    ended. Under the letters: **Take the gig**, **Show on the map**, and **Collect** for the
    pay, which goes into the character's wealth with a ledger line, once.
  - Without it, or when a letter doesn't get through, the same words go out as a chat card to
    the character's players and the pay goes straight in.
  - **Send this place by letter**: a contact sends the crew a place, with a button that opens
    the map on it. A hidden place is revealed.
  - New setting: Gigs on the city map (on).
- Checked against Night City Messenger 2.5.0: holocalls, numbers, dead zones and the 2070 spam
  all use calls it still has. Nothing else needed changing.

## 1.55.0

- **Security devices can be targeted and attacked.** Every device with HP now has a token
  standing on its Tile: a camera 5 HP, a turret or a blade 25, the floors and panels their own,
  a gas room 60. Target it and attack it like anyone else; it has no armor. The token's HP is
  the device's: damage to the token comes off the device, and at 0 the device stops working
  and a card says so.
- The token follows its Tile: it is made when the device is, moves, turns and is renamed with
  it, is hidden while the device is hidden and shown when a search finds it, and goes when the
  Tile or the device does. HP set in the Security systems window is the token's too.
- Devices with no HP to lose (laser grids, tip-floors, blood swarms) have no token.
- Devices ignore each other's tokens, and one "Security Device" actor is added to the world
  for all of them.
- New setting, **Security: tokens to attack**. Off takes the tokens away.

## 1.54.1

- **A turret with nobody to attack holds its Action.** In an encounter, a turret or an
  automated blade that hasn't attacked this Round attacks the first character without a pass
  to come into its view, straight away, on whoever's Turn that is. That is its one attack for
  the Round; one that attacked on the Security systems Turn has nothing held.

## 1.54.0

- **Turrets and blades take one Turn, first.** In an encounter, the first time a turret or an
  automated blade has someone without a pass in view, **Security systems** joins the
  Initiative order at the top, above everyone, and stays there if someone later rolls higher.
  On that Turn every working turret and blade turns to its target and attacks once: the one it
  is following, else the nearest in its view. Walking into a turret's view no longer draws a
  shot on the spot, and nobody is attacked at the start of their own Turn.
- **One attack a Round each.** A turret or a blade attacks one target a Round, however many
  are in its view. With nobody in any device's view, the site's Turn is passed on its own.
- Outside an encounter a turret still fires when someone walks into its view, once.

## 1.53.0

- **Turrets turn to follow their target.** An Automated Turret sits on a swivel mount: it picks
  up the nearest character without a pass in its field of view and turns to keep them in its
  sights, up to 90° either side of where its Tile points at rest. It holds the one it has even
  when someone nearer walks in. Once they get behind a wall, out of reach or past what the
  mount can turn to, it takes whoever else it can see, or swings back to rest.
- **Traverse** is a new box in the Security systems window: the arc a mount turns through.
  Turrets start at 180°; 0 keeps a device fixed, 360 turns all the way round. Cameras and
  blades start fixed and can be given one. The GM sees a thin outline of everything a
  swivelling device can reach. Turning the Tile by hand sets where it rests.

## 1.52.0

- **Security systems on the map.** The thirteen Emplaced and Environmental defenses of the
  corebook (pg. 213-215; the 2070 Compendium's Security Systems) as Tiles, each with its own
  art, sounds and effects. On the Tiles controls, the new **Security systems** tool puts a
  device in the middle of your view, or sets up the Tile you have selected: its kind, name,
  HP, reach, field of view, Control Node DV, a turret's gun, a pit's depth, and who holds a
  pass. Devices the book hides start as hidden Tiles.
- **Observation Cameras** watch a field of view from their Tile. It turns with the Tile and
  stops at walls. The GM always sees it; players see it once they can see the camera. It
  turns yellow while someone without a pass is in it. A camera that sees someone tells the
  GM and whoever watches it, and in an encounter moves the Awareness Ladder up a step
  (a setting; not while a Netrunner holds its node).
- **Looking through a camera.** Whoever holds a pass to a camera, or has taken its Control
  Node, can look through it from the Action HUD: the view moves to the camera, its field of
  view is lit as your own sight, and a feed frame with a REC light sits over the screen,
  with buttons for the next camera and to leave.
- **Automated Turrets and Automated Melee Weapons** watch the same way and attack whoever
  enters without a pass, and again at the start of each Turn they're still in view: Combat
  Number 14 + 1d10 against the gun's range DV. A target who can dodge bullets (REF 8+), or
  anyone against a blade, gets a card to roll Evasion (or take the DV). A hit rolls the
  gun's damage and applies it, armor soaking and ablating; the Very Heavy Pistol's
  armor-piercing rounds ablate 2, the Flamethrower sets its target On Fire, and the
  Dartgun's poison is a DV13 Resist Torture/Drugs card.
- **Floor, wall and room defenses** go off when someone without a pass steps on their Tile
  (Stun Panels: within 2 m/yds):
  - Tanglefoot Flooring and Goop cut MOVE by 1d6 or 2d6 while the character is on them.
  - Electrical Flooring deals 6d6 on stepping on and at each Turn's start (armor soaks,
    isn't ablated); Ceiling/Wall Punchers deal 6d6.
  - Laser Grid: a card for DV17 Contortionist on entering and on each move inside it, or a
    Very Heavy Melee hit.
  - Tip-floor: a card for DV15 Athletics (none with a grapple), or into the pit: Prone,
    6d6 if it has spikes, and a fall if it's 10 m/yds or deeper.
  - Slip-floor: DV15 Athletics on each move or Prone. Stun Panels: DV15 Resist
    Torture/Drugs or a Damaged Eye and Ear. Automated Blood Swarm: once, DV15 Resist
    Torture/Drugs or 3d6 straight to HP for anyone meat. Sleep Gas Elevator: DV13 Resist
    Torture/Drugs on entering and at the top of each Round, or Unconscious.
  - Every Check is a button on a chat card for the character it calls on.
- **Finding, disabling and taking devices**, from the Action HUD's utility section:
  - **Search for security** rolls Perception and reveals hidden devices within 12 m/yds,
    with nothing in the way, whose DV it beats.
  - Next to a device: **disable it by hand** with Electronics/Security Tech against its
    counter DV.
  - With a cyberdeck, within 20 m/yds: **take its Control Node** with Interface against the
    node's DV. Its holder isn't attacked by it, can switch it on and off, and can look
    through it if it's a camera.
- New settings: **Security systems**, **Security: cameras raise the Awareness Ladder**,
  **Security: turret voices**. Sounds were generated for this release and levelled quiet
  like the rest; effects use JB2A through Sequencer where it's installed.

## 1.51.1

- **A fall ablates body armor, as the corebook has it.** Fall damage is soaked by body armor
  and, when any of it gets through, the armor loses 1 SP (corebook pg. 186; a fall has no
  exemption the way fire and poison do). A fall the armor soaks completely leaves it alone.
  Death From Above's shares still go straight to HP and don't touch armor.

## 1.51.0

- **Ladder contests and falls are rolled by the characters, a card at a time.** Nothing is
  rolled for anyone any more: each Check is a button on a chat card for the character it
  calls on, pressed by their player (or the GM for an NPC), and it rolls through Cyberpunk
  RED's own roll, with its dialog, LUCK and modifiers.
  - **Throw off:** the thrower rolls Brawling when they press Throw off. A card then calls
    on the other climber to roll Brawling to hold on. If they lose, the next card calls on
    them for the one Athletics grab at the ladder (none with a Grapple Hand or Gun); miss
    it and they fall.
  - **Leap past:** the leaper rolls Athletics when they press it, and the result is settled
    at once.
  - **Landing:** the fall's damage is rolled and applied to the character straight away,
    through Cyberpunk RED's own damage so body armor soaks it (a fall doesn't ablate armor).
    The card then calls on them for the DV15 Athletics Check; failed, the Broken Leg
    Critical Injury is added to them.
  - **Death From Above:** the card calls on the borg for the PanzerFaust Check first, and
    the damage waits on it. Made, the target's share and the borg's leftover go straight to
    their HP and the target falls Prone; failed, it's applied as an ordinary landing.
  - Each card can be answered once.

## 1.50.1

- **DVs show for climbers drawn apart on a ladder.** The DV display for a shrunk, fanned-out
  climber is now drawn by this module on the map beside where the token is drawn, at normal
  size, instead of inside the shrunk token. It shows while the pointer is over the climber
  and stays for as long as you have it targeted. Diwako's settings still decide it (on or
  off, only in combat, weapon names, left or right), and a token of yours must be selected.
  Every other token's DV display is unchanged.
- A climber's hover no longer outlasts its click area when the map is drawn again.
- For when the DV display shows nothing: with one of your tokens selected and the pointer
  over another, `game.modules.get("cpr-neon-combat-manager").api.arsenal.dvWhy()` in the
  console says what it found (settings, distance, each weapon's table and DV).

## 1.50.0

- **Falls follow the book (corebook pg. 181).** Anyone who comes off a climb now falls by the
  rules, and the module rolls it:
  - **In a fight** a falling character stays in the air and falls 40 m/yds at the end of each
    of their own Turns, so a fall of 40 or less lands at the end of their Turn. Out of a
    fight, or when the fight ends, they land at once.
  - **Landing:** under 10 m/yds, nothing. Otherwise 2d6 for every 10, soaked by body armor,
    and a DEX + Athletics Check against DV15 rolled for them; failed, they get the Broken
    Leg Critical Injury.
  - **Two Cyberlegs** (two of them, or a pair sold as one item) take no damage and no Broken
    Leg from a fall of 30 m/yds or less. **Skydrivers** take 4 m/yds off any fall.
  - **A Grapple Hand or Grapple Gun** keeps a climber on the ladder with no Check, now also
    when a leap past someone misses.
- **A falling token shows where it comes down.** The square it lands on gets hazard stripes
  and a warning sign, and a red gauge beside it shows how far up it still is, the same way
  the ladder gauge does. Both go when it lands.
- **Moving a token off a floor asks first, and falls.** With Levels on, a token moved off the
  edge of a floor that has a height (onto the map, or somewhere 3 m/yds or more lower) or
  into an opening in it stays put, and whoever moved it chooses: **Fall**, **Move without
  falling** (a bridge, a ramp, the GM setting the table) or **Stay**. Into an opening it
  comes down on the floor below, at the same spot of that floor's plan. The fall shows the
  same landing warning and gauge. Moves between the floors of one building and tokens with
  an elevation of their own aren't asked. New setting **Levels: falling off a floor**, on
  by default.
- **Moving a climber off the climb asks first.** A token above the ground on a ladder or wall
  that is dragged or keyed off it stays put, and whoever moved it gets a warning: letting go
  means falling that way and landing where it was moved. Confirm and it falls; cancel and it
  stays on the climb. At the foot it steps off as before.
- **Death From Above (PanzerFaust, the 2070 rules).** For a character in a Full Body
  Conversion with a PanzerFaust skill:
  - Letting go of a climb onto someone's square, or with them targeted beside it, tries it
    on landing.
  - From any height (a climb, a higher floor, the token's own elevation): with one target
    10 m/yds or more below and no further off across the plan than their MOVE, the Action
    HUD's Turn section offers **Death From Above**. They come down beside the target.
  - On landing: DEX + PanzerFaust against DV15. Made, the fall's damage is cut by BODY plus
    body armor SP; what that takes off goes straight to the target's HP (a person also falls
    Prone); what's left goes straight to the faller's HP, and with nothing left there's no
    Broken Leg Check. Failed, it's an ordinary landing.
- **Climb sits in the Action HUD's Turn section**, as one entry with a button for each thing
  to do (up, down, throw off, leap past), instead of separate entries among the weapons.
  Taking stairs, a ladder or a door moved there too.
- **The DV display shows on climbers drawn apart on a ladder**, at its normal size beside the
  shrunk token.

## 1.49.1

- **Climbers drawn apart on a ladder can be clicked.** With two or more on one ladder, each
  climber now has its own clickable area exactly where it's drawn, at the size it's drawn.
  Click selects your own token or targets someone else's; Alt-click targets your own; Shift
  adds; a quick second click opens the sheet; right-click opens the Token HUD for your own
  and targets anyone else's. Hovering shows the token's border, so the Target key finds it.
  A climber alone on a ladder is clicked as before. While they share a ladder, climbers
  can't be dragged: they move with the climb prompt or the Action HUD.
- The gauge stays beside the ladder's square instead of following where the first climber
  is drawn.

## 1.49.0

- **Climbers on one ladder are drawn smaller as more join.** One or two stay full size. With
  three or four each is drawn at three quarters, with five or more at 60%, and the steps
  between them shrink to match, so six climbers reach about a square and a half above the
  ladder instead of nearly three. The lowest sits on the bottom edge of the ladder's square.
  Border, bars, name and the clickable area shrink with the picture. Only how they're drawn:
  each token keeps its own size and stays on the ladder's square, and goes back to its own
  place and size the moment it leaves the ladder.
- **A climber's height counts for DVs with floors switched off too.** The distance to or from
  someone on a ladder or a wall is the squares to where they climb and their height up it,
  together (6 m away and 8 m up is 10 m). That was already so with **Levels** on; with it off
  the height was left out.

## 1.48.0

- **Chases on a ladder.** Climbers still go single file, but they no longer have to accept it.
  A climber within 2 m/yds of another on the same ladder gets, on the prompt and the Action HUD:
  - **Throw off** (above or below them): DEX + Brawling against DEX + Brawling; a tie holds
    on. Thrown off, the loser gets the book's one grab at the ladder (DEX + Athletics against
    DV15; none needed with a Grapple Hand or Grapple Gun). Catch it and they stay where they
    were; miss and they fall.
  - **Leap past** the one in front: DEX + Athletics against DV15. Make it and they're a body's
    length above them (or off the top, if that's past it). Miss and they fall. It isn't offered
    when someone else is already where they'd land.
  - The module rolls both sides (a 10 or a 1 rolls on) and posts a card with every roll.
  - **Falls** (corebook pg. 181): the card gives the height. From 10 m/yds or more it rolls 2d6
    per full 10 and sends it to the damage card, soaked by body armor, with the reminder about
    the Broken Leg and Cyberlegs. Under 10 there's no damage.
  - Setting *Climbing: chases on a ladder* (on by default). `api.climb.contest(token, kind, target)`.
- **Targeting climbers who share a square.**
  - *The gauge is the way in*: every face on the ladder gauge stands for its token, and
    everyone at the table sees the gauge. Click a face to target that climber (Shift adds).
    On your own tokens a click selects, and Alt-click or right-click targets. A targeted face
    gets a red ring and crosshair. Attacks use the climber's height as usual.
  - *Drawn apart*: each climber above the lowest is drawn a step further up the map, to
    alternate sides, so the tokens themselves can be seen and clicked. It's only where they're
    drawn: every climber is still on the ladder's square.

## 1.47.0

- **Badges on linked tiles, for the GM.** Every tile linked as stairs, a ladder or a door now
  carries a round badge with its sign, and under it what it is, how high a ladder is and which
  end is which (▲ foot, ▼ head), and the floor it leads to. A faint line joins the two ends.
  Climbable walls get a yellow one. Only the GM sees them; the setting *Stairs, ladders and
  doors: the GM's badges* hides them.
- **Climbing.** Climbing costs 2 m/yds of movement for every one climbed (corebook pg. 169).
  - *Ladders with a height*: linking two tiles as a ladder now asks how high it is. The first
    tile selected is the foot. Leave 0 and it's taken in one go, as before.
  - *Climbing it*: a token on the foot is offered **Climb**. On its own Turn it goes up as far
    as its movement allows and stays there until it climbs on: next Turn, or after a Run. Out
    of combat it goes the whole way. At the top it's put on the head tile; from the head it's
    offered the climb down. The cost comes off the movement shown on the carousel.
  - *What takes the penalty off*: Grip Feet, always (1 for 1). With a Grapple Hand or a Grapple
    Gun there's a second button to climb by its line, also 1 for 1.
  - *How high you are*: a climber's elevation is their height on the ladder, so Foundry shows
    it on the token and attack distances and DVs count it. A ladder gauge is drawn beside the
    climb with everyone on it at their height, by name. Click a face on the gauge to select
    that token, since climbers share a square.
  - *Several on one ladder*: single file, 2 m/yds apart. Nobody passes the one in front, so a
    slow climber holds up everyone behind, and the note says so.
  - *Letting go*: dragging a climber off the ladder ends the climb and tells the GM how high
    they were. The fall is the GM's to rule on (corebook pg. 180).
- **Climbable walls.** In the wall controls, select walls and press the ladder button: give a
  height, and tick whether it's climbed *over* (a fence: up, across and down the far side, so
  twice the height) or *onto* (a ledge or a roof). A token next to one is offered the climb,
  and comes out on the wall's far side. From the top of an "onto" wall the offer is the climb
  down. Walls are wide: climbers go side by side, not single file.
- Setting *Climbing* (on by default; off makes a ladder a one-go trip again). `api.climb` has
  `go`, `state` and `setWalls`; `api.stairs.link(a, b, "ladder", { height })`.

## 1.46.2

- **Neon look: the Region window is readable.** Its field names, hints, tab names, "Bottom" and
  "Top" and its button text were black on the dark panel. The system forces that window's
  labels and hints black when its own dark mode meets Foundry's light colour scheme, and
  Foundry writes all of those as labels. They're light now, with hints in the soft grey and the
  active tab in cyan. Foundry's newer windows in general also take the look's colours whichever
  colour scheme the browser asks for.
  Ticked boxes in those windows, which the system's dark mode drew near-black, are cyan.
- **Neon look: the rest of the dark-on-dark text.** Going through Foundry's stylesheet and the
  system's for text fixed dark (or backgrounds fixed pale) turned up these, all fixed:
  - the numbers on the dice in a roll's breakdown (black; now light, green for a success or
    maximum, red for a failure or minimum), and the breakdown of an inline roll (parchment);
  - a table draw's description and a roll's flavour line inside chat messages, and emotes
    (pale background under light text);
  - the text editor's menu buttons when hovered or switched on (black), and its dropdown lists
    (pale);
  - GM and blind inline rolls (pale backgrounds under light text);
  - key caps in the keybindings window and the controls reference (pale);
  - the older text editor, which writes dark text in a frame of its own, gets a pale page back;
  - dimmed small print in the combat tracker, playlists and the FPS meter.

## 1.46.1

- **Plays by libWrapper's rules.** The click on a sensed outline (Tech scope, Low Light,
  Infrared, the far side of a linked area) was caught by replacing the token layer's click
  handler directly, which libWrapper flagged as likely to conflict with Monk's Active Tile
  Triggers and Smart Target. With libWrapper installed it's now registered through libWrapper,
  so the three chain properly and the warning is gone. Without libWrapper it works as before.

## 1.46.0

- **Stairs ask first.** Nobody is taken anywhere by walking over a tile any more. Whoever
  controls a token standing on stairs gets a prompt at the foot of the screen, naming the token
  and where the way leads ("Stairs · to Upper floor"), with a button to take them and one to
  stay. The same choice is on the Action HUD. The prompt comes up as the token arrives, again
  when you select a token already standing there, and goes when the token steps off.
  - *Finding the token on the tile* no longer depends on the GM's client having seen where it
    came from: each player's own client looks at where their token stands now. A token counts as
    on a tile when its middle is on the tile, or the tile's middle is under the token, so a
    ladder or hatch smaller than the token, or a tile set off the grid, is found too.
  - *Taking it* is done by the GM's client for whoever may move that token: it costs no
    movement, a token held in a Grab comes along by itself, and the view follows.
  - Several tokens selected on the same tile all go together.
  - *Stairs, ladders and doors: ask first* (on by default) can be switched off to get the old
    behaviour: taken on stepping on.
- **Ladders and doors.** The tile controls now have three buttons: link two tiles as
  **stairs**, as a **ladder** or as a **door**. They work the same way; the prompt and the
  Action HUD name them properly ("Climb the ladder", "Go through the door"). A door is for a
  room drawn elsewhere on the map: its inside, a back room, the next building.
- `api.stairs.link(a, b, kind)`, `api.stairs.take(token)` and `api.stairs.why(token)` (what the
  ways see for a token, for the console).

## 1.45.0

- **Neon look for Foundry and the sheets** (on by default; the setting *Neon look for Foundry
  and the sheets*, under the module's FX settings, switches it off). Foundry's own windows, forms, dropdown
  lists, tables, sidebar, chat messages, menus and the bars round the map, and the Cyberpunk
  RED character, mook and item sheets, take this module's dark panels and pink and cyan
  accents, so text is readable on every window rather than dark-on-dark in some.
  - It's only a look, held by one class on the page. Switching the setting off puts everything
    back as it was at once, for everyone, with no reload.
  - The system's sheets are recoloured through the system's own colour variables, the way its
    built-in dark mode works; nothing in the system is changed.
  - Other modules' windows get readable text and dark fields where they follow Foundry's
    colours. One that paints its own fixed colours keeps them.
- **The Levels window, made clear.** It's now two numbered sections, each with a line saying
  what it's for, a list of what's set up, and a row to add to it:
  - *1 · Floors*: which Region is which floor, its building and height. Each floor listed has
    its own **Remove** tick.
  - *2 · Openings between floors*: says what an opening is (a stairwell, an atrium, a fire
    escape) and what marking one does. With none set up it says so, where before it told you
    to "tick one" with nothing there to tick.
  - Nothing is added unless you pick a Region, and a floor filled in halfway is called out.

## 1.44.0

- **Floors are solid.** 1.43.0 showed everyone on the other floors of a building, and let them
  be shot at, as if the floors were glass. Now a floor blocks sight and fire, except where the
  building is open from floor to floor:
  - *Openings*: in the **Levels** window, mark a Region as an opening: a stairwell, an atrium,
    a fire escape. Draw it on any one floor of the building; it stands for that part of the
    plan on every floor. Tick an opening in the same window to close it.
  - *Seeing*: someone on another floor shows on yours (the pale figure) only when you both
    stand in the same opening. Everyone else on the other floors stays unseen.
  - *Shooting*: an attack at someone on another floor with no opening between you says so on
    the attack card: a floor lies between, no shot.
  - *Levels: seeing the other floors* now defaults to **Only through openings**. The
    see-through choices (every floor, or the next up and down) are still there for a glass
    floor or a GM who wants the overview.
  - `api.levels.opening(region, on)` and `api.levels.openings()` for macros.

## 1.43.0

- **Seeing the other floors.** With floors set up under Levels, whoever is on another floor of
  the building your token is in now shows on your own floor, at the spot straight above or
  below them:
  - a pale figure of the token, cool blue with ▲ for those above and warm amber with ▼ for
    those below, with the height between you underneath;
  - click a figure to target the real token (Shift-click to add it to your targets); it gets a
    red ring and crosshair while targeted, and the attack is measured up or down the building;
  - hidden tokens and cloaks you haven't seen through don't show to players, and anyone
    Multilevel Tokens has already cloned onto your floor isn't drawn twice;
  - the figures are drawn on each player's own screen: nothing is added to the scene.
  - Setting *Levels: seeing the other floors*: every floor of the building (the default), the
    next floor up and down only, or off.
- **Stairs and ladders.** Select two Tiles and press the stairs button in the tile controls to
  link them (press it again with them selected to unlink). A token whose move ends on one,
  coming from off it, is put in the middle of the other once its walk has played. Taking the
  stairs costs no movement, whoever the token holds in a Grab comes along, and the view of
  whoever controls the token follows it. Any tile works: a staircase's art, or a blank tile laid
  over stairs already painted on the map. Setting *Stairs and ladders* (on by default);
  `api.stairs` has `link`, `unlink` and `list`.
- **Cover between floors.** A shot at someone on another floor of the building, or across a
  linked distance, no longer counts the walls drawn between the two places on the map as cover.

## 1.42.0

- **Levels: height counts in the distance.** Floors of a building are often drawn side by side
  on one scene (with a module such as Multilevel Tokens showing who's on the others), and the
  squares between them say nothing about how far apart two people are.
  - *Floors*: draw a Region over each floor, then open **Levels** (the layers button in the
    token controls) and give each Region its height above the ground and the name of its
    building. Floors with the same building name are taken as the same ground plan.
  - *Distance*: between two floors of one building, an attack's DV is taken from the distance
    across the plan and the height between them, together: someone 6 m along and one floor
    (8 m) up is 10 m away, however far apart the two floors were drawn. A floor with no
    building named (a rooftop over the street) keeps the map's distance and adds its height.
  - *Elevation*: a token's own elevation counts the same way everywhere, floors or not.
  - *Multilevel Tokens*: a shot at a clone is measured to the real token it stands in for.
  - Setting *Levels* (on by default). `api.levels` has `open`, `list`, `add`, `remove` and
    `distance`.
- **Grabs and Human Shields, on the map.**
  - *Grab*: after winning the Brawling check, target them, stand next to them and press
    **Grab** on the Action HUD. You get Grappling, they get Grappled, and the hold is recorded.
  - *Carried along*: when the holder's token moves, the held token moves with it, where it was
    held, and that costs the held one none of its own movement. The GM can still reposition the
    held token by hand; it's then carried from there.
  - *Human Shield*: while holding, **Human Shield** on the Action HUD holds them up (and puts
    the Human Shield condition on them). A ranged attack aimed at the holder is aimed at the
    shield instead: the attacker's target switches to it, the attack card says who it was meant
    for, and the shield gets no dodge.
  - *Let go / Break free*: either side's button ends the hold and clears the conditions. Taking
    Grappled off the held one, or deleting either token, ends it too.
  - Setting *Grabs and Human Shields* (on by default). `api.hold` has `grab`, `shield`,
    `release`, `held` and `heldBy`. No other module is needed for any of this.

## 1.41.0

- **Linked areas.** One map often has to hold places that are far apart: the rooftop a sniper
  lies on, drawn beside the plaza it overlooks 300 m away. Now the GM can say so.
  - *Linking*: draw a Region over each place (Foundry's Regions tool) and name it, then open
    **Linked areas** (the binoculars in the token controls), pick the two and give the distance
    really between them. A link works both ways unless you untick it. Links are kept on the
    scene; tick one in the same window to remove it.
  - *Seeing across*: someone standing in one area whose scope sees as far as the linked
    distance (or whose eyes do) sees into the other. The far area is revealed on their screen
    while that holds, everyone in it shows, pale-rimmed where the map's own sight doesn't reach
    them, and can be targeted. Hidden tokens and cloaks nobody has seen through stay unseen.
  - *Look across*: the Action HUD gets an entry per linked area out of where the character
    stands, with its distance. It moves your view to the far area; press it again to come back.
    Without a scope that reaches, it says what distance it needs.
  - *Shooting across*: an attack from one area into the other, a thrown or launched explosive
    included, is made at the linked distance, not at however many squares apart the two were
    drawn.
  - Setting *Linked areas* (on by default; it does nothing on a scene without links).
    `game.modules.get("cpr-neon-combat-manager").api.far` has `open`, `list`, `add`, `remove`
    and `distance`.

## 1.40.0

- **Sight range.** Foundry lets a token see as far as its line of sight runs, so on a lit map
  a figure 400 m off is as plain as one across the street and a scope adds nothing. With
  *Sight range* on (it's off until you switch it on):
  - *The naked eye*: characters make out other people only to 50 m/yds (a setting). Past
    that the map is still there, but nobody on it shows until they're closer.
  - *Haze*: the map past what a player's token makes out is dimmed on their own screen, all
    round or, for a token whose vision is a cone, down that cone. Each player can switch their
    haze off.
  - *Walls* block as they always did: this is Foundry's own detection, given a range.
  - *How*: the GM's client sets that range as each character token's light perception as a
    scene opens and on new tokens, and keeps what the token had; switching the feature off
    puts every token back exactly as it was.
- **Scopes reach past it, down a narrow cone.** A scope up now lets its user make people out
  as far as it sees (a Long Scope 100 m, a Sniping Scope 800 m...), in a 20° wedge the way the
  token faces, and gives up everything to the sides while it's up. *Scope's field of view* now
  defaults to 20° (0 keeps the token's own cone, as before). Binoculars triple the naked-eye
  range.

## 1.39.1

- **Every cloak waits for Alert.** The secret Perception against a cloak was open to any
  watcher for Optical Camo and a Chameleon Coating, and only a Ghostsuit asked for Alert. All
  three now do: the other side gets a try only once the encounter's Awareness Ladder is at
  Alert or higher (and not outside an encounter); the players' own characters always get
  theirs. The Cloaked and Optical Camo conditions say so.

## 1.39.0

- **Blood.** Drawn on the map under the tokens, for everyone, and kept with the scene.
  - *Spatters and pools*: a spatter where a character takes a Critical Injury or becomes
    Seriously Wounded; a pool where they become Mortally Wounded or flatline.
  - *Trails*: the wounded leave one as they move. Lightly Wounded, faint drops too slight for
    the naked eye: only UV picks them up (and the GM sees them, dim). Seriously Wounded, a
    plain trail. A Mortally Wounded or dead body that's moved leaves a drag smear.
  - *Who bleeds*: people and animals. A Full Body Conversion doesn't.
  - *Under UV* all of it fluoresces.
  - *The GM's hand*: the droplet button in the token controls opens Blood: pick a tier (faint
    trail, trail, drag smear, spatter, pool) and **Paint** it with the mouse (hold and drag;
    right-click or Escape stops), **Wipe near selected** tokens, or **Wipe the scene**.
  - Settings: *Blood*, *Blood trails*, *Blood: marks kept on a scene* (600; the oldest go),
    and each player's *Show blood*.
- **Enhanced sight shows who's out in the dark.** With Low Light, Infrared or UV on, the
  screen changed but the people Foundry wasn't drawing (out in the dark, past the token's own
  eyes) stayed unseen. Everyone the token has a clear line of sight to now shows as an
  outline, the way a Tech weapon's scope shows people behind thin cover: green in Low Light;
  by their heat in Infrared and UV (warm bodies, cold Full Body Conversions, nothing under
  Thermal Damping with the camo running).
- **And they can be targeted.** Click an outline, press the Target key over it, or use the new
  *Target who you see* button on the Action HUD (each press, the next nearest), then fire.
- *Low Light* shows the token itself, its own picture amplified in the intensifier's green,
  as night vision does. *Infrared* (and UV) shows its shape filled with its heat: a warm body
  bright from the core out and breathing, a cold Full Body Conversion flat and dark with a hard
  edge.
- Not through cover: a wall that blocks sight blocks this too. New setting *See who's out in
  the dark* (on).
- **UV shows traces, not heat.** Infrared is the heat sight; UV now does a job of its own.
  Who's out in the dark shows as themselves in UV's violet (as in Low Light's green); **blood
  fluoresces** on the badly wounded and the dead (a bright halo on those in the dark, spatter
  on those in view); and **drawings and tiles the GM marks *Visible only in UV*** (a new box in
  their settings: a gang tag, a tripwire, writing in invisible ink) appear for whoever looks
  in UV and for nobody else. The GM always sees them, faint.
- **Cloaks hide from enhanced sight.** Someone under Optical Camo, an FBC's Chameleon Coating
  or a Ghostsuit doesn't show in Low Light, Infrared or UV until the watcher beats DV17
  Perception (−4 against Optical Camo).
  - *The roll is the GM's secret.* Nobody is asked for anything. When a token with enhanced
    sight on gets a clear line to someone cloaked, the GM's client rolls that watcher's
    Perception itself (INT + Perception + 1d10), once a Round in a fight and once otherwise,
    and whispers the result to the GM alone. On a success the cloaked token's outline appears
    on that watcher's screen; on a failure they see what they'd see if nobody were there.
  - The GM's card has *Check again* (after a failure) and *Hide them again* (after a
    success); a GM with the cloaked token in hand has *Secret Perception* on the Action HUD
    to ask for a try from everyone looking its way.
  - A Chameleon Coating (installed) and a Ghostsuit (worn) get a **Cloaked** switch on the
    Action HUD and Token HUD, as Optical Camo has. The cloak coming off forgets who had seen
    through it.
  - *In plain light too.* A cloaked token isn't drawn for anyone but the GM and its own
    player, in any light, until one of their tokens has seen through it. Watchers are the
    other side only (a crew doesn't roll to find its own); out in the dark, only those with
    enhanced sight on have anything to see through.
  - *The Awareness Ladder.* A Ghostsuit gives only watchers at Alert or higher a try: the
    other side in an encounter gets theirs once the Ladder reaches Alert, and not before (nor
    outside an encounter). The players' own characters always get theirs.
  - *The watcher's conditions count*: every active modifier to Perception by sight
    (Perception, sight, all Actions), situational ones included, is added to the secret roll
    and named on the GM's card.
  - Setting *Cloaks against enhanced sight*: Automatic in secret, When the GM asks, Off.

## 1.38.0

- **Low Light, Infrared and UV, as actions.** A character with Low Light / Infrared / UV
  (cybereyes, or built into glasses, a helmet or a Smart Scope) or an Infrared Nightvision
  Scope on the gun in hand gets an action for each way of seeing on the Action HUD; one is on
  at a time.
  - *While one is on*, darkness, smoke, fog and the weather's obscurement cost their sight
    nothing: the Low Light, Darkness and Obscured conditions come off, and go back on when it's
    switched off. **This changes how the chrome worked**: it used to cancel those penalties all
    the time, just by being installed. The setting *Low Light, Infrared and UV as actions*
    puts that back.
  - *Each has its own look on the screen*, for whoever is looking through that token (its
    player; a GM while it's the one token selected): amplified green with scan lines for Low
    Light, heat's false colour for Infrared, violet for UV. It sits under running chrome's
    look and follows *Chrome on my screen*.
  - *Heat, in Infrared and UV*: the bodies in sight show on that viewer's screen alone.
    People and animals glow warm; a Full Body Conversion reads cold, a hard outline with no
    glow, unless Realskinn Plating covers it; Thermal Damping with Optical Camo running shows
    nothing; the dead are cold. Only what the token can already see: no looking through walls.
  - *Who is a Full Body Conversion* comes from Neon Hub's Full Borg module where it's in use: a
    character moved into a body with Go Metal, a body from its compendium, or any piece a body
    put in. Without it, chrome named "FBC ..." or "Full Body Conversion". The chrome cards'
    "an FBC or Cyberspine carries it" reads the same.
- **Torch.** A character carrying a flashlight (or with one built in, a Flashlight
  Cyberfinger) gets a Torch action: on, their token throws a cone of light the way it faces,
  as far as the beam (a Flashlight's 100 m, no further than the scene); off, it has the light
  it had. *Torch's cone* sets how wide (60°).
- **Scopes: see as far as the scope does.** A character with something to look through gets
  a **Scope** action on the Action HUD. On, their token's vision reaches as far as the scope
  sees, in the cone the token already looks through (a token set to 160° stays at 160°); off,
  it sees as it did.
  - *On the gun in their hands*: a magnifying-glass button on the weapon's row, for the best
    scope fitted (also through a Variable Scope Mount or a Smart Scope): a Long Scope 100 m,
    a Sniping Scope 800 m, a Gaki Sniping Scope 1,000 m, each read from the attachment's own
    card. A Sniper Rifle with no scope fitted counts as carrying a Sniping Scope (a setting).
  - *Cybereyes*: TeleOptics installed, or built into the glasses or helmet they wear: 800 m.
  - *Binoculars* they carry: three times what the token sees unaided.
  - Never further than the scene itself. Stowing or dropping the gun lowers the scope.
  - Settings: *Scopes: see as far as the scope does*, *A Sniper Rifle is scoped*, and
    *Scope's field of view* (0 keeps the token's own cone; a number narrows it while scoped).

## 1.37.3

- **Every move counts, from the first square.** A move is now measured from where the token
  last stood, which the module keeps track of for every token on the scene, not from a
  starting point noted at the top of the Turn (which could be missing, so the first move cost
  nothing and the sums after it were off).
- **Only undo gives movement back.** Walking back the way you came is walking: it costs like
  any move. Ctrl+Z on the token takes the move back and its distance with it, and is never
  held by the movement limit.

## 1.37.2

- **The first move of a Turn counts, and the sums hold.** The path a token has walked is
  written to its combatant at the start of the Turn and again on each move. Written back to
  back, the second went out measured against last Turn's numbers, so a first move as long as
  last Turn's total was sent with no distance at all, and moving and undoing after it showed
  wrong amounts. The writes now go one at a time, each from what the combatant carries then.

## 1.37.1

- **A move taken back gives its movement back.** Undoing a token's move (Ctrl+Z), or putting
  the token straight back where it stood before its last move, used to count as more movement
  walked. It now takes that move off what's been walked this Turn: the carousel's movement
  bar, the ruler's faded path and the movement limit all go back with it, and taking a move
  back is never held by the limit, even with nothing left.
- **Being moved isn't moving.** Thrown back by a blast, pushed, or dodging out of an area no
  longer counts toward what a character has walked this Turn.

## 1.37.0

- **Humanity Loss rolls.** The *Roll 1d6 Humanity Loss* button on a chrome card failed with
  "This Roll contains terms that cannot be synchronously evaluated": Foundry v12 won't roll
  dice without waiting. Dice are now rolled Foundry's way wherever a roll is made, which also
  mends weather exposure damage, damage at the start and end of a Turn, healing and conditions
  with dice in them (they failed the same way).
- **Humanity Loss events, for the GM.** A brain button in the token controls (or `/humanity`,
  or the *Neon Combat: Humanity Loss* macro) opens a window: what happened, in your own words;
  how much (1d6, 2d6, 3d6, 4d6, or any amount typed: 5d6, 1d10, 3); and who rolls, from the
  tokens you've selected and the players' characters. Each of them gets a card with what
  happened and a button; their player (or you) rolls, the loss comes off their Humanity, and a
  card says how much and what's left. Once a card.

## 1.36.0

- **Movement left, on the carousel.** The acting character's card shows how far they can
  still go this Turn: metres left out of what's open to them (the Move Action; the Run's
  distance too once a Run is taken), as a bar that empties as they move, with what a Run would
  add beside it in yellow. Prone, Grappled or with no Move Action it says why on hover. Shown
  to whoever runs the character (their player and the GM); needs *Track movement*.

## 1.35.1

- **The movement ruler draws, whatever is doing the dragging.** On Foundry v12 the ruler was
  attached by replacing the token's own drag handlers; in a world where those are handled
  differently it attached and never ran. It now follows the preview copy Foundry shows while
  a token is dragged, so the path, its bands (Move, Run, out of reach) and the distance show
  for any drag. Waypoints (Space or right-click) still need the token's own handlers.
- **Alert doesn't stack on tokens.** Switching a stealth segment to full combat (and the
  Ladder moving, and the clock) each asked for the enemies' Awareness condition at the same
  moment; each found none yet and each placed one. They now take turns, and any that had
  already stacked are cleared down to one.

## 1.35.0

- **Combat starts and moves again.** Since 1.31.0 the Apogee interrupt's check on each Turn
  change answered "not mine" in a way Foundry reads as "cancel": no change to a combat went
  through. Start and Sneak on the carousel did nothing, the next Turn didn't come, and the
  interrupt's own marks never reached the combat. The check now never stands in the way.
- **Time stands still while the game is paused.** Pausing the game shows the stopped world on
  every screen (the colour drained, a cold blue ring at the edges), the look of an Apogee's
  Sandevistan Time, and it lifts the moment the game goes on. New world setting *Time stands
  still while the game is paused* (on); each player's *Chrome on my screen* turns it off for
  them, and it holds still with reduced motion.

## 1.34.1

- **A Kerenzikov's screen effect you can see.** It was drawn so faintly (a 2.5% tint and a thin
  edge) that it read as nothing; what looked like it during testing was a left-over Apogee
  interrupt's frozen screen, which 1.33.3 clears. The Kerenzikov now has a cool blue ring of
  its own, breathing slowly, calmer than time standing still (the colour stays in the picture).

## 1.34.0

- **Run, on the Action HUD.** The Turn group has a **Run** button: on their Turn, a player
  takes a Run (their Action, a second Move Action), a card tells the table, and the button
  stays lit. Pressed again before the token has gone past its Move Action, it's taken back.
- **A Run has to be taken.** With movement held to MOVE in a fight, a token goes as far as
  its Move Action (MOVE × 2 m/yds) until its player takes the Run; then the Run's distance
  opens. Held short of it, the warning says a Run would cover it. The ruler still shows both
  bands as you drag, so the Run can be planned before it's taken. A GM's move always goes.
  New setting *A Run has to be taken* (on); with it off, or with the Action HUD off, the
  Run's distance is open from the start of the Turn as in 1.33.3.

## 1.33.3

- **The Action HUD's "NaN", for real this time.** Another module registers a template helper
  called `sub`, and it was answering for every button's small label in place of the label
  itself (nothing minus nothing: NaN). Every template now reads its own values explicitly, so
  no helper of the same name (sub, max, round, count...) can stand in for them, anywhere in
  the module.
- **A blast's area is 5×5 squares again.** Foundry draws a square template from its diagonal,
  and with equidistant diagonals a 10×10 m blast came out 14×14 m (7×7 squares), while the
  attack itself still caught the right 5×5. The template is now measured as it's drawn and
  scaled to the area's true size, and who's inside is read from the area, not the drawing.
- **An area clears once it has gone off.** A moment after the blast (or a shell's cone) is
  seen, its template disappears from the map; the card still lists who was caught and the
  GM's Apply button still works and removes it for good. A miss stays until it's moved or
  scattered; smoke and other areas that linger stay. New setting *Clear an area once it has
  gone off* (on).
- **The stopped world doesn't outlive whoever stopped it.** An Apogee interrupt ended when the
  interrupter ended their Turn; taken out of the tracker first (or the tracker emptied), nothing
  ever ended it, and every screen kept the frozen blue ring with no token selected and no
  chrome running. An interrupt whose combatant is gone is over at once, and the GM's client
  clears it off the combat (also when a world opens with an old one still there).
- **The movement ruler shows on the scene you load into.** On Foundry v12 it was put in after
  the first scene was drawn, and a token keeps the drag handlers it was drawn with: the ruler
  only appeared on tokens drawn later (after a scene change). It now goes in before the first
  scene, and tokens already drawn are given the new handlers.
- **Movement is held to MOVE in a fight.** On its own Turn in a fight under way, a token goes
  no further than its character can this Turn: the Move Action (MOVE × 2 m/yds) plus a Run,
  counting what it has already walked, as the ruler's bands show while you drag. MOVE is the
  character's MOVE as it stands (conditions, armor, chrome and gear that change it all count),
  and Prone or Grappled it's nothing. A player's move past it doesn't happen; a GM's always
  goes, with a warning. Being thrown, pushed or dodging out of a blast isn't walking and
  isn't held. New setting *Hold movement to MOVE in a fight* (Hold, Warn, Off).

## 1.33.2

- **No more "NaN" on the Action HUD.** A button's small yellow label (a Skill's total, a
  magazine, a count) showed "NaN" when its number didn't work out. Such a label now shows
  nothing, and the button's key is named once in the browser console (F12) so the number
  itself can be put right.

## 1.33.1

- **Sandevistan Time.** While an Apogee interrupt lasts:
  - a **SANDEVISTAN TIME** strip stays at the top of every screen, naming who is acting and
    who is still to act, alongside the stopped world;
  - **others with an Apogee can cut in too.** Each gets the INTERRUPT banner, a card and a
    mark on the carousel: gold for whoever is acting, dashed gold for those waiting, a faint
    bolt for those who have gone;
  - **they act highest Initiative first**, whether or not either Held an Action to do it; a
    later one with the higher Initiative goes ahead of the one acting;
  - **it lasts until every one of them has ended their Turn.** Then the Turn goes back to
    whoever was first cut into, and the strip and the stopped world go with it.
  - Someone joining gets in on a Held Action, or with an Initiative ahead of the Turn that was
    first cut into. An Initiative moving mid-way (the order re-sorting) no longer ends it.
- **A GM's screen effect follows the selected token, and nothing else.** A GM saw the
  full-screen Sandevistan, Berserk or Kerenzikov effect for their assigned character all the
  time, on top of whichever token they were working with. A GM now gets it only for a token
  they have selected: nothing selected, no screen effect. Players are unchanged (their own
  character, and tokens they own and select). The Apogee's frozen time still reaches everyone.
- **Removed: *Chrome looks only on tokens I've selected*** (1.33.0). It hid the token effects,
  which was not what was asked for: a token's Sandevistan, Berserk and Kerenzikov looks always
  show, for everyone.

## 1.33.0

- **Operating Systems do more of their own work while they run.**
  - *A Baldur halves damage* (rounded up) and *a Matterhorn takes half their BODY off the
    first damage each Round*: the loss of HP is made smaller as it lands, whatever it came
    from, and a card says what went. *A Brawler's* 2 off all damage is on its condition.
  - *An Apogee or Falcon dodges bullets whatever the REF* from the running condition itself,
    not only from the item's text.
  - *Half-Actions*: a card at the start of each Turn under a Warp Dancer, Berserker or Baldur
    lists what can be half of a ROF2 Action (a reminder: nothing tracks Actions). The start
    card says what switching it on takes.
- **Chrome looks only on tokens I've selected.** A GM running many tokens saw every
  Sandevistan, Berserk and Kerenzikov look at once. A new setting of each user's own (off by
  default) shows running chrome's look, afterimages and motion on your screen only while you
  have that token selected. Nobody else's view changes, the one-off burst as chrome starts or
  stops still shows, and conditions and Cyberpsychosis are untouched.

## 1.32.0

- **Chrome activation cards.** As a Sandevistan, Berserk or one of their Operating Systems
  starts, a card in chat says what it costs and allows, with a button for each roll or choice.
  - *Humanity Loss each time* (Apogee, Falcon, Baldur): a button rolls 1d6 and takes it off.
    An FBC or Cyberspine carries it instead.
  - *Cooldown and starting early.* Stopping starts the cooldown (20 Rounds for an Apogee, an
    hour for the rest). Started again inside it, the card names the Humanity Loss (3, 6, 9 or
    2, 4, 6) with a button.
  - *A Solo's free Combat Awareness* under an Apogee or Professional: offered on a card after
    an Aimed Shot, Autofire or Suppressive Fire, and from the start card for Martial Arts
    Special Moves. One free reassignment each time, whoever's Turn it is.
  - *A Falcon's choice each Turn*: +2 MOVE or +4 on one Evasion Check (two new conditions).
  - *Berserk's Operating Systems*: -4 to ranged attacks while they run, unless an FBC or
    Cyberspine is installed. A Baldur gives 5 HP back as it stops.
- New setting *Chrome activation cards* (on).
- **Smart guns fire real rounds.** A Smart gun's shot was drawn with small glowing dots and a
  ring where it hit, which read as no projectile and no hit at all. With JB2A installed each
  round is now a JB2A bullet in the lock-on's colour (blue; purple for Improved Smart) down a
  guidance line, with a JB2A impact as it arrives; a miss flies past. The hit and its sound
  are placed by the bullet clip's own timing. Without JB2A the curving rounds remain.

## 1.31.3

- **An Operating System runs as itself.** An Operating System is an Item Upgrade fitted inside
  its Sandevistan or Berserk, and the chrome switch only looked at cyberware: switching an
  Apogee on from the Token HUD or Action HUD ran the bare Sandevistan. It now runs the
  Operating System's own condition (the Apogee's +6 Initiative, +2 to Aimed Shots, its three
  Rounds, its colour, its interrupt), for every Operating System of a Sandevistan or Berserk.
- **Nothing doubles up.** With an Operating System fitted, its "(active)" effect goes on and
  the bare chrome's stays off, so the Apogee's +6 isn't added to the Sandevistan's +3. Switch
  the bare chrome on by hand and the Operating System's takes over. An Operating System with
  no "(active)" effect of its own runs through the chrome's switch, with its own condition.

## 1.31.2

- **Low Light and Darkness don't wait for an encounter.** The light a character stands in was
  read only for tokens in a fight, so the condition appeared as they joined one. It now goes to
  everyone the weather reaches (every character on the scene by default), in a fight or not,
  as the weather's Obscured already did. Weather hazard cards (damage by the Round) stay with
  the encounter.

## 1.31.1

- **A Sandevistan switched on and off no longer piles up Initiative, and goes off when it's
  switched off.** Chrome with an Operating System has two switches, and each was handled as it
  arrived: at the table (where every write takes a trip to the server) the running condition
  could be placed twice, or put straight back as it was coming off. That left the token's
  Sandevistan look on after switching an Apogee off, and added its Initiative bonus again on
  each go. Now a character's chrome is handled one step at a time, its switches open and close
  together, a doubled condition is cleared, and the bonus is kept on record on the combatant:
  on adds it once, off takes back what was added.

## 1.31.0

- **The Apogee interrupt.** When an Apogee is switched on during someone else's Turn and its
  Initiative lands ahead of theirs, or it was switched on from a Held Action, the table is told:
  **INTERRUPT** across every screen with who cuts in on whom, a card in chat, and a gold ring
  on the interrupter's carousel entry.
- **Time stands still.** Until the next Turn begins, every screen that isn't in Sandevistan
  time shows the world stopped (drained and held); the Apogee's player keeps their own view.
  It ends on the next Turn, when the Sandevistan goes off, or with the combat, and follows each
  player's *Chrome on my screen* setting.
- **The Turn goes with it.** The Turn passes to the interrupter at once and, when they end it,
  back to whoever was cut into, in the same Round. Neither move counts as a Turn starting or
  ending, so start- and end-of-Turn conditions don't fire twice. New setting *An Apogee
  interrupt takes the Turn* (on) to only announce instead.

## 1.30.2

- **Smart Weapon says only what it does.** The Smart Weapon condition's description no longer
  mentions visual obscurement: that belongs to Improved Smart Loaded alone, which is on only
  while Improved Smart rounds are in a Smart gun in hand.
- **Rain gets in the way outside a fight too.** The weather's sight penalty (Heavy Rain -2,
  Inversion Smog -4...) used to be placed only on tokens in the active encounter, so a character
  standing in Heavy Rain out of combat had the rain's condition but no Obscured. Everyone the
  weather reaches now carries Obscured at the weather's penalty, in an encounter or not. Light
  and darkness are still read for the encounter only.
- **Light and weather show separately.** Poor light and weather used to be folded into one
  condition, so rain in low light read as a single *Obscured (-3)* with no Low Light in sight.
  A character now carries each for what it is: **Low Light (-1)** or **Darkness (-4)** from the
  light, and **Obscured (-2)** from the weather, side by side.
- **No cap on sight penalties.** Darkness and weather used to add up to -4 at most (a house
  rule); they now add in full, so rain in the dark is -6. The setting *Most a sight penalty can
  be* is gone.
- When obscurement penalties come off a roll, the attack card now names the round that was
  loaded, so it's plain which ammo did it.

## 1.30.1

- **Targeting a Tech scope's outline works.** The click on an outline was reaching Foundry as a
  click on empty canvas, which let go of the shooter and of every target, so the outline could
  never be targeted for a Charged Shot. The click and the Target key are now caught at the
  token layer itself: a click on an outline (anywhere in its square) targets it, Shift-click
  adds it, and the shooter stays selected.

## 1.30.0

**Weapons' own rules, third part: weapons that remember the fight.** 217 of the catalog's 466
weapons now have at least one rule applied.

- **Last Round.** A weapon keeps, for the combat it's in, the Round it last fired, Autofired,
  rolled an Aimed Shot's damage and caused a Critical Injury. A card that says *If it Autofired
  last Round...*, *ROF2 if it fired last Round* or *If it caused a Critical Injury last Round...*
  gets that sentence on the roll's card when it applies; *Excellent Quality this Round* is +1 on
  the attack and *its next one deals +5 Bonus Damage* is on the damage roll.
- **The first roll.** *Its first damage roll each fight counts 5s as 6s* and *Its first attack
  each Round...* call the Critical Injury on that roll only.
- **Autofire streaks.** *Autofire it more than twice in a row and it's Destroyed Beyond Repair*
  warns on the second and says so on the third.
- **A wounded wielder.** Rules for *Seriously or Mortally Wounded* (more or fewer Aimed Shot
  dice, +1 to hit) follow the shooter's Wound State.
- **One-off rules as reminders.** What belongs to a single Iconic and can't be run is brought
  up when it matters, in the card's own words: on the Autofire attack (*On Autofire, ...*), on
  the damage card (*Against a target ...*, *A kill ...*), or when the dice make a Critical
  Injury (*Each Critical Injury ...*, *A Head Critical Injury ...*). 29 weapons have one.
- **A weapon's own table.** Murphy's Law's *Each Critical Injury also rolls 1d6* is a button
  on the damage card that rolls it and posts the result.
- **Nehan and Satori** count each other's Critical Injuries.
- **The R.N.Geezus! Blind Box.** Every Attack rolls the Compendium's 1d100 table by itself and
  posts the round, with Malfunctions for Junk Ammo, Combo Casings, GACHA! on a Critical Success
  and the misfire on a Critical Failure.
- **Chaos** rerolls its capacity, damage and ablation on every reload. **Gris Gris** has a
  button for its NET-linked round's quickhack DV.
- **Magazines of several ammo types.** A *Next round* button on the Action HUD picks the kind
  the next shot fires, and the stacks are kept right.
- Reminders only, not run: dice rerolled, rules tied to a kill or to one particular target,
  escalating Autofire ratings, multi-target Autofire, areas set off by a Critical Injury or a
  kill.

## 1.29.0

**Weapons' own rules, second part.** More of the lines a weapon's card carries are read and
applied; 205 of the catalog's 466 weapons now have at least one.

- **What it does to its targets.** *Sets what it damages Strongly On Fire* and *must beat DV15
  Athletics or go Prone* put a button on the damage card that places the condition on the
  targets the roll was made against.
- **What it asks of its shooter.** *BODY 11+ unless mounted* (with its Prone and cyberarm
  variants) warns on the attack card when the shooter is short. *Without BODY 8+ or a cyberarm,
  firing gives you Torn Muscle* (and the Autofire *Broken Arm*) puts the injury on the shooter as
  the shot is fired.
- **Ammo and reloading.** A warning when a weapon that takes only Improved Smart, Armor-Piercing
  or Expansive ammo has something else loaded, and when a capacity attachment is fitted to one
  that takes none. A weapon's reload rule is said as it's reloaded from the Action HUD.
- **Rounds that carry through cover** are treated as an explosive's by *Hit the cover*.
- **Weapon Strain.** A weapon whose card gives penalties *while held* without the BODY or
  paired cyberarms puts a new condition on whoever holds it, with those penalties, until it's
  stowed. A card's floor (*−2 MOVE while held (min 4)*) is kept.
- **A gun's own rounds.** Where a gun loads only its own rounds, what the card says of them
  (Armor-Piercing, extra SP ablated, On Fire, damage past cover) is applied as the gun's rule.
- **Checks worded for one weapon** go on the damage card in the card's own words, with a button
  where the result is Prone, Damaged Ear or Unconscious. A weapon whose explosives *burst in a
  6×6m area* gets a template that size.
- Not automated: magazines and barrels of several ammo types, what a failed check does where it
  isn't one of those conditions, and areas set off by a Critical Injury or a kill.

## 1.28.0

**From the first playtest.**

- **Cover pieces are barriers.** A cover piece was only a token, so people walked through it.
  Each piece now has walls of its own, kept by the GM's client: its outline stops movement, and a
  tall piece (a wall section, a fence, a partition) also blocks sight and light, Thin ones still
  showing outlines to a Tech scope. They move, turn and go with the token; a destroyed piece opens
  until it's repaired. Pieces already on a map get theirs when the GM opens the scene. New setting
  *Cover pieces are barriers*.
- **Target a Tech scope's outline.** The outline of someone behind thin cover can now be
  targeted for a Charged Shot: click it (Shift adds), hover it and press the Target key, or press
  *Target through cover* on the Tech gun's Action HUD entry (nearest first, then the next). Cyan
  brackets mark the target, since Foundry draws none on a token out of sight.
- **Tactile Boost** (p.359). A new **Feeling for Motion** condition for the hand on a surface
  (Token HUD, and the Action HUD's Status group when the chipware is installed). While that
  character is selected, their player sees an amber ripple where anyone out of sight moves within
  20 m/yds, through any wall, and a faint ring showing the reach. It marks where motion was last
  felt, not who it is. New setting *Tactile Boost ripples*.
- **Improved Smart Ammunition, where you can see it.** The obscurement penalties used to come off
  after the roll dialog, so the dialog still showed Obscured −4 and a total that was wrong until
  the dice. They now come off before it opens (listed unticked), and a new condition, **Improved
  Smart Loaded**, sits on the character while the rounds are in a Smart gun in hand.
- **Smart's +1 by name.** The +1 is on the roll before its dialog as *Smart weapon +1* (taken out
  of the gun's own attack modifier on Neon Hub's Smart guns, so it's never counted twice), and on
  the attack card. No link: no +1, and the card says so.
- **Cyberware upgrades and Borgware** land in the sibling modules: **Neon Hub 1.25.0** ships
  every piece of 2070 chrome open to Operating Systems and Enhancements and fixes the copies
  already in a world once; **Neon At Home 1.14.0** counts a piece as Borgware for Maximum
  Humanity (−4 in place of −2) while an Operating System or Enhancement that says so is in it.
- **Weapons' own rules, first part.** The lines the Item Compendium words the same way on every
  weapon that has them are read from the weapon's card and applied: 3-round (and 2-round) bursts
  named on the attack card, with the short-magazine damage on the next damage roll; *Aimed Shots
  deal +1d6*; *Ablates N extra SP*; *5s count as 6s for Critical Injuries*, called out on the
  damage card; *−2 to every attack* as a named modifier before the dialog; *No Aimed Shots* and
  *can't ricochet* on the Action HUD. Also: *Critical Injuries deal +N Bonus Damage*; rounds
  that *count as Armor-Piercing*; *+1 to hit on its first Single Shot of a fight*; a **Two
  hands** switch for *Excellent Quality two-handed* and *Two-handed: +1...*; Autofire-only guns
  and guns that only Autofire while charged; charged shots that stop at cover; Tech scopes that
  read one layer of Thick cover; Critical Injury rules on a head Aimed Shot or within a range;
  dice that drop the lowest; what a weapon's Tech charge costs, on the charge card; Aimed Shots
  that are harder to dodge. 144 weapons in the catalog have at least one; weapons already on
  sheets count. The rounds themselves are spent by Neon Hub 1.25.0. Rules tied to a wound state
  or to an earlier Round, two-mode weapons, effects on targets, recoil and the Iconics' one-off
  rules are not automated yet.
- **Chrome switches.** A *Chrome* group on the Action HUD and a chip button on the Token HUD
  list the chrome a character can switch on and off, lit while it runs: Sandevistan and Berserk
  (by their Operating System), Tactile Boost, Optical Camo, Microrotors, the KERS mask (three new
  Chrome running conditions), and any piece whose item has an "(active)" effect. Each one puts
  its Active Effect on the character and takes it off.
- **A Kerenzikov is always on.** Installed, it puts the new **Kerenzikov** condition on the
  character: the token's faint look, +2 to notice an Ambush as a tick box, and the Boost
  System's +2 Initiative when that's fitted.
- **Chrome on your own screen.** While your character's Sandevistan or Berserk runs, your screen
  alone shows it, in the Operating System's colour; a Kerenzikov cools the picture slightly all
  the time. A GM sees it for an NPC while that NPC's token is selected. A layer over the map
  that takes no clicks and hides nothing. New per-player setting
  *Chrome on my screen*; new world setting *Chrome switches on the Token HUD*.

## 1.27.0

**The Alert.** The Awareness Ladder (2070 Core Rules, Chapter 06) comes out onto the map.

- **Awareness on the tokens.** An encounter's enemies carry the Ladder's step as a condition
  (new **Awareness** category: Suspicious, Searching, Alert, Spotted), placed and removed as the
  GM moves the Ladder. By default only Alert and Spotted show; below that the GM alone gets a
  **?** over each enemy. A setting shows every step to everyone, or none.
- **Reaching Alert.** A **!** over each enemy, **ALERT** across everyone's screen, and one quiet
  sting.
- **A countdown to the security response**, Metal Gear style: a timer for everyone that runs on
  the game clock (20 Rounds by default, 3 seconds a Round). The GM can wave it away.
- **An Alert is kept until something is done about it.** Every enemy dead or out before the
  response is called: the alarm never goes out, and the Ladder drops to Unaware. At zero the
  response is called, the GM gets a card, and the enemies stay at Alert.
- Three quiet sounds made with ElevenLabs: the alert sting, the response being called, and the
  all-clear.
- Settings: Awareness on the tokens, Rounds until the response is called, whether an Alert
  clears, and each player's own switch for the banner and timer.

## 1.26.0

**Quickhacking, and chrome that runs.**

- **Quickhacking on the Action HUD** (2070 Core Rules, Chapter 10). The Netrunning group gets
  **Jack In**, **Ghost Jack In**, **Breach**, a button for each quickhack slotted in the deck (Neon
  At Home's Programs) and **Jack Out**; someone being hacked gets **Eject**, on their Action HUD
  and on the card. Each rolls by the rules and posts a card:
  - Jack In is Interface against WILL (the firewall first at Interface 1-2); a loss tells them.
  - Breach is DV6, 8 or 10 by the port's Self-ICE, one Passwall each.
  - A quickhack rolls against its DV, once per target per Turn, and its Cooldown starts hit or
    miss. A hit places its Neon Condition, or rolls Synapse Burnout's, Contagion's and Total
    System Kill's damage straight to HP (4 less against Self-ICE: Defender).
  - A Ghost run is whispered to the GM and the Netrunner's players. Quiet quickhacks keep it; a
    failed Breach rattles the port; anything else breaks it.
  - Range, line of sight, NET Actions, a quickhack's Needs and vehicles stay with the table.
- **Quickhack animations** (Sequencer; JB2A's free pack, with the module's own art without it):
  - a pulse and a data ring as you Jack In, and a faint link between the tokens while you're in;
  - Self-ICE flaring and throwing the pulse back, or shattering;
  - the upload running up the link and landing by its family (a scan, a shimmer, static, a red
    hit, an overload), or fizzling on a miss;
  - a red alert on the target and a trace back to the Netrunner when they're found out;
  - the link tearing on an Eject, and running home on a Jack Out;
  - a quickhack's condition ending, however it ends: a ring opens and a green pulse runs out.
  - A Ghost's link and uploads are dim, and play for the GM and the Netrunner's players only
    (setting: everyone, or no one) until the Ghost breaks.
  - Timed from JB2A's clips, measured as the weapon animations were. Automated Animations isn't
    used: it plays on attack rolls, and a quickhack isn't one.
- **Chrome running.** A Sandevistan, Berserk and their nine Operating Systems are now conditions
  (a new **Chrome running** category): an Active Effect with the rule's Initiative, Aimed Shot and
  REF bonuses, its Rounds, and a status icon.
  - The **Sandevistan** macro now runs the condition (new worlds; a macro already in your folder
    keeps flipping the look alone), and there are **Berserk** and **Speedware (Kerenzikov)** macros.
  - The token shows it: a burst as it kicks in, Berserk's red pulse and shakes or the
    Sandevistan's trail while it runs, each Operating System in its own colour, a ring as it stops.
  - Initiative in a fight under way moves with it.
  - Neon Hub's "(active)" effects on a Sandevistan and Apogee switch the condition, and the other
    way round, with nothing counted twice.
- **Eight quiet quickhack sounds** made with ElevenLabs, two takes each, at each player's Neon FX
  volume: Jack In, Jack Out, Eject, Self-ICE holding, Self-ICE breaking, the alert, a system
  coming back up, and a Ghost's whisper (quieter still). Berserk surges as it kicks in and winds down as it stops,
  and speedware (the Kerenzikov look) has a quick rush of its own.

## 1.25.2

**Animations in step.** Every weapon's shot, hit and sound was checked against JB2A's own clips,
frame by frame, and placed by what the clip shows.

- **The hit lands when the round does.** Automated Animations played a weapon's hit effect at the
  same moment as its projectile, so a Tech bolt showed its impact first. A round's flight also
  depends on the distance: a bullet crosses 3 squares in under a tenth of a second and 15 in three
  quarters. Neon Arsenal now draws the hit itself at the moment the round arrives, for each target.
  - A shot shown missing (Suppressive Fire, a miss with AA's misses on) hits nothing.
  - An Incendiary hit burns for a moment, not for its whole five-second loop.
- **Sounds follow the picture.**
  - The shot sounds as the round leaves: a bow's string at the release (the arrow is nocked and
    drawn first), a thrown blade at the throw.
  - The impact sounds as the round arrives, by distance.
  - A melee weapon sounds as its swing connects (about a second in, later for a heavy blade), and a
    Propulsion Impact shows then.
  - A ricochet whines at the bounce and hits when the second leg ends; a Smart gun fires after its
    lock, and its hit sounds when the rounds curve in.
- **One clock.** Sounds and hits wait for Automated Animations' first frame, so a clip that takes
  a moment to load no longer leaves them running ahead.
- **Blasts.** The explosion, its sound and the screen shake all come when the grenade or launcher
  round lands. The sound used to come at a fixed 0.45 s, well before a thrown grenade arrived.
- A charged Tech shot's ripples through thin cover follow the bolt.
- The GM is offered the updated animations on the next load (**Install**), as after any update.

## 1.25.1

- **Window close buttons show their icon again.** The module's button style gave the header's close
  (and controls) button its display font, so Foundry showed a missing-glyph box instead of the ×.
  Every Neon Combat Manager window had it; the Plot Die is where it was spotted.
- **The Plot Die's six faces are all the same size.** The 6 came out taller than the others; each
  face's box is now fixed so no outside rule can stretch one.
- **Double Down in the roll dialog.** Roll the Plot Die from Cyberpunk RED's roll dialog and a
  **Double Down** button now sits beside the result (LUCK 7+, once a session). The reroll's bonus
  replaces the one on the roll, and its cost (2 LUCK on a Complication, or two Complications) applies
  as on the card. The result card from the dialog no longer offers its own Double Down, which used
  to leave the dialog holding the old bonus.
- **Spend Double Down and Force Fate from the Plot Die window.** Their lines become buttons when the
  character can use them: Double Down once a Plot Die result rolled from chat is waiting, Force Fate
  once the GM has Raised the Stakes for them. Otherwise the line says what it's waiting for.

## 1.25.0

**Your ride as cover** (HOUSE RULE, 2070 Core Rules Ch07), done in full:

- **Every vehicle is cover.** That's MMuton's vehicle sheet actors, and Neon Hub's 2070s vehicles and ACPAs.
- **Behind a ride:** its SP and SDP. Cyberpunk RED's own vehicle damage applies: SP first, and it
  ablates, then SDP. The area window's numbers take the SP into account, and a rocket's double
  counts on what gets past the SP (Bunker Buster). A wrecked ride lets a blast through.
- **Inside a ride:** the ride isn't your cover. Your seat's Bulletproof Glass is (15 HP Thin, or 30 HP
  Thick on MMuton's sheet), and plain windows are no cover at all. Damage to the glass goes on that
  seat's glass HP. A charged Tech shot goes through Thin glass.
- Someone firing out of a ride isn't behind it.

## 1.24.0

**Cover** (2070 Core Rules, Ch07): the Cover HP table on the map.

- **Walls as cover.** A wall's settings take a material and a thickness (Plaster, Wood, Concrete,
  Bulletproof glass, Stone, Steel; Thin or Thick), with the book's HP for each 2×2 m/yds section.
  The GM's *Tag walls as cover* button tags the selected walls, or every untagged wall in the
  scene, at once. Doors count as Wood (Thin) unless you say otherwise.
- **Destroyed sections open.** At 0 HP a wall section stops blocking movement and sight: tokens
  walk and see through the gap until the GM clicks *Repair cover*. The GM sees damaged sections'
  HP on the map.
- **Cover pieces.** A new *Cover* compendium with twenty pieces, each with its own top-down
  token. One for each material and thickness: Office Partition, Sofa, Overturned Table, Bar
  Counter, Low Brick Wall, Dataterm, Teller Glass, Armored Glass Barrier, Statue, Boulder, Car Door
  and Engine Block. And wall sections for the rest: Interior Wall, Wooden Fence, Timber Wall,
  Concrete Barrier, Low Stone Wall, Fieldstone Wall, Corrugated Fence and Blast Wall. Rides count as
  cover with their SP and SDP. Moving Thick cover without BODY 10+
  brings a reminder.
- **Shots:** *Does it hit?* says when a target is behind cover, and the damage card's GM button
  *Hit the cover* puts the damage on it (at 0 it soaks that shot). Cover the shooter leans out from
  doesn't count; a charged Tech shot goes through Thin cover.
- **Areas:** the apply window lists the cover that takes the blast or the spread, and unticks
  whoever it shields. An explosive that destroys cover hits whoever's behind it; rockets do double
  to cover.
- Thin cover of any material counts for Tech scopes. `api.cover` for macros.

## 1.23.1

- **Neon Hub's Range Table Modifications** (Neon Hub 1.23.0: Snub Barrel, Choke, Long Tube and
  the rest) change a gun's own range table, and Neon Arsenal reads that table: the DV display,
  Does it hit?, the AA look and the areas follow the swap. Autofire stays on the gun's type's
  Autofire table, as the rule says.
- **Neon Hub's Autofire attachments** (Pistol Autosear, SMG Cyclic Internals, Constant Recoil
  System and the rest) set the gun's Autofire rating and Suppressive Fire, which the Action HUD's
  Autofire and Suppressive buttons and Does it hit?'s multiplier cap already read, and name its new
  Autofire table on the gun, which the DV display and Does it hit? now read first: a Constant
  Recoil rifle autofires on the Machine Gun table.
- **The Shotgun Automatic Control Group's shell attack** (Neon Hub 1.23.0): with shells loaded, an
  Autofire attack from a shotgun with the control group is the shell attack the rule describes.
  The spread is placed as usual, the damage roll is the shells' damage with no Autofire multiplier,
  and everyone in the spread who can dodge bullets gets Evade at −3 (the prompt and the spread's card
  say why). How many rounds a burst spends is Neon Hub's.
- **Fixed: a rocket launcher with a Long Tube looked like a missile launcher.** Its look comes from
  the table it was made with, not the one the tube moved it to.

## 1.23.0

**What the 2070 gun flavors look like** (Neon Arsenal, with Sequencer):

- **Weapon conditions:** *Power Weapon*, *Smart Weapon* and *Tech Weapon* follow the gun in hand.
  Equip one and its condition goes on; stow it and it comes off. They carry no numbers (the
  weapon traits add those on the roll). On the token they show as a faint orange haze, a pink
  reticle or a blue data ring.
- **Tech scope:** the player of a selected Tech shooter sees glowing outlines of anyone behind thin
  cover. Walls get a new *Thin cover* box in their settings, and closed doors count too (a setting).
- **Ricochet:** the shot bounces off the nearest wall that gets it round to the target, with
  sparks and the path left hanging for a moment.
- **Smart rounds:** a lock-on reticle, then rounds that curve in to the target. Improved Smart
  rounds are magenta, steer harder and paint the shooter with a data ring.
- **Improved Smart retry:** the shooter is asked straight away on a miss by 5 or less. The retry
  now keeps the first shot's penalties and can add LUCK (the rule's "+ LUCK"), and its round
  loops back round from past the target.
- **Improved Smart ignores obscurement** (the rule): penalties from Low Light, Darkness,
  Obscured, smoke, pop-ups and weather's sight come off Improved Smart attacks.
- **Following a ricochet:** a target with speedware that's on, or low-light, IR or UV optics in the
  dark, can Evade a ricochet at −4 instead of not at all (a setting).
- **Charged Tech shots** punch a ripple through each piece of thin cover they cross. The Weapon
  Rebuilds macro can target whoever the Tech scope shows behind cover.
- **Power Critical Injuries** hit with a shockwave. **Propulsion Impact** pushes leave a streak.
  A **Smartgun Link** on a Power or Tech gun gets the lock-on reticle. **Mono-edge Weapon** is a
  fourth weapon condition, with a faint cyan edge glow.
- New quiet sounds made with ElevenLabs: lock-on, homing rounds, re-acquire.

## 1.22.0

**Stealth segments.** Begin no longer puts the enemies at Alert: the carousel runs sneaking Turn
by Turn too.

- **Sneak or Start.** Before a combat begins, the GM's carousel has two buttons.
  - **Start** is full combat, as before.
  - **Sneak** begins a stealth segment: the carousel turns violet, with a **STEALTH** chip by the
    Round. Players see the chip too.
- **In a stealth segment, everything runs as in a fight:**
  - the Initiative order, Turns and Rounds;
  - each Round moving world time 3 seconds;
  - timed conditions, Turn automation and Death Saves;
  - Combat Awareness costing the Solo's Action.
- **What waits:** the Awareness Ladder. It stays where the GM puts it.
- **Spotted?** Click the chip: full combat, with the same queue, Round and Turn. Everyone gets a
  card. The Ladder goes up to Alert if it was lower. Click again to go back to stealth.
- **The Ladder rises once per stretch of full combat.** Before, every new Round put the Ladder
  back to Alert. Now full combat raises it once, so the GM can lower it mid-fight and the next
  Round won't undo that.
- **Action HUD:** in a stealth segment, the character's Stealth roll joins the Turn group.
- **New settings:**
  - **Begin a combat as** (Combat): the mode for a combat begun from Foundry's own tracker or a
    macro, and which carousel button is the main one.
  - **Full combat puts the enemies at Alert** (on): turn it off to keep fights away from the
    Ladder entirely.
- The end-of-combat card reads *Stealth segment over* for a stealth segment.
- **API:** `api.encounter` (`mode`, `isStealth`, `begin`, `setMode`, `toggle`) and the hook
  `cpr-neon-combat-manager.encounterMode`.

## 1.21.0

**Weapons in the Action HUD**, after a session at the table. Also in this release: 1.20.0's AV
landings (the AV Landing Zone and AV Landing macros, below).

- **Change Ammo is on each gun**, next to Reload, with Attack, Aimed Shot, Autofire,
  Suppressive Fire and Damage. It opens Cyberpunk RED's own load dialog (another kind of ammo,
  or unload), as the sheet's Change Ammo does.
- **Equip / Change Weapon** ends the Weapons group (it shows how many hands are free) and opens a
  small window:
  - **your hands**, and what's in each. Two to start, plus Cyberpunk RED's Number of Hands
    effects (the system's Artificial Shoulder Mount gives two more). The 2070 Item Compendium's
    Shoulder Mount has no such effect, so this module counts it as two more hands. A Dismembered
    Arm or Hand takes one away: the side Neon At Home asked for, else right first.
  - **in hand**: Free puts the weapon back to Carried; Drop puts it on the ground.
  - **Carried**: your weapons marked Carried, each with a button per free hand. A two-handed
    weapon takes the hand you pick and the next free one. With no hand free (or not enough for a
    two-handed one), nothing changes and you're told to free one first. Neon At Home's own
    checks (a lost hand, carry slots) still apply.
  - Hands come from Cyberpunk RED's Equipped state and each weapon's Hands Required; shields
    take one too. Which hand holds what is this module's own note on the item. A weapon equipped
    on the sheet takes the first free hand.
- **Bare Hands**, next to Equip / Change Weapon (with the Brawling base): a Brawling attack with
  Cyberpunk RED's own Unarmed weapon. The character's Unarmed item is used if they have one (in
  hand, Carried or Owned); otherwise one is put in their inventory from the system's Core Weapons
  compendium. It goes into a free hand and its Attack rolls. With no hand free, Unarmed stays
  Carried and the player is told to free one. In hand, it's a weapon row like any other.
- **Dropping**: with Neon At Home on, its own drop: an Item Piles pile beside the token, the
  weapon's attachments going back on when it's picked up, the pile cleared once it's empty.
  Without Neon At Home, an Item Piles pile beside the token. Without Item Piles, the weapon stays
  on the sheet as Owned (no longer on the character) rather than being deleted. A chat card says
  which.
- **Picking up lands it Carried**: anything equippable taken out of an Item Piles pile goes onto
  the character as Carried, ready to equip. So does anything dropped earlier by this module or
  Neon At Home, however it comes back. Without Item Piles, an item dropped on a character's token
  or sheet is a pickup too. A world setting (Combat) turns it off.

## 1.20.0

**AV landings** for Neon FX (needs Sequencer; uses JB2A's smoke where it's installed):

- **AV Landing Zone** (macro): a holo warning zone you place on the ground. It is a rectangular
  amber grav field with a hazard-striped pad, a scan bar, a pulsing frame, corner brackets and
  blinking beacons, sized to the selected AV and squared on the grid. Everyone sees it, and it
  stays after a reload.
- **AV Landing** (macro): the selected AV flies in to the nearest zone, high, with its shadow
  below, then hovers and sets down in dust, and the zone powers down. A hidden AV comes in from
  the sky and is revealed.
- New quiet sounds made with ElevenLabs: zone power-up, warning beeps, engines and touchdown.
- Worlds that already have the Neon FX macro folder get the two new macros added once. A macro
  you delete stays deleted.

## 1.19.4

- A Neon Hub mook's **Punknife** gets the light blade look (it was drawn as a blunt weapon).

## 1.19.3

- **A repair asks everyone to reload.** The old entries' ids didn't just lose the gun entries:
  Automated Animations stopped loading partway on every browser that opened the world with them,
  so it never picked up attacks at all, and putting the entries back didn't start it again. After
  Install now (or the macro) repairs those entries, the GM is asked to reload: everyone, just
  themselves, or later. Each connected player gets their own prompt (it only comes from a GM). A
  normal install or update asks nothing.

## 1.19.2

- **The gun animations stay in Automated Animations.** The weapon animations went in with ids AA's
  menu won't keep (it only takes UUIDv4 ids). When AA loaded its range menu, it stopped at our
  first entry, kept only its own entries, and saved that list back the next time anything touched
  the menu. Every gun's entry was lost, and attacks played no shot and no muzzle flash: in one
  browser straight away, in another after a reload. The entries now carry UUIDv4 ids, the
  exported JSON included. A menu that's lost some of them counts as not installed, so the GM's
  prompt offers to put them all back (it says why). That was also why the silent install in
  1.18.0 and 1.19.0 "didn't take".
- **Neon Hub's grenades keep their effects.** Neon Hub now loads its grenades into a Thrown Weapon
  and names them the system's way, as in "Grenade (Sonic)". The Sonic, Arachnid and CO2 grenades
  were still looked up as "Sonic Grenade" and so on, so they hit with no save, webbing or dousing.
  Either name works now.

## 1.19.1

- **The GM is asked to install the weapon animations.** Putting Neon Arsenal's animations into
  Automated Animations silently when the world loaded didn't always take (AA could still be
  loading its menus), and attacks then played no shot and no muzzle flash. Now, a few seconds after
  the GM loads the world, a window offers to install them whenever they're missing from AA's menu
  or from an older version: Install now, Not now, or Don't ask again (the setting **Offer to
  install the animations**). The **Install Weapon Animations** macro (Macros compendium) still does
  it any time.

## 1.19.0

- **Scatter a missed blast.** A grenade, rocket or missile that misses gets a **Scatter** button on
  its card for the GM (HOUSE RULE): the template jumps to a random square in the 10×10 m/yds area
  around the aimed square (never the aimed one) and goes off there, with a line saying how far it
  went. Dragging it by hand, as the rules have it, works as before.
- **Defense: Evade or Tank**, the flow of Vec's Cyberpunk RED Evasion Workflow, built in. After a
  ranged attack, each target who can dodge bullets picks Evade (CPR's Evasion roll against the
  attack; ties to the defender) or Tank (the range DV stands); a melee attack is an opposed
  Evasion roll, rolled at once or by the target's player. Dodging bullets takes REF 8+ or chrome
  that says so: the Reflex Co-Processor, Corgo's Kerenzikov, and the Militech 'Apogee' and
  'Falcon' Sandevistan OS while switched on. No dodging a ricochet, a Hidden shooter, or blind.
  In an area, whoever dodges out leaves it: their token moves to the nearest open square outside
  the area, straight away from its centre (round walls), so the blast passes them by. "Does it hit?" now
  notes who can dodge by their chrome too.

## 1.18.0

**A movement ruler in place of Drag Ruler.**

- **Drag a token and its path shows Cyberpunk RED's movement**: within the Move Action (MOVE × 2
  m/yds, cyan), with a Run (yellow), out of reach (red), square by square, from the character's
  MOVE now. Prone, Grappled and a lost Move Action count. In combat, what they've walked this
  Turn shows faded and counts, on every client.
- **Waypoints**: Space or right-click, Backspace to take one back; the token walks them on
  release, and a wall stops a player's.
- **Foundry v13**: its own token ruler is coloured by the same bands. **Drag Ruler** (v12 only),
  while it's still running, gets the bands as its speed provider.
- Settings (Combat & Time): **Movement ruler**, **Tokens walk their waypoints**. API: `ncm.ruler`.

## 1.17.0

**Neon Arsenal: 2070 weapons at the table, with Automated Animations, sounds, areas and Rebuilds.**

- **An Automated Animations profile for every kind of weapon**: pistols to sniper rifles,
  shotguns (slugs and shells), bows, grenade, rocket and missile launchers, thrown grenades,
  flamethrowers, knives, blades, blunt weapons, monowire and fists, with Tech and Smart looks,
  Incendiary and EMP rounds, mono-edged blades and Propulsion Impact. JB2A free or Patreon (the
  better grenades and coloured bullets with Patreon). Neon Arsenal picks the entry from what the
  weapon is (kind, 2070 flavor, ammo, Melee Rebuild), so it covers Neon Hub's Item Compendium
  (2070s) whatever its guns are called. Put into AA's menu when the GM loads the world and kept
  up to date; your own entries stay. Also shipped as AA menu exports in `assets/arsenal` for a
  world without this module.
- **For the CPR fork of AA**: the ammo handed to AA the way the fork reads it, fire modes
  (Autofire bursts, Suppressive Fire), and hits and misses by the 2070 range tables.
- **Weapon sounds**, made with ElevenLabs: 24 of them, two takes each, played on each client at
  its own Neon FX volume (quiet by default, with a fade-in).
- **Diwako's muzzle flashes** for players' shots too (Diwako's only light the GM's own), blue for
  Tech guns; none for arrows, grenades and rockets.
- **Diwako's DV display shows the 2070 range tables**, and each gun's own Autofire table as its
  card names it.
- **Does it hit?** under each ranged attack card: each target's DV at their range (2070
  tables, Autofire on the gun's own table), hit or miss and by how much, Autofire's multiplier,
  and whether they can dodge (REF 8+). Diwako's own hit message, which reads the wrong Autofire
  tables and has no switch, is kept out of the chat while this is on.
- **Area attacks place their template**: 10×10 m/yds for explosives (or the ammo card's size), a
  6 m/yds cone for Shotgun Shells and flamethrowers. Everyone inside is targeted; the roll says
  if it lands (a miss is the GM's to move); the GM applies one damage roll to everyone through
  Cyberpunk RED's own damage application, with Blown back (HOUSE RULE), and the ammo's effects:
  fire, gas and EMP saves for each target's player, grappling webs, CO2, smoke that stays.
- **Weapon traits** (2070 Core Rules Ch07): Power's +5 crit Bonus Damage and a **Ricochet**
  switch (−4, can't be dodged); Smart's +1 needs a link (Neon Hub's Smart guns lose their built-in +1 without one) and the Improved Smart retry; Tech's
  **Charge** switch (Move Action; ROF1 through Thin cover, half SP; a charged slug knocks Prone).
  The switches are on the Action HUD's weapons and in the new **Weapon Rebuilds** macro.
- **Rebuilds that are always on apply on every attack**: Neon At Home 1.13 registers the Melee
  Rebuilds (Mono-edge Blading and Monoblade Rebuild ignore armor below their SP; Propulsion
  Impact pushes the target, stopping at walls) and the Ricochet Compensator. API:
  `arsenal.registerRebuild` and the `registerRebuilds` hook.
- Macros: **Weapon Rebuilds**, **Install Weapon Animations** (GM). API: `ncm.arsenal`.
- A damage roll for an area draws no Tarot card.

## 1.16.0

**Conditions that explain themselves on the character sheet.**

- **Every condition says what it does.** Its Active Effect's description has the condition's
  text, an *Automated:* line (its STAT and skill changes in words, roll-dialog toggles, damage at
  Turn start or end, reminders, waking on damage, the conditions it brings along) or *Not
  automated: play it out at the table*, and its page.
- **On the Effects tab** of a character sheet, each condition shows a line with its text and
  page under its name, so EMP, Human Shield, Suppressed and the rest that Cyberpunk RED can't
  automate still explain themselves. Setting: **Condition notes on character sheets**
  (Conditions), on by default.
- **MOVE penalties stop at 1**: Mortally Wounded, Collapsed Lung, Broken Leg and Dismembered Leg
  (with or without CPR's Critical Injury item). Quickhacks can still take MOVE to 0.
- **Tarot: Chrome Shutdown** carries its extra -4 to every Check as a roll-dialog toggle, off
  until ticked.
- **Removing a condition takes off what it brought along**: a flashbang's Damaged Eye and Ear,
  Sleep's Prone, System Reset's Unconscious and Prone, Into the Wall's Spinal Injury, Sonic
  Shock's Damaged Ear (and any Critical Injury item they added). One that another condition
  still brings, or that was there first, stays.
- **Condition Lab**: saving or resetting a condition updates the effects already on
  characters (text and icon, and the modifiers where they're the condition's own). Conditions
  with nothing automated are marked *not automated*; a floor like MOVE's shows as "MOVE minimum 1".
- API: `conditions.describe(idOrName)` and `conditions.resync(idOrName)`.
- Audited every condition against Cyberpunk RED 0.92.4's effect keys; none double-counts
  what the system applies itself (Wound State penalties, Critical Injury items, the Plot Die).

## 1.15.0

- **Macros in the Action HUD.** A new **Macros** group runs any macro the player can use, for the
  HUD's character and token (the script's `actor` and `token`).
  - Drop a macro on the HUD (from the hotbar, the Macros sidebar or a compendium) to add it.
    A compendium macro is imported first, as the hotbar does.
  - Or pick macros in **Customize** like any other action. A group of your own can mix them in.
  - The group stays out of sight until it has a macro. Layouts from before it have it hidden:
    show it in Customize.
  - Made for Neon At Home's window macros (Home, Biomonitor, Perk Tree, Spend IP...), but any
    macro works.
- **A Macros compendium.** *Neon Combat Manager: Macros*, in its own Neon Combat Manager folder,
  has one macro per window: **Holocall**, **Biomon Link**, **Night City Map**, **Plot Die** and
  **Condition Lab** (GM).
  - Holocall and the Plot Die open for the selected token's character, or your own.
  - Tip: drop the Holocall macro on the Action HUD to keep it in the Macros group.
- **The Holocall sheet button is now off by default.** Character sheet headers got crowded (the
  sheet's Close button was pushed off). Turn it back on with **Holocall button on character
  sheets** in the Comms settings.
  - Holocall stays in the Actors directory's right-click menu, the Action HUD's Utility group, the
    Biomon Link and the Night City Map.

## 1.14.0

**Weather you can see.**

- The day's Night City weather now shows on Outdoors scenes as Foundry's own scene weather.
  Presets are built from Foundry's rain, storm, snow and fog and tinted for the city: acid rain
  green, blood rain red, ash grey, dust brown, smog yellow, radioactive wind green, plus a Cold
  Snap, a Heat Wave haze and the Deadly Thunderstorm.
- The weather follows the calendar as it changes, including strange weather that starts and
  stops mid-scene. A weather you set on a scene by hand is never replaced.
- Quiet ambience on each client: rain, wind, and a Geiger counter in radioactive wind. A
  thunderstorm adds soft lightning flashes and distant thunder. It plays on the Environment
  slider, scaled by the Neon FX volume, and has its own client setting.
- **The weather reaches everyone on the scene**: every character token out in it gets the
  weather's conditions, in combat or not, unless their gear protects them. This is a setting,
  on by default. Visibility and timed hazard cards stay with the encounter.
- **Shelters**: roof tiles with Foundry's Restrict Weather and regions with a Suppress Weather
  behavior now keep characters out of the weather, as well as the visuals. A new "Shelters from
  weather" checkbox on tiles covers awnings and bus shelters drawn on the map. Keyword-named
  regions still work.
- **Scene weather modes** are clearer: Outdoors, Indoors (no weather), and Off for HUB, title
  and menu screens. An Off scene gets no weather and its own weather is never touched.

## 1.13.0

**Neon FX**: Sequencer visuals for the table (needs the Sequencer module; uses JB2A where it's
installed).

- **Conditions show on the tokens**: fire by stage, crackling electricity, glitching quickhacks
  with an upload burst, Mortally Wounded's heartbeat line, drifting z's, a netrunner's data ring,
  a Suppressed reticle, drug glows and more. The GM's client draws them through Sequencer, so
  everyone sees the same thing and they come back after a reload.
- **Sandevistan**: a switch (macro) that leaves green, magenta and cyan afterimages behind the
  token on every move, with a fringe and a slow-time hum while it's on. Every client draws the
  trail itself as the token moves.
- **Cyberpsychosis Glitch**: a switch (macro) that shakes the token itself, with an RGB split,
  scanlines and corrupted-signal bands. Unlike the first standalone macro, it never hides the
  token.
- **Quiet sound**: Neon FX volume (a client setting, 0.4 by default) and a choice of channel; the
  sounds are levelled about 20 dB below the first macros and fade in.
- **Token motion** (shake, tremble, sway, jolt) moves only the art, on each client, and each
  player can turn it off.
- A "Neon FX" macro folder (Sandevistan, Cyberpsychosis Glitch, Extreme Cyberpsychosis, Clear
  Neon FX) is added once for the GM; `api.fx` has the same.
- Art and sounds ship in `assets/fx` (sounds and some textures made with ElevenLabs; the rest
  drawn for the module).

**Extreme Cyberpsychosis** (2070 Core Rules, Chapter 09) is a new condition: the GM plays the
character, with a +2 the GM can switch on in the roll, and a reminder of the LUCK roll to retake
the Move Action or the Action. With "Extreme Cyberpsychosis follows Humanity" (on by default) it
starts when Humanity drops below 0 and ends once Humanity is positive again.

## 1.12.1

- **Stage mode hides windows too.** Other modules' floating panels (SmallTime's clock, a Token
  Action HUD) and any window open when stage mode starts now step out with the rest of the
  interface.
  - A panel without a title bar stays hidden even if it redraws itself.
  - What stays visible: the stage director, the chat popout, dialogs, file pickers, and any window
    you open during stage mode.
  - Everything comes back when stage mode ends.

## 1.12.0

- **"No signal" screen**: when a player's view lands in a Night City Messenger dead zone, a short
  animation plays (about three seconds). This happens on changing scene, or when the GM kills the
  signal where they are.
  - The screen flickers with static, the signal bars drop one by one, and "NO SIGNAL" glitches in
    with the scene's name.
  - It fades out alongside NCM's own dead-zone sound.
  - It plays once per entry: moving from one dead zone to another doesn't replay it, and the GM
    never sees it.
  - Each player can turn it off (the "No signal" screen client setting), and reduced motion gets a
    plain fade.
  - `game.modules.get("cpr-neon-combat-manager").api.holocall.noSignal()` plays it on demand.

## 1.11.0

**Night City Messenger in the 2070s.**

- **2070 spam**: Night City Messenger's built-in junk mail is set in 2045 (the red sky, the crater,
  the Reconstruction), and it has no setting to change that. This version replaces it with 40
  messages written for the 2070s, across NCM's seven categories:
  - Night City a free city after the Unification War, and Arasaka back in town
  - braindance, cyberpsychosis warnings and Trauma Team plans
  - fixers, ripperdocs and the black market

  `{{randomDistrict}}` and `{{randomCorpo}}` now pick from the 2070s districts and corporations.
  The new Comms setting "Night City Messenger spam" chooses 2070, Both, or NCM's own. Your own
  templates stay in every mode.
- **Dead ground mutes its scenes**: when a place on the city map stands on dead ground (Utility
  Code 9 or worse, or a district listed in "More dead zones"), the scene its doorway opens into
  becomes a Night City Messenger dead zone. No messages or calls go in or out while you're there.
  Dead zones you set in NCM yourself are never touched. A scene you switch back on by hand stays
  on until its place changes. The new City Map setting is "Dead ground mutes its scenes in Night
  City Messenger".

## 1.10.0

**Neon Chat: speak as, and the stage director.**

- **Speak as**: a menu over the chat box to choose who your messages come from. The options are
  yourself, any of your characters with a token in the scene you're viewing (or on stage), or the
  selected token as before. `/as me` and `/as <name>` do the same.
- **The bar over the chat box** is a single compact row now. It no longer stretches into the chat
  log.
- **Stage director** (GM): a window to run the stage from, with `/director`. It covers:
  - who's on stage and on which side, flipping them, and their expressions
  - speaking as them, and their expression pictures
  - narration, stage mode, and clearing the stage
  - dropping actors or tokens onto the window to bring them on stage
- **Players** on stage get one row of expressions under the menu, and a button to step off.
- **Stage mode**: while someone is on stage, the table dims and blurs, and all other interface
  (Foundry's and other modules') steps back. Only the chat and open windows stay. The GM switches
  it from the director, and clearing the stage turns it back on for next time.

## 1.9.0

**Neon Chat**: Foundry's chat, enhanced.

- **Discord-style formatting**: bold, italic, underline, strike, spoilers, code, quotes,
  headings, small text, lists and masked links.
- **Chat portraits** from the token or the actor, in the player's colour.
- **Messages**: consecutive ones from the same speaker merge, and you can edit what you sent
  (right-click, or Up in an empty chat box).
- **Roll privacy as buttons** on Foundry v12.
- **Adventure Log**: `/log`, `/log q`, `/gmlog`, and adding any message to it from its
  right-click menu.
- **Chat archive** to a journal: `/archive`.
- **Chat commands in one place**, with a completion menu. Chat Commander's
  `game.chatCommands.register` works without that module, and with it installed, this module's
  commands go there.
- **The stage**, visual novel scenes over the table:
  - characters on stage, and speaking as them
  - dialogue boxes typed out
  - nine expressions, with animations and a picture each
  - the narrator
  - `/stage`, `/as`, `/mood`, `/narrate`, `/unstage`, `/curtain`, and a stage bar over the chat
    box
- **Settings**: a new **Chat & stage** menu, plus client settings for portraits, the privacy
  buttons, the command menu and showing the stage.

## 1.8.0

- **Action HUD**: a bar of the controlled token's actions above the hotbar, with no Token
  Action HUD needed.
  - The template has the basics of a fight: Initiative, End Turn, Death Save, each equipped
    weapon's Attack, fire modes, Damage and Reload, combat skills, role abilities, Interface
    abilities for netrunners, combat conditions and this module's windows.
  - Everything rolls through Cyberpunk RED's own rolls, as the sheet does.
- **Customize Action HUD**: each player lays out their own HUD.
  - Rename, reorder, hide and show groups.
  - Pick the actions in a group, or leave it on Auto.
  - Add groups of your own.
  - Keep a layout for all your characters, or one for a single character.
- New client setting (Action HUD on or off) and keybinding (show or hide it).

## 1.7.0

Holocalls are now **Night City Messenger**'s (2.1 or later; 2.3 recommended). Its phone does
what this module's calls did, and more: numbers, voicemail, call logs, networks, payphones,
taps and traces.

- **Holocall buttons ring through the messenger**: the Actors directory menu, the sheet header,
  a phone button on each linkmate in the Biomon Link, and the Holocall button on the Night City
  Map's pins. The GM's *Holocall as* an NPC opens that NPC's phone.
- **Calling out still respects the table**: a Comms Jam or a pin on dead ground on the map
  (Utility Code 9+) stops a character calling. The messenger decides who can be reached.
- **Removed**: this module's own dialer, call window and incoming-call prompt, group calls,
  `/holo` and talking from chat, ringtones and busy signals, missed-call mail, call logs saved to
  the messenger, the "needs an Agent" rule, their settings, and the 1.6 `holocall` API
  (`place`, `say`, `saveLog`...). See docs/API.md for the new `holocall.call` / `open`.

## 1.6.0

The 2070 Core Rules, in the roller and on the table:

- **The 2070 roller**, hooked into Cyberpunk RED's own rolls:
  - a **Raise the Stakes** bar in the roll dialog, where the Plot Die's +2/+4 lands on that roll
  - **Riding the Edge** in place of +1 a LUCK point: Push the Limit in the dialog, Second Chance and Close Call under the roll card
  - **Chain Reactions** with their payout card
  - the GM's crit Opportunity and Complication buttons
  - **Tarot Criticals** from three 6s on damage, with a 22-card deck, one card a session, and one-click injuries
- **Flash of Luck** in the Plot Die window, with the GM's approval and the Beat and Mission limits.
- **Awareness Ladder** on the carousel for the GM: Unaware to Spotted, with the Stealth DV. It goes to Alert when the fight starts.
- **Conditions** to the 2070 book:
  - Mortally Wounded −6 MOVE
  - Already On Fire escalates
  - damage wakes the Unconscious
  - a flashbang is a Damaged Eye and a Damaged Ear for a minute
  - new Tarot conditions (Fated, Winded, No Pain, Chrome Shutdown)
- A new **Roller & rules** settings menu.

## 1.5.1

- **Players pin themselves without a GM**: a character's "I'm here" pin is now kept on the
  character (which its player owns) instead of in a world setting only a GM can write, so it works
  during downtime. Pins from 1.4.0-1.5.0 move onto their characters the next time a GM logs in.
- **Go there moves the pin**: walking through a place's doorway pins the character at that place.

## 1.5.0

- **Doorways**: visit places between sessions. Link a place on the Night City Map to a scene and
  a landing spot (a Monk's Active Tiles tile, a Tagger tag, or the scene's start), open it to the
  players, and they get **Go there**: their token lands on the tile, they're pulled into the
  scene, and the tile's Monk's actions run. Allowed any time (downtime too), only while a GM is
  online, or off. Without a GM, players can still view the scene.
- **Dossiers**: a full-screen file for every place, with its picture or a neon sigil, ratings, and
  the write-up typing out. Revealing a place opens it on the players' screens (setting), as does
  Show the players. New places ping until a player opens them.
- **Motion**: the map boots like a CitiNet uplink, switches off like an old screen, has a sweeping
  scan line, darkens at night by the world clock, and its panels glitch in. Holocalls get a
  talking equalizer, typed-out lines, and shaking, glitching portraits while ringing. Reduced
  motion turns it all off.
- The sourcebook's "See Chapter N" pointers are gone from place write-ups.

## 1.4.0

- **Night City Map** (the City & NCART hub): Night City 2070 full screen, from Shift+M, the token
  controls, the carousel or `/map`. City, Threat Zones and NCART views of the 2070 maps; the 85
  Notable Places with their sourcebook write-ups; every district's NCZTA-70 dossier (ratings,
  Security and Utility Codes, turf, NCART); the NCART network on the city and every station on
  the poster.
- **Routes** between any two points with the 2070 Travel Times for every mode, rush hour from
  the clock, a storm toggle, the NCART ride with its changes, and warnings for dangerous ground.
  The GM's **Travel** moves the clock and the crew, and rolls for jams.
- **Discovery**: players see only the places the GM reveals (one at a time with a "Location
  discovered" card, quietly, or a whole district), and the GM can hide any again.
- **Your own places**: add pins with a name, category, Security Code, description and picture
  (hidden until revealed); edit, move and delete them. The map's 85 can be edited, moved, put
  back, or hidden.
- **Where everyone is**: the crew's "We are here" marker and each character's pin (players pin
  their own). Click a character to holocall them. GM notes and linked battle maps on places, and
  **Show the players**.
- **Holocall logs in Night City Messenger**: keep a call's conversation in each player
  character's inbox, threaded per contact into one holocall history (a button on the ended call,
  automatic, or off).
- **Holocalls**: a ringtone (synth, or your own file), ringback for the caller, connect and drop
  blips, a **Busy** signal, and **Holocall** in the Actors directory menu and the sheet header.
  A character pinned where the Utility Code is 9+ (or in a district the GM lists) has no signal.

## 1.3.0

From the 2070 Core Rules (Cyberpunk: The Unification Era):

- **The Plot Die**: the GM Raises the Stakes on a character's Check from a new window (carousel,
  token controls, `/stakes`). The player rolls the d6 from the chat card: a Complication's +2/+4
  rides their next Check as a ticked roll-dialog modifier and clears itself after it; the GM
  picks the Complication (Hinder an Ally, Feeling Unlucky, Influence the Narrative) and the
  player the Opportunity (Aid an Ally, Feeling Lucky, Critically Hit, Influence the Narrative),
  each with its effect applied. LUCK 5+ asks for the Stakes; LUCK 7+ Doubles Down and Forces
  Fate, once a session each. Crit buttons give an Opportunity or Complication without the die.
- **Combat Awareness**: Solos split their Rank across the six abilities in a stepper window; it
  goes on the Cyberpunk RED role item, so the system applies it. Free before Initiative or out of
  combat; in combat it's their Action on their Turn, with a chat card and a marker on their
  carousel card. The GM can adjust it any time.
- **New rulings as conditions**: Broken Leg also costs -2 Evasion per leg (-4 with both); Prone
  is -4 Evasion against melee and to resist Grapples (roll-dialog toggles); **Into the Wall**
  (Spinal Injury for one Round); Fatigued / Slept Badly; Hidden's -4 to enemies in its text.
- **Quickhack conditions**: 18 of them, each on its own clock (3 or 20 Rounds, Vitals Spoof an
  hour). Comms Jam blocks holocalls; Vitals Spoof makes the Biomon Link show calm vitals (the GM
  sees a SPOOFED tag); Slow rolls its MOVE -1d6; Sonic Shock and System Reset bring Damaged Ear,
  or Unconscious and Prone, for as long.
- Condition references now name the 2070 Core Rules where a ruling comes from it.

## 1.2.0

- **Holocalls from the regular chat box**: `/holo <text>` says it on your call, whispered to the
  people on it like any holocall message, as whoever you last spoke as there (the GM: the NPC).
- **Talk from chat**: `/holo` alone, or the new button in the call window, sends your plain chat
  to the call until you switch it off (other commands and rolls still work). A blue banner over
  the chat box shows it's on and turns it off when clicked; it also stops when the call ends.

## 1.1.0

- **Biomon Link** (replaces the crew status bar): players link their characters' Biomonitors
  as a group. A small popout shows each linked character's vitals: an animated ECG paced by
  their state, BPM, HP, STABLE to FLATLINE with the Death Save penalty, Critical Injuries and
  hazards. Link members get an alarm when someone goes critical, drops or flatlines. Neon At
  Home's full Biomonitor opens from a readout.
- **Linking needs an implant**: a Biomonitor (Cyberpunk RED cyberware) or an *Edgerunners Mission
  Kit* Neuroport (or Neuroport (Free)) installed. A linked character whose implant comes out
  reads NO SIGNAL. The GM can turn the rule off or change the accepted implants.
- **Holocalls**: ring the crew, a whole Biomon Link, your Night City Messenger contacts, or (GM)
  any NPC or messenger directory contact, wherever they are. Incoming-call prompt with Accept /
  Decline; holo tiles, a call timer, and the conversation in holo blue, in the call window and
  the chat log, whispered to the people on the call. The GM answers and speaks for NPCs. Add
  people mid-call, hang up, or (GM) end it.
- A Neuroport's Holophone counts as something to call with, when holocalls need an Agent.
- **Night City Messenger integration**: contacts and portraits from its address books and
  directory; its dead zones have no signal; missed calls land in the messenger inbox.
- Token-control buttons and (unassigned) keybindings open the Biomon Link and the dialer.
- **Removed**: the crew status bar and its settings.

## 1.0.3

- **Crew bar for the GM with no crew yet**: when no characters are picked and no player owns a
  character, the GM now sees the crew bar with a note and a **Choose the crew** button (players
  still see nothing). Before, the bar stayed hidden, and so did the button to set it up.
- **Crew bar at the top** now sits just under the combat carousel (or where the carousel would
  be, out of combat), centred over the play area, and moves with it, instead of overlapping it.

## 1.0.2

- **Carousel position**: the carousel now sits at the very top of the play area, centred
  between the scene controls and the sidebar, instead of below whatever else is in the top bar
  (scene tabs, a hub scene's hidden navigation). A new per-user setting puts it just under the
  scene tabs instead.
- **Clock format**: the time of day on the carousel, in the combat tracker and on the
  end-of-combat card follows SmallTime's 12/24-hour setting, the same as Neon Hub's calendar
  ("7:00 PM" or "19:00"). Without SmallTime it's a 12-hour clock, as in Neon Hub.

## 1.0.1

- **Condition Lab**: saving a condition whose modifier isn't a plain number no longer turns it
  into +0. Other modules' CUSTOM changes (Neon At Home's Encumbered and Overloaded MOVE) keep
  their mode, value and priority, and the Lab lists them as they are instead of "NaN".

## 1.0.0

First release: an encounter overhaul for Cyberpunk RED - CORE 0.92 on Foundry v12.

- **Combat carousel**: the Initiative Queue as neon cards across the top of the screen, with
  portraits, Initiative, HP (what players see of NPCs is a setting), Wound States, conditions,
  Death Save markers, the Round, combat time, the time of day and the weather, and GM and
  End Turn controls. The sidebar tracker gets Wound States and the combat clock.
- **Crew status bar**: every player character's HP, armor, LUCK, Humanity, Wound State and
  conditions, with Dying / Unconscious / Flatlined banners; the GM picks the crew.
- **Neon Conditions**: 95 Cyberpunk RED conditions (Wound States, all 22 Critical Injuries,
  combat states, hazards, situational modifiers, pharmaceuticals and street drugs, Night City
  weather, visibility) in CPR's roll keys, so the system's roll code applies them. Critical
  Injuries use CPR's own items. Timed conditions run on world time. Turn automation for Death
  Saves, fire, drowning, radiation, electrocution and reopened injuries (with movement
  tracking). Drugs heal, purge, wear off into Secondary Effect checks and suppress their
  addictions. The Condition Lab edits, adds, imports and exports conditions; the Triggler adds
  them from actor data.
- **Condition Lab & Triggler replacement**: imports CLT's saved map and moves its effects over;
  stands in as `game.clt` while CLT is off.
- **Combat time**: a Round moves world time 3 seconds (setting), so SmallTime, Neon Hub's
  calendars and timed effects follow the fight; a summary card when it ends.
- **Weather**: Neon Hub's calendar weather (or the GM's pick) as conditions on characters
  outdoors, per the Night City Weather rules, adjusted for their gear; scene and region shelter;
  GM cards for timed hazards.
- **Visibility**: Low Light / Darkness / Obscured from scene darkness, light sources (token
  lights, DF Active Lights) and weather, at the character's or their target's spot; Low
  Light/Infrared/UV cybereyes cancel it.
- A public API and hooks for other modules (docs/API.md), and a v12/v13 compatibility layer
  with a CI guard (docs/V13.md).
