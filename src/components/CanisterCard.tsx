import React from 'react';
import { Package } from 'lucide-react';
import type { CanisterRecord, WeaponProject } from '../types/weapon';
import { NumberInput } from './NumberInput';
import { StockSpriteInput } from './StockSpriteInput';
import { t as __t, Rich } from '../i18n';

interface CanisterCardProps {
  project: WeaponProject;
  onChange: (patch: Partial<WeaponProject>) => void;
}

const DEFAULTS: CanisterRecord = {
  sprite_inactive: 555,
  sprite_active: 556,
  disease_points: 10,
  max_damage: 50,
};

const inputClass =
  'w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-white';

const Field: React.FC<{
  id: string;
  label: string;
  hint: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
}> = ({ id, label, hint, value, min = 0, max = 1000000, onChange }) => (
  <div>
    <label
      htmlFor={id}
      className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-stone-400 dark:text-stone-500"
      title={hint}
    >
      {label}
    </label>
    <NumberInput
      id={id}
      min={min}
      max={max}
      value={value}
      title={hint}
      onChange={(event) => {
        const next = Number(event.target.value);
        if (event.target.value.trim() === '' || Number.isNaN(next)) return;
        onChange(next);
      }}
      className={inputClass}
    />
  </div>
);

/**
 * The Gas Canister's own four-word record style. Unlike a launcher body, WA
 * reads only these integers after the throw header; the rest of the 0x1D0 slab
 * is unused by this weapon class and is preserved byte for byte on export.
 */
export const CanisterCard: React.FC<CanisterCardProps> = ({ project, onChange }) => {
  const record = { ...DEFAULTS, ...(project.canister ?? {}) };
  // The canister's own words are not missile record keys, so a max-damage edit
  // must not make the generator emit `record.missile.damage`: it would land in
  // a launcher byte WA never reads for this class. The four values patch the
  // original `.wep` during export instead.
  const patch = (next: Partial<CanisterRecord>) => {
    onChange({ canister: { ...record, ...next } });
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-stone-900 dark:text-stone-100">
          <Package className="h-4 w-4 text-forge-600 dark:text-forge-400" aria-hidden="true" />
          {__t('Gas Canister Record')}
        </h3>
        <p className="mt-1 max-w-2xl text-xs text-stone-500 dark:text-stone-400">
          <Rich text="WA reads exactly four words for a thrown canister: the two sprite slots the Project X script overrides, the disease points each exposure adds, and the damage cap. The bytes after them are launcher leftovers this weapon class never reads, so the editor keeps them untouched and patches these four values into the original <code>.wep</code> on export." />
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <StockSpriteInput
          id="canister-sprite-inactive"
          label={__t('Sprite Inactive')}
          code="SpriteInactive"
          desc={__t('Sprite drawn while the canister lies on the ground. Project X overrides slot 555 with canoff.png.')}
          value={record.sprite_inactive}
          numeric
          placeholder="555"
          onChange={(val) => {
            const next = Number(val);
            if (val.trim() === '' || !Number.isFinite(next)) return;
            patch({ sprite_inactive: Math.max(0, Math.round(next)) });
          }}
        />
        <StockSpriteInput
          id="canister-sprite-active"
          label={__t('Sprite Active')}
          code="SpriteActive"
          desc={__t('Sprite drawn while the canister flies. Project X overrides slot 556 with canon.png.')}
          value={record.sprite_active}
          numeric
          placeholder="556"
          onChange={(val) => {
            const next = Number(val);
            if (val.trim() === '' || !Number.isFinite(next)) return;
            patch({ sprite_active: Math.max(0, Math.round(next)) });
          }}
        />
        <Field
          id="canister-disease-points"
          label={__t('Disease Points')}
          hint={__t('Poison or disease applied by one exposure to the gas. 0 leaves worms unharmed by the cloud.')}
          value={record.disease_points}
          onChange={(value) => patch({ disease_points: Math.max(0, Math.round(value)) })}
        />
        <Field
          id="canister-max-damage"
          label={__t('Max Damage')}
          hint={__t('The most damage one canister can deal. The shipped record uses 50, matching the observed hit.')}
          value={record.max_damage}
          onChange={(value) => patch({ max_damage: Math.max(0, Math.round(value)) })}
        />
      </div>

      <div className="rounded-lg border border-forge-200 bg-forge-50/70 px-3 py-2 text-[11px] leading-relaxed text-forge-800 dark:border-forge-800/60 dark:bg-forge-950/25 dark:text-forge-300">
        <Rich text="The <code>.wep</code> records these as <code>SpriteInactive</code>, <code>SpriteActive</code>, <code>DiseasePoints</code> and <code>MaxDamage</code>. They are patched at export, not written as Lua record overrides, because WormBench's missile keys land in bytes a canister never reads." />
      </div>
    </div>
  );
};
