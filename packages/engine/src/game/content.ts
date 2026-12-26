/**
 * Starter content: the classes every player begins with and the starting base
 * layout. Each class's behaviour is entirely its program — players are expected
 * to rewrite these. Buildings are built from the same modules as units.
 *
 * Programs are written here as text (the TypeScript subset, see flow/text.ts) and stored
 * as the canonical JSON of the same program, which is what classes, designs and the
 * wire carry. They are event-driven: a unit reacts to orders, sensor reports, visits and
 * the end of its own jobs, and nothing polls (no `Idle` block).
 */

import { printText, parseText } from '../flow/text';
import { serialize } from '../flow/ir';
import { FLOW_HOST } from './actions';

export interface ClassTemplate {
  readonly name: string;
  readonly parts: readonly string[];
  /** Stored program (JSON). Empty for classes without a CPU (they just provide their modules). */
  readonly program: string;
  /** The same program as text, for reading (starter classes only). */
  readonly text?: string;
}

/** Turns program text into the stored form, failing loudly (at start-up) on a mistake in the starter content. */
export function programFromText(name: string, text: string): string {
  const { doc, errors } = parseText(text, FLOW_HOST);
  if (errors.length) {
    throw new Error(`Starter program '${name}': ${errors.map((e) => `${e.message} at ${e.from}`).join('; ')}`);
  }
  return serialize(doc);
}

/** Text of a stored program, normalised through the printer (what the Text view shows). */
export const normalisedText = (name: string, text: string): string => printText(parseText(text, FLOW_HOST).doc, FLOW_HOST);

const template = (name: string, parts: readonly string[], text: string): ClassTemplate => ({
  name,
  parts,
  program: text.trim() ? programFromText(name, text) : '',
  text,
});

// --- Buildings -----------------------------------------------------------------------
//
// Every program here is a few `use(...)` lines: built-in blocks (see flow/blocks.ts) with settings. A block
// is a template that expands into ordinary event blocks, so what it costs is what the expanded program costs.
// Right-click a block in the editor and choose Expand to turn it into plain events you can change.

export const HQ_CLASS: ClassTemplate = template('HQ', [
  'frame.large', 'cpu.fast', 'mem.small', 'sensor.long', 'factory.light', 'factory.medium', 'silo', 'silo',
  'solar.panel', 'solar.panel', 'battery.cell',
], `// Headquarters: produces units and stores harvested resources in its silos.
// Right-clicking with the HQ selected sets the rally point; harvesters that are produced or dock here
// are sent to a random nearby field.
use(RallyPoint);
use(DispatchHarvesters, { fieldsToChooseFrom: 4, minMatter: 10 });
`);

// Specialised unit factories: each factory module builds units of exactly one size tier (micro, light, medium,
// heavy, super-heavy or colossus), so a building needs a module for every size it should build. The HQ has a
// light and a medium module (so it can always make harvesters and Builders), and no heavy ones.
const FACTORY_PROGRAM = `// Produces units and sends each new one to the rally point (right-click with the building selected).
use(RallyPoint);
`;

export const LIGHT_FACTORY_CLASS: ClassTemplate = template('Light Factory', ['frame.small', 'cpu.basic', 'factory.micro', 'factory.light', 'battery.cell'], FACTORY_PROGRAM);

export const VEHICLE_FACTORY_CLASS: ClassTemplate = template('Vehicle Factory', ['frame.medium', 'cpu.basic', 'factory.medium', 'battery.cell'], FACTORY_PROGRAM);

export const HEAVY_FACTORY_CLASS: ClassTemplate = template('Heavy Factory', ['frame.large', 'cpu.basic', 'factory.heavy', 'battery.bank'], FACTORY_PROGRAM);

/** The only building that builds super-heavy and colossus units. */
export const TITAN_WORKS_CLASS: ClassTemplate = template('Titan Works', ['frame.large', 'cpu.basic', 'factory.super', 'factory.colossal', 'battery.bank'], FACTORY_PROGRAM);

export const CHARGING_PAD_CLASS: ClassTemplate = template('Charging Pad', ['frame.small', 'charger.pad', 'battery.cell'], '');

export const SOLAR_CLASS: ClassTemplate = template('Solar Array', ['frame.medium', ...Array<string>(8).fill('solar.panel')], '');

export const WIND_CLASS: ClassTemplate = template('Wind Turbine', ['frame.small', 'wind.turbine', 'wind.turbine'], '');

