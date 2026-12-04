import { strict as assert } from 'node:assert';
import {
  clampWormPosition,
  defaultStageLayout,
  hitTestWorm,
  moveWormTo,
  presetCenter,
  snapWormToSurface,
} from '../src/stage/layout';
import { DEFAULT_STAGE_LAYOUT, GROUND_Y, LEDGE, WORLD_W } from '../src/stage/types';
import { DEFAULT_BEAM } from '../src/data/beam';
import { buildBeamSimPlan, traceBeamRay } from '../src/stage/sim/beamSim';
import type { WeaponProject } from '../src/types/weapon';

const defaults = defaultStageLayout();
assert.notEqual(defaults, DEFAULT_STAGE_LAYOUT, 'default layout must be a fresh object');
assert.notEqual(defaults.shooter, DEFAULT_STAGE_LAYOUT.shooter, 'shooter must be a fresh object');
assert.notEqual(defaults.targets[0], DEFAULT_STAGE_LAYOUT.targets[0], 'targets must be fresh objects');

assert.deepEqual(clampWormPosition(-100, 20), { x: 32, y: 40 });
assert.deepEqual(clampWormPosition(WORLD_W + 100, 9999), { x: WORLD_W - 32, y: GROUND_Y - 6 });

assert.deepEqual(snapWormToSurface(300, GROUND_Y - 11), {
  x: 300,
  y: GROUND_Y - 13,
  elevated: false,
});
assert.deepEqual(snapWormToSurface(620, LEDGE.y - 9), {
  x: 620,
  y: LEDGE.y - 13,
  elevated: true,
});
assert.deepEqual(snapWormToSurface(620, 120), { x: 620, y: 120, elevated: false });
assert.deepEqual(snapWormToSurface(LEDGE.x + LEDGE.w + 80, LEDGE.y - 13), {
  x: LEDGE.x + LEDGE.w + 80,
  y: LEDGE.y - 13,
  elevated: false,
});

const movedTarget = moveWormTo(defaults, 'target', 2, 650, LEDGE.y - 7);
const ledgeTarget = movedTarget.targets.find((target) => target.id === 2);
assert.ok(ledgeTarget, 'target 2 must exist');
assert.equal(ledgeTarget.x, 650);
assert.equal(ledgeTarget.y, LEDGE.y - 13);
assert.equal(ledgeTarget.elevated, true);
assert.deepEqual(movedTarget.shooter, defaults.shooter);
assert.equal(movedTarget.targets[0], defaults.targets[0], 'untouched targets keep identity');

const movedShooter = moveWormTo(movedTarget, 'shooter', undefined, 403, 180);
assert.deepEqual(movedShooter.shooter, { x: 403, y: 180 });
assert.equal(movedShooter.targets, movedTarget.targets);

const overlap = {
  shooter: { x: 300, y: 300 },
  targets: [{ id: 1, x: 300, y: 300, elevated: false, label: 'Overlap' }],
};
assert.deepEqual(hitTestWorm(overlap, 300, 300), { kind: 'shooter', x: 300, y: 300 });
assert.equal(hitTestWorm(overlap, 100, 100), null);
assert.equal(hitTestWorm(defaults, 720, LEDGE.y - 13, 20), null);

const centered = moveWormTo(defaults, 'target', 1, 1000, 123);
const targetsCenter = presetCenter(centered, 'targets');
assert.equal(targetsCenter.cx, 817);
assert.equal(targetsCenter.cy, 299);
assert.deepEqual(presetCenter(movedShooter, 'worm'), { cx: 439, cy: 164 });
assert.deepEqual(presetCenter(movedShooter, 'pixel'), { cx: 523, cy: 156 });

const beamConfig = {
  ...DEFAULT_BEAM,
  enabled: true,
  hurtMode: 'first' as const,
  standoff: 10,
  offsetX: 0,
  offsetY: 0,
  range: 600,
};
const beamProject = {
  fireType: 'beam',
  beam: beamConfig,
} as WeaponProject;

const beamMovedLayout = moveWormTo(
  moveWormTo(defaults, 'shooter', undefined, 500, 180),
  'target',
  1,
  720,
  180,
);
const beamPlanMoved = buildBeamSimPlan(beamProject, 0, 1, false, beamMovedLayout);
assert.equal(beamPlanMoved.primaryRay.ox, 510, 'primaryRay.ox must follow moved shooter');
assert.equal(beamPlanMoved.primaryRay.oy, 180, 'primaryRay.oy must follow moved shooter');
assert.equal(beamPlanMoved.primaryRay.hitWormId, 1, 'primaryRay must stop at moved target 1');
assert.equal(
  beamPlanMoved.primaryRay.impactX,
  720,
  'primaryRay must stop at moved target x rather than old default target',
);

const rayMoved = traceBeamRay(beamConfig, 0, 1, false, undefined, true, beamMovedLayout);
assert.equal(rayMoved.ox, 510, 'traceBeamRay ox must follow moved shooter');
assert.equal(rayMoved.oy, 180, 'traceBeamRay oy must follow moved shooter');
assert.equal(rayMoved.hitWormId, 1, 'traceBeamRay must hit moved target 1');
assert.equal(rayMoved.impactX, 720, 'traceBeamRay must stop at moved target 1');

console.log('check_stage_layout: ok');
