/** Buildings at each level of damage, left to right: whole, damaged, badly damaged, wrecked. Pictured at w=960&h=1500&ppt=48. */
import { PARTS, STARTER_CLASSES } from '@wst/engine';
import type { Sheet } from '../review';
import { placeChild, type Instance } from '../scene';
import { BLUE, RED, ground } from '../units/ground';
import { buildUnitModel } from '../units';
import { wallModel } from '../units/buildings';
import type { Wear } from '../units/kit';

const NAMES = ['HQ', 'Vehicle Factory', 'Solar Array', 'Laser Turret', 'Resource Silo', 'Charging Pad'];
const DAMAGE = [0, 0.35, 0.75, 1];

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, label, labelAt }) => {
  const camera = { x: 0, y: 0, ppt, tilt };
  const items: Instance[] = [ground(scene)];
  const col = width / ppt / 4;
  const classes = NAMES.map((n) => STARTER_CLASSES.find((c) => c.name === n)!);
  // Rows by the height each needs, tiles; the last is a short wall.
  const rows = [...classes.map((c) => (PARTS[c.parts[0]].footprint ?? 1) + 1.5), 2];
  const total = rows.reduce((a, b) => a + b, 0);
  let y = -total / 2;
  const levels = [0, 1, 2, 3] as const;
  classes.forEach((cls, r) => {
    const mid = y + rows[r] / 2 + 0.2;
    levels.forEach((level) => {
      const wear: Wear = { level, seed: 1 };
      const model = buildUnitModel(cls.parts, wear);
      const x = (level - 1.5) * col, team = r % 2 ? RED : BLUE;
      const hull: Instance = { model: scene.add(model.hull, { glows: model.glows, pattern: model.pattern }), x, y: mid, z: 0, heading: 0, team, damage: DAMAGE[level] };
      items.push(hull);
      for (const p of model.pieces) {
        const child: Instance = { model: scene.add(p.mesh, { glows: p.glows, pattern: model.pattern }), x: 0, y: 0, z: 0, heading: 0, team, damage: DAMAGE[level] };
        items.push(placeChild(hull, p.pivot, child, p.kind === 'turret' ? 0.7 : p.kind === 'arm' ? 0.3 : 0.5));
      }
      if (level === 0) labelAt(camera, x, y + 0.25, 0, cls.name);
    });
    y += rows[r];
  });
  levels.forEach((level) => {
    const x = (level - 1.5) * col;
    for (let i = -1; i <= 1; i++) {
      const wall = wallModel(['frame.small', 'armor.plate', 'armor.plate'], (i > -1 ? 8 : 0) | (i < 1 ? 2 : 0), i !== 0, 1, { level, seed: 1 });
      items.push({ model: scene.add(wall.mesh, { glows: wall.glows, pattern: 0.6 }), x: x + i, y: y + 1.1, z: 0, heading: 0, team: BLUE, damage: DAMAGE[level] });
    }
  });
  view(0, 0, width, height, camera, items);
  ['whole', 'damaged', 'badly damaged', 'wrecked'].forEach((t, i) => label(width * (i + 0.5) / 4, height - 12, t));
};

export default sheet;
