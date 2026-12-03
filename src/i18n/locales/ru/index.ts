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
};

const catalog: Catalog = {
  messages,
  plurals: plurals as Record<string, string[]>,
};

export default catalog;
