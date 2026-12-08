/**
 * WormBench weapon panel icons (`panel_icon = "sprites/.../icon.png"`) must
 * either be exact 32x32 (the engine crops the centre 24x24 window at (4, 4))
 * or fit within 24x24. Larger PNGs fail `icon::quantize` in-game and fall
 * back to the Bazooka slot icon.
 */

export interface FittedPanelIcon {
  file: File;
  dataUrl: string;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  resized: boolean;
}

export function isValidPanelIconSize(width: number, height: number): boolean {
  if (width <= 0 || height <= 0) return false;
  return (width === 32 && height === 32) || (width <= 24 && height <= 24);
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read image'));
    reader.readAsDataURL(blob);
  });
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image'));
    img.src = url;
  });
}

/**
 * Ensures an uploaded panel icon fits WormBench's 32x32 / 24x24 window rule.
 * Valid 32x32 or <=24x24 PNGs are returned unchanged; larger or non-PNG images
 * are aspect-fitted into the centre 24x24 window of a 32x32 RGBA PNG.
 */
export async function fitPanelIconFile(file: File): Promise<FittedPanelIcon> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const isPng = file.type === 'image/png' || /\.png$/i.test(file.name);

    if (isPng && isValidPanelIconSize(w, h)) {
      return {
        file,
        dataUrl: await readAsDataUrl(file),
        width: w,
        height: h,
        originalWidth: w,
        originalHeight: h,
        resized: false,
      };
    }

    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        file,
        dataUrl: await readAsDataUrl(file),
        width: w,
        height: h,
        originalWidth: w,
        originalHeight: h,
        resized: false,
      };
    }

    ctx.clearRect(0, 0, 32, 32);
    // Downscale into the 24x24 panel window (4..28) so edges are not clipped.
    const target = 24;
    const scale = Math.min(target / Math.max(1, w), target / Math.max(1, h));
    const dw = Math.max(1, Math.round(w * scale));
    const dh = Math.max(1, Math.round(h * scale));
    const dx = Math.round((32 - dw) / 2);
    const dy = Math.round((32 - dh) / 2);
    ctx.imageSmoothingEnabled = w > target || h > target;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, dx, dy, dw, dh);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) {
      return {
        file,
        dataUrl: await readAsDataUrl(file),
        width: w,
        height: h,
        originalWidth: w,
        originalHeight: h,
        resized: false,
      };
    }
    const base = file.name.replace(/\.[^.]+$/, '') || 'icon';
    const fittedFile = new File([blob], `${base}.png`, { type: 'image/png' });
    return {
      file: fittedFile,
      dataUrl: canvas.toDataURL('image/png'),
      width: 32,
      height: 32,
      originalWidth: w,
      originalHeight: h,
      resized: true,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
