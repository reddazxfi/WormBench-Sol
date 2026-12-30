/**
 * Scans generated WormBench Lua code to locate major emitted blocks so the
 * Lua Preview and Right Sidebar can jump directly to a module's section.
 */

export interface LuaSection {
  id: string;
  label: string;
  line: number; // 1-indexed
}

interface SectionPattern {
  id: string;
  label: string;
  pattern: RegExp;
}

const SECTION_PATTERNS: SectionPattern[] = [
  { id: 'requires', label: 'Requires', pattern: /^local\s+\w+\s*=\s*require\(/ },
  { id: 'claim', label: 'Claim', pattern: /wa\.weapons\.(replace|register)\s*\{/ },
  { id: 'hold', label: 'Hold', pattern: /\bsb\.hold\s*\(/ },
  { id: 'flight', label: 'Flight', pattern: /\bsb\.flight\s*\(/ },
  { id: 'beam', label: 'Beam', pattern: /\bfiring\.(beam|beam_buffer)\s*\(/ },
  { id: 'fire_sequence', label: 'Sequence', pattern: /\bfiring\.(sequence|launch)\s*\(/ },
  { id: 'airstrike', label: 'Airstrike', pattern: /\bair\.install\s*\(/ },
  { id: 'armageddon', label: 'Armageddon', pattern: /\barma\.install\s*\(/ },
  { id: 'actor', label: 'Actor', pattern: /\blocal\s+ACTOR\s*=\s*\{|\bactor\.spawn\s*\(/ },
  { id: 'actor_firing', label: 'Actor Firing', pattern: /^\s+firing\s*=\s*\{/ },
  { id: 'mine_launch', label: 'Thrown Mine', pattern: /\blocal\s+function\s+spawn_mine\b|\bfiring\.mines\b/ },
  { id: 'muzzle_flash', label: 'Muzzle FX', pattern: /\bparticle\.on_fire\s*\(/ },
  { id: 'ribbon_trail', label: 'Ribbon Trail', pattern: /\btrail\.sample\s*\(/ },
  { id: 'explosion_fx', label: 'Explosion FX', pattern: /\b(fx\.burst|blast\.explode|trigger_explosion_fx)\b/ },
  { id: 'emitter', label: 'Emitter', pattern: /\bfx\.emitter\s*\(/ },
  { id: 'impact', label: 'Impact', pattern: /\blocal\s+IMPACT\s*=\s*\{/ },
  { id: 'terrain_stamp', label: 'Stamp', pattern: /\bwa\.land\.stamp\b|STAMP_HIT/ },
  { id: 'dig_land', label: 'Dig Land', pattern: /\bscripts\.dig_land\b/ },
  { id: 'contact_aura', label: 'Contact Aura', pattern: /\bscripts\.contact_aura\b/ },
  { id: 'owner_ride', label: 'Owner Ride', pattern: /\bscripts\.owner_(ride|teleport)\b/ },
  { id: 'sounds', label: 'Sounds', pattern: /\bwa\.sound\.play\b/ },
  { id: 'custom', label: 'Hooks', pattern: /NOT_GENERATED|customLua|on_explode\s*=/ },
];

export function extractLuaSections(luaCode: string): LuaSection[] {
  if (!luaCode) return [];
  const lines = luaCode.split('\n');
  const found = new Map<string, LuaSection>();

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    for (const spec of SECTION_PATTERNS) {
      if (found.has(spec.id)) continue;
      if (spec.pattern.test(line)) {
        found.set(spec.id, { id: spec.id, label: spec.label, line: i + 1 });
      }
    }
    if (found.size === SECTION_PATTERNS.length) break;
  }

  return [...found.values()].sort((a, b) => a.line - b.line);
}
