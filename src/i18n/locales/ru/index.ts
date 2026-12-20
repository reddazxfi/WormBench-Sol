import type { Catalog } from '../../registry';
import m0 from './effects.json';
import m1 from './effects.layers.json';
import m3 from './hold.json';
import m4 from './modals.json';
import m5 from './record.airstrike.json';
import m6 from './record.json';
import m7 from './record.melee.json';
import m8 from './schema.fields.json';
import m9 from './schema.json';
import m10 from './shell.json';
import m11 from './shell.workbench.json';
import m12 from './late1.json';
import m13 from './late2.json';
import m14 from './sequence.json';
import m15 from './data.schema1.json';
import m16 from './data.schema2.json';
import m17 from './data.presets.json';
import m18 from './data.components1.json';
import m19 from './data.components2.json';
import m20 from './late3.json';
import m21 from './actor1.json';
import m22 from './actor2.json';
import m23 from './late4.json';
import m24 from './late5.json';
import m25 from './simple1.json';
import m26 from './simple2.json';
import plurals from './plurals.json';

const messages: Record<string, string> = {
  ...m0,
  ...m1,
  ...m3,
  ...m4,
  ...m5,
  ...m6,
  ...m7,
  ...m8,
  ...m9,
  ...m10,
  ...m11,
  ...m12,
  ...m13,
  ...m14,
  ...m15,
  ...m16,
  ...m17,
  ...m18,
  ...m19,
  ...m20,
  ...m21,
  ...m22,
  ...m23,
  ...m24,
  ...m25,
  ...m26,
};

const catalog: Catalog = {
  messages,
  plurals: plurals as Record<string, string[]>,
};

export default catalog;