/** Steady power, but only when built over a steam vent on the map. */
export const STEAM_CLASS: ClassTemplate = template('Steam Plant', ['frame.small', 'steam.turbine'], '');

// Energy storage: a pile of battery banks and a small CPU deciding which way the energy flows. Soak up
// surplus; give it back when generation falls short. Its buttons let the player hold the charge back.
const STORAGE_PROGRAM = `use(StorageController, { interval: 4 });
`;

export const STORAGE_CLASS: ClassTemplate = template('Energy Storage', ['frame.medium', 'cpu.basic', ...Array<string>(8).fill('battery.bank')], STORAGE_PROGRAM);

/** The starting base's store: a quarter of the full Energy Storage. */
export const SMALL_STORAGE_CLASS: ClassTemplate = template('Small Energy Storage', ['frame.small', 'cpu.basic', 'battery.bank', 'battery.bank'], STORAGE_PROGRAM);

export const SILO_CLASS: ClassTemplate = template('Resource Silo', ['frame.medium', 'cpu.basic', 'mem.small', ...Array<string>(6).fill('silo')], `// Resource Silo: send visiting harvesters to a random nearby field.
use(DispatchHarvesters);
`);

export const TOWER_CLASS: ClassTemplate = template('Construction Tower', ['frame.small', 'cpu.basic', 'build.crane', 'repair.beam', 'battery.cell'], `// Construction tower: builds any own site within 4 tiles of its edge, paid from the common pool, so it
// must be linked by the power grid to a silo. With nothing to build it mends the nearest damaged own
// unit or building in reach. While it has nothing to do, it looks again every 10 ticks.
use(MaintainNearby, { interval: 10 });
`);

export const LASER_TURRET_CLASS: ClassTemplate = template('Laser Turret', ['frame.small', 'cpu.basic', 'sensor.long', 'laser.beam', 'battery.bank'], `// Laser turret: shoots the nearest enemy its sensor finds. Each shot costs a lot of energy, so it must be
// linked to a power network (or it runs on its battery bank).
use(EngageEnemies, { watch: [ENEMY], interval: 3, orders: 0, holdFireKey: '' });
`);

export const RADAR_TOWER_CLASS: ClassTemplate = template('Radar Tower', ['frame.small', 'cpu.basic', 'radar.pulse', 'battery.bank'], `// Radar tower: pings the map as soon as its radar has rested, as long as the radar module is switched on
// and the tower holds more than half its energy. 500 energy buys a 20-tile pulse.
use(RadarPing, { energy: 500 });
`);

/** A lamp on a stick: its beam is 4 tiles long for each point of energy it is paid every tick, so it sees far beyond any sensor. */
export const SPOTLIGHT_TOWER_CLASS: ClassTemplate = template('Spotlight Tower', ['frame.small', 'cpu.basic', 'sensor.long', 'light.spot', 'battery.bank'], `// Spotlight tower: a narrow beam lights up whatever it falls on, 20 tiles out at the 5 energy a tick it starts with
// (4 tiles for every point, up to 10; set it with config.lightPower). It follows the nearest enemy its sensor finds and
// otherwise pans left and right across the way out from home (away from your own units and buildings), lighting the
// edge of the fog and turning back rather than shining on your own units. The light costs its power every tick, so link
// it to a power network (or it runs on its battery bank). The slider in the side panel sets the power.
use(Spotlight, { interval: 3, sweep: 6 });
`);

export const PYLON_CLASS: ClassTemplate = template('Power Pylon', ['frame.small', 'antenna.large'], '');

// --- Units ---------------------------------------------------------------------------

/** Orders every moving unit takes, and recharging when low. */
const BASICS = (below: number, voice = 'MARINE') => `use(TakeOrders, { types: [MOVE, STOP, CHARGE], urgent: REPLACE });
use(RechargeWhenLow, { below: ${below} });
use(VoiceCharacter, { speaker: VOICE_${voice} });
use(VoiceLines);`;

/** A program text with its speaker changed (the units' voices: marine, veteran and scout are squad voices, machine and drone the robots'). */
const voiced = (text: string, voice: string): string => text.replace('VOICE_MARINE', `VOICE_${voice}`);

export const HARVESTER_CLASS: ClassTemplate = template('Harvester', ['chassis.light', 'cpu.basic', 'motor.small', 'cargo.bay', 'battery.cell'], `// Harvester: the engine walks, gathers and unloads; the program only decides what comes next.
${BASICS(25)}
use(ReviveFlatUnits);
use(HarvestLoop, { fieldsToChooseFrom: 4, minMatter: 10 });
`);

