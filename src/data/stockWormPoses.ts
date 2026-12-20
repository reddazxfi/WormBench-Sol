/**
 * Stock worm pose sheets for the native firing subtype (`fires.subtype`).
 *
 * WA keeps the aiming and firing worm as full 32-frame pose strips named
 * after the weapon. The sprite builder owns those poses when it is enabled;
 * otherwise the stage asks this table for the stock sheets so a handgun or
 * minigun does not fall back to the generic aiming worm.
 */
import type { WeaponProject } from '../types/weapon';
import { decodeRecordId, stockSpriteId } from './stockSprites';
import { stockSpritePreviewFor, type StockSpritePreview } from '../utils/stockSpritePreview';

export interface StockWormPose {
  aim: string;
  fire?: string;
  link?: string;
}

/** Keyed by `fires.subtype`, the same value the record editor writes. */
const STOCK_WORM_POSES: Record<number, StockWormPose> = {
  1: { aim: 'wuzi', fire: 'wuzif', link: 'wuzilnk' },
  2: { aim: 'wthrgrn', fire: 'wthrow' },
  3: { aim: 'wbaz', fire: 'wbaz2', link: 'wbazlnk' },
  4: { aim: 'wmini', fire: 'wminif', link: 'wmgnlnk' },
  5: { aim: 'wshotg', fire: 'wshotf', link: 'wshglnk' },
  6: { aim: 'whandg', fire: 'whandf', link: 'whgnlnk' },
  7: { aim: 'wthrow', fire: 'wthrow' },
  8: { aim: 'wthrow', fire: 'wthrow' },
  9: { aim: 'wflm', fire: 'wflm', link: 'wflmlnk' },
  10: { aim: 'wbow', fire: 'wbowf', link: 'wbowlnk' },
  11: { aim: 'wthrow', fire: 'wthrow' },
  14: { aim: 'wskipgo' },
  15: { aim: 'wselect' },
  19: { aim: 'wutllnk' },
  23: { aim: 'wjetlnk' },
};

/**
 * Thrown weapons pick their held sheet from the record sprite, exactly as
 * WA's `Weapon__hold_sheet` does (grenade, banana, cluster, petrol bomb,
 * holy grenade). `wthrow` is the throw itself, never the held pose.
 */
const THROWN_HELD_SHEETS: Record<number, string> = {
  50: 'wthrgrn',
  51: 'wthrban',
  53: 'wthrcls',
  55: 'wthrpbm',
  56: 'wthrhgr',
};

const THROWN_LINK_SHEETS: Record<number, string> = {
  50: 'wgrnlnk',
  51: 'wbanlnk',
  53: 'wclslnk',
  55: 'wpbmlnk',
  56: 'whgrlnk',
};

function thrownHeldSheet(sprite: unknown): string | undefined {
  let id: number | undefined;
  if (typeof sprite === 'number' && Number.isFinite(sprite)) {
    id = decodeRecordId(sprite).id;
  } else if (typeof sprite === 'string' && sprite.trim()) {
    const text = sprite.trim();
    const numeric = Number(text);
    if (Number.isFinite(numeric)) id = decodeRecordId(numeric).id;
    else id = stockSpriteId(text);
  }
  return id === undefined ? undefined : THROWN_HELD_SHEETS[id];
}

function thrownLinkSheet(sprite: unknown): string | undefined {
  let id: number | undefined;
  if (typeof sprite === 'number' && Number.isFinite(sprite)) {
    id = decodeRecordId(sprite).id;
  } else if (typeof sprite === 'string' && sprite.trim()) {
    const text = sprite.trim();
    const numeric = Number(text);
    if (Number.isFinite(numeric)) id = decodeRecordId(numeric).id;
    else id = stockSpriteId(text);
  }
  return id === undefined ? undefined : THROWN_LINK_SHEETS[id];
}

/**
 * The subtype whose stock worm pose should drive the shooter. A special tool
 * shares numeric ids with guns (1 is both Uzi and Fire Punch), so only the two
 * utility specials with a real link pose opt in. Every other special uses its
 * own tool preview and the generic worm stance.
 */
export function stockWormPoseSubtype(
  project: Pick<WeaponProject, 'fireType' | 'specialSubtype'> | undefined,
): number | undefined {
  if (!project) return undefined;
  const subtype = project.specialSubtype;
  if (project.fireType === 'special' && subtype !== 19 && subtype !== 23) return undefined;
  return subtype;
}

export function stockWormPoseForSubtype(
  subtype: number | undefined | null,
  sprite?: unknown,
): StockWormPose | null {
  if (subtype === undefined || subtype === null) return null;
  const id = Number(subtype);
  const pose = STOCK_WORM_POSES[id];
  if (!pose) return null;
  if (id !== 2) return pose;
  return {
    ...pose,
    aim: thrownHeldSheet(sprite) ?? pose.aim,
    link: thrownLinkSheet(sprite) ?? 'wgrnlnk',
  };
}

export function stockWormAimPreview(
  subtype: number | undefined | null,
  sprite?: unknown,
): StockSpritePreview | null {
  const pose = stockWormPoseForSubtype(subtype, sprite);
  return pose ? stockSpritePreviewFor(pose.aim) : null;
}

export function stockWormLinkPreview(
  subtype: number | undefined | null,
  sprite?: unknown,
): StockSpritePreview | null {
  const pose = stockWormPoseForSubtype(subtype, sprite);
  return pose?.link ? stockSpritePreviewFor(pose.link) : null;
}

export function stockWormFirePreview(
  subtype: number | undefined | null,
  sprite?: unknown,
): StockSpritePreview | null {
  const pose = stockWormPoseForSubtype(subtype, sprite);
  return pose ? stockSpritePreviewFor(pose.fire ?? pose.aim) : null;
}
