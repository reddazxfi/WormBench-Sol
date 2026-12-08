import type { CanisterRecord } from '../types/weapon';

/**
 * Patch the four CanisterStyle words in a Project X `.wep` without decoding or
 * rebuilding the rest of the record. WA reads `Activation = Throw` and
 * `ThrowAction = Canister` and then only these four integers; the launcher bytes
 * that follow them in the 0x1D0 slab belong to no canister field. Keeping the
 * original file and patching it also keeps the checksum, name, ammo and sprite
 * manifest byte-identical.
 */
const MAGIC = [0x06, 0xdd, 0xbb, 0x5a];
const ACTIVATION_OFFSET = 0x34;
const THROW_ACTION_OFFSET = 0x3c;

const FIELD_OFFSETS: Record<keyof CanisterRecord, number> = {
  sprite_inactive: 0x40,
  sprite_active: 0x44,
  disease_points: 0x48,
  max_damage: 0x4c,
};

export function patchCanisterWep(
  source: ArrayBuffer | Uint8Array,
  record: Partial<CanisterRecord>,
): Uint8Array {
  const bytes = new Uint8Array(source instanceof ArrayBuffer ? source.slice(0) : source.slice());
  if (bytes.byteLength < 0x50) {
    throw new Error('Canister record is shorter than its 0x50-byte style header');
  }
  for (let i = 0; i < MAGIC.length; i += 1) {
    if (bytes[i] !== MAGIC[i]) throw new Error('Not a Project X .wep record');
  }
  const view = new DataView(bytes.buffer);
  const activation = view.getInt32(ACTIVATION_OFFSET, true);
  const throwAction = view.getInt32(THROW_ACTION_OFFSET, true);
  if (activation !== 2 || throwAction !== 3) {
    throw new Error('Not a canister .wep (activation 2 / throw action 3 expected)');
  }
  for (const [key, offset] of Object.entries(FIELD_OFFSETS) as [keyof CanisterRecord, number][]) {
    const value = record[key];
    if (value === undefined || !Number.isFinite(value)) continue;
    const word = Math.max(-2147483648, Math.min(2147483647, Math.round(value)));
    view.setInt32(offset, word, true);
  }
  return bytes;
}
