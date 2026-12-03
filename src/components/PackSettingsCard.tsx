import React, { useRef, useState } from 'react';
import { Boxes, ChevronDown, ChevronUp, Image as ImageIcon, Trash2 } from 'lucide-react';
import type { PackProject } from '../types/weapon';
import { sanitizeModFolder } from '../utils/luaGenerator';
import { SpritePickButton } from './SpritePickButton';
import { renamespaceWeapons } from '../utils/pack';
import { slugId } from '../utils/weaponId';
import { t as __t, count , Rich } from '../i18n';

interface PackSettingsCardProps {
  pack: PackProject;
  onChange: (patch: Partial<PackProject>) => void;
  /** Remove the active weapon. The rail has the same action on a desktop. */
  onRemoveWeapon?: () => void;
}

const inputClass =
  'w-full px-2.5 py-1.5 text-xs bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg text-stone-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-60 disabled:cursor-not-allowed';

/**
 * The bundle's own identity, which exists once it holds more than one weapon.
 *
 * `mod.toml` is one file per bundle: its `id` names the folder under
 * `WormBench/Mods/`, its `name` is what the mod loader lists, and `replaces` takes
 * other bundles over. A bundle of one weapon **is** that weapon
 * (`syncPackToSoleWeapon`), so its id, name, author and version are the ones on
 * the Weapon Loadout card above: this card says so instead of showing four more
 * boxes for the same four values.
 */
