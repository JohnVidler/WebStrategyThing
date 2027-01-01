# Unit size tiers

_Moved from `PLAN.md` on 2027-01-01._

## Unit size tiers (done 2026-10-24)

Tier is `size` 0 Micro, 1 Light, 2 Medium, 3 Heavy, 4 Super-heavy, 5 Colossus. `PartDef.radius` sets drawn size, separation and reach. Terrain has a height map (`Terrain.heights`: 0 open, 1..9 rock; some outcrops are cliffs starting at `CLIFF_HEIGHT` 3); the wire form is one digit per cell. `Mobility { climb, clearance }`: legs climb 1 (light), 2 (heavy) or any (colossus, slowly: `CLIMB_SPEED_PERMILLE`); super-heavy and colossus need a 3-wide corridor, and a unit that starts in a tight spot may squeeze out but never enter one. Program queries `size()`, `unitSize(h)`, `climb()`, `heightAt(x, y)`.

**Typed factory modules**: one factory module per tier (`factory.micro` ... `.colossal`); a building builds a unit only with a module of exactly that tier; `factory.basic` is an alias of the light module for old saves. Starters: HQ light + medium, Light Factory micro + light, Vehicle Factory medium, Heavy Factory heavy, Titan Works super + colossal. The production queue is replicated (8-slot grid, `dequeue` refunds). Open ideas: one production line per module of a tier, tier-scaled module costs, a "can build" legend in the designer.