export const BUILDER_CLASS: ClassTemplate = template('Builder', ['chassis.medium', 'cpu.basic', 'motor.large', 'build.arm', 'cargo.bay', 'battery.cell'], `// Builder: works BUILD orders. Sites linked to a silo by the power grid draw from the common pool;
// remote sites need resources carried to them.
${BASICS(30)}
use(ReviveFlatUnits);
use(BuildJobs, { interval: 20 });
`);

export const REPAIR_CLASS: ClassTemplate = template('Repair Drone', ['chassis.medium', 'cpu.basic', 'motor.small', 'cargo.bay', 'repair.beam', 'battery.cell'], `// Repair drone: mends own units and buildings. Repairs cost energy and matter (more for armour); the
// matter is carried in the cargo bay and fetched from the nearest stocked silo. REPAIR orders are worked
// first; when free it picks the nearest damaged own unit or building itself.
${BASICS(25, 'SCOUT')}
use(ReviveFlatUnits);
use(RepairJobs, { interval: 20 });
`);

export const FIGHTER_PROGRAM_TEXT = `// Follows MOVE / ATTACK / STOP / CHARGE orders. Its sensor sweeps every 5 ticks and it shoots the nearest
// enemy in range without chasing it. ATTACK without a target (the Attack button on open ground) is an
// attack-move. The "Hold fire" button toggles shooting at things that wander into range.
${BASICS(25)}
use(ReviveFlatUnits);
use(EngageEnemies, { watch: [ENEMY], interval: 5, holdFireKey: 'F' });
`;

/** Ammunition for weapons that use matter (cannon, missiles): fetch a full cargo bay from a stocked silo when low. */
const resupply = (below: number) => `use(Resupply, { below: ${below} });
`;

/** The fighter program in stored form (also run by the bots). */
export const FIGHTER_PROGRAM = programFromText('Fighter', FIGHTER_PROGRAM_TEXT);

export const SCOUT_CLASS: ClassTemplate = template('Scout', ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'], voiced(FIGHTER_PROGRAM_TEXT, 'SCOUT'));

export const HAWK_CLASS: ClassTemplate = template('Hawk', ['chassis.light', 'cpu.basic', 'rotor', 'sensor.short', 'gun.light'], voiced(FIGHTER_PROGRAM_TEXT, 'DRONE'));

/** One unit for each weapon, so every weapon gets played: cannon, laser, tesla coil and missiles (the gun is the Scout and Hawk). */
export const TANK_CLASS: ClassTemplate = template('Tank', ['chassis.medium', 'cpu.basic', 'motor.large', 'sensor.short', 'gun.cannon', 'cargo.bay', 'battery.cell'], voiced(FIGHTER_PROGRAM_TEXT, 'VETERAN') + resupply(6));

/** The Flamer holds its fire while one of its own stands within 3 tiles of the target, since the flames burn everyone. */
const FLAMER_PROGRAM_TEXT = `// Flamer: follows MOVE / ATTACK / STOP / CHARGE orders and burns the nearest enemy its sensor finds. Fire burns
// friend and foe alike, so it will not open fire while another of its own stands within 3 tiles of the target.
// The fuel tank makes it fragile, and when it dies it throws fire all round: keep it away from your own army.
${BASICS(25)}
use(ReviveFlatUnits);
use(EngageEnemies, { watch: [ENEMY], interval: 5, holdFireKey: 'F', spareAllies: 3 });
` + resupply(6);

/** The flamethrower unit: expensive and slow, lobs burning fuel at close range. Its fire burns friend and foe, and it goes up in a ring of fire when destroyed, so a tight group can set itself off. */
export const FLAMER_CLASS: ClassTemplate = template('Flamer', ['chassis.medium', 'cpu.basic', 'motor.large', 'sensor.short', 'flame.projector', 'cargo.bay', 'battery.cell'], voiced(FLAMER_PROGRAM_TEXT, 'VETERAN'));

export const LANCER_CLASS: ClassTemplate = template('Lancer', ['chassis.medium', 'cpu.basic', 'motor.small', 'sensor.short', 'laser.beam', 'battery.cell', 'battery.cell'], FIGHTER_PROGRAM_TEXT);

export const STORMER_CLASS: ClassTemplate = template('Stormer', ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'tesla.coil'], voiced(FIGHTER_PROGRAM_TEXT, 'SCOUT'));

