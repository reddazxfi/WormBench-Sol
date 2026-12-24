// The app-side exporter: the ZIP and its download. The emitter itself lives in
// `packExporter.ts`, which can be exercised without Vite's `?raw` imports.
import JSZip from 'jszip';
import { PackProject, WeaponProject } from '../types/weapon';
import { singleWeaponPack } from './luaGenerator';
import { emitPackFiles } from './packExporter';
import { t as __t } from '../i18n';

export {
  emitPackFiles,
  safeBundlePath,
  weaponBundlePart,
  type BundleFileContent,
  type WeaponBundlePart,
} from './packExporter';

/** True when running inside the Tauri desktop executable rather than a browser. */
export function isDesktopBuild(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * Every file a bundle is made of, keyed by the path inside the ZIP.
 *
 * The ZIP never ships `wf-lib/`. It declares `wfws.sdk` / `wf.sdk` as
 * dependencies, and WormBench resolves both from the SDKs installed under
 * `Mods/wf-lib/`, so an export can never overwrite or fork them.
 */
export async function emitPack(
  pack: PackProject,
): Promise<Map<string, string | Uint8Array>> {
  return emitPackFiles(pack, {});
}

/** The ZIP for one project: the same emitter a pack uses, with one weapon in it. */
export async function exportModZip(project: WeaponProject): Promise<Blob> {
  return exportZip(singleWeaponPack(project));
}

/** The ZIP for a whole pack: one bundle, N weapons, one manifest. */
export async function exportPackZip(pack: PackProject): Promise<Blob> {
  return exportZip(pack);
}

async function exportZip(pack: PackProject): Promise<Blob> {
  const files = await emitPack(pack);
  const zip = new JSZip();
  for (const [path, content] of files) zip.file(path, content);
  return await zip.generateAsync({ type: 'blob' });
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type ExportSaveResult = {
  /** The exact path the desktop save dialog wrote. Null for a browser download. */
  path: string | null;
  /** True when the user dismissed the desktop save dialog. */
  cancelled: boolean;
};

/**
 * Save an exported ZIP. The desktop build asks for a destination with the native
 * Save As dialog and writes there once, so a repeated export never replaces an
 * earlier ZIP and the notice can name the exact file. A browser (the GitHub Pages
 * build) keeps its normal download.
 */
export async function saveExportBlob(blob: Blob, fileName: string): Promise<ExportSaveResult> {
  if (isDesktopBuild()) {
    const [{ downloadDir, join }, { save }, { writeFile }] = await Promise.all([
      import('@tauri-apps/api/path'),
      import('@tauri-apps/plugin-dialog'),
      import('@tauri-apps/plugin-fs'),
    ]);
    let defaultPath = fileName;
    try {
      defaultPath = await join(await downloadDir(), fileName);
    } catch {
      // A missing Downloads handle only changes where the dialog opens.
    }
    const selected = await save({
      defaultPath,
      filters: [{ name: __t('WormBench bundle'), extensions: ['zip'] }],
    });
    if (!selected) return { path: null, cancelled: true };
    const path = /\.zip$/i.test(selected) ? selected : `${selected}.zip`;
    await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
    return { path, cancelled: false };
  }
  downloadBlob(blob, fileName);
  return { path: null, cancelled: false };
}
