import { defendedCaptureRate } from "../game/capture";
import { formats } from "../game/experiments";
import { escortRadius, formationBonus, joinRadius } from "../game/fleet";
import { unitDiscount } from "../game/isles";
import { supportRadius } from "../game/logistics";
import {
  buoyFixRadius,
  buoyRadius,
  buoySignalRadius,
  droneCost,
} from "../game/ornithopter";
import { droneSpec, surfaceUnits } from "../game/unit-spec";

type Chapter = { title: string; entries: [string, string][] };

export const glossary: Chapter[] = [
  {
    title: "First turns & victory",
    entries: [
      [
        "Opening orders",
        "Send a destroyer to a nearby neutral star and scout the next one with a fighter. Select the port itself to route the ship to its coast. Leave a second unit close enough to protect the route home.",
      ],
      [
        "Simultaneous turns",
        "Both plans play out together over ten seconds of game time. Routes carry over. Before giving a new order, check where each unit ended up and whether the contact you saw is still visible.",
      ],
      [
        "Victory points (VP)",
        "Reach 100 VP or hold the enemy capital continuously for three turns. Both sides winning together is a draw. With three supplied stars against two, you gain three more points than your opponent each turn in Domination.",
      ],
      [formats.domination.title, formats.domination.rule],
    ],
  },
  {
    title: "Ships & ground units",
    entries: [
      [
        "Destroyer",
        "Send it in first to capture a port, then leave it near the coast to protect arriving ships. An adjacent destroyer spots a submarine at any depth across open water and hits deep subs for half damage.",
      ],
      [
        "Cruiser",
        "Keep a scout ahead of it. A cruiser can strike a visible contact across open water, but cannot claim the port it clears. Bring a destroyer or mobile AA to finish the job.",
      ],
      [
        "Submarine",
        "Use deep water to approach a trade route. While submerged it can attack only other submarines. In shallow water it cannot dive and counts as a surface target when spotted.",
      ],
      [
        "Carrier",
        "A newly built carrier starts with two multirole fighters. Keep aircraft ready for a strike or reserve them for defense. Move escorts with the carrier so the air wing still has a base to come home to.",
      ],
      [
        "Mobile AA",
        `Mobile AA fires lasers at aircraft and incoming missiles (blocked by mountains). Each battery gets ${surfaceUnits.armor.sam!.shots} shots per turn, shared across targets. Misses cost a shot. Overlapping batteries can try again if a missile gets through. Hit chances are ${surfaceUnits.armor.sam!.hitPercent.missile}% against missiles, ${surfaceUnits.armor.sam!.hitPercent.multirole}% against fighters, ${surfaceUnits.armor.sam!.hitPercent.interceptor}% against interceptors, ${surfaceUnits.armor.sam!.hitPercent.bomber}% against stealth bombers and ${surfaceUnits.armor.sam!.hitPercent.drone}% against drones and AWACS. Pulse EMP and jamming halve these odds. Mobile AA alone provides Air denial rather than aircraft Air superiority. They protect a ${surfaceUnits.armor.sam!.stationary}-hex radius when stationary, ${surfaceUnits.armor.sam!.moving} while moving and none at sea. Choose a destination across water to embark automatically. A mobile AA unit must finish landing to contribute to capture. Peaks block movement and the slope between neighboring hex centers cannot exceed 20 degrees.`,
      ],
      [
        "Frigate",
        "Use its speed to reach a neutral port early. It can capture and provide air cover, but a damaged frigate loses capture strength. Reinforce it before a contested landing.",
      ],
      [
        "Supply ship",
        `Use it as a mobile supply hub. Ships in formation or within ${supportRadius} hexes recover 5 HP even while moving, firing or blockading. Idle ships recover 20 HP total, or more at a better port. Idle aircraft aboard a supported carrier repair 40 HP instead of 20. A supply relay does not generate extra trade income.`,
      ],
      [
        "Landing ship",
        `Keep it within ${supportRadius} hexes of the crossing. A mobile AA unit pays one move per supported water hex instead of two. The mobile AA unit takes the port after landing.`,
      ],
      [
        "Battleship",
        "Requires a Shipyard. Its railgun affects a line and the area around impact. A forward scout helps you see when several enemy ships are clustered together.",
      ],
    ],
  },
  {
    title: "Aircraft & reconnaissance",
    entries: [
      [
        "Multirole fighter",
        "Scout up to 14 hexes from base, intercept aircraft or launch a missile strike against a surface target. Sending every fighter out to scout leaves fewer ready to defend home.",
      ],
      [
        "Interceptor",
        "Assign it to air defense or escort a strike. It fights other aircraft. Use a multirole fighter for a ship target.",
      ],
      [
        "Stealth bomber",
        "Requires a level 4 port with Airfield works. It flies long-range bombing missions from a city airfield. Plan around the return trip to that base.",
      ],
      [
        "AWACS",
        "This high-altitude radar plane sees 13 hexes right over mountains and ridges, spotting ships, incoming strikes and stealth bombers that ship radar cannot see behind high ground. Each patrol order can shift it up to 14 hexes from its position while keeping it within 28 of home.",
      ],
      [
        "ASW drone",
        `Carried by destroyers (1), cruisers (2–4 with experience) and level 2+ port runways (${droneSpec.portSlots} slots, ${droneCost} credits each). Flies low over the waves (mountains block its sight), moves ${droneSpec.moves} hexes per order within ${droneSpec.limit} of home, sees ${droneSpec.sight} hexes, spots submarines across open water, drops sonobuoys and fires torpedoes at ships and submarines up to ${droneSpec.range} hexes (${droneSpec.weapons.submarine} damage; surface targets apply fleet torpedo cover). It can cross land to drop a torpedo into clear water and hovers at the drop point. Starts with ${droneSpec.hp} HP and repairs on deck when idle. Hostile aircraft cover deals ${droneSpec.defense.airDamage} HP and unjammed enemy warships within 2 hexes deal ${droneSpec.defense.shipDamage} HP per half-second.`,
      ],
      [
        "Sonobuoy",
        `Deployed by an ASW drone for three turns. Pinpoints ships and submarines across open water within ${buoyFixRadius} hexes (never through an island), hears passive contacts within ${buoyRadius}, loud submarines within 6 and active sonar within ${buoySignalRadius} (halved across low islets, blocked by mountain islands).`,
      ],
      [
        "Rebase",
        "Moving an aircraft to another eligible base takes one turn. Rebase before a front moves out of reach and check the receiving base for an open slot.",
      ],
      [
        "Ridges",
        "Mountains block surface vision, ship surface and air-search radar, Mobile AA lasers and low-hover ASW drones, and reduce cruiser and city missile range by 40%. High-altitude AWACS and aircraft see over ridges, while sonar fixes and passive sonar require open water with no intervening island.",
      ],
    ],
  },
  {
    title: "Fleet bonuses & sensors",
    entries: [
      [
        "Escort cover",
        `Destroyers, frigates and carriers protect friendly surface units within ${escortRadius} hexes. Each protection percentage applies to the chance left after the previous one. Two 50% blocks give 75% combined, before bonuses.`,
      ],
      [
        "Carrier formation",
        `Join a carrier within ${joinRadius} hexes. Stay within ${escortRadius} to keep the linked formation bonus of +${formationBonus.block} points to missile and torpedo block and +${formationBonus.aa} anti-air (AA). The block cap rises from 85% to ${formationBonus.cap}%.`,
      ],
      [
        "Boost defense",
        `A destroyer, frigate or carrier with radar on can add 20 block points and 5 AA for one turn. The formation block cap rises to ${formationBonus.boostedCap}%. Overlapping boosts do not stack. The next boost is available three turns after activation.`,
      ],
      [
        "Crew experience (XP)",
        "Crews rank up at 40, 100 and 200 XP. Ranking up adds one extra move, at most, and cruisers gain two extra hexes of range at 100 XP.",
      ],
      [
        "Quiet (EMCON)",
        "Emission control limits ship vision to three hexes and disables active surface radar, air-search radar, active sonar and defense boost. Moving (+1) and firing (+3) still temporarily raise your contact signature. Leaving quiet mode restores radar. Newly activated sensors lock for one turn.",
      ],
      [
        "Echoes & last sightings",
        "An echo marks an approximate location. A last sighting records an earlier position. Neither guarantees that the unit is still there. Scout again for a current target.",
      ],
    ],
  },
  {
    title: "Capture, trade & blockades",
    entries: [
      [
        "Capture strength",
        "A healthy rookie mobile AA contributes 125 strength, a destroyer 100 and a frigate 75. Each rank adds 10% to base strength. Multiply by remaining health fraction. A half-health rookie destroyer contributes 50.",
      ],
      [
        "Defended ports",
        `A friendly surface ship or landed Mobile AA on or adjacent to your port slows incoming capture to ${defendedCaptureRate * 100}% speed. Your capture units also subtract their strength. A tie stalls the attack. If you have the advantage, you clear enemy progress at full speed. Neutral ports and the Crown use their usual rules.`,
      ],
      [
        "Combined capture",
        "The strongest unit counts in full, then the next units contribute 60%, 35%, 20% and 10% each thereafter. Subtract the opposing force. A fresh mobile AA unit and destroyer give 185 together, enough to take an uncontested neutral port with 150 resistance in one full turn.",
      ],
      [
        "Isolation",
        "An enemy port starts at 300 resistance plus up to 200 for walls. Repair damaged walls under Buildings → Defense for 1 credit per 5 HP, up to 25 HP per order. Repairs take one turn and pause while cut off or contested. After two full turns of isolation it stops scoring, its base falls to 200 and production halves. After three the base falls to 100 and production stops. After five the port is abandoned. Reopen the route to start recovering.",
      ],
      [
        "Trade lanes",
        "A ship spends 0.8 moves per ocean hex and 1.5 in coastal shallows. On a connected, open friendly route those costs fall to 0.6 and 1. Check alternate routes before assuming a port has been cut off.",
      ],
      [
        "Blockade",
        "Independent frigates raid their own hex and destroyers cover radius 1 while emitting. A submarine can cover radius 1 covertly or radius 3 publicly. Port sonar detects subs within radius 1 at level 2+, 2 with a shipyard or 4 with an observation tower. The largest radius applies. An opposing surface ship can contest the area. Destroyers and submarines can see a blockading submarine within two hexes.",
      ],
      [
        "Reserves & depots",
        "In standard play, when the last connection breaks, a port normally stays supplied for one turn. A local depot stretches that to three turns. A depot at the home end adds another turn. An unsupplied star stops scoring.",
      ],
    ],
  },
  {
    title: "Port upgrades & production",
    entries: [
      [
        "Unit discounts",
        `Level 3 reduces new unit prices by ${unitDiscount(3)}%. Level 4 reduces them by ${unitDiscount(4)}% and saves a turn on naval construction. Existing jobs keep their original quotes.`,
      ],
      [
        "Shipyard",
        "Saves one turn on naval construction, stacking with level 4 down to a minimum of one turn. From level 3, new ships start with 40 XP.",
      ],
      [
        "Airfield works",
        "Provides 5/6/8 combat slots at levels 2/3/4, cuts aircraft prices by a third before the port discount, halves aircraft build time and improves idle repair.",
      ],
      [
        "Market & factory",
        "A market rewards open trade connections. A factory adds two credits to base income per turn in Domination. Check how many trade partners the port can keep connected before choosing.",
      ],
      [
        "Tower",
        "A city sees three hexes plus its level. A tower adds four more. A level 2 port with a tower sees nine hexes before terrain limits.",
      ],
      [
        "Rush",
        "The price is the original cost multiplied by the fraction of work left, rounded up, with a five-credit minimum. A half-finished 24-credit job costs 12 to rush.",
      ],
    ],
  },
];

export function glossaryText() {
  return glossary
    .map(({ title, entries }) =>
      [
        `## ${title}`,
        ...entries.map(([name, body]) => `${name} — ${body}`),
      ].join("\n\n"),
    )
    .join("\n\n");
}