export const ROCKET_CLASS: ClassTemplate = template('Rocket Truck', ['chassis.medium', 'cpu.basic', 'motor.small', 'sensor.long', 'missile.medium', 'cargo.bay', 'cargo.bay'], voiced(FIGHTER_PROGRAM_TEXT, 'VETERAN') + resupply(12));

/** Long-range artillery on a double-length chassis: it out-ranges every sensor, so it fires at what allies or radar show it. */
export const ARTILLERY_CLASS: ClassTemplate = template('Rocket Artillery', ['chassis.long.medium', 'cpu.basic', 'motor.large', 'sensor.long', 'missile.huge', 'cargo.bay', 'cargo.bay', 'cargo.bay', 'battery.cell', 'battery.cell'], voiced(FIGHTER_PROGRAM_TEXT, 'VETERAN') + resupply(60));

/**
 * Lobbed artillery: shells arc over rock and shields to a spot up to 32 (mortar) or 60 (howitzer) tiles away, but only at a target the
 * side can see right now or a radar just showed. Give it an Attack order on something a scout, a tower or a radar shows you; its own
 * sensor only finds what comes close.
 */
export const MORTAR_CLASS: ClassTemplate = template('Mortar Truck', ['chassis.medium', 'cpu.basic', 'motor.small', 'sensor.short', 'mortar.lob', 'cargo.bay', 'battery.cell'], voiced(FIGHTER_PROGRAM_TEXT, 'VETERAN') + resupply(8));

/** The longest reach in the game: a super-heavy gun carriage that needs a spotter or radar and a Titan Works. */
export const HOWITZER_CLASS: ClassTemplate = template('Howitzer', ['chassis.superheavy', 'cpu.basic', 'motor.huge', 'sensor.long', 'howitzer.lob', 'armor.heavy', 'cargo.hold', 'battery.large', 'battery.large'], voiced(FIGHTER_PROGRAM_TEXT, 'VETERAN') + resupply(30));

/** A mortar on a post, fed from silos beside it. It obeys Attack orders, since its reach is far beyond its own sensor. */
export const MORTAR_TOWER_CLASS: ClassTemplate = template('Mortar Tower', ['frame.medium', 'cpu.basic', 'sensor.long', 'mortar.lob', 'silo', 'battery.bank'], `// Mortar tower: lobs shells over rock and shields at whatever your side can see, up to 32 tiles away. Give it an
// Attack order on a target a scout, tower or radar shows you; on its own it only shoots what its sensor finds.
// Each shot needs 4 matter from its silo and 40 energy, so link it to a power network and stock the silo.
use(EngageEnemies, { watch: [ENEMY], interval: 5, holdFireKey: 'F' });
`);

/** Anti-missile cover: the fighter program, but its sensor watches for incoming missiles and it fires at nothing else. */
const FLAK_PROGRAM_TEXT = `// Flak: shoots incoming missiles and enemy aircraft (its burst is harmless to ground units and buildings). Follows MOVE / ATTACK / STOP / CHARGE orders.
${BASICS(25)}
use(ReviveFlatUnits);
use(EngageEnemies, { watch: [AIR], interval: 2, holdFireKey: 'F' });
`;

export const FLAK_CLASS: ClassTemplate = template('Flak Truck', ['chassis.medium', 'cpu.basic', 'motor.small', 'sensor.short', 'flak.cannon', 'battery.cell'], FLAK_PROGRAM_TEXT);