export const PackSettingsCard: React.FC<PackSettingsCardProps> = ({
  pack,
  onChange,
  onRemoveWeapon,
}) => {
  const many = pack.weapons.length > 1;
  const [expanded, setExpanded] = useState(false);
  const [bundleIdDraft, setBundleIdDraft] = useState<string | null>(null);
  const folder = sanitizeModFolder(pack.id);
  const replaces = (pack.replaces ?? []).join(', ');
  // The text as typed: re-rendering the parsed list on each keystroke swallowed
  // the `,` that starts the next id. The draft shows only while it still parses
  // to the pack's list, so a change from elsewhere replaces it.
  const [replacesDraft, setReplacesDraft] = useState<string | null>(null);
  const parseReplaces = (text: string) =>
    text
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
  const replacesText =
    replacesDraft !== null && parseReplaces(replacesDraft).join(',') === (pack.replaces ?? []).join(',')
      ? replacesDraft
      : replaces;
  const packIconRef = useRef<HTMLInputElement>(null);
  // One icon per bundle. The manifest names a single `mod_icon`, so this file is
  // written once into the bundle's own folder, and a bundle that has none is
  // fine: the mod loader draws the name's initials. With no upload the first
  // weapon's icon stands in, which is why the hint says whose icon it is.
  const mainWeapon = pack.weapons[0];
  const fallbackIcon = pack.weapons.find((weapon) => weapon.customIconPreview);
  const iconPreview = pack.iconPreview ?? fallbackIcon?.customIconPreview;
  const iconSource = pack.iconFile
    ? __t('Uploaded for this bundle')
    : fallbackIcon
      ? `${fallbackIcon.name || 'A weapon'}'s panel icon`
      : 'None: the mod loader shows initials';
  const applyPackIconFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () =>
      onChange({ iconFile: file, iconPreview: reader.result as string });
    reader.readAsDataURL(file);
  };

  const uploadPackIcon = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    applyPackIconFile(file);
    event.target.value = '';
  };
  const clearPackIcon = () => onChange({ iconFile: undefined, iconPreview: undefined, modIcon: undefined });
  // The bundle id is the author's, and it is the **namespace** its weapons live
  // under, so renaming it renames them with it (`renamespaceWeapons`). It is
  // edited whole: no part of it is fixed.
  const renameBundle = (raw: string) => {
    // A box with nothing nameable in it is not an id: writing the fallback would
    // rename the bundle to "bundle" mid-typing.
    if (!raw.replace(/[^a-zA-Z0-9_.-]/g, '').replace(/[._-]/g, '')) return;
    const next = slugId(raw, 'bundle');
    if (next === pack.id) return;
    const renamed = renamespaceWeapons(pack, pack.id, next);
    onChange({ ...renamed, id: next } as Partial<PackProject>);
  };

  return (
    <section
      aria-label={__t("Bundle Settings")}
      className="overflow-hidden rounded-xl border border-stone-200/90 bg-white dark:border-stone-800 dark:bg-stone-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 bg-stone-50/70 px-4 py-2.5 dark:bg-stone-950/50">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 text-left cursor-pointer"
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-md border border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900">
            {iconPreview ? (
              <img
                src={iconPreview}
                alt=""
                className="h-5 w-5 object-contain"
                style={{ imageRendering: 'pixelated' }}
              />
            ) : (
              <Boxes className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
            )}
          </span>
          <h2 className="font-heading text-xs font-semibold tracking-tight text-stone-900 dark:text-stone-100">{__t("Bundle Settings")}</h2>
          <span className="text-stone-300 dark:text-stone-700" aria-hidden="true">
            ·
          </span>
          <span className="truncate text-xs font-medium text-stone-700 dark:text-stone-200">
            {pack.name || pack.id}
          </span>
          <span className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
            ({count(pack.weapons.length, 'weapon')})
          </span>
          <span className="hidden text-stone-300 sm:inline dark:text-stone-700" aria-hidden="true">
            ·
          </span>
          <span className="hidden font-mono text-[11px] text-stone-500 sm:inline dark:text-stone-400">
            WormBench/Mods/{folder}/
          </span>
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 transition-colors hover:border-stone-300 hover:bg-stone-50 whitespace-nowrap shrink-0 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:border-stone-600 dark:hover:bg-stone-800 cursor-pointer"
          >
            <span>{expanded ? __t('Hide') : __t('Edit')}</span>
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {expanded && <div className="space-y-3 border-t border-stone-200/80 p-4 dark:border-stone-800">

        {/* The bundle's one icon. */}
        <div className="flex items-end gap-2.5">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-stone-300 bg-stone-100 dark:border-stone-700 dark:bg-stone-950"
            title={`Bundle icon (mod_icon): ${iconSource}`}
          >
            {iconPreview ? (
              <img
                src={iconPreview}
                alt={__t("Bundle icon")}
                className="h-8 w-8 object-contain"
                style={{ imageRendering: 'pixelated' }}
              />
            ) : (
              <span className="font-mono text-[10px] font-semibold uppercase text-stone-400">
                {(pack.name || pack.id || 'wf').slice(0, 4)}
              </span>
            )}
          </div>
          <div className="space-y-1">
            <div className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">{__t("Bundle icon")}</div>
            <div className="flex items-center gap-1">
              <input
                ref={packIconRef}
                type="file"
                accept="image/png,.png"
                onChange={uploadPackIcon}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => packIconRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 transition-colors hover:border-stone-300 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800/80 dark:text-stone-200 dark:hover:border-stone-600 dark:hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
                title={__t("A pack has one icon: it is written once, as sprites/<bundle>/icon.png, and named by mod_icon.")}
              >
                <ImageIcon className="h-3 w-3 text-stone-500 dark:text-stone-400" aria-hidden="true" />
                <span>{pack.iconFile ? __t('Replace') : __t('Upload PNG')}</span>
              </button>
              <SpritePickButton
                accept="image"
                label={__t("Pick Bundle Icon")}
                onPick={(file) => applyPackIconFile(file)}
              />
              {pack.iconFile && (
                <button
                  type="button"
                  onClick={clearPackIcon}
                  className="rounded-md p-1 text-stone-400 transition-colors hover:bg-stone-100 hover:text-rose-600 dark:hover:bg-stone-800 dark:hover:text-rose-400 cursor-pointer"
                  title={__t("Remove the bundle icon: the first weapon's icon is used, or none")}
                  aria-label={__t("Remove the bundle icon")}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <p className="text-[10px] text-stone-500 dark:text-stone-400">{iconSource}</p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {/* Four boxes for the same four values the Weapon Loadout card edits,
              when the bundle holds only that weapon, would be a second way to
              type one thing. The one-weapon rule makes them the weapon's. */}
          {many ? (
            <>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-stone-700 dark:text-stone-300">{__t("Bundle ID")}</span>
                <input
                  className={`${inputClass} font-mono`}
                  value={bundleIdDraft ?? pack.id}
                  title={__t("Unique across every installed bundle, and the namespace its weapons live under; it names the folder under WormBench/Mods/.")}
                  onChange={(event) => {
                    setBundleIdDraft(event.target.value);
                    renameBundle(event.target.value);
                  }}
                  onBlur={() => setBundleIdDraft(null)}
                />
                {(bundleIdDraft ?? '').match(/[^\x00-\x7F]/) && (
                  <p className="mt-1 text-[10px] leading-relaxed text-amber-600 dark:text-amber-400">
                    {__t('Only a-z, 0-9, dot, dash and underscore are kept in an id; other characters become _ when the id is written.')}
                  </p>
                )}
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-stone-700 dark:text-stone-300">{__t("Bundle Name")}</span>
                <input
                  className={inputClass}
                  value={pack.name}
                  title={__t("What the mod loader lists, and the default profile file name.")}
                  onChange={(event) => onChange({ name: event.target.value })}
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-stone-700 dark:text-stone-300">{__t("Author")}</span>
                <input
                  className={inputClass}
                  value={pack.author}
                  onChange={(event) => onChange({ author: event.target.value })}
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-stone-700 dark:text-stone-300">{__t("Version")}</span>
                <input
                  className={`${inputClass} font-mono tabular-nums`}
                  value={pack.version}
                  onChange={(event) => onChange({ version: event.target.value })}
                />
              </label>
            </>
          ) : (
            <p className="rounded-lg bg-stone-50/80 px-3 py-2 text-[11px] leading-relaxed text-stone-500 sm:col-span-2 dark:bg-stone-950/40 dark:text-stone-400">
<Rich text="The bundle id, name, author and version are the weapon's own while it is alone, so they are edited in <strong>Weapon Loadout</strong> below{details}. Add a second weapon and this bundle gets an identity of its own." vars={{ details: mainWeapon ? ` (${mainWeapon.name}, ${mainWeapon.id})` : '' }} />
            </p>
          )}

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-stone-700 dark:text-stone-300">{__t("Profile Name")}</span>
            <input
              className={inputClass}
              value={pack.profileName ?? ''}
              placeholder={pack.name}
              title={__t("The one profile file every weapon of this bundle is placed in. Empty uses the bundle name.")}
              onChange={(event) => onChange({ profileName: event.target.value })}
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-stone-700 dark:text-stone-300">{__t("Replaces Bundles")}</span>
            <input
              className={`${inputClass} font-mono`}
              value={replacesText}
              placeholder={"px.ports, other.bundle"}
              title={__t("Bundle ids this pack takes over, comma separated. Each id is written into `replaces`.")}
              onChange={(event) => {
                setReplacesDraft(event.target.value);
                onChange({ replaces: parseReplaces(event.target.value) });
              }}
              onBlur={() => setReplacesDraft(null)}
            />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs font-semibold text-stone-700 dark:text-stone-300">{__t("Profile Description")}</span>
            <input
              className={inputClass}
              value={pack.description ?? ''}
              placeholder={`${pack.name} test profile.`}
              title={__t("The profile's own description, written to profiles/<name>.toml: it is what the mod loader shows for the profile that places these weapons, not a manifest field.")}
              onChange={(event) => onChange({ description: event.target.value })}
            />
          </label>
        </div>

        <p className="text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
{__t("Every weapon keeps its own component block, its own Lua module and its own art folder, so editing one weapon never moves another's files. Renaming the bundle re-namespaces matching weapon ids underneath it while keeping each weapon's art folder intact. The dependencies are the union of what the weapons need, and one profile places all of them.")}
        </p>

        {onRemoveWeapon && many && (
          <button
            type="button"
            onClick={onRemoveWeapon}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300 dark:hover:bg-rose-950/40"
            title={__t("Remove the selected weapon from this bundle")}
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
            {__t("Remove selected weapon")}
          </button>
        )}
      </div>}
    </section>
  );
};
