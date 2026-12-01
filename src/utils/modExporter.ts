// The app-side exporter: the ZIP and the download. The emitter itself lives in
// `packExporter.ts`, which takes the libraries as arguments and so can be
// exercised without Vite's `?raw` imports.
import JSZip from 'jszip';
import { isTauri } from '@tauri-apps/api/core';
import { downloadDir, join } from '@tauri-apps/api/path';
import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';
import { PackProject, WeaponProject } from '../types/weapon';
import { singleWeaponPack } from './luaGenerator';
import { emitPackFiles } from './packExporter';

export {
  emitPackFiles,
  safeBundlePath,
  weaponBundlePart,
  type BundleFileContent,
  type PackLibraries,
  type WeaponBundlePart,
  type WfwsLibraries,
} from './packExporter';

/** True when running inside the Tauri desktop executable rather than a browser. */
export function isDesktopBuild(): boolean {
  return typeof window !== 'undefined' && isTauri();
}

/**
 * Every file a bundle is made of, keyed by the path inside the ZIP.
 *
 * An export writes only the bundle's own folder. The `wf-lib/` SDKs are
 * installed separately under `Mods/`, so bundling `wf-lib/wfws_sdk/` into every
 * ZIP overwrote a newer local copy each time and doubled the download for no
 * gain. The emitter still accepts libraries (the `tools/` checks use them), but
 * the app always passes `{}`.
 */
export async function emitPack(pack: PackProject): Promise<Map<string, string | Uint8Array>> {
  return emitPackFiles(pack, {});
}

/** The ZIP for one project: the same emitter a pack uses, with one weapon in it. */
export async function exportModZip(project: WeaponProject): Promise<Blob> {
  return exportZip(singleWeaponPack(project));
}

/** The ZIP for a whole pack: one bundle, N weapons, one profile. */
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
    let defaultPath = fileName;
    try {
      defaultPath = await join(await downloadDir(), fileName);
    } catch {
      // A missing Downloads handle only changes where the dialog opens.
    }
    const selected = await save({
      defaultPath,
      filters: [{ name: 'WormBench bundle', extensions: ['zip'] }],
    });
    if (!selected) return { path: null, cancelled: true };
    const path = /\.zip$/i.test(selected) ? selected : `${selected}.zip`;
    await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
    return { path, cancelled: false };
  }
  downloadBlob(blob, fileName);
  return { path: null, cancelled: false };
}