/** Screens itself: when hit, throws smoke towards whoever hurt it (one volley every 30 s). */
export const SMOKE_CLASS: ClassTemplate = template('Smoke Screen', ['chassis.medium', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light', 'smoke.launcher', 'battery.cell'], voiced(FIGHTER_PROGRAM_TEXT, 'SCOUT') + `// When hit it throws smoke towards whoever hurt it, blinding their sensors for 15 seconds.
use(SmokeScreen, { minAmount: 5 });
`);

/** An escort: its point defence shoots down missiles and shells aimed at it and its neighbours; the light gun deals with the rest. */
export const GUARDIAN_CLASS: ClassTemplate = template('Guardian', ['chassis.medium', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light', 'defence.point', 'battery.cell'], FIGHTER_PROGRAM_TEXT);

/** Disables a module of whatever it hits for 6 seconds (aim it with config.aim): expensive, so it carries a lot of battery. */
export const DISRUPTOR_CLASS: ClassTemplate = template('Disruptor', ['chassis.medium', 'cpu.basic', 'motor.small', 'sensor.short', 'ion.gun', 'battery.cell', 'battery.cell'], `// Disruptor: holds down one module of the nearest enemy (a random one; use config.aim(M_WEAPON) to choose) for 6 seconds.
// 350 energy a shot, so it empties its batteries in a few shots: pair it with a charging pad.
${BASICS(25, 'SCOUT')}
use(ReviveFlatUnits);
use(EngageEnemies, { watch: [ENEMY], interval: 5, holdFireKey: 'F' });
`);

/** Heavy railgun tank: it must stand still to charge, so it wants an escort. */
export const LONGBOW_CLASS: ClassTemplate = template('Longbow', ['chassis.heavy', 'cpu.basic', 'motor.large', 'sensor.long', 'rail.gun', 'battery.large', 'battery.large'], voiced(FIGHTER_PROGRAM_TEXT, 'VETERAN') + `// It stops to charge its railgun (5 seconds, in plain sight) and fires a line through up to four enemies.
`);

/**
 * A drone design (the drone airframe, no CPU, no sensor, no program): a carrier's bay builds, launches and recalls it, and it swarms the target the
 * carrier locked. Two battery cells give about a full sortie (DRONE_SORTIE_TICKS) of rotor use. Not a starter class: see DRONE_PRESETS.
 */
export const WASP_CLASS: ClassTemplate = template('Wasp', ['chassis.drone', 'rotor', 'gun.light', 'battery.cell', 'battery.cell'], '');

/** Preset drone designs every player gets (hidden from build menus; offered to bays). */
export const DRONE_PRESETS: readonly ClassTemplate[] = [WASP_CLASS];

/** A heavy carrier: its bay builds drones from the cargo it hauls, launches them at enemies and calls them home. */
export const HIVE_CLASS: ClassTemplate = template('Hive', ['chassis.heavy', 'cpu.basic', 'motor.large', 'sensor.long', 'hangar.bay', 'cargo.hold', 'battery.large'], `// Hive: a drone carrier. Its bay builds Wasps from the matter in its cargo hold and the energy in its batteries,
// launches them when its sensor finds an enemy, and calls them home when the enemy has gone.
${BASICS(25, 'MACHINE')}
use(ReviveFlatUnits);
use(DroneBay, { class: 'Wasp', interval: 5 });
` + resupply(80));

export const FLAK_TURRET_CLASS: ClassTemplate = template('Flak Turret', ['frame.small', 'cpu.basic', 'sensor.short', 'flak.cannon', 'battery.bank'], `// Flak turret: bursts any incoming enemy missile or aircraft its sensor finds. Each shot costs a little energy,
// so link it to a power network (or it runs on its battery bank).
use(EngageEnemies, { watch: [AIR], interval: 2, orders: 0, holdFireKey: '' });
`);

/** The counter to missiles and shells: an arc of energy that swings to face the nearest incoming fire. It costs power every tick, so it wants a grid. */
/** Close-in cover against missiles and shells: no program, the modules shoot by themselves. Link it to a grid or let its bank run down. */
export const POINT_DEFENCE_TOWER_CLASS: ClassTemplate = template('Point Defence Tower', ['frame.small', 'defence.point', 'defence.point', 'battery.bank'], '');

/** A railgun on a post: very long reach and a charge everyone can see. It stands still, so only damage or a stun spoils its aim. */
export const RAIL_TOWER_CLASS: ClassTemplate = template('Rail Tower', ['frame.small', 'cpu.basic', 'sensor.long', 'rail.gun', 'battery.bank', 'battery.bank'], `// Rail tower: when its sensor finds an enemy it charges for 5 seconds (in plain sight), then fires a piercing line
// along it. A charge spoils if the tower takes a beating, is stunned, or loses its target. Each shot costs 400
// energy, taken when the charge starts, so link it to a power network (or it runs on its battery banks).
use(EngageEnemies, { watch: [ENEMY], interval: 5, orders: 0, holdFireKey: '' });
`);

/** Switches off a module of whatever comes near: expensive, so it wants a grid. */
export const ION_TOWER_CLASS: ClassTemplate = template('Ion Tower', ['frame.small', 'cpu.basic', 'sensor.long', 'ion.gun', 'battery.bank', 'battery.bank'], `// Ion tower: holds one module of the nearest enemy its sensor finds down for 6 seconds (a random one; use
// config.aim(M_WEAPON) to choose). 350 energy a shot, so link it to a power network.
use(EngageEnemies, { watch: [ENEMY], interval: 5, orders: 0, holdFireKey: '' });
`);

/** A smoke screen for a base: when something hurts it, it hides itself from whoever did it. */
export const SMOKE_TOWER_CLASS: ClassTemplate = template('Smoke Tower', ['frame.small', 'cpu.basic', 'sensor.long', 'smoke.launcher', 'battery.bank'], `// Smoke tower: when it is hit it throws a volley of smoke towards whoever hurt it (or the nearest enemy its
// sensor finds), hiding the area from their sensors for 15 seconds. It rests 30 seconds between volleys.
use(SmokeScreen, { minAmount: 5 });
`);

export const SHIELD_TOWER_CLASS: ClassTemplate = template('Shield Tower', ['frame.small', 'cpu.basic', 'sensor.long', 'shield.emitter', 'battery.bank', 'battery.bank'], `// Shield tower: points its energy shield at the nearest incoming shell or missile, else at the nearest enemy
// its sensor finds. The shield costs power every tick, so link it to a power network (or it runs on its battery banks).
use(ShieldGuard, { interval: 3 });
`);

/** A full shield circle over a whole base, raised only while enemies are about: it is very hungry for power. */
export const DOME_CLASS: ClassTemplate = template('Dome Projector', ['frame.large', 'cpu.basic', 'shield.dome', 'sensor.long', 'antenna.large', 'battery.bank', 'battery.bank', 'battery.bank', 'battery.bank'], `// Dome projector: raises a shield all round, 12 tiles out, while its sensor finds an enemy (or a shell is coming
// in), and drops it 5 seconds after the last sighting. Up, it costs 60 energy a tick: give it a big power network.
use(RaiseShield, { interval: 2, hold: 50 });
`);

/** An escort that carries a shield with it: it has no weapon, so it goes where it is told and soaks up fire for the units beside it. */
export const AEGIS_CLASS: ClassTemplate = template('Aegis', ['chassis.medium', 'cpu.basic', 'motor.large', 'sensor.short', 'shield.emitter', 'battery.cell', 'battery.cell'], `// Aegis: an escort with an energy shield. ShieldGuard points the shield at the nearest incoming shell or missile,
// else the nearest enemy; write your own handler with config.shieldAngle(degrees), shieldArc and shieldRange to do it differently.
// The shield drains the battery every tick, so it recharges when low like any other unit.
${BASICS(30)}
use(ReviveFlatUnits);
use(ShieldGuard, { interval: 3 });
`);

/** Fast light units: a turbo motor makes a light chassis more than twice as quick as a small one. */
export const DART_CLASS: ClassTemplate = template('Dart', ['chassis.light', 'cpu.basic', 'motor.turbo', 'sensor.short', 'gun.light'], FIGHTER_PROGRAM_TEXT);

export const PATHFINDER_CLASS: ClassTemplate = template('Pathfinder', ['chassis.light', 'cpu.basic', 'motor.turbo', 'sensor.long'], `// Pathfinder: a fast scout with no weapon. It goes where it is told; its long sensor shows the map as it passes.
${BASICS(25)}
`);

// --- Size tiers and legs ---------------------------------------------------------------
// Micro units are cheap and quick; legs climb onto rock (light legs the rim of an outcrop, heavy legs two levels
// in, colossus legs over anything, cliffs included); super-heavy and colossus hulls need a Titan Works and a
// corridor three tiles wide unless they walk over the rock.

/** A tiny, very fast spotter: a micro chassis has room for a CPU and two modules. */
export const MITE_CLASS: ClassTemplate = template('Mite', ['chassis.micro', 'cpu.basic', 'motor.turbo', 'sensor.short'], `// Mite: a cheap, very fast spotter with a short sensor and no weapon. It goes where it is told.
${BASICS(25)}
`);

/** A scout on light legs: it can step onto the rim of rock outcrops and shoot from there. */
export const STRIDER_CLASS: ClassTemplate = template('Strider', ['chassis.light', 'cpu.basic', 'legs.light', 'sensor.short', 'gun.light'], FIGHTER_PROGRAM_TEXT);

/** A cannon walker on heavy legs: climbs two levels into rock, so it takes short cuts over low outcrops. */
export const WALKER_CLASS: ClassTemplate = template('Walker', ['chassis.medium', 'cpu.basic', 'legs.heavy', 'sensor.short', 'gun.cannon', 'cargo.bay'], FIGHTER_PROGRAM_TEXT + resupply(6));

/** A super-heavy siege tank: slow, armoured, out-ranges turrets; needs wide roads and a Titan Works. */
export const JUGGERNAUT_CLASS: ClassTemplate = template('Juggernaut', [
  'chassis.superheavy', 'cpu.basic', 'motor.huge', 'sensor.long', 'cannon.siege', 'armor.heavy', 'armor.heavy', 'cargo.hold', 'battery.large',
], FIGHTER_PROGRAM_TEXT + resupply(16));

/** The colossus: a walking fortress with a rotary gun that shreds crowds; it strides over any rock, slowly. */
export const COLOSSUS_CLASS: ClassTemplate = template('Colossus', [
  'chassis.colossus', 'cpu.fast', 'legs.colossus', 'sensor.long', 'gun.rotary', 'armor.heavy', 'armor.heavy', 'battery.large', 'battery.large',
], FIGHTER_PROGRAM_TEXT);

// --- Liquids: hover and amphibious drives ---------------------------------------------------------
// Ground units wade shallow water slowly; an amphibious drive wades deep water too, and a hover skirt skims over water
// at full speed and can cross lava (which scorches it). Nothing but a flier crosses a void.

/** A fighter that steps off lava when it stops on it. */
const SKIMMER_PROGRAM_TEXT = FIGHTER_PROGRAM_TEXT + `use(LeaveLava, { interval: 10 });
`;
export const SKIMMER_PROGRAM = programFromText('Skimmer', SKIMMER_PROGRAM_TEXT);

/** A light hover scout with a gun: quick over water, and the only ground unit that crosses lava. */
export const SKIMMER_CLASS: ClassTemplate = template('Skimmer', ['chassis.light', 'cpu.basic', 'motor.hover', 'sensor.short', 'gun.light'], SKIMMER_PROGRAM_TEXT);

/** A cannon carrier on an amphibious drive: wades through deep water (at 45% speed) to reach what wheels cannot. */
export const AMPHIBIAN_CLASS: ClassTemplate = template('Amphibian', ['chassis.medium', 'cpu.basic', 'motor.amphibious', 'sensor.short', 'gun.cannon', 'cargo.bay', 'battery.cell'], FIGHTER_PROGRAM_TEXT + resupply(6));

/** A harvester that wades deep water, for fields across a lake or river. */
export const WADER_CLASS: ClassTemplate = template('Wader', ['chassis.light', 'cpu.basic', 'motor.amphibious', 'cargo.bay', 'battery.cell'], HARVESTER_CLASS.text!);

/** Starting points for a new class in the editor: a short name, what it is for, and its program text (all built-in blocks). */
export const CLASS_TEMPLATES: readonly { readonly name: string; readonly about: string; readonly text: string }[] = [
  { name: 'Blank', about: 'No behaviour at all.', text: '' },
  { name: 'Worker', about: 'Harvests matter and brings it home.', text: HARVESTER_CLASS.text! },
  { name: 'Builder', about: 'Builds sites and fetches matter for remote ones.', text: BUILDER_CLASS.text! },
  { name: 'Medic', about: 'Repairs damaged units and buildings.', text: REPAIR_CLASS.text! },
  { name: 'Fighter', about: 'Obeys orders and shoots enemies in range, with a Hold fire button.', text: FIGHTER_PROGRAM_TEXT },
  { name: 'Turret', about: 'A building that shoots whatever its sensor finds.', text: LASER_TURRET_CLASS.text! },
  { name: 'Storage', about: 'Energy storage with Hold charge and Automatic buttons.', text: STORAGE_CLASS.text! },
  { name: 'Factory', about: 'A unit factory that sends new units to a rally point.', text: LIGHT_FACTORY_CLASS.text! },
];

export const STARTER_CLASSES: readonly ClassTemplate[] = [
  HQ_CLASS,
  LIGHT_FACTORY_CLASS,
  VEHICLE_FACTORY_CLASS,
  HEAVY_FACTORY_CLASS,
  TITAN_WORKS_CLASS,
  CHARGING_PAD_CLASS,
  SOLAR_CLASS,
  WIND_CLASS,
  STEAM_CLASS,
  SMALL_STORAGE_CLASS,
  STORAGE_CLASS,
  PYLON_CLASS,
  SILO_CLASS,
  TOWER_CLASS,
  LASER_TURRET_CLASS,
  RADAR_TOWER_CLASS,
  SPOTLIGHT_TOWER_CLASS,
  HARVESTER_CLASS,
  BUILDER_CLASS,
  REPAIR_CLASS,
  SCOUT_CLASS,
  HAWK_CLASS,
  TANK_CLASS,
  FLAMER_CLASS,
  LANCER_CLASS,
  STORMER_CLASS,
  ROCKET_CLASS,
  ARTILLERY_CLASS,
  MORTAR_CLASS,
  HOWITZER_CLASS,
  MORTAR_TOWER_CLASS,
  DART_CLASS,
  PATHFINDER_CLASS,
  FLAK_CLASS,
  FLAK_TURRET_CLASS,
  SMOKE_CLASS,
  GUARDIAN_CLASS,
  DISRUPTOR_CLASS,
  LONGBOW_CLASS,
  HIVE_CLASS,
  POINT_DEFENCE_TOWER_CLASS,
  RAIL_TOWER_CLASS,
  ION_TOWER_CLASS,
  SMOKE_TOWER_CLASS,
  SHIELD_TOWER_CLASS,
  AEGIS_CLASS,
  MITE_CLASS,
  STRIDER_CLASS,
  WALKER_CLASS,
  JUGGERNAUT_CLASS,
  COLOSSUS_CLASS,
  SKIMMER_CLASS,
  AMPHIBIAN_CLASS,
  WADER_CLASS,
  DOME_CLASS,
];

/** Program shown in the editor for a freshly defined class (as stored text). */
export const NEW_CLASS_TEXT = `// A new class. A program is a few built-in blocks plus small reactions to events. The engine does the
// long work (walking, gathering, ...). This one obeys MOVE, STOP and CHARGE orders and recharges when low;
// right-click a block and choose Expand to see (and change) the events it is made of.
${BASICS(25)}
`;
export const NEW_CLASS_PROGRAM = programFromText('New class', NEW_CLASS_TEXT);

export const NEUTRAL_CLASS: ClassTemplate = template('Wanderer', ['chassis.light', 'cpu.basic', 'motor.small', 'solar.panel', 'solar.panel'],`// Wanders: every 10 ticks, if it is standing still, it picks a random spot nearby.
// Its solar panels are weak, so when the battery drops below a quarter it stops and sits
// still until the panels have filled it again (above 95%), however long that takes.
let resting = 0;
on(Every, { ticks: 10 }, () => {
  if (energy() * 100 < energyMax() * 25) {
    resting = 1;
  }
  if (energy() * 100 > energyMax() * 95) {
    resting = 0;
  }
  if (resting === 0 && moving() === 0) {
    move(rand(9) - 4, rand(9) - 4);
  }
});
`);

// --- Starting base (for the top-left corner; the server mirrors it for other corners) ----

export interface LayoutEntry {
  readonly cls: ClassTemplate;
  /** Top-left tile. */
  readonly x: number;
  readonly y: number;
  /** Starting charge as a fraction of capacity. */
  readonly energy?: number;
}

export const BASE_LAYOUT: readonly LayoutEntry[] = [
  { cls: HQ_CLASS, x: 6, y: 6 },
  { cls: CHARGING_PAD_CLASS, x: 9, y: 8 },
  { cls: SOLAR_CLASS, x: 6, y: 10 },
  { cls: WIND_CLASS, x: 4, y: 6 },
  { cls: SMALL_STORAGE_CLASS, x: 3, y: 8, energy: 0.5 },
  { cls: PYLON_CLASS, x: 12, y: 12 },
  { cls: CHARGING_PAD_CLASS, x: 17, y: 17 },
];

/** Starting units: class, tile, count (placed in a row). */
export const BASE_UNITS: readonly { cls: ClassTemplate; x: number; y: number; count: number }[] = [
  { cls: HARVESTER_CLASS, x: 11, y: 7, count: 2 },
  { cls: SCOUT_CLASS, x: 11, y: 10, count: 2 },
  { cls: BUILDER_CLASS, x: 14, y: 8, count: 1 },
];

/** Centre of the resource field near the top-left base. */
export const BASE_FIELD = { x: 15, y: 13 } as const;
